/**
 * Durable offline Admin API access via the official Shopify app SDK.
 *
 * Prefer this over reading `Session.accessToken` directly. With
 * `future.expiringOfflineAccessTokens`, offline access tokens expire (~1h) and
 * the SDK refreshes them through `unauthenticated.admin` / `authenticate.admin`
 * using the stored refresh token before returning a client.
 *
 * Concurrent callers for the same shop share one in-flight resolution so a
 * single process does not stampede refresh-token rotation.
 */
import { unauthenticated } from "../shopify.server";

type OfflineAdminContext = Awaited<ReturnType<typeof unauthenticated.admin>>;

const WITHIN_MS_OF_EXPIRY = 5 * 60 * 1000;
const inflightByShop = new Map<string, Promise<OfflineAdminContext>>();

function normalizeShop(shop: string | null | undefined): string {
  return (shop || "").trim().toLowerCase();
}

/**
 * Returns an Admin GraphQL client + session for background / app-proxy work.
 * Triggers SDK offline token refresh when the access token is expired or within
 * five minutes of expiry (Shopify template behaviour).
 */
export async function getOfflineAdminForShop(
  shop: string,
): Promise<OfflineAdminContext> {
  const key = normalizeShop(shop);
  if (!key || !key.endsWith(".myshopify.com")) {
    throw new Error("A valid *.myshopify.com shop is required for offline admin.");
  }

  let pending = inflightByShop.get(key);
  if (!pending) {
    pending = unauthenticated.admin(shop.trim()).finally(() => {
      if (inflightByShop.get(key) === pending) {
        inflightByShop.delete(key);
      }
    });
    inflightByShop.set(key, pending);
  }
  return pending;
}

/**
 * Resolves a usable offline access token after SDK refresh when needed.
 * Never log the returned value.
 */
export async function getValidOfflineAccessTokenForShop(
  shop: string,
): Promise<string | null> {
  try {
    const { session } = await getOfflineAdminForShop(shop);
    const token = session?.accessToken?.trim() || "";
    return token || null;
  } catch (err) {
    // Session missing, refresh rejected, or shop allowlist denial.
    if (err instanceof Response) {
      console.warn(
        "getValidOfflineAccessTokenForShop failed:",
        err.status,
        err.statusText,
      );
      return null;
    }
    console.warn(
      "getValidOfflineAccessTokenForShop failed:",
      err instanceof Error ? err.message : "unknown",
    );
    return null;
  }
}

/** Test/helper: classify session expiry without exposing credentials. */
export function classifyOfflineSessionExpiry(input: {
  expires?: Date | string | number | null;
  refreshTokenPresent?: boolean;
  refreshTokenExpires?: Date | string | number | null;
  nowMs?: number;
}): {
  accessExpired: boolean;
  accessWithinRefreshWindow: boolean;
  refreshExpired: boolean;
  canAutoRefresh: boolean;
} {
  const now = input.nowMs ?? Date.now();
  const expiresMs = input.expires == null ? null : new Date(input.expires).getTime();
  const refreshExpiresMs =
    input.refreshTokenExpires == null
      ? null
      : new Date(input.refreshTokenExpires).getTime();

  const accessExpired = expiresMs != null && Number.isFinite(expiresMs) && expiresMs <= now;
  const accessWithinRefreshWindow =
    expiresMs != null &&
    Number.isFinite(expiresMs) &&
    expiresMs - now <= WITHIN_MS_OF_EXPIRY;
  const refreshExpired =
    refreshExpiresMs != null &&
    Number.isFinite(refreshExpiresMs) &&
    refreshExpiresMs <= now;
  const canAutoRefresh = Boolean(input.refreshTokenPresent) && !refreshExpired;

  return {
    accessExpired,
    accessWithinRefreshWindow,
    refreshExpired,
    canAutoRefresh,
  };
}

/**
 * Bounded Admin GraphQL retry after HTTP 401 when using an offline client.
 * Does not retry ambiguous network failures or non-401 statuses.
 * Refreshes by obtaining a fresh offline admin context once.
 */
export async function adminGraphqlWithBoundedOfflineRetry(
  shop: string,
  execute: (admin: OfflineAdminContext["admin"]) => Promise<Response>,
): Promise<Response> {
  const first = await getOfflineAdminForShop(shop);
  const res1 = await execute(first.admin);
  if (res1.status !== 401) return res1;

  // Drop coalesced cache and resolve once more (SDK refresh if still possible).
  inflightByShop.delete(normalizeShop(shop));
  const second = await getOfflineAdminForShop(shop);
  return execute(second.admin);
}

/** @internal test seam — clears in-flight coalescing map. */
export function __resetOfflineAdminInflightForTests(): void {
  inflightByShop.clear();
}
