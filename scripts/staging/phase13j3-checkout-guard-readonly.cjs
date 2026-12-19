/**
 * Phase 13J.3 — Deep read-only checkout_guard + validation config probe.
 * No mutations. No token/PII printing.
 */
"use strict";

const { PrismaClient } = require("@prisma/client");

const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  console.error("Refusing non-staging database URL");
  process.exit(2);
}

async function gql(shop, token, query, variables) {
  const res = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify(variables ? { query, variables } : { query }),
  });
  const json = await res.json().catch(() => ({}));
  const errors = Array.isArray(json.errors)
    ? json.errors.map((e) => String(e.message || e).slice(0, 240))
    : [];
  return { httpStatus: res.status, data: json.data || null, errors };
}

function summarizeSettings(raw) {
  if (!raw || typeof raw !== "object") return { present: false };
  return {
    present: true,
    redirectGuestsFromCheckout: raw.redirectGuestsFromCheckout === true,
    blockLoggedInWithoutApprovedTag: raw.blockLoggedInWithoutApprovedTag === true,
    redirectSignInLinksToFormPage: raw.redirectSignInLinksToFormPage === true,
    showCheckoutApprovalPopup: raw.showCheckoutApprovalPopup === true,
    approvedTagPresent: typeof raw.approvedTag === "string" && raw.approvedTag.length > 0,
    guestCheckoutRedirectUrlPresent:
      typeof raw.guestCheckoutRedirectUrl === "string" && raw.guestCheckoutRedirectUrl.length > 0,
    topLevelKeyCount: Object.keys(raw).length,
  };
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const session = await prisma.session.findFirst({
      where: { shop: ALLOWED_SHOP, isOnline: false },
      select: { shop: true, accessToken: true, scope: true },
    });
    if (!session?.accessToken) {
      console.log(JSON.stringify({ ok: false, reason: "no_offline_session" }, null, 2));
      return;
    }

    const settings = await prisma.appSettings.findUnique({
      where: { shop: ALLOWED_SHOP },
      select: { customerApprovalSettings: true, updatedAt: true },
    });

    const q = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j3CheckoutGuardDeep {
        currentAppInstallation {
          id
          accessScopes { handle }
          checkoutGuard: metafield(namespace: "$app:approvefy", key: "checkout_guard") {
            id
            type
            updatedAt
            compareDigest
            jsonValue
          }
          validationConfig: metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
            id
            type
            updatedAt
            compareDigest
          }
        }
        shop {
          id
          checkoutGuard: metafield(namespace: "approvefy", key: "checkout_guard") {
            id
            type
            updatedAt
            compareDigest
            jsonValue
          }
        }
        shopDefs: metafieldDefinitions(first: 25, ownerType: SHOP, namespace: "approvefy") {
          nodes { namespace key type { name } access { storefront } }
        }
        validations(first: 10) {
          nodes {
            id
            title
            enabled
            blockOnFailure
            shopifyFunction { id title apiType apiVersion }
            metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
              id
              type
              compareDigest
            }
          }
        }
      }`,
    );

    const scopes = (q.data?.currentAppInstallation?.accessScopes || [])
      .map((s) => s.handle)
      .filter(Boolean)
      .sort();

    const appGuard = q.data?.currentAppInstallation?.checkoutGuard;
    const shopGuard = q.data?.shop?.checkoutGuard;
    let appFlags = null;
    let shopFlags = null;
    if (appGuard?.jsonValue && typeof appGuard.jsonValue === "object") {
      const v = appGuard.jsonValue;
      appFlags = {
        redirectGuestsFromCheckout: v.redirectGuestsFromCheckout === true,
        blockLoggedInWithoutApprovedTag: v.blockLoggedInWithoutApprovedTag === true,
        showCheckoutApprovalPopup: v.showCheckoutApprovalPopup === true,
        approvedTagPresent: typeof v.approvedTag === "string" && v.approvedTag.length > 0,
        topLevelKeyCount: Object.keys(v).length,
      };
    }
    if (shopGuard?.jsonValue && typeof shopGuard.jsonValue === "object") {
      const v = shopGuard.jsonValue;
      shopFlags = {
        redirectGuestsFromCheckout: v.redirectGuestsFromCheckout === true,
        blockLoggedInWithoutApprovedTag: v.blockLoggedInWithoutApprovedTag === true,
        showCheckoutApprovalPopup: v.showCheckoutApprovalPopup === true,
        approvedTagPresent: typeof v.approvedTag === "string" && v.approvedTag.length > 0,
        topLevelKeyCount: Object.keys(v).length,
      };
    }

    console.log(
      JSON.stringify(
        {
          ok: q.httpStatus === 200 && q.errors.length === 0,
          httpStatus: q.httpStatus,
          errors: q.errors,
          shop: session.shop,
          appInstallationIdPresent: Boolean(q.data?.currentAppInstallation?.id),
          shopIdPresent: Boolean(q.data?.shop?.id),
          scopes: {
            write_app_proxy: scopes.includes("write_app_proxy"),
            write_validations: scopes.includes("write_validations"),
            write_themes: scopes.includes("write_themes"),
            // metafields use app credentials; no dedicated write_metafields in modern scopes
          },
          localSettings: {
            updatedAtIso: settings?.updatedAt ? settings.updatedAt.toISOString() : null,
            ...summarizeSettings(settings?.customerApprovalSettings),
          },
          shopMetafieldDefinitionsApprovey: (q.data?.shopDefs?.nodes || []).map((n) => ({
            namespace: n.namespace,
            key: n.key,
            type: n.type?.name || null,
            storefrontAccess: n.access?.storefront || null,
          })),
          checkoutGuard: {
            appOwned: {
              present: Boolean(appGuard?.id),
              type: appGuard?.type || null,
              hasCompareDigest: Boolean(appGuard?.compareDigest),
              updatedAtPresent: Boolean(appGuard?.updatedAt),
              flags: appFlags,
            },
            merchantOwned: {
              present: Boolean(shopGuard?.id),
              type: shopGuard?.type || null,
              hasCompareDigest: Boolean(shopGuard?.compareDigest),
              updatedAtPresent: Boolean(shopGuard?.updatedAt),
              flags: shopFlags,
            },
            settingsVsShopify:
              appFlags || shopFlags
                ? {
                    localRedirectGuests:
                      settings?.customerApprovalSettings?.redirectGuestsFromCheckout === true,
                    shopifyAppRedirectGuests: appFlags?.redirectGuestsFromCheckout ?? null,
                    shopifyShopRedirectGuests: shopFlags?.redirectGuestsFromCheckout ?? null,
                  }
                : { status: "shopify_metafields_absent" },
          },
          validations: (q.data?.validations?.nodes || []).map((n) => ({
            title: n.title || null,
            enabled: n.enabled === true,
            blockOnFailure: n.blockOnFailure === true,
            functionTitle: n.shopifyFunction?.title || null,
            functionApiType: n.shopifyFunction?.apiType || null,
            functionApiVersion: n.shopifyFunction?.apiVersion || null,
            configMetafieldPresent: Boolean(n.metafield?.id),
            configMetafieldHasDigest: Boolean(n.metafield?.compareDigest),
          })),
          appOwnedValidationConfigPresent: Boolean(
            q.data?.currentAppInstallation?.validationConfig?.id,
          ),
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error("phase13j3_probe_failed", String(e && e.message ? e.message : e));
  process.exit(1);
});
