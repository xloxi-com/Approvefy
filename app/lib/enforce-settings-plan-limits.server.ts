import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import type { MerchantPlanId } from "./merchant-plan";
import { planIsAtLeast } from "./merchant-plan";
import { mergeIncomingApprovalSettingsForBasicSave } from "./merchant-plan";
import { applyPlanLanguageLimitsForShop } from "./plan-language-limits.server";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { toDbJson } from "./prisma-json.server";
import type { LanguageOption } from "./languages";

/** Persist tier-appropriate language + approval settings after a billing plan change. */
export async function enforceSettingsPlanLimitsForShop(
  shop: string,
  plan: MerchantPlanId,
): Promise<void> {
  const key = (shop || "").trim();
  if (!key) return;

  const row = await prisma.appSettings.findUnique({ where: { shop: key } });
  if (!row) return;

  const languageOptions = Array.isArray(row.languageOptions)
    ? (row.languageOptions as unknown as LanguageOption[])
    : [];
  const formTranslations =
    row.formTranslations && typeof row.formTranslations === "object" && !Array.isArray(row.formTranslations)
      ? (row.formTranslations as Record<string, Record<string, string>>)
      : {};

  const limitedLanguages = applyPlanLanguageLimitsForShop(plan, {
    defaultLanguage: row.defaultLanguage || "en",
    languageOptions,
    formTranslations,
  });

  let customerApprovalSettings = parseCustomerApprovalSettings(row.customerApprovalSettings);
  if (!planIsAtLeast(plan, "standard")) {
    const previous =
      row.customerApprovalSettings &&
      typeof row.customerApprovalSettings === "object" &&
      !Array.isArray(row.customerApprovalSettings)
        ? (row.customerApprovalSettings as Record<string, unknown>)
        : customerApprovalSettings;
    customerApprovalSettings = mergeIncomingApprovalSettingsForBasicSave(
      customerApprovalSettings,
      previous,
    ) as Record<string, unknown>;
  }

  await prisma.appSettings.update({
    where: { shop: key },
    data: {
      defaultLanguage: limitedLanguages.defaultLanguage,
      languageOptions: limitedLanguages.languageOptions as unknown as Prisma.InputJsonValue,
      formTranslations: limitedLanguages.formTranslations as unknown as Prisma.InputJsonValue,
      customerApprovalSettings: toDbJson(customerApprovalSettings),
    },
  });
}
