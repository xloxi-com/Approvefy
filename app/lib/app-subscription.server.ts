import type { MerchantPlanId } from "./merchant-plan.server";
import type { PricingTierId } from "./pricing-tiers";
import { SUBSCRIPTION_AMOUNT_USD } from "./billing-plans";
import { CACHE_TTL, getCache, invalidateCache, setCache, shopKey } from "./cache.server";
import {
  BILLING_VERIFIED_WRITE_REFRESH_MS,
  canUseVerifiedBillingFallback,
  shouldSkipVerifiedBillingWrite,
  isFailClosedBillingLookupFailure,
  isTrialEligibleFromHistory,
  pickActiveSubscription,
  pickPendingSubscription,
  planFromSubscription,
  resolveTrialDisplay,
  type BillingSnapshot,
  type ShopifySubscriptionRecord,
} from "./billing-lifecycle";
import prisma from "../db.server";
import { getWorkersRequestStore } from "./request-context.server";
import {
  clearRequestInflight,
  dedupeRequestInflight,
} from "./request-inflight.server";
import { getRequestTimingStore } from "./request-timing.server";

/** Map active subscription USD price to our plan id (matches Pricing page amounts). */
export function planFromRecurringUsd(amount: number, currencyCode: string): PricingTierId | null {
  if (currencyCode !== "USD") return null;
  const entries = Object.entries(SUBSCRIPTION_AMOUNT_USD) as [PricingTierId, string][];
  for (const [id, s] of entries) {
    if (Math.abs(amount - Number.parseFloat(s)) < 0.01) return id;
  }
  return null;
}

export type AdminGraphql = (
  query: string,
  options?: { variables?: Record<string, unknown> },
) => Promise<Response>;

const SUBSCRIPTION_CACHE_TTL_MS = CACHE_TTL.billingStatus;
const INACTIVE_BILLING_CACHE_TTL_MS = 15_000;

function billingCacheKey(shop: string): string {
  return shopKey(shop, "billingStatus");
}

function billingSnapshotCacheKey(shop: string): string {
  return shopKey(shop, "billingSnapshot");
}

function billingHistorySnapshotCacheKey(shop: string): string {
  return shopKey(shop, "billingSnapshotHistory");
}

function billingVerifiedWriteCacheKey(shop: string): string {
  return shopKey(shop, "billingVerifiedWrite");
}

/** Local QA: skip install-time billing gate (does not affect Shopify billing itself). */
export function isBillingGateSkipped(): boolean {
  const skip = process.env.SKIP_APP_SUBSCRIPTION_REQUIREMENT?.trim().toLowerCase();
  if (skip === "1" || skip === "true" || skip === "yes") return true;

  const override = process.env.MERCHANT_PLAN_OVERRIDE?.trim().toLowerCase();
  return override === "basic" || override === "standard" || override === "premium";
}

export function isBillingExemptAppPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  return p === "/app/pricing" || p.startsWith("/app/billing");
}

type ActiveLookup =
  | { ok: true; records: ShopifySubscriptionRecord[] }
  | { ok: false; snapshot: BillingSnapshot };

const activeMemoByTimingStore = new WeakMap<object, Map<string, ActiveLookup>>();

function billingActiveMemoMap(): Map<string, ActiveLookup> | undefined {
  const timing = getRequestTimingStore();
  if (timing) {
    let map = activeMemoByTimingStore.get(timing);
    if (!map) {
      map = new Map();
      activeMemoByTimingStore.set(timing, map);
    }
    return map;
  }
  const store = getWorkersRequestStore();
  if (!store) return undefined;
  if (!store.billingActiveMemo) store.billingActiveMemo = new Map();
  return store.billingActiveMemo as Map<string, ActiveLookup>;
}

function clearBillingRequestMemo(shop: string): void {
  const map = billingActiveMemoMap();
  map?.delete(shop);
  map?.delete("__session__");
}

