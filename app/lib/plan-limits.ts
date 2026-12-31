import type { MerchantPlanId } from "./merchant-plan";
import { planIsAtLeast } from "./merchant-plan";

/**
 * Plan capability gates across Basic, Standard, and Premium tiers.
 * Safe for client and server (no DB access).
 */

/** Basic plan: max new registrations per UTC calendar month (all form types). */
export const BASIC_MONTHLY_REGISTRATION_LIMIT = 30;

export type PlanRegistrationQuota = {
  plan: MerchantPlanId;
  /** null = unlimited (Standard / Premium) */
  monthlyLimit: number | null;
  usedThisMonth: number;
  remaining: number | null;
  exceeded: boolean;
};

/** All plans — pick multiple built-in storefront languages and translate form copy. */
export function planAllowsMultipleStorefrontLanguages(_plan: MerchantPlanId): boolean {
  return true;
}

/** Premium only — add manual language codes not in the built-in list. */
export function planAllowsCustomManualLanguages(plan: MerchantPlanId): boolean {
  return plan === "premium";
}

export function planHasUnlimitedRegistrations(plan: MerchantPlanId): boolean {
  return planIsAtLeast(plan, "standard");
}

export function planAllowsMultipleForms(plan: MerchantPlanId): boolean {
  return planIsAtLeast(plan, "standard");
}

export function planAllowsMultiStepForm(plan: MerchantPlanId): boolean {
  return planIsAtLeast(plan, "standard");
}

/** Included on Basic, Standard, and Premium. */
export function planAllowsFormAppearance(_plan: MerchantPlanId): boolean {
  return true;
}

export function planAllowsRegistrationFormTemplates(plan: MerchantPlanId): boolean {
  return planIsAtLeast(plan, "standard");
}

export function planAllowsManualApproval(_plan: MerchantPlanId): boolean {
  return true;
}

export function planAllowsApprovedCustomerTagEditing(_plan: MerchantPlanId): boolean {
  return true;
}

export function planAllowsSmtpAndEmailCustomization(plan: MerchantPlanId): boolean {
  return planIsAtLeast(plan, "standard");
}

export function planAllowsFileUpload(plan: MerchantPlanId): boolean {
  return plan === "premium";
}

export function planAllowsResendApprovalEmail(plan: MerchantPlanId): boolean {
  return planIsAtLeast(plan, "standard");
}

export function planAllowsWebhooksAndPrivacyCompliance(plan: MerchantPlanId): boolean {
  return plan === "premium";
}

/** Included on Basic, Standard, and Premium. */
export function planAllowsCsvExport(_plan: MerchantPlanId): boolean {
  return true;
}

/** Included on Basic, Standard, and Premium. */
export function planAllowsGuestCheckoutGuard(_plan: MerchantPlanId): boolean {
  return true;
}

/**
 * Native Checkout Protection follows the same entitlements as the guest
 * checkout guard and the B2B company form: Basic, Standard, and Premium.
 * Turning protection off is always allowed.
 */
export function planAllowsCheckoutProtection(
  plan: MerchantPlanId,
  mode: "off" | "legacy_tag" | "strict_b2b",
): boolean {
  if (mode === "off") return true;
  return planIsAtLeast(plan, "basic") && planAllowsGuestCheckoutGuard(plan);
}

export function getUtcMonthRange(now = new Date()): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return { start, end };
}

export function basicPlanRegistrationLimitMessage(): string {
  return `Basic plan includes ${BASIC_MONTHLY_REGISTRATION_LIMIT} customers and registration requests per month. Upgrade on Pricing for unlimited registrations.`;
}
