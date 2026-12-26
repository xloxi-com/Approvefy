import { ensureDefaultCustomerB2BForm } from "./default-form-config.server";
import { ensureDefaultStorefrontRedirectSettings } from "./customer-approval-settings.server";
import { checkoutGuardPayloadFromSettings, syncCheckoutGuardMetafield } from "./checkout-guard-metafield.server";
import { syncCheckoutGuardThemeFiles } from "./checkout-guard-theme.server";
import { syncAppEmbedCheckoutGuardSettings } from "./theme-app-embed.server";
import { publishStorefrontFormSnapshotSafe } from "./storefront-form-snapshot.server";
import prisma from "../db.server";
import {
  ensureRegistrationStorefrontPage,
  invalidateRegistrationPageCache,
} from "./registration-page.server";
import { sessionHasWriteThemesScope } from "./app-scopes.server";
import { CACHE_TTL, getCache, invalidateCache, setCache, shopKey } from "./cache.server";
import { ensureDefaultLanguageFromShopifyStore } from "./shop-default-language.server";
import {
  clearRequestInflight,
  dedupeRequestInflight,
} from "./request-inflight.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

/** Seed default form + storefront registration page when a merchant installs or re-authenticates. */
export async function runAppInstallSetup(
  admin: AdminGraphqlClient,
  shop: string,
  accessToken?: string | null,
  grantedScope?: string | null,
): Promise<void> {
  if (!shop) return;

  // installSetupInflight: coalesce concurrent setup for this shop in the current request/isolate.
  await dedupeRequestInflight("app-install", shop, () =>
    runAppInstallSetupOnce(admin, shop, accessToken, grantedScope),
  );
}

export function invalidateAppInstallSetupCache(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  invalidateRegistrationPageCache(key);
  invalidateCache(shopKey(key, "installSetupDone"));
  clearRequestInflight("app-install", key);
  clearRequestInflight("app-install", shop);
}

async function runAppInstallSetupOnce(
  admin: AdminGraphqlClient,
  shop: string,
  accessToken?: string | null,
  grantedScope?: string | null,
): Promise<void> {
  if (!shop) return;

  const shopKeyNorm = shop.trim().toLowerCase();
  if (getCache<boolean>(shopKey(shopKeyNorm, "installSetupDone"))) return;

  const hasWriteThemes = sessionHasWriteThemesScope(grantedScope);
  if (!hasWriteThemes) {
    console.warn(
      "[AppInstall] write_themes not granted yet — merchant must approve theme access on reinstall",
      { shop, grantedScope },
    );
  }

  try {
    await Promise.all([
      ensureDefaultLanguageFromShopifyStore(admin, shop),
      ensureDefaultCustomerB2BForm(shop),
      ensureDefaultStorefrontRedirectSettings(shop),
    ]);
    try {
      const row = await prisma.appSettings.findUnique({
        where: { shop },
        select: { customerApprovalSettings: true },
      });
      const guardSync = await syncCheckoutGuardMetafield(admin, row?.customerApprovalSettings, {
        shop,
        source: "app_install",
      });
      if (!guardSync.ok) {
        console.warn("[AppInstall] checkout guard metafield sync incomplete:", {
          correlationId: guardSync.correlationId,
          status: guardSync.status,
          detail: guardSync.detail,
        });
      }
      try {
        await syncAppEmbedCheckoutGuardSettings(
          admin,
          checkoutGuardPayloadFromSettings(row?.customerApprovalSettings),
        );
      } catch (embedErr) {
        console.warn("[AppInstall] app embed guard settings sync failed:", embedErr);
      }
      await syncCheckoutGuardThemeFiles(admin, row?.customerApprovalSettings, {
        shop,
        accessToken: accessToken ?? undefined,
      });
    } catch (guardErr) {
      const msg = guardErr instanceof Error ? guardErr.message : String(guardErr ?? "");
      console.warn(
        "[AppInstall] checkout guard metafield/theme sync failed:",
        msg.replace(/shpat_[A-Za-z0-9]+/gi, "[redacted-token]").slice(0, 400),
      );
    }
    try {
      const snap = await publishStorefrontFormSnapshotSafe(admin, shop, { force: true });
      if (!snap.ok) {
        console.warn("[AppInstall] storefront form snapshot publish failed:", snap.error);
      }
    } catch (snapErr) {
      console.warn("[AppInstall] storefront form snapshot publish failed:", snapErr);
    }
    const page = await ensureRegistrationStorefrontPage(admin, shop, {
      accessToken,
      installSetup: true,
    });
    console.info("[AppInstall] Storefront setup complete", {
      shop,
      registrationPageCreated: page.created,
      registrationPageExists: page.pageExists,
      registrationPagePublished: page.pagePublished,
      registrationPageTemplateExists: page.templateExists,
      registrationFormOnTemplate: page.blockOnTemplate,
      storefrontReady: page.storefrontReady,
      templateWriteFailed: page.templateWriteFailed,
      pagePath: page.pagePath,
    });
    setCache(shopKey(shopKeyNorm, "installSetupDone"), true, CACHE_TTL.installSetupDone);
  } catch (error) {
    console.error("[AppInstall] Storefront setup failed:", error);
  }
}