export function invalidateAppSubscriptionCache(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  invalidateCache(billingCacheKey(key));
  invalidateCache(billingSnapshotCacheKey(key));
  invalidateCache(billingHistorySnapshotCacheKey(key));
  invalidateCache(billingVerifiedWriteCacheKey(key));
  clearRequestInflight("billing", key);
  clearRequestInflight("billing", `${key}:active`);
  clearRequestInflight("billing", `${key}:history`);
  clearRequestInflight("billing-active", key);
  clearRequestInflight("billing-history", key);
  clearRequestInflight("billing", "__session__");
  clearRequestInflight("billing", "__session__:active");
  clearRequestInflight("billing", "__session__:history");
  clearRequestInflight("billing-active", "__session__");
  clearRequestInflight("billing-history", "__session__");
  clearBillingRequestMemo(key);
}

/** Populate billing + merchant-plan caches after a fresh Shopify read (avoids invalidate-then-refetch). */
export function warmBillingCaches(shop: string, plan: MerchantPlanId | null): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  setCache(
    billingCacheKey(key),
    plan != null,
    plan != null ? SUBSCRIPTION_CACHE_TTL_MS : INACTIVE_BILLING_CACHE_TTL_MS,
  );
  if (plan) {
    setCache(shopKey(key, "merchantPlan"), plan, CACHE_TTL.merchantPlan);
  } else {
    invalidateCache(shopKey(key, "merchantPlan"));
  }
}

const SUBSCRIPTION_FIELDS = `
  id
  name
  status
  test
  trialDays
  createdAt
  currentPeriodEnd
  lineItems {
    plan {
      pricingDetails {
        __typename
        ... on AppRecurringPricing {
          price {
            amount
            currencyCode
          }
        }
      }
    }
  }
`;

function emptySnapshot(ok: boolean, state: BillingSnapshot["state"]): BillingSnapshot {
  return {
    ok,
    state,
    plan: null,
    subscriptionId: null,
    status: null,
    trialDays: null,
    createdAt: null,
    currentPeriodEnd: null,
    test: null,
    pendingPlan: null,
    trialEligible: ok ? true : null,
    trialActive: false,
    trialEndsAt: null,
    historyComplete: ok,
  };
}

const HISTORY_PAGE_SIZE = 50;
const HISTORY_MAX_PAGES = 20;

type HistoryPage = {
  nodes: ShopifySubscriptionRecord[];
  hasNextPage: boolean;
  endCursor: string | null;
};

async function fetchSubscriptionHistory(
  admin: { graphql: AdminGraphql },
): Promise<{ nodes: ShopifySubscriptionRecord[]; complete: boolean }> {
  const nodes: ShopifySubscriptionRecord[] = [];
  let after: string | null = null;
  for (let page = 0; page < HISTORY_MAX_PAGES; page++) {
    const response = await admin.graphql(
      `#graphql
      query AppBillingHistoryPage($after: String) {
        currentAppInstallation {
          allSubscriptions(first: ${HISTORY_PAGE_SIZE}, after: $after) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes { ${SUBSCRIPTION_FIELDS} }
          }
        }
      }`,
      { variables: { after } },
    );
    const json = (await response.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        currentAppInstallation?: {
          allSubscriptions?: {
            pageInfo?: { hasNextPage?: boolean | null; endCursor?: string | null };
            nodes?: ShopifySubscriptionRecord[];
          };
        };
      };
    };
    if (json.errors?.length || !json.data?.currentAppInstallation?.allSubscriptions) {
      return { nodes, complete: false };
    }
    const connection = json.data.currentAppInstallation.allSubscriptions;
    nodes.push(...(connection.nodes ?? []));
    const pageInfo: HistoryPage = {
      nodes: connection.nodes ?? [],
      hasNextPage: Boolean(connection.pageInfo?.hasNextPage),
      endCursor: connection.pageInfo?.endCursor ?? null,
    };
    if (!pageInfo.hasNextPage) return { nodes, complete: true };
    if (!pageInfo.endCursor) return { nodes, complete: false };
    after = pageInfo.endCursor;
  }
  return { nodes, complete: false };
}

