import prisma from "../db.server";
import {
  getCachedOrFreshBillingSnapshot,
  invalidateAppSubscriptionCache,
  persistVerifiedBillingState,
  warmBillingCaches,
  type AdminGraphql,
} from "./app-subscription.server";
import {
  invalidatePlanDerivedCaches,
  setMerchantPlanCache,
} from "./merchant-plan.server";
import type { MerchantPlanId } from "./merchant-plan";
import { normalizeMerchantPlan } from "./merchant-plan";
import { enforceFormPlanLimitsForShop } from "./enforce-plan-limits.server";
import { enforceSettingsPlanLimitsForShop } from "./enforce-settings-plan-limits.server";
import { getCache, invalidateCache, shopKey } from "./cache.server";
import { dedupeRequestInflight } from "./request-inflight.server";

export type { AdminGraphql };
export { planFromRecurringUsd } from "./app-subscription.server";

export type SyncMerchantPlanOptions = {
  /** Bypass warm billing/plan caches and hit Shopify (Pricing, cold open, billing callback). */
  force?: boolean;
};

/**
 * Reads Shopify active app subscription and persists `merchantPlan` on AppSettings.
 * Matches subscription display `name` (set in billing flow) first, then recurring USD amount.
 * Warm billing + plan caches skip Shopify on normal admin navigations.
 */
export async function syncMerchantPlanFromActiveSubscription(
  admin: { graphql: AdminGraphql },
  shop: string,
  options?: SyncMerchantPlanOptions,
): Promise<MerchantPlanId | null> {
  if (!shop?.trim()) return null;

  const shopKeyNorm = shop.trim().toLowerCase();
  return dedupeRequestInflight(
    "plan-sync",
    `${shopKeyNorm}:${options?.force ? "force" : "warm"}`,
    () => syncMerchantPlanFromActiveSubscriptionOnce(admin, shop, shopKeyNorm, options),
  );
}

async function syncMerchantPlanFromActiveSubscriptionOnce(
  admin: { graphql: AdminGraphql },
  shop: string,
  shopKeyNorm: string,
  options?: SyncMerchantPlanOptions,
): Promise<MerchantPlanId | null> {
  if (!options?.force) {
    const cachedPlan = getCache<MerchantPlanId>(shopKey(shopKeyNorm, "merchantPlan"));
    const cachedBilling = getCache<boolean>(shopKey(shopKeyNorm, "billingStatus"));
    if (cachedBilling === true && cachedPlan) {
      return cachedPlan;
    }
    if (cachedBilling === false) {
      return null;
    }
  }

  const snapshot = await getCachedOrFreshBillingSnapshot(
    admin,
    shopKeyNorm,
    Boolean(options?.force),
  );
  const detected = snapshot.plan;
  warmBillingCaches(shop, detected);
  if (snapshot.ok) {
    await persistVerifiedBillingState(shopKeyNorm, detected);
  }
  if (!detected) return null;

  let previousPlan: MerchantPlanId | null = null;
  try {
    const existing = await prisma.appSettings.findUnique({
      where: { shop: shopKeyNorm },
      select: { merchantPlan: true },
    });
    previousPlan = existing?.merchantPlan
      ? normalizeMerchantPlan(existing.merchantPlan)
      : null;
  } catch {
    previousPlan = null;
  }

  setMerchantPlanCache(shop, detected);

  if (previousPlan === detected) {
    return detected;
  }

  try {
    await prisma.appSettings.upsert({
      where: { shop: shopKeyNorm },
      create: { shop: shopKeyNorm, merchantPlan: detected },
      update: { merchantPlan: detected },
    });
    invalidateCache(shopKey(shopKeyNorm, "appSettings"));

    const planChanged = previousPlan !== detected;
    if (planChanged) {
      invalidatePlanDerivedCaches(shop);
      await enforceSettingsPlanLimitsForShop(shopKeyNorm, detected);
    }

    await enforceFormPlanLimitsForShop(shopKeyNorm, detected);
  } catch {
    /* Still return detected — dedicated plan cache was set above. */
  }

  return detected;
}

/** After Shopify charge approval, subscription can take a moment to become ACTIVE. */
export async function syncMerchantPlanAfterBillingApproval(
  admin: { graphql: AdminGraphql },
  shop: string,
): Promise<MerchantPlanId | null> {
  if (!shop?.trim()) return null;

  invalidateAppSubscriptionCache(shop);
  invalidatePlanDerivedCaches(shop);

  const retryDelaysMs = [0, 750, 1500];
  for (let i = 0; i < retryDelaysMs.length; i++) {
    const delay = retryDelaysMs[i] ?? 0;
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      invalidateAppSubscriptionCache(shop);
    }
    const plan = await syncMerchantPlanFromActiveSubscription(admin, shop, { force: true });
    if (plan != null) return plan;
  }

  return null;
}
