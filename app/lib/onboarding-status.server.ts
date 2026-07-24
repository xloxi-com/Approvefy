import prisma from "../db.server";
import { invalidateCache, shopKey } from "./cache.server";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { toDbJson } from "./prisma-json.server";

/** Set only when the merchant saves a form in Form Builder (not when a default form is seeded). */
export const ONBOARDING_FORM_REVIEWED_KEY = "onboardingFormSaved";
export const ONBOARDING_SETTINGS_SAVED_KEY = "onboardingSettingsSaved";

export function isOnboardingFormReviewed(settings: Record<string, unknown> | null | undefined): boolean {
  return settings?.[ONBOARDING_FORM_REVIEWED_KEY] === true;
}

export function isOnboardingSettingsSaved(settings: Record<string, unknown> | null | undefined): boolean {
  return settings?.[ONBOARDING_SETTINGS_SAVED_KEY] === true;
}

/**
 * Settings form payload omits onboarding flags — copy them from the previous DB JSON
 * so saving Settings does not reset Step 3 (form review) back to "To do".
 */
export function withPreservedOnboardingFlags<T extends Record<string, unknown>>(
  next: T,
  previous: Record<string, unknown> | null | undefined,
): T {
  const out: Record<string, unknown> = { ...next };
  if (previous?.[ONBOARDING_FORM_REVIEWED_KEY] === true) {
    out[ONBOARDING_FORM_REVIEWED_KEY] = true;
  }
  if (previous?.[ONBOARDING_SETTINGS_SAVED_KEY] === true) {
    out[ONBOARDING_SETTINGS_SAVED_KEY] = true;
  }
  return out as T;
}

/** Merge onboarding flags into settings payload when merchant saves Settings. */
export function withOnboardingSettingsSaved<T extends Record<string, unknown>>(settings: T): T {
  return { ...settings, [ONBOARDING_SETTINGS_SAVED_KEY]: true };
}

function bustAppSettingsCache(shop: string): void {
  invalidateCache(shopKey(shop, "appSettings"));
  invalidateCache(shopKey(shop, "registrationAfterSubmit"));
}

/** Mark Step 3 complete after the merchant saves a form in Form Builder. */
export async function markOnboardingFormReviewed(shop: string): Promise<void> {
  if (!shop) return;

  const row = await prisma.appSettings.findUnique({
    where: { shop },
    select: { customerApprovalSettings: true },
  });
  const parsed = parseCustomerApprovalSettings(row?.customerApprovalSettings);
  if (parsed[ONBOARDING_FORM_REVIEWED_KEY] === true) {
    // Still bust cache — Home may be reading a stale row without the flag.
    bustAppSettingsCache(shop);
    return;
  }

  const next = { ...parsed, [ONBOARDING_FORM_REVIEWED_KEY]: true };
  if (row) {
    await prisma.appSettings.update({
      where: { shop },
      data: { customerApprovalSettings: toDbJson(next) },
    });
  } else {
    await prisma.appSettings.create({
      data: {
        shop,
        customerApprovalSettings: toDbJson(next),
      },
    });
  }
  bustAppSettingsCache(shop);
}

/**
 * Recovery for shops where Settings save wiped `onboardingFormSaved`:
 * any form whose `updatedAt` is clearly after `createdAt` was merchant-edited.
 */
export async function shopHasMerchantEditedForm(shop: string): Promise<boolean> {
  if (!shop) return false;
  try {
    const forms = await prisma.formConfig.findMany({
      where: { shop },
      select: { createdAt: true, updatedAt: true },
      take: 20,
    });
    const MIN_EDIT_MS = 3_000;
    return forms.some(
      (f) => f.updatedAt.getTime() - f.createdAt.getTime() >= MIN_EDIT_MS,
    );
  } catch {
    return false;
  }
}