function snapshotFromRecords(
  activeSubs: ShopifySubscriptionRecord[],
  history: ShopifySubscriptionRecord[],
  historyComplete: boolean,
): BillingSnapshot {
  const pending = pickPendingSubscription([...activeSubs, ...history]);
  const active = pickActiveSubscription(activeSubs);
  const trialEligible = historyComplete ? isTrialEligibleFromHistory(history) : null;
  if (!active) {
    return {
      ...emptySnapshot(true, pending ? "pending" : "none"),
      pendingPlan: planFromSubscription(pending),
      trialEligible,
      historyComplete,
    };
  }
  const plan = planFromSubscription(active);
  const trial = resolveTrialDisplay({
    status: active.status ?? null,
    trialDays: typeof active.trialDays === "number" ? active.trialDays : null,
    createdAt: active.createdAt ?? null,
    currentPeriodEnd: active.currentPeriodEnd ?? null,
  });
  return {
    ok: true,
    state: plan ? "active" : "none",
    plan,
    subscriptionId: active.id ?? null,
    status: active.status ?? null,
    trialDays: typeof active.trialDays === "number" ? active.trialDays : null,
    createdAt: active.createdAt ?? null,
    currentPeriodEnd: active.currentPeriodEnd ?? null,
    test: typeof active.test === "boolean" ? active.test : null,
    pendingPlan: planFromSubscription(pending),
    trialEligible,
    trialActive: trial.trialActive,
    trialEndsAt: trial.trialEndsAt,
    historyComplete,
  };
}

async function readVerifiedFallback(shop: string): Promise<PricingTierId | null> {
  try {
    const row = await prisma.appSettings.findUnique({
      where: { shop },
      select: { billingVerifiedPlan: true, billingVerifiedAt: true },
    });
    return canUseVerifiedBillingFallback({
      verifiedPlan: row?.billingVerifiedPlan,
      verifiedAt: row?.billingVerifiedAt,
    });
  } catch {
    return null;
  }
}

export async function persistVerifiedBillingState(
  shop: string,
  plan: PricingTierId | null,
  options?: { force?: boolean },
): Promise<void> {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  // Null writes stay immediate so a verified cancellation or uninstall cannot
  // leave a paid 24h fallback in place. Failed lookups must not call this.
  const recent = getCache<{ plan: PricingTierId | null; at: number }>(
    billingVerifiedWriteCacheKey(key),
  );
  if (
    shouldSkipVerifiedBillingWrite({
      nextPlan: plan,
      recentPlan: recent?.plan,
      recentAtMs: recent?.at,
      force: options?.force,
    })
  ) {
    return;
  }
  try {
    await prisma.appSettings.upsert({
      where: { shop: key },
      create: {
        shop: key,
        billingVerifiedPlan: plan,
        billingVerifiedAt: new Date(),
        ...(plan ? { merchantPlan: plan } : {}),
      },
      update: {
        billingVerifiedPlan: plan,
        billingVerifiedAt: new Date(),
      },
    });
    setCache(
      billingVerifiedWriteCacheKey(key),
      { plan, at: Date.now() },
      BILLING_VERIFIED_WRITE_REFRESH_MS,
    );
  } catch {
    /* Persistence is best-effort; Shopify remains the source of truth. */
  }
}

function shopCacheKey(shop?: string): string {
  return (shop || "").trim().toLowerCase() || "__session__";
}

function readActiveMemo(key: string): ActiveLookup | undefined {
  return billingActiveMemoMap()?.get(key);
}

function writeActiveMemo(key: string, value: ActiveLookup): void {
  billingActiveMemoMap()?.set(key, value);
}

