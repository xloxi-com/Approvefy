export * from "./merchant-plan";

import type { MerchantPlanId } from "./merchant-plan";
import { resolveMerchantPlan } from "./merchant-plan";
import { CACHE_TTL, getCache, invalidateCache, setCache, shopKey } from "./cache.server";
import { getCachedAppSettings } from "./cached-settings.server";

/** Override entire DB plan for local QA — optional env MERCHANT_PLAN_OVERRIDE=basic|standard|premium */
export async function getMerchantPlanForShop(shop: string): Promise<MerchantPlanId> {
  const override = process.env.MERCHANT_PLAN_OVERRIDE?.trim().toLowerCase();
  if (override === "basic" || override === "standard" || override === "premium") return override;

  const key = (shop || "").trim().toLowerCase();
  if (!key) return "standard";

  const cacheKey = shopKey(key, "merchantPlan");
  const cached = getCache<MerchantPlanId>(cacheKey);
  if (cached) return cached;

  try {
    const row = await getCachedAppSettings(key);
    const plan = resolveMerchantPlan(row?.merchantPlan ?? undefined);
    setCache(cacheKey, plan, CACHE_TTL.merchantPlan);
    return plan;
  } catch {
    return "standard";
  }
}

export function invalidateMerchantPlanCache(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (key) invalidateCache(shopKey(key, "merchantPlan"));
}

export function allowMerchantPlanDevSelector(): boolean {
  const v = process.env.ALLOW_MERCHANT_PLAN_DEV_SELECTOR?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}
