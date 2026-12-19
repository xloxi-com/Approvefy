/**
 * Official Shopify SDK refresh helper for coordinated offline token refresh.
 * Uses `@shopify/shopify-api` `auth.refreshToken` — not a custom OAuth endpoint.
 */
import { shopifyApi, Session, ApiVersion } from "@shopify/shopify-api";
import "@shopify/shopify-api/adapters/node";

type ShopifyApi = ReturnType<typeof shopifyApi>;

let apiSingleton: ShopifyApi | null = null;

function resolveHostName(): string {
  const raw =
    process.env.SHOPIFY_APP_URL?.trim() ||
    process.env.HOST?.trim() ||
    "http://127.0.0.1:3000";
  try {
    return new URL(raw.replace(/\/$/, "")).host;
  } catch {
    return "127.0.0.1";
  }
}

function getApi(): ShopifyApi {
  if (apiSingleton) return apiSingleton;
  const apiKey = (process.env.SHOPIFY_API_KEY || "").trim();
  const apiSecretKey = (process.env.SHOPIFY_API_SECRET || "").trim();
  if (!apiKey || !apiSecretKey) {
    throw new Error("SHOPIFY_API_KEY and SHOPIFY_API_SECRET are required for offline refresh");
  }
  apiSingleton = shopifyApi({
    apiKey,
    apiSecretKey,
    apiVersion: ApiVersion.October26,
    isEmbeddedApp: true,
    hostName: resolveHostName(),
  });
  return apiSingleton;
}

/** @internal test seam */
export function __resetOfficialRefreshApiForTests(): void {
  apiSingleton = null;
}

/**
 * Rotate offline access token via the official refresh grant.
 * Never log the returned session tokens.
 */
export async function refreshOfflineSessionOfficial(
  shop: string,
  refreshToken: string,
): Promise<Session> {
  const api = getApi();
  const { session } = await api.auth.refreshToken({
    shop: shop.trim(),
    refreshToken,
  });
  return session;
}
