export * from "./plan-limits";

import prisma from "../db.server";
import type { MerchantPlanId } from "./merchant-plan";
import {
  BASIC_MONTHLY_REGISTRATION_LIMIT,
  basicPlanRegistrationLimitMessage,
  getUtcMonthRange,
  planAllowsApprovedCustomerTagEditing,
  planAllowsCsvExport,
  planAllowsFileUpload,
  planAllowsFormAppearance,
  planAllowsGuestCheckoutGuard,
  planAllowsManualApproval,
  planAllowsMultiStepForm,
  planAllowsMultipleForms,
  planAllowsCustomManualLanguages,
  planAllowsMultipleStorefrontLanguages,
  planAllowsRegistrationFormTemplates,
  planAllowsResendApprovalEmail,
  planAllowsSmtpAndEmailCustomization,
  planAllowsWebhooksAndPrivacyCompliance,
  planHasUnlimitedRegistrations,
  type PlanRegistrationQuota,
} from "./plan-limits";

type RegistrationCounterDb = {
  registration: Pick<typeof prisma.registration, "count">;
};

/** Count registration rows created this UTC month for quota enforcement. */
export async function countShopRegistrationsThisMonth(
  shop: string,
  opts?: { now?: Date; db?: RegistrationCounterDb },
): Promise<number> {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return 0;
  const db = opts?.db ?? prisma;
  const { start, end } = getUtcMonthRange(opts?.now);
  return db.registration.count({
    where: {
      shop: key,
      createdAt: { gte: start, lt: end },
    },
  });
}

export async function getPlanRegistrationQuota(
  shop: string,
  plan: MerchantPlanId,
  opts?: { now?: Date; db?: RegistrationCounterDb },
): Promise<PlanRegistrationQuota> {
  const usedThisMonth = await countShopRegistrationsThisMonth(shop, opts);
  if (planHasUnlimitedRegistrations(plan)) {
    return {
      plan,
      monthlyLimit: null,
      usedThisMonth,
      remaining: null,
      exceeded: false,
    };
  }
  const monthlyLimit = BASIC_MONTHLY_REGISTRATION_LIMIT;
  return {
    plan,
    monthlyLimit,
    usedThisMonth,
    remaining: Math.max(0, monthlyLimit - usedThisMonth),
    exceeded: usedThisMonth >= monthlyLimit,
  };
}

export async function basicPlanRegistrationQuotaExceeded(
  shop: string,
  opts?: { now?: Date; db?: RegistrationCounterDb },
): Promise<boolean> {
  const count = await countShopRegistrationsThisMonth(shop, opts);
  return count >= BASIC_MONTHLY_REGISTRATION_LIMIT;
}

/** JSON-safe plan limits for storefront config and admin UI. */
export async function buildPlanLimitsPayload(shop: string, plan: MerchantPlanId) {
  const registrationQuota = await getPlanRegistrationQuota(shop, plan);
  return {
    plan,
    registrationQuota,
    multipleLanguages: planAllowsMultipleStorefrontLanguages(plan),
    customManualLanguages: planAllowsCustomManualLanguages(plan),
    multipleForms: planAllowsMultipleForms(plan),
    multiStepForm: planAllowsMultiStepForm(plan),
    formAppearance: planAllowsFormAppearance(plan),
    formTemplates: planAllowsRegistrationFormTemplates(plan),
    manualApproval: planAllowsManualApproval(plan),
    approvedCustomerTag: planAllowsApprovedCustomerTagEditing(plan),
    smtpAndEmail: planAllowsSmtpAndEmailCustomization(plan),
    fileUpload: planAllowsFileUpload(plan),
    resendApprovalEmail: planAllowsResendApprovalEmail(plan),
    csvExport: planAllowsCsvExport(plan),
    guestCheckoutGuard: planAllowsGuestCheckoutGuard(plan),
    webhooksAndPrivacy: planAllowsWebhooksAndPrivacyCompliance(plan),
    registrationClosed: registrationQuota.exceeded,
    registrationClosedMessage: registrationQuota.exceeded
      ? basicPlanRegistrationLimitMessage()
      : null,
  };
}
