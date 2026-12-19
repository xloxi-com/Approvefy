/**
 * Feature flag for distributed offline token refresh coordination (Phase 13J.7E).
 * Default: disabled. Never auto-enable in production.
 */
export function isOfflineRefreshCoordinatorEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = (env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/** SDK-aligned near-expiry window (5 minutes). */
export const OFFLINE_TOKEN_REFRESH_WITHIN_MS = 5 * 60 * 1000;

/** Short lease TTL — must cover Shopify refresh RTT + CAS persist only. */
export const OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS = 15_000;

/**
 * Bounded waiter budget for peer refresh completion.
 * Must stay below lease TTL but long enough that waiters do not time out into
 * parallel token-exchange while a leased refresh is still in flight
 * (Shopify: do not acquire + refresh concurrently for the same store).
 */
export const OFFLINE_TOKEN_REFRESH_WAIT_BUDGET_MS =
  OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS - 1_000;
export const OFFLINE_TOKEN_REFRESH_WAIT_POLL_MS = 200;
