import type { MerchantPlanId } from "./merchant-plan.server";
import type { PricingTierId } from "./pricing-tiers";
import { SUBSCRIPTION_AMOUNT_USD } from "./billing-plans";
import { CACHE_TTL, getCache, invalidateCache, setCache, shopKey } from "./cache.server";
import {
  canUseVerifiedBillingFallback,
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

export function invalidateAppSubscriptionCache(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  invalidateCache(billingCacheKey(key));
  invalidateCache(billingSnapshotCacheKey(key));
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

const subscriptionInflight = new Map<string, Promise<BillingSnapshot>>();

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
): Promise<void> {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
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
  } catch {
    /* Persistence is best-effort; Shopify remains the source of truth. */
  }
}

/** Reads Shopify subscription state for the current installation. */
export async function queryBillingSnapshot(
  admin: { graphql: AdminGraphql },
  shop?: string,
): Promise<BillingSnapshot> {
  const inflightKey = (shop || "").trim().toLowerCase() || "__session__";
  const existing = subscriptionInflight.get(inflightKey);
  if (existing) return existing;

  const promise = (async (): Promise<BillingSnapshot> => {
    try {
      const response = await admin.graphql(
        `#graphql
        query AppBillingSnapshot {
          currentAppInstallation {
            activeSubscriptions { ${SUBSCRIPTION_FIELDS} }
          }
        }`,
      );
      const json = (await response.json()) as {
        errors?: Array<{ message?: string }>;
        data?: {
          currentAppInstallation?: {
            activeSubscriptions?: ShopifySubscriptionRecord[];
          };
        };
      };
      if (json.errors?.length || !json.data?.currentAppInstallation) {
        const shopKeyNorm = shop ? shop.trim().toLowerCase() : "";
        if (
          isFailClosedBillingLookupFailure({
            errors: json.errors,
            installationMissing: !json.errors?.length && !json.data?.currentAppInstallation,
          })
        ) {
          if (shopKeyNorm) await persistVerifiedBillingState(shopKeyNorm, null);
          return emptySnapshot(false, "unknown");
        }
        const fallback = shopKeyNorm ? await readVerifiedFallback(shopKeyNorm) : null;
        if (fallback) {
          return {
            ...emptySnapshot(false, "unknown"),
            plan: fallback,
            trialEligible: null,
            historyComplete: false,
          };
        }
        return emptySnapshot(false, "unknown");
      }
      const history = await fetchSubscriptionHistory(admin);
      return snapshotFromRecords(
        json.data.currentAppInstallation.activeSubscriptions ?? [],
        history.nodes,
        history.complete,
      );
    } catch (error) {
      const shopKeyNorm = shop ? shop.trim().toLowerCase() : "";
      if (isFailClosedBillingLookupFailure({ thrown: error })) {
        if (shopKeyNorm) await persistVerifiedBillingState(shopKeyNorm, null);
        return emptySnapshot(false, "unknown");
      }
      const fallback = shopKeyNorm ? await readVerifiedFallback(shopKeyNorm) : null;
      if (fallback) {
        return {
          ...emptySnapshot(false, "unknown"),
          plan: fallback,
          trialEligible: null,
          historyComplete: false,
        };
      }
      return emptySnapshot(false, "unknown");
    }
  })();

  subscriptionInflight.set(inflightKey, promise);
  try {
    return await promise;
  } finally {
    subscriptionInflight.delete(inflightKey);
  }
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

export async function shopHasActiveAppSubscription(
  admin: { graphql: AdminGraphql },
  shop: string,
): Promise<boolean> {
  if (isBillingGateSkipped()) return true;

  const key = (shop || "").trim().toLowerCase();
  if (!key) return false;

  const cacheKey = billingCacheKey(key);
  const cached = getCache<boolean>(cacheKey);
  if (cached === true) return true;
  if (cached === false) {
    try {
      const preview = await import("./preview-test-billing.server");
      if (typeof preview.resolvePreviewSimulatedPlanForShop === "function") {
        const simulated = await preview.resolvePreviewSimulatedPlanForShop(key);
        if (simulated) return true;
      }
    } catch {
      /* Production builds alias this module to a no-op stub. */
    }
    return false;
  }

  const snapshot = await queryBillingSnapshot(admin, key);
  setCache(billingSnapshotCacheKey(key), snapshot, SUBSCRIPTION_CACHE_TTL_MS);
  if (snapshot.plan) {
    warmBillingCaches(key, snapshot.plan);
    if (snapshot.ok) await persistVerifiedBillingState(key, snapshot.plan);
    return true;
  }

  try {
    const preview = await import("./preview-test-billing.server");
    if (typeof preview.resolvePreviewSimulatedPlanForShop === "function") {
      const simulated = await preview.resolvePreviewSimulatedPlanForShop(key);
      if (simulated) return true;
    }
  } catch {
    /* Production builds alias this module to a no-op stub. */
  }

  if (!snapshot.ok) {
    return false;
  }
  warmBillingCaches(key, null);
  await persistVerifiedBillingState(key, null);
  return false;
}

export async function getCachedOrFreshBillingSnapshot(
  admin: { graphql: AdminGraphql },
  shop: string,
  force = false,
): Promise<BillingSnapshot> {
  const key = (shop || "").trim().toLowerCase();
  if (!force && key) {
    const cached = getCache<BillingSnapshot>(billingSnapshotCacheKey(key));
    if (cached) return cached;
  }
  const snapshot = await queryBillingSnapshot(admin, key);
  if (key) setCache(billingSnapshotCacheKey(key), snapshot, SUBSCRIPTION_CACHE_TTL_MS);
  return snapshot;
}