async function failedActiveLookup(
  shop: string | undefined,
  input: {
    thrown?: unknown;
    httpStatus?: number | null;
    errors?: Array<{ message?: string }>;
    installationMissing?: boolean;
  },
): Promise<ActiveLookup> {
  const shopKeyNorm = shop ? shop.trim().toLowerCase() : "";
  // A failed lookup is not a cancelled subscription. Keep the last verified
  // snapshot; only a successful Shopify read may clear it.
  if (isFailClosedBillingLookupFailure(input)) {
    return { ok: false, snapshot: emptySnapshot(false, "unknown") };
  }
  const fallback = shopKeyNorm ? await readVerifiedFallback(shopKeyNorm) : null;
  if (fallback) {
    return {
      ok: false,
      snapshot: {
        ...emptySnapshot(false, "unknown"),
        plan: fallback,
        trialEligible: null,
        historyComplete: false,
      },
    };
  }
  return { ok: false, snapshot: emptySnapshot(false, "unknown") };
}

async function fetchActiveSubscriptionsOnce(
  admin: { graphql: AdminGraphql },
  shop?: string,
): Promise<ActiveLookup> {
  try {
    const response = await admin.graphql(
      `#graphql
        query AppBillingSnapshot {
          currentAppInstallation {
            activeSubscriptions { ${SUBSCRIPTION_FIELDS} }
          }
        }`,
    );
    let json: {
      errors?: Array<{ message?: string }> | string;
      data?: {
        currentAppInstallation?: {
          activeSubscriptions?: ShopifySubscriptionRecord[];
        };
      };
    };
    try {
      json = (await response.json()) as typeof json;
    } catch (error) {
      return failedActiveLookup(shop, { thrown: error, httpStatus: response.status });
    }
    const errors = Array.isArray(json.errors)
      ? json.errors
      : json.errors
        ? [{ message: String(json.errors) }]
        : [];
    if (!response.ok || errors.length || !json.data?.currentAppInstallation) {
      return failedActiveLookup(shop, {
        httpStatus: response.status,
        errors,
        installationMissing: response.ok && !errors.length && !json.data?.currentAppInstallation,
      });
    }
    return {
      ok: true,
      records: json.data.currentAppInstallation.activeSubscriptions ?? [],
    };
  } catch (error) {
    return failedActiveLookup(shop, { thrown: error });
  }
}

async function loadActiveSubscriptions(
  admin: { graphql: AdminGraphql },
  shop?: string,
): Promise<ActiveLookup> {
  const key = shopCacheKey(shop);
  return dedupeRequestInflight("billing-active", key, async () => {
    const memo = readActiveMemo(key);
    if (memo) return memo;
    const result = await fetchActiveSubscriptionsOnce(admin, shop);
    writeActiveMemo(key, result);
    return result;
  });
}

async function loadSubscriptionHistory(
  admin: { graphql: AdminGraphql },
  shop?: string,
): Promise<{ nodes: ShopifySubscriptionRecord[]; complete: boolean }> {
  const key = shopCacheKey(shop);
  return dedupeRequestInflight("billing-history", key, () => fetchSubscriptionHistory(admin));
}

function cacheBillingSnapshot(shop: string, snapshot: BillingSnapshot): void {
  if (!shop) return;
  setCache(billingSnapshotCacheKey(shop), snapshot, SUBSCRIPTION_CACHE_TTL_MS);
  if (snapshot.historyComplete) {
    setCache(billingHistorySnapshotCacheKey(shop), snapshot, SUBSCRIPTION_CACHE_TTL_MS);
  }
}

/** Reads Shopify subscription state for the current installation. */
export async function queryBillingSnapshot(
  admin: { graphql: AdminGraphql },
  shop?: string,
  options?: { includeHistory?: boolean },
): Promise<BillingSnapshot> {
  const includeHistory = options?.includeHistory === true;
  const inflightKey = `${shopCacheKey(shop)}:${includeHistory ? "history" : "active"}`;
  return dedupeRequestInflight("billing", inflightKey, () =>
    queryBillingSnapshotOnce(admin, shop, includeHistory),
  );
}

async function queryBillingSnapshotOnce(
  admin: { graphql: AdminGraphql },
  shop: string | undefined,
  includeHistory: boolean,
): Promise<BillingSnapshot> {
  const active = await loadActiveSubscriptions(admin, shop);
  if (!active.ok) return active.snapshot;
  if (!includeHistory) {
    return snapshotFromRecords(active.records, [], false);
  }
  const history = await loadSubscriptionHistory(admin, shop);
  return snapshotFromRecords(active.records, history.nodes, history.complete);
}

