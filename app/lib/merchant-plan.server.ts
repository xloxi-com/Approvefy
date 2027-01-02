export * from "./merchant-plan";

import type { MerchantPlanId } from "./merchant-plan";
import { resolveMerchantPlan } from "./merchant-plan";
import { CACHE_TTL, getCache, invalidateCache, setCache, shopKey } from "./cache.server";
import {
  syncMerchantPlanFromActiveSubscription,
  type AdminGraphql,
} from "./sync-merchant-plan-from-billing.server";
import prisma from "../db.server";
import * as previewTestBilling from "./preview-test-billing.server";
import { dedupeRequestInflight } from "./request-inflight.server";

async function simulatedPlanForShop(shop: string): Promise<MerchantPlanId | null> {
  if (typeof previewTestBilling.resolvePreviewSimulatedPlanForShop !== "function") {
    return null;
  }
  return previewTestBilling.resolvePreviewSimulatedPlanForShop(shop);
}

export function setMerchantPlanCache(shop: string, plan: MerchantPlanId): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  setCache(shopKey(key, "merchantPlan"), plan, CACHE_TTL.merchantPlan);
}

export function invalidateMerchantPlanCache(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (key) invalidateCache(shopKey(key, "merchantPlan"));
}

/** Clear caches derived from AppSettings that embed plan-gated values. */
export function invalidatePlanDerivedCaches(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  invalidateCache(shopKey(key, "merchantPlan"));
  invalidateCache(shopKey(key, "appSettings"));
  invalidateCache(shopKey(key, "approvalMode"));
  invalidateCache(shopKey(key, "registrationAfterSubmit"));
  invalidateCache(shopKey(key, "approvedTags"));
}

/**
 * Read persisted tier for storefront / background jobs.
 * Uses dedicated plan cache, then reads merchantPlan column directly (not the full AppSettings row cache).
 */
export async function getMerchantPlanForShop(shop: string): Promise<MerchantPlanId> {
  const override = process.env.MERCHANT_PLAN_OVERRIDE?.trim().toLowerCase();
  if (override === "basic" || override === "standard" || override === "premium") return override;

  const key = (shop || "").trim().toLowerCase();
  if (!key) return "basic";

  const simulated = await simulatedPlanForShop(key);
  if (simulated) return simulated;

  const previewRuntime =
    typeof previewTestBilling.isPreviewTestBillingRuntimeForShop === "function" &&
    previewTestBilling.isPreviewTestBillingRuntimeForShop(key);

  const cacheKey = shopKey(key, "merchantPlan");
  const cached = previewRuntime ? undefined : getCache<MerchantPlanId>(cacheKey);
  if (cached) return cached;

  return dedupeRequestInflight("merchant-plan", key, async () => {
    try {
      const row = await prisma.appSettings.findUnique({
        where: { shop: key },
        select: { merchantPlan: true },
      });
      const plan = resolveMerchantPlan(row?.merchantPlan ?? undefined);
      setMerchantPlanCache(key, plan);
      return plan;
    } catch {
      return "basic";
    }
  });
}

/** Admin routes: prefer warm plan cache; Shopify sync only on cache miss. */
export async function resolveMerchantPlanForAdmin(
  admin: { graphql: AdminGraphql },
  shop: string,
): Promise<MerchantPlanId> {
  const override = process.env.MERCHANT_PLAN_OVERRIDE?.trim().toLowerCase();
  if (override === "basic" || override === "standard" || override === "premium") return override;

  const key = (shop || "").trim().toLowerCase();
  const resolve = async (): Promise<MerchantPlanId> => {
    const synced = await syncMerchantPlanFromActiveSubscription(admin, shop);
    if (synced) return synced;

    const simulated = key ? await simulatedPlanForShop(key) : null;
    if (simulated) return simulated;

    if (key) {
      const previewRuntime =
        typeof previewTestBilling.isPreviewTestBillingRuntimeForShop === "function" &&
        previewTestBilling.isPreviewTestBillingRuntimeForShop(key);
      const cached = previewRuntime ? undefined : getCache<MerchantPlanId>(shopKey(key, "merchantPlan"));
      if (cached) return cached;
    }

    return getMerchantPlanForShop(shop);
  };

  return key ? dedupeRequestInflight("merchant-plan-admin", key, resolve) : resolve();
}
