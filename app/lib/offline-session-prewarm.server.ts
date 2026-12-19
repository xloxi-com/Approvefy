/**
 * Phase 13J.7E.1 — Pre-warm offline Session before embedded authenticate.admin
 * reaches the SDK token-exchange strategy.
 *
 * Official Shopify docs: do not run token exchange and refresh_token concurrently
 * for the same store — each retires the other's result. The stock SDK performs
 * token exchange BEFORE storeSession, so the supported app-level boundary is to
 * ensure the offline Session is already fresh (via leased loadSession) before
 * `shopify.authenticate.admin` runs.
 */
import { getOfflineAdminForShop } from "./offline-admin.server";
import { isOfflineRefreshCoordinatorEnabled } from "./offline-token-refresh-flag.server";

function getBearerOrIdToken(request: Request): string | null {
  const auth = (request.headers.get("authorization") || "").trim();
  const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (bearer) return bearer;
  try {
    const url = new URL(request.url);
    const idToken = (url.searchParams.get("id_token") || "").trim();
    return idToken || null;
  } catch {
    return null;
  }
}

/**
 * Best-effort shop resolution for prewarm only.
 * Full session-token verification remains inside SDK authenticate.admin.
 */
export async function resolveShopHintForOfflinePrewarm(
  request: Request,
): Promise<string | null> {
  try {
    const url = new URL(request.url);
    const shopParam = (url.searchParams.get("shop") || "").trim().toLowerCase();
    if (shopParam.endsWith(".myshopify.com")) return shopParam;
  } catch {
    /* ignore */
  }

  const headerShop = (request.headers.get("x-shopify-shop-domain") || "")
    .trim()
    .toLowerCase();
  if (headerShop.endsWith(".myshopify.com")) return headerShop;

  const token = getBearerOrIdToken(request);
  if (!token) return null;

  try {
    // Verifies JWT signature via the same @shopify/shopify-api helpers used for refresh.
    const { shopifyApi, ApiVersion } = await import("@shopify/shopify-api");
    await import("@shopify/shopify-api/adapters/node");
    const apiKey = (process.env.SHOPIFY_API_KEY || "").trim();
    const apiSecretKey = (process.env.SHOPIFY_API_SECRET || "").trim();
    if (!apiKey || !apiSecretKey) return null;
    const api = shopifyApi({
      apiKey,
      apiSecretKey,
      apiVersion: ApiVersion.October26,
      isEmbeddedApp: true,
      hostName: "127.0.0.1",
    });
    const payload = await api.session.decodeSessionToken(token);
    const dest = new URL(String(payload.dest || ""));
    const host = dest.hostname.toLowerCase();
    return host.endsWith(".myshopify.com") ? host : null;
  } catch {
    return null;
  }
}

/**
 * When the coordinator flag is on, load/refresh the offline Session under the
 * distributed lease BEFORE SDK token-exchange can run.
 *
 * Failures are swallowed so authenticate.admin can still recover via token
 * exchange when no refreshable offline Session exists (first install / revoked).
 */
export async function prewarmOfflineSessionBeforeAdminAuth(
  request: Request,
): Promise<{ attempted: boolean; shop: string | null; refreshed: boolean }> {
  if (!isOfflineRefreshCoordinatorEnabled()) {
    return { attempted: false, shop: null, refreshed: false };
  }

  const shop = await resolveShopHintForOfflinePrewarm(request);
  if (!shop) {
    return { attempted: false, shop: null, refreshed: false };
  }

  try {
    // Triggers FencedPrismaSessionStorage.loadSession → leased refresh when near expiry.
    await getOfflineAdminForShop(shop);
    return { attempted: true, shop, refreshed: true };
  } catch {
    // No offline session / needs reauth / schema missing — SDK may token-exchange.
    return { attempted: true, shop, refreshed: false };
  }
}
