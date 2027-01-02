/** Client-safe Settings section maps. Fingerprints live in settings-optimistic-lock.ts. */

export const SETTINGS_BACKGROUND_CAS_KEYS = [
  "onboardingFormSaved",
  "onboardingSettingsSaved",
  "appearanceTemplateId",
  "registrationDestinationAvailable",
] as const;

export const SETTINGS_SECTION_IDS = [
  "store",
  "checkout",
  "language",
  "approval",
  "email",
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export const SETTINGS_SECTION_CAS_KEYS: Record<SettingsSectionId, readonly string[]> = {
  store: [
    "afterSubmit",
    "afterRegistrationBehavior",
    "redirectUrl",
    "successMessage",
    "pendingRegistrationScreenTitle",
    "pendingRegistrationScreenMessage",
    "showAuthTabsOnRegistration",
    "customerAccountExperience",
    "redirectSignInLinksToFormPage",
    "postLoginRedirectPath",
    "guestCheckoutRedirectUrl",
    "priceRestrictionEnabled",
    "priceVisibilityMode",
    "hidePurchaseButtons",
    "priceLoginButtonText",
    "priceRegisterButtonText",
    "pricePendingApprovalMessage",
    "priceRejectedAccountMessage",
    "priceB2bAccessMessage",
    "priceUnavailableMessage",
    "priceCustomPriceSelectors",
    "priceCustomCardSelectors",
    "priceCustomPurchaseSelectors",
  ],
  checkout: [
    "redirectGuestsFromCheckout",
    "guestCheckoutRedirectUrl",
    "blockLoggedInWithoutApprovedTag",
    "loggedInCheckoutBlockedMessage",
    "checkoutExperienceMode",
    "showCheckoutApprovalPopup",
    "checkoutApprovalPopupTitle",
    "checkoutApprovalPopupMessage",
    "checkoutApprovalPopupPendingMessage",
    "checkoutApprovalPopupRegisterLabel",
    "checkoutApprovalPopupSignInLabel",
  ],
  language: [],
  approval: ["approvalMode", "automaticApprovalRules", "approvedTag"],
  email: [
    "emailOnReject",
    "rejectionEmailPresetId",
    "rejectEmailSubject",
    "rejectEmailBody",
    "rejectEmailBodyMode",
    "rejectEmailLogoUrl",
    "rejectEmailLogoSize",
    "rejectEmailHeaderTitle",
    "rejectEmailHeaderTitleSize",
    "rejectEmailHeaderTitleColor",
    "rejectEmailHeaderBgColor",
    "rejectEmailLogoAlign",
    "rejectEmailButtonText",
    "rejectEmailButtonUrl",
    "rejectEmailButtonColor",
    "rejectEmailButtonTextColor",
    "rejectEmailButtonAlign",
    "rejectEmailFooterText",
    "rejectEmailShowPoweredBy",
    "emailOnApprove",
    "approveEmailSubject",
    "approveEmailBody",
    "approveEmailBodyMode",
    "approveEmailLogoUrl",
    "approveEmailLogoSize",
    "approveEmailHeaderTitle",
    "approveEmailHeaderTitleSize",
    "approveEmailHeaderTitleColor",
    "approveEmailHeaderBgColor",
    "approveEmailLogoAlign",
    "approveEmailButtonText",
    "approveEmailButtonUrl",
    "approveEmailButtonColor",
    "approveEmailButtonTextColor",
    "approveEmailButtonAlign",
    "approveEmailFooterText",
    "approveEmailShowPoweredBy",
    "approvalEmailPresetId",
    "emailLayoutId",
    "emailBranding",
    "emailLegacyDesignSnapshot",
    "approveEmailDesignId",
    "rejectEmailDesignId",
    "approveEmailTranslations",
    "rejectEmailTranslations",
    "approveEmailPreheader",
    "rejectEmailPreheader",
    "approveEmailLegacyBodyHtml",
    "rejectEmailLegacyBodyHtml",
  ],
};

function serializeComparable(value: unknown): string {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return "";
  }
}

function casRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export function computeDirtySettingsSections(args: {
  baselineCas: unknown;
  currentCas: unknown;
  baselineLanguage: { defaultLanguage: string; enabledCodes: string[]; customLanguages: unknown };
  currentLanguage: { defaultLanguage: string; enabledCodes: string[]; customLanguages: unknown };
  baselineSmtp: unknown;
  currentSmtp: unknown;
  translationsDirty: boolean;
}): SettingsSectionId[] {
  const dirty: SettingsSectionId[] = [];
  const baseline = casRecord(args.baselineCas);
  const current = casRecord(args.currentCas);
  for (const section of SETTINGS_SECTION_IDS) {
    if (section === "language") continue;
    const changed = SETTINGS_SECTION_CAS_KEYS[section].some(
      (key) => serializeComparable(baseline[key]) !== serializeComparable(current[key]),
    );
    if (changed) dirty.push(section);
  }
  if (
    serializeComparable(args.baselineLanguage) !== serializeComparable(args.currentLanguage) ||
    args.translationsDirty
  ) {
    dirty.push("language");
  }
  if (serializeComparable(args.baselineSmtp) !== serializeComparable(args.currentSmtp)) {
    if (!dirty.includes("email")) dirty.push("email");
  }
  return dirty;
}