function parseActiveSubscriptionPlan(subs: ShopifySubscriptionRecord[]): PricingTierId | null {
  return planFromSubscription(pickActiveSubscription(subs));
}

/** Reads Shopify active app subscription for the current installation (no DB write). */
export async function queryActiveAppSubscriptionPlan(
  admin: { graphql: AdminGraphql },
  shop?: string,
): Promise<MerchantPlanId | null> {
  const snapshot = await queryBillingSnapshot(admin, shop);
  if (snapshot.plan) return snapshot.plan;
  if (!snapshot.ok) return snapshot.plan;
  return parseActiveSubscriptionPlan([]);
}

export type StorefrontBillingAccess = "active" | "inactive" | "unverified";

export async function resolveStorefrontBillingAccess(
  admin: { graphql: AdminGraphql },
  shop: string,
): Promise<StorefrontBillingAccess> {
  if (isBillingGateSkipped()) return "active";

  const key = (shop || "").trim().toLowerCase();
  if (!key) return "inactive";

  const cacheKey = billingCacheKey(key);
  const cached = getCache<boolean>(cacheKey);
  if (cached === true) return "active";
  if (cached === false) {
    try {
      const preview = await import("./preview-test-billing.server");
      if (typeof preview.resolvePreviewSimulatedPlanForShop === "function") {
        const simulated = await preview.resolvePreviewSimulatedPlanForShop(key);
        if (simulated) return "active";
      }
    } catch {
      /* Production builds alias this module to a no-op stub. */
    }
    return "inactive";
  }

  const snapshot = await queryBillingSnapshot(admin, key);
  cacheBillingSnapshot(key, snapshot);
  if (snapshot.plan) {
    warmBillingCaches(key, snapshot.plan);
    if (snapshot.ok) await persistVerifiedBillingState(key, snapshot.plan);
    return "active";
  }
  // Cache Shopify's verified "no subscription" before the Preview simulated-plan check so that
  // check (re-read on every cached-false hit) doesn't repeat the Admin API query each request.
  if (snapshot.ok) setCache(cacheKey, false, INACTIVE_BILLING_CACHE_TTL_MS);

  try {
    const preview = await import("./preview-test-billing.server");
    if (typeof preview.resolvePreviewSimulatedPlanForShop === "function") {
      const simulated = await preview.resolvePreviewSimulatedPlanForShop(key);
      if (simulated) return "active";
    }
  } catch {
    /* Production builds alias this module to a no-op stub. */
  }

  if (!snapshot.ok) {
    // Lookup failed. Do not treat that as a cancelled subscription and do not
    // overwrite the last verified billing snapshot.
    return "unverified";
  }
  warmBillingCaches(key, null);
  await persistVerifiedBillingState(key, null);
  return "inactive";
}

export async function shopHasActiveAppSubscription(
  admin: { graphql: AdminGraphql },
  shop: string,
): Promise<boolean> {
  return (await resolveStorefrontBillingAccess(admin, shop)) === "active";
}

export async function getCachedOrFreshBillingSnapshot(
  admin: { graphql: AdminGraphql },
  shop: string,
  force = false,
  options?: { includeHistory?: boolean },
): Promise<BillingSnapshot> {
  const includeHistory = options?.includeHistory === true;
  const key = (shop || "").trim().toLowerCase();
  if (!force && key) {
    if (includeHistory) {
      const historyCached = getCache<BillingSnapshot>(billingHistorySnapshotCacheKey(key));
      if (historyCached?.historyComplete) return historyCached;
    } else {
      const historyCached = getCache<BillingSnapshot>(billingHistorySnapshotCacheKey(key));
      if (historyCached) return historyCached;
      const cached = getCache<BillingSnapshot>(billingSnapshotCacheKey(key));
      if (cached) return cached;
    }
  }
  const snapshot = await queryBillingSnapshot(admin, key, { includeHistory });
  if (key) cacheBillingSnapshot(key, snapshot);
  return snapshot;
}
