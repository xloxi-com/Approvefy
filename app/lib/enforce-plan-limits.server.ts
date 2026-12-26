import prisma from "../db.server";
import { invalidateCache, shopKey } from "./cache.server";
import type { MerchantPlanId } from "./merchant-plan";
import { planAllowsMultipleForms } from "./plan-limits";

export type FormPlanRow = {
  id: string;
  isDefault: boolean | null;
  createdAt: Date;
  enabled: boolean | null;
};

/** Which single form Basic may use — default first, else oldest. */
export function pickBasicPlanAllowedFormId(forms: FormPlanRow[]): string | null {
  if (forms.length === 0) return null;
  const sorted = [...forms].sort((a, b) => {
    const aDef = a.isDefault === true ? 1 : 0;
    const bDef = b.isDefault === true ? 1 : 0;
    if (aDef !== bDef) return bDef - aDef;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
  return sorted[0]?.id ?? null;
}

export function isFormIdAllowedForPlan(
  plan: MerchantPlanId,
  formId: string | null | undefined,
  allowedFormId: string | null,
): boolean {
  if (planAllowsMultipleForms(plan)) return true;
  if (!allowedFormId) return true;
  const id = (formId ?? "").trim();
  if (!id) return true;
  return id === allowedFormId;
}

export function invalidateFormConfigCaches(shop: string, formIds: string[]): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  invalidateCache(shopKey(key, "formConfig"));
  invalidateCache(shopKey(key, "formTypes"));
  for (const id of formIds) {
    invalidateCache(shopKey(key, `formConfig:${id}`));
  }
}

/**
 * Basic plan: keep one active form (default, else oldest); disable the rest.
 * Idempotent — only writes when extras are still enabled or the keeper is wrong.
 */
export async function enforceFormPlanLimitsForShop(
  shop: string,
  plan: MerchantPlanId,
): Promise<string | null> {
  const key = (shop || "").trim().toLowerCase();
  if (!key || planAllowsMultipleForms(plan)) return null;

  const forms = await prisma.formConfig.findMany({
    where: { shop: key },
    select: { id: true, isDefault: true, createdAt: true, enabled: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });

  if (forms.length === 0) return null;

  const allowedId = pickBasicPlanAllowedFormId(forms);
  if (!allowedId) return null;

  const allowedRow = forms.find((f) => f.id === allowedId);
  const needsDisable = forms.some((f) => f.id !== allowedId && f.enabled !== false);
  const needsEnableAllowed = allowedRow?.enabled === false;
  const needsDefault = allowedRow?.isDefault !== true;

  if (!needsDisable && !needsEnableAllowed && !needsDefault) {
    return allowedId;
  }

  await prisma.$transaction([
    prisma.formConfig.updateMany({
      where: { shop: key, id: { not: allowedId } },
      data: { enabled: false, isDefault: false },
    }),
    prisma.formConfig.update({
      where: { id: allowedId },
      data: { enabled: true, isDefault: true },
    }),
  ]);

  invalidateFormConfigCaches(
    key,
    forms.map((f) => f.id),
  );

  return allowedId;
}
