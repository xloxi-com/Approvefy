import "@shopify/shopify-app-react-router/adapters/node";
import {
  AppDistribution,
  shopifyApp,
} from "@shopify/shopify-app-react-router/server";
import prisma from "./db.server";
import { runAppInstallSetup } from "./lib/app-install.server";
import { resolveAppOAuthScopes } from "./lib/app-scopes.server";
import { invalidateAppSubscriptionCache } from "./lib/app-subscription.server";
import { invalidateMerchantPlanCache } from "./lib/merchant-plan.server";
import { FencedPrismaSessionStorage } from "./lib/fenced-prisma-session-storage.server";
import { prewarmOfflineSessionBeforeAdminAuth } from "./lib/offline-session-prewarm.server";
import { SHOPIFY_ADMIN_API_VERSION } from "./lib/shopify-api-version";
import { POLARIS_URL } from "./polaris";

/** Canonical app URL; must match Partners `application_url` / redirect URLs for OAuth. */
function resolveAppUrl(): string {
  const explicit =
    process.env.SHOPIFY_APP_URL?.trim() || process.env.HOST?.trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit.replace(/\/$/, ""));
      // Base URL only — application_url path (/app) must not be in SHOPIFY_APP_URL.
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return explicit.replace(/\/$/, "");
    }
  }

  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prod)
    return (prod.startsWith("http") ? prod : `https://${prod}`).replace(
      /\/$/,
      "",
    );

  const vercel = process.env.VERCEL_URL?.trim();
  if (vercel) {
    const host = vercel.replace(/^https?:\/\//, "");
    return `https://${host.replace(/\/$/, "")}`;
  }

  return "";
}

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: SHOPIFY_ADMIN_API_VERSION,
  scopes: resolveAppOAuthScopes(),
  appUrl: resolveAppUrl(),
  authPathPrefix: "/auth",
  // Phase 13J.7E: fenced wrapper; when APPROVEFY_OFFLINE_REFRESH_COORDINATOR is off,
  // delegates to stock PrismaSessionStorage behaviour unchanged.
  sessionStorage: new FencedPrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,
  polarisUrl: POLARIS_URL,
  future: {
    expiringOfflineAccessTokens: true,
  },
  hooks: {
    afterAuth: async ({ session, admin }) => {
      invalidateAppSubscriptionCache(session.shop);
      invalidateMerchantPlanCache(session.shop);
      // Never block OAuth on Vercel — install setup can take 30s+ (theme API / CLI). Runs again from app layout loader.
      void runAppInstallSetup(
        admin,
        session.shop,
        session.accessToken,
        session.scope,
      ).catch((error) => {
        console.error("[afterAuth] install setup failed:", error);
      });
    },
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? {
        domainTransformations: [
          {
            match: new RegExp(process.env.SHOP_CUSTOM_DOMAIN),
            transform: (matches: RegExpMatchArray) => matches[0],
          },
        ],
      }
    : {}),
});

export default shopify;
export const apiVersion = SHOPIFY_ADMIN_API_VERSION;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;

/**
 * Defense-in-depth store allowlist for isolated local development previews.
 * Inactive unless APPROVEFY_DEV_ENV === "local" AND APPROVEFY_DEV_ALLOWED_SHOP is set.
 */
function getAllowedDevShop(): string | null {
  if (process.env.APPROVEFY_DEV_ENV?.trim().toLowerCase() !== "local") {
    return null;
  }
  const allowed = process.env.APPROVEFY_DEV_ALLOWED_SHOP?.trim().toLowerCase();
  return allowed || null;
}

function assertShopAllowedInDevPreview(shop: string | null | undefined): void {
  const allowed = getAllowedDevShop();
  if (!allowed || !shop) return;
  const normalized = shop.trim().toLowerCase();
  if (normalized && normalized !== allowed) {
    throw new Response(
      `Forbidden: isolated development preview only allows "${allowed}".`,
      { status: 403 },
    );
  }
}

function assertRequestAllowedInDevPreview(request: Request): void {
  const allowed = getAllowedDevShop();
  if (!allowed) return;
  try {
    const url = new URL(request.url);
    assertShopAllowedInDevPreview(url.searchParams.get("shop"));
  } catch (err) {
    if (err instanceof Response) throw err;
  }
  assertShopAllowedInDevPreview(request.headers.get("x-shopify-shop-domain"));
}

/** One `authenticate.admin` per HTTP request — layout + leaf loaders share the same session lookup. */
const adminAuthByRequest = new WeakMap<
  Request,
  ReturnType<typeof shopify.authenticate.admin>
>();

async function authenticateAdmin(request: Request) {
  assertRequestAllowedInDevPreview(request);
  let pending = adminAuthByRequest.get(request);
  if (!pending) {
    pending = (async () => {
      // Phase 13J.7E.1: leased offline prewarm before SDK token-exchange strategy.
      await prewarmOfflineSessionBeforeAdminAuth(request);
      return shopify.authenticate.admin(request);
    })();
    adminAuthByRequest.set(request, pending);
  }
  const result = await pending;
  assertShopAllowedInDevPreview(result?.session?.shop);
  return result;
}

export const authenticate = {
  ...shopify.authenticate,
  admin: authenticateAdmin,
  webhook: async (request: Request) => {
    assertRequestAllowedInDevPreview(request);
    const result = await shopify.authenticate.webhook(request);
    assertShopAllowedInDevPreview(result?.shop);
    return result;
  },
  public: {
    ...shopify.authenticate.public,
    appProxy: async (request: Request) => {
      assertRequestAllowedInDevPreview(request);
      const result = await shopify.authenticate.public.appProxy(request);
      assertShopAllowedInDevPreview(result?.session?.shop);
      return result;
    },
  },
};
export const unauthenticated = {
  ...shopify.unauthenticated,
  admin: (shop: string) => {
    assertShopAllowedInDevPreview(shop);
    return shopify.unauthenticated.admin(shop);
  },
};
export const login = (request: Request) => {
  assertRequestAllowedInDevPreview(request);
  return shopify.login(request);
};
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
