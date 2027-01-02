import { useState, useEffect, useMemo, useCallback, useRef, Suspense, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { DATE_TIME_MEDIUM, formatDateForRender, useHydrated } from "../lib/hydration-safe-date";
import { PageBreadcrumbLink } from "../components/PageBreadcrumbLink";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { Await, useLoaderData, useSubmit, useNavigation, useActionData, useNavigate, useLocation, useFetcher, useOutlet } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
    sanitizeSettingsSectionFormId,
    shouldApplySettingsSectionPayload,
} from "../lib/settings-section-request";
import { scheduleBackgroundTask } from "../lib/background-task.server";
import prisma from "../db.server";
import { PlanUpgradeBanner } from "../components/PlanUpgradeBanner";
import { resolveMerchantPlanForAdmin } from "../lib/merchant-plan.server";
import {
    mergeIncomingApprovalSettingsForBasicSave,
    type MerchantPlanId,
} from "../lib/merchant-plan";
import {
    planAllowsCheckoutProtection,
    planAllowsCustomManualLanguages,
    planAllowsManualApproval,
    planAllowsMultipleStorefrontLanguages,
    planAllowsSmtpAndEmailCustomization,
} from "../lib/plan-limits";
import { applyPlanLanguageLimitsForShop } from "../lib/plan-language-limits.server";
import { getSmtpSettings, upsertSmtpSettings } from "../lib/smtp.server";
import {
    parseEmailDeliveryProvider,
    type EmailDeliveryProvider,
} from "../lib/email-delivery-routing";
import {
    upsertEmailDeliveryProvider,
    type EmailDeliveryPublicStatus,
} from "../lib/email-delivery.server";
import { getEmailDeliveryUiStrings } from "../lib/email-delivery-ui-i18n";
import { assertSafePublicSmtpHost } from "../lib/security.server";
import {
    getEmailTemplatesBySlugs,
    upsertRejectionTemplate,
    upsertApprovalTemplate,
    type EmailTemplateRecord,
} from "../models/email-template.server";
import {
    CORE_LANGUAGES,
    normalizeLangCode,
    coreLanguageName,
    type LanguageOption as CoreLanguageOption,
} from "../lib/languages";
import { normalizeThemeSettings, THEME_DEFAULTS, type ThemeSettings } from "../lib/theme-settings";
import { getAppearanceTemplateId } from "../lib/appearance-templates";
import { getShopDisplayName } from "../lib/liquid-placeholders";
import { invalidateCustomerApprovalModeCache } from "../models/approval.server";
import { invalidateCache, shopKey } from "../lib/cache.server";
import {
    emptyAutomaticApprovalRules,
    sanitizeAutomaticApprovalRules,
} from "../lib/automatic-approval-rules";
import { discoverShopTranslationContent } from "../lib/translation-content-discovery.server";
import type {
    DiscoveredTranslationEntry,
    TranslationFormSummary,
    TranslationSectionId,
} from "../lib/translation-content-discovery.server";
import {
    planCustomFieldIdentityRepairs,
    type CustomFieldIdentityIssue,
} from "../lib/custom-field-translations";
import { invalidateFormFieldsCache } from "../lib/form-config-labels.server";
import {
    buildAutoTranslateDraft,
    buildResetLanguageDraft,
    getTranslationProviderStatus,
    TranslationProviderError,
} from "../lib/translation-auto.server";
import {
    migrateLegacyOptionKeysInPacks,
    readSourceSnapshots,
    writeSourceSnapshots,
} from "../lib/translation-option-identity";
import {
    repairEnglishPackInMemory,
} from "../lib/translation-resolver";
import {
    applyTranslationReviewOnSave,
    hydrateMerchantTranslationState,
    isTranslationOutdated,
    mergeResetDraftIntoPack,
    mergeTranslationDocuments,
    migrateLegacyReviewSnapshots,
    writeLanguageReviewSnapshots,
} from "../lib/translation-admin";
import {
    isStaleSettingsRevision,
    isStaleTranslationRevision,
    mergeSettingsSectionsForSave,
    optimisticLockHeld,
    parseDirtySettingsSections,
    parseSettingsSectionRevisions,
    sanitizeStoredFormTranslations,
    settingsDocumentRevision,
    settingsLockPayload,
    settingsSectionRevisions,
    staleDirtySettingsSections,
    translationDocumentRevision,
    type SettingsSectionId,
} from "../lib/settings-optimistic-lock";
import { computeDirtySettingsSections } from "../lib/settings-section-keys";
import {
    isReservedTranslationPackCode,
    isValidCustomLanguageCode,
    normalizeCustomLanguageCode,
} from "../lib/translation-keys";
import { getTranslationPanelUiStrings } from "../lib/translation-panel-i18n";
import {
    sanitizeSafeReturnToPath,
    type ExtendedCustomerAccountsVersion,
} from "../lib/storefront-auth";
import { resolveCollectRegistrationPassword } from "../lib/legacy-password-permission.server";
import { LanguageTranslationsPanel } from "../components/LanguageTranslationsPanel";
import {
    SettingsMobileNavSelect,
    SettingsSidebarNav,
    buildSettingsSectionHref,
    legacyEmailBrandingRedirectPath,
    resolveSettingsSectionFromSearch,
    type SettingsSidebarSectionId,
} from "../components/SettingsSidebarNav";
import {
    SettingsLegalSection,
    type SettingsLegalActionFlash,
} from "../components/SettingsLegalSection";
import {
    getMerchantDpaAcceptanceStatus,
    recordMerchantDpaAcceptance,
} from "../lib/merchant-agreement.server";
import {
    CURRENT_DPA_VERSION,
    type MerchantDpaAcceptanceStatus,
} from "../lib/merchant-agreement";
import {
    downloadDsarPackageForMerchant,
    listDsarDeliveriesForShop,
} from "../lib/gdpr-data-request.server";
import {
    buildPrivacyPolicyLinks,
    type PrivacyPolicyLink,
} from "../lib/privacy-policy-links";
import {
    loadAcceptedDpaDocument,
    loadLegalDocuments,
} from "../lib/legal-documents";
import type { LegalDocumentView } from "../lib/legal-document-types";
import {
    ensureRegistrationStorefrontPage,
    inspectRegistrationPageDestination,
    shouldSkipEnsureRegistrationStorefront,
} from "../lib/registration-page.server";
import {
    CHECKOUT_APPROVAL_POPUP_DEFAULTS,
    readCheckoutApprovalPopupSettings,
} from "../lib/checkout-approval-popup";
import {
    applyCheckoutExperienceToCas,
    DEFAULT_CHECKOUT_EXPERIENCE_MODE,
    experienceRequiresRegistrationDestination,
    inferCheckoutExperienceMode,
    normalizeCheckoutExperienceMode,
    type CheckoutExperienceMode,
} from "../lib/checkout-experience-policy";
import { withOnboardingSettingsSaved, withPreservedOnboardingFlags } from "../lib/onboarding-status.server";
import { parseCustomerApprovalSettings } from "../lib/customer-approval-settings.server";
import {
    checkoutGuardPayloadFromSettings,
    summarizeCheckoutGuardSyncForUi,
    syncCheckoutGuardMetafield,
} from "../lib/checkout-guard-metafield.server";
import { syncCheckoutGuardThemeFiles } from "../lib/checkout-guard-theme.server";
import { syncAppEmbedCheckoutGuardSettings } from "../lib/theme-app-embed.server";
import { publishStorefrontFormSnapshotSafe } from "../lib/storefront-form-snapshot.server";
import {
    readStorefrontRedirectBooleanSetting,
    STOREFRONT_REDIRECT_DEFAULTS,
} from "../lib/storefront-redirect-settings";
import {
    applyCustomerAccountExperienceToSettings,
    resolveCustomerAccountExperience,
} from "../lib/customer-account-experience";
import { toDbJson } from "../lib/prisma-json.server";
import {
    BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE,
    getSettingsStoreUiStrings,
} from "../lib/settings-ui-i18n";
import {
    PRICE_VISIBILITY_DEFAULTS,
    readPriceVisibilitySettings,
} from "../lib/price-visibility";
import { schedulePriceVisibilityStorefrontSync } from "../lib/price-visibility.server";
import { getSettingsNavUiStrings } from "../lib/settings-nav-ui-i18n";
import { useAdminUiLanguage, useAdminUiStrings } from "../lib/use-admin-ui";
import { getSettingsChromeUiStrings } from "../lib/settings-chrome-i18n";
import { REJECTION_EMAIL_PRESETS, getRejectionPresetById } from "../lib/rejection-email-presets";
import { APPROVAL_EMAIL_PRESETS, getApprovalPresetById } from "../lib/approval-email-presets";
import { EmailNotificationCards } from "../components/email-templates/EmailNotificationCards";
import { readPolarisCheckboxChecked } from "../lib/polaris-field-events";
import {
    preserveEmailConfiguration,
    readPersistedEmailExtensions,
    validateEmailBranding,
    type EmailBranding,
} from "../lib/email-v2/branding";
import { ApprovalSettingsPanel } from "../components/ApprovalSettingsPanel";
import { SmtpSetupNotice } from "../components/SmtpSetupNotice";
import {
    normalizeAfterRegistrationBehavior,
    resolveAfterRegistrationBehavior,
    APPROVAL_CUSTOMER_MESSAGE_KEYS,
} from "../lib/after-registration-behavior";
import {
    sanitizeRegistrationRedirectForResponse,
} from "../lib/safe-registration-redirect";
import { sanitizeMerchantHtml } from "../lib/email-v2/sanitize";
import {
    CheckoutProtectionSection,
    type CheckoutProtectionUiData,
} from "../components/CheckoutProtectionSection";
import { ShopifyFlowIntegrationSection } from "../components/ShopifyFlowIntegrationSection";
import { SpamProtectionSection } from "../components/SpamProtectionSection";
import {
    StoreSettingsPanel,
    type CustomerAccountMenuIntegrationUi,
    type RegistrationPageDestinationUi,
} from "../components/StoreSettingsPanel";
import {
    addRegisterLinkToCustomerAccountMenu,
    inspectCustomerAccountMenuIntegration,
    removeRegisterLinkFromCustomerAccountMenu,
} from "../lib/customer-account-menu-integration.server";
import {
    DEFAULT_CHECKOUT_MESSAGES,
    normalizeCheckoutProtectionMode,
} from "../lib/checkout-validation-config";
import { getB2bAccessSettingsForShop } from "../lib/b2b-persistence.server";
import { detectShopifyCustomerAccountsVersion } from "../lib/shopify-customer-accounts.server";
import {
    disableCheckoutValidation,
    inspectCheckoutValidationReadiness,
    syncCheckoutValidationConfiguration,
    type CheckoutValidationReadinessReport,
} from "../lib/checkout-validation-lifecycle.server";
import { syncSessionFeatureScopes } from "../lib/session-scope-sync.server";
import { AppSaveBar, useProgrammaticSaveBar } from "../components/AppSaveBar";
import {
    DEFAULT_APPROVE_BODY,
    DEFAULT_APPROVE_SUBJECT,
    DEFAULT_REJECT_BODY,
    DEFAULT_REJECT_SUBJECT,
    isAllowedLogoUrl,
    isSvgLogoUrl,
} from "../lib/email-template-ui";
import { shouldRevalidateSettingsNavigation } from "../lib/settings-email-revalidate";

/** Normalize for preset matching: strip HTML tags (e.g. <p>...</p>), decode entities, collapse whitespace to plain text. */
function normalizeForPresetMatch(s: string): string {
    if (s == null || typeof s !== "string") return "";
    let t = s.trim();
    t = t.replace(/<[^>]+>/g, " ");
    t = t.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"');
    return t.replace(/\s+/g, " ").trim();
}

/** Find rejection preset id from body and optionally subject (so reload shows correct template name). Avoid matching short custom text to first long preset. */
function inferRejectionPresetId(body: string, subject?: string): string {
    const bodyNorm = normalizeForPresetMatch(body);
    const subjectNorm = subject != null ? normalizeForPresetMatch(subject) : "";
    for (const p of REJECTION_EMAIL_PRESETS) {
        const presetBody = normalizeForPresetMatch(p.bodyHtml ?? "");
        const presetSubj = normalizeForPresetMatch(p.subject ?? "");
        const bodyMatch =
            bodyNorm &&
            presetBody &&
            (bodyNorm === presetBody ||
                bodyNorm.includes(presetBody) ||
                (presetBody.includes(bodyNorm) && bodyNorm.length >= 60)); // avoid short custom text matching long preset
        const subjectMatch = subjectNorm && presetSubj && (subjectNorm === presetSubj || subjectNorm.includes(presetSubj) || presetSubj.includes(subjectNorm));
        if (bodyMatch || subjectMatch) return p.id;
    }
    return "";
}

/** Find approval preset id from body and optionally subject. Avoid matching short custom text to first long preset. */
function inferApprovalPresetId(body: string, subject?: string): string {
    const bodyNorm = normalizeForPresetMatch(body);
    const subjectNorm = subject != null ? normalizeForPresetMatch(subject) : "";
    for (const p of APPROVAL_EMAIL_PRESETS) {
        const presetBody = normalizeForPresetMatch(p.bodyHtml ?? "");
        const presetSubj = normalizeForPresetMatch(p.subject ?? "");
        const bodyMatch =
            bodyNorm &&
            presetBody &&
            (bodyNorm === presetBody ||
                bodyNorm.includes(presetBody) ||
                (presetBody.includes(bodyNorm) && bodyNorm.length >= 60));
        const subjectMatch = subjectNorm && presetSubj && (subjectNorm === presetSubj || subjectNorm.includes(presetSubj) || presetSubj.includes(subjectNorm));
        if (bodyMatch || subjectMatch) return p.id;
    }
    return "";
}

type LanguageOption = CoreLanguageOption;
const CORE_CODE_SET = new Set(CORE_LANGUAGES.map((l) => l.code));

function sanitizeLanguageOptions(options: Array<{ code?: string; name?: string }>): LanguageOption[] {
    const out: LanguageOption[] = [];
    for (const o of options) {
        const code = normalizeLangCode(o?.code ?? o?.name);
        if (!code) continue;
        const name = String(o?.name ?? coreLanguageName(code) ?? o?.code ?? code).trim() || code;
        out.push({ code, name });
    }
    // de-dupe by code preserving first
    const seen = new Set<string>();
    return out.filter((l) => {
        const c = normalizeLangCode(l.code);
        if (!c || seen.has(c)) return false;
        seen.add(c);
        return true;
    });
}

/** Keep merchant enable/disable choices. Always keep the default language enabled. */
function ensureDefaultLanguageEnabled(
    options: LanguageOption[],
    defaultLanguage: string,
): LanguageOption[] {
    const safeDefault = normalizeLangCode(defaultLanguage) || "en";
    const byCode = new Map(options.map((l) => [normalizeLangCode(l.code), l]));
    if (!byCode.has(safeDefault)) {
        const core = CORE_LANGUAGES.find((l) => l.code === safeDefault);
        byCode.set(safeDefault, core || { code: safeDefault, name: safeDefault });
    }
    if (byCode.size === 0) byCode.set("en", { code: "en", name: "English" });
    return Array.from(byCode.values());
}

function sanitizeFormTranslations(input: unknown): Record<string, Record<string, string>> {
    const out: Record<string, Record<string, string>> = {};
    if (!input || typeof input !== "object" || Array.isArray(input)) return out;
    let sourcesPack: Record<string, string> | null = null;
    let reviewPack: Record<string, string> | null = null;
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
        if ((k === "_sources" || normalizeLangCode(k) === "_sources") && v && typeof v === "object" && !Array.isArray(v)) {
            sourcesPack = v as Record<string, string>;
            continue;
        }
        if (k === "_review" && v && typeof v === "object" && !Array.isArray(v)) {
            reviewPack = v as Record<string, string>;
            continue;
        }
        const code = normalizeLangCode(k);
        if (!code || !v || typeof v !== "object" || Array.isArray(v)) continue;
        out[code] = v as Record<string, string>;
    }
    // Ensure core language keys exist in JSON (even if empty)
    for (const core of CORE_LANGUAGES) {
        if (!out[core.code]) out[core.code] = {};
    }
    if (sourcesPack) out._sources = sourcesPack;
    if (reviewPack) out._review = reviewPack;
    return out;
}

export type CustomerApprovalSettings = {
    approvalMode: "manual" | "auto" | "conditional";
    /** Phase 13C shop-scoped conditional auto-approval rules (JSON). */
    automaticApprovalRules?: unknown;
    approvedTag: string;
    afterSubmit: "redirect" | "message";
    /**
     * Admin presentation for after-submit UX. Optional for backward compatibility —
     * missing values resolve via `resolveAfterRegistrationBehavior`.
     */
    afterRegistrationBehavior?: "status" | "success" | "redirect";
    redirectUrl: string;
    successMessage: string;
    /** Centered pending-approval card on register (logged-in pending, etc.). Plain text; empty = translation default. */
    pendingRegistrationScreenTitle: string;
    pendingRegistrationScreenMessage: string;
    /** Storefront registration form appearance template id (applied when Custom CSS is empty). */
    appearanceTemplateId: string;
    emailOnReject: boolean;
    /** Preset id from dropdown; "" = Custom (edit below). Persisted so refresh shows correct selection. */
    rejectionEmailPresetId: string;
    rejectEmailSubject: string;
    rejectEmailBody: string;
    rejectEmailLogoUrl: string;
    rejectEmailLogoSize: string;
    rejectEmailHeaderTitle: string;
    rejectEmailHeaderTitleSize: string;
    rejectEmailHeaderTitleColor: string;
    rejectEmailHeaderBgColor: string;
    rejectEmailLogoAlign: "left" | "center" | "right";
    rejectEmailButtonText: string;
    rejectEmailButtonUrl: string;
    rejectEmailButtonColor: string;
    rejectEmailButtonTextColor: string;
    rejectEmailButtonAlign: "left" | "center" | "right";
    rejectEmailFooterText: string;
    rejectEmailShowPoweredBy: boolean;
    emailOnApprove: boolean;
    approveEmailSubject: string;
    approveEmailBody: string;
    approveEmailLogoUrl: string;
    approveEmailLogoSize: string;
    approveEmailHeaderTitle: string;
    approveEmailHeaderTitleSize: string;
    approveEmailHeaderTitleColor: string;
    approveEmailHeaderBgColor: string;
    approveEmailLogoAlign: "left" | "center" | "right";
    approveEmailButtonText: string;
    approveEmailButtonUrl: string;
    approveEmailButtonColor: string;
    approveEmailButtonTextColor: string;
    approveEmailButtonAlign: "left" | "center" | "right";
    approveEmailFooterText: string;
    approveEmailShowPoweredBy: boolean;
    /** Preset id from dropdown; "" = Custom (edit below). Persisted so refresh shows correct selection. */
    approvalEmailPresetId: string;
    emailLayoutId: string;
    emailBranding: EmailBranding | null;
    emailLegacyDesignSnapshot: unknown;
    approveEmailDesignId: string;
    rejectEmailDesignId: string;
    approveEmailTranslations: unknown;
    rejectEmailTranslations: unknown;
    approveEmailPreheader: string;
    rejectEmailPreheader: string;
    approveEmailLegacyBodyHtml: string;
    rejectEmailLegacyBodyHtml: string;
    /** When true, guests clicking checkout / Buy it now are redirected to `guestCheckoutRedirectUrl` instead. */
    redirectGuestsFromCheckout: boolean;
    /** Storefront redirect for guests (same source as admin; loaded via app proxy config). */
    guestCheckoutRedirectUrl: string;
    /** Logged-in customers without `approvedTag` see `loggedInCheckoutBlockedMessage` then go to `guestCheckoutRedirectUrl`. */
    blockLoggedInWithoutApprovedTag: boolean;
    /** Alert shown before redirect from checkout / Buy it now (guests and customers without the approved tag). */
    loggedInCheckoutBlockedMessage: string;
    /** After OTP / login, relative storefront path (CAS). */
    postLoginRedirectPath: string;
    /**
     * Merchant-facing checkout UX. Derives `redirectGuestsFromCheckout`,
     * `blockLoggedInWithoutApprovedTag`, and `showCheckoutApprovalPopup`.
     */
    checkoutExperienceMode: CheckoutExperienceMode;
    /** When false, intercept redirects without the dual-CTA approval popup. Derived from experience mode. */
    showCheckoutApprovalPopup: boolean;
    checkoutApprovalPopupTitle: string;
    checkoutApprovalPopupMessage: string;
    checkoutApprovalPopupPendingMessage: string;
    checkoutApprovalPopupRegisterLabel: string;
    checkoutApprovalPopupSignInLabel: string;
    /** Show/hide the storefront auth switch (Log in / Sign up) above the registration form. */
    showAuthTabsOnRegistration: boolean;
    /**
     * Header account UX for signed-out customers.
     * Legacy shops may omit this — resolve via `resolveCustomerAccountExperience`.
     */
    customerAccountExperience?: "shopify_default" | "approvefy_account_menu" | "direct_registration";
    /** Legacy key: true when experience is not shopify_default. */
    redirectSignInLinksToFormPage: boolean;
    /**
     * Synced into the checkout-guard metafield. When false, storefront keeps native account navigation
     * instead of sending guests to a missing/unpublished registration page.
     */
    registrationDestinationAvailable?: boolean;
    /** Storefront price hiding. Off by default. UX only — not confidential pricing. */
    priceRestrictionEnabled: boolean;
    priceVisibilityMode: "logged_in" | "shopify_b2b" | "approvefy_approved";
    hidePurchaseButtons: boolean;
    priceLoginButtonText: string;
    priceRegisterButtonText: string;
    pricePendingApprovalMessage: string;
    priceRejectedAccountMessage: string;
    priceB2bAccessMessage: string;
    priceUnavailableMessage: string;
    priceCustomPriceSelectors: string;
    priceCustomCardSelectors: string;
    priceCustomPurchaseSelectors: string;
};

const CUSTOMER_APPROVAL_DEFAULTS: CustomerApprovalSettings = {
    approvalMode: "manual",
    automaticApprovalRules: {
        schemaVersion: 1,
        enabled: false,
        match: "all",
        rules: [],
        onMatch: "approve",
        onNoMatch: "pending",
    },
    approvedTag: "status:approved",
    afterSubmit: "message",
    afterRegistrationBehavior: "status",
    redirectUrl: "",
    successMessage: "Registration successful! Your account is pending approval. You will receive an email once approved.",
    pendingRegistrationScreenTitle: "Your registration has been submitted successfully.",
    pendingRegistrationScreenMessage:
        "Your account is currently pending approval. Please check your email for updates and further instructions.",
    appearanceTemplateId: "classic-minimal",
    emailOnReject: true,
    rejectionEmailPresetId: "",
    rejectEmailSubject: DEFAULT_REJECT_SUBJECT,
    rejectEmailBody: DEFAULT_REJECT_BODY,
    rejectEmailLogoUrl: "",
    rejectEmailLogoSize: "200",
    rejectEmailHeaderTitle: "",
    rejectEmailHeaderTitleSize: "24",
    rejectEmailHeaderTitleColor: "",
    rejectEmailHeaderBgColor: "",
    rejectEmailLogoAlign: "left",
    rejectEmailButtonText: "",
    rejectEmailButtonUrl: "",
    rejectEmailButtonColor: "",
    rejectEmailButtonTextColor: "",
    rejectEmailButtonAlign: "left",
    rejectEmailFooterText: "",
    rejectEmailShowPoweredBy: true,
    emailOnApprove: false,
    approveEmailSubject: DEFAULT_APPROVE_SUBJECT,
    approveEmailBody: DEFAULT_APPROVE_BODY,
    approveEmailLogoUrl: "",
    approveEmailLogoSize: "200",
    approveEmailHeaderTitle: "",
    approveEmailHeaderTitleSize: "24",
    approveEmailHeaderTitleColor: "",
    approveEmailHeaderBgColor: "",
    approveEmailLogoAlign: "left",
    approveEmailButtonText: "Login",
    approveEmailButtonUrl: "",
    approveEmailButtonColor: "",
    approveEmailButtonTextColor: "",
    approveEmailButtonAlign: "left",
    approveEmailFooterText: "",
    approveEmailShowPoweredBy: true,
    approvalEmailPresetId: "",
    emailLayoutId: "",
    emailBranding: null,
    emailLegacyDesignSnapshot: null,
    approveEmailDesignId: "",
    rejectEmailDesignId: "",
    approveEmailTranslations: null,
    rejectEmailTranslations: null,
    approveEmailPreheader: "",
    rejectEmailPreheader: "",
    approveEmailLegacyBodyHtml: "",
    rejectEmailLegacyBodyHtml: "",
    redirectGuestsFromCheckout: STOREFRONT_REDIRECT_DEFAULTS.redirectGuestsFromCheckout,
    guestCheckoutRedirectUrl: STOREFRONT_REDIRECT_DEFAULTS.guestCheckoutRedirectUrl,
    blockLoggedInWithoutApprovedTag: STOREFRONT_REDIRECT_DEFAULTS.blockLoggedInWithoutApprovedTag,
    loggedInCheckoutBlockedMessage: BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE,
    postLoginRedirectPath: "/",
    checkoutExperienceMode: DEFAULT_CHECKOUT_EXPERIENCE_MODE,
    showCheckoutApprovalPopup: CHECKOUT_APPROVAL_POPUP_DEFAULTS.showCheckoutApprovalPopup,
    checkoutApprovalPopupTitle: CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupTitle,
    checkoutApprovalPopupMessage: CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupMessage,
    checkoutApprovalPopupPendingMessage:
        CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupPendingMessage,
    checkoutApprovalPopupRegisterLabel:
        CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupRegisterLabel,
    checkoutApprovalPopupSignInLabel: CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupSignInLabel,
    showAuthTabsOnRegistration: true,
    customerAccountExperience: resolveCustomerAccountExperience({
        redirectSignInLinksToFormPage: STOREFRONT_REDIRECT_DEFAULTS.redirectSignInLinksToFormPage,
    }),
    redirectSignInLinksToFormPage: STOREFRONT_REDIRECT_DEFAULTS.redirectSignInLinksToFormPage,
    ...PRICE_VISIBILITY_DEFAULTS,
};

type ShopMetaCacheEntry = {
    storeName: string;
    storeEmail: string;
    storeLogoUrl: string | null;
    shopCountryCode: string | null;
    expiresAt: number;
};

const SHOP_META_TTL_MS = 120_000;
const shopMetaCache = new Map<string, ShopMetaCacheEntry>();

function getCachedShopMeta(shop: string): ShopMetaCacheEntry | null {
    const entry = shopMetaCache.get(shop);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
        shopMetaCache.delete(shop);
        return null;
    }
    return entry;
}

function setCachedShopMeta(shop: string, value: Omit<ShopMetaCacheEntry, "expiresAt">) {
    shopMetaCache.set(shop, { ...value, expiresAt: Date.now() + SHOP_META_TTL_MS });
}

/** Storefront / email preview labels from Admin API — deferred so DB-backed settings stream first. */
type ShopMetaForClient = {
    storeName: string;
    storeEmail: string;
    storeLogoUrl: string | null;
};

async function fetchShopMetaFromAdmin(
    admin: Awaited<ReturnType<typeof authenticate.admin>>["admin"],
    shop: string,
): Promise<ShopMetaForClient> {
    let storeName = "Store";
    let storeEmail = "";
    const storeLogoUrl: string | null = null;
    let shopCountryCode: string | null = null;
    if (!admin) {
        return { storeName, storeEmail, storeLogoUrl };
    }
    try {
        const shopMetaRes = await admin.graphql(`#graphql
          query SettingsShopMeta {
            shop {
              name
              contactEmail
              billingAddress { countryCodeV2 }
            }
          }`);
        const shopData = (await shopMetaRes.json()) as {
            errors?: unknown;
            data?: {
                shop?: {
                    name?: string | null;
                    contactEmail?: string | null;
                    billingAddress?: { countryCodeV2?: string | null };
                };
            };
        };
        if (!shopData.errors && shopData.data?.shop) {
            const s = shopData.data.shop;
            storeName = getShopDisplayName(shop, s.name ?? "Store");
            if (typeof s.contactEmail === "string" && s.contactEmail.trim()) {
                storeEmail = s.contactEmail.trim();
            }
            const code = s.billingAddress?.countryCodeV2;
            if (typeof code === "string" && code.trim()) shopCountryCode = code.toUpperCase();
        } else {
            storeName = getShopDisplayName(shop, "Store");
        }
        setCachedShopMeta(shop, {
            storeName,
            storeEmail,
            storeLogoUrl,
            shopCountryCode,
        });
    } catch (e) {
        console.warn("[Settings] Shop GraphQL batch failed:", e instanceof Error ? e.message : String(e));
    }
    return { storeName, storeEmail, storeLogoUrl };
}

/** Skip identical GET reloads of Settings (Save / mutations still revalidate). */
export function shouldRevalidate({
    currentUrl,
    nextUrl,
    formMethod,
    defaultShouldRevalidate,
}: {
    currentUrl: URL;
    nextUrl: URL;
    formMethod?: string;
    defaultShouldRevalidate: boolean;
}) {
    return shouldRevalidateSettingsNavigation({
        currentPathname: currentUrl.pathname,
        nextPathname: nextUrl.pathname,
        currentSearch: currentUrl.search,
        nextSearch: nextUrl.search,
        formMethod,
        defaultShouldRevalidate,
    });
}

/** Loader returns only the last-saved state from DB. Reset-to-defaults and other UI changes are not persisted until the user clicks Save; refresh or navigate-away shows this saved state. */
export const loader = async ({ request }: LoaderFunctionArgs) => {
    const [{ DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG }, { admin, session }] = await Promise.all([
        import("../lib/translations.server"),
        authenticate.admin(request),
    ]);
    const shop = session?.shop || "";
    let merchantPlan: MerchantPlanId = "standard";
    if (shop) {
        merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);
    }

    const shopMetaDefault: ShopMetaForClient = { storeName: "Store", storeEmail: "", storeLogoUrl: null };
    let shopMetaPromise: Promise<ShopMetaForClient> = Promise.resolve(shopMetaDefault);

    let defaultLanguage = "en";
    let languageOptions: LanguageOption[] = [...CORE_LANGUAGES];

    let formTranslations: Record<string, Record<string, string>> = {};
    let customerApprovalSettings: CustomerApprovalSettings = CUSTOMER_APPROVAL_DEFAULTS;
    let postLoginRedirectPath = "/";
    let smtpSettings: Awaited<ReturnType<typeof getSmtpSettings>> = null;
    let appSettingsUpdatedAt: string | null = null;
    let translationsRevision = translationDocumentRevision({});
    let settingsRevision = settingsDocumentRevision(null);
    let settingsSectionRevisionsState = settingsSectionRevisions(null);
    if (shop) {
        type SettingsLoaderRow = {
            updatedAt: Date;
            defaultLanguage: string;
            languageOptions: unknown;
            formTranslations: unknown;
            customerApprovalSettings: unknown;
            customCss: string | null;
            themeSettings: unknown;
            merchantPlan: string;
            shopCountryCode: string | null;
        };
        let settings: SettingsLoaderRow | null = null;
        let rejectionTemplate: EmailTemplateRecord | null = null;
        let approvalTemplate: EmailTemplateRecord | null = null;
        const cachedShopMeta = getCachedShopMeta(shop);
        try {
            const { ensureDefaultLanguageFromShopifyStore } = await import(
                "../lib/shop-default-language.server"
            );

            const [settingsResult, emailTemplatesBySlug] = await Promise.all([
                (async () => {
                    const readSettingsRow = () =>
                        prisma.appSettings.findUnique({
                            where: { shop },
                            select: {
                                updatedAt: true,
                                defaultLanguage: true,
                                languageOptions: true,
                                formTranslations: true,
                                customerApprovalSettings: true,
                                customCss: true,
                                themeSettings: true,
                                merchantPlan: true,
                                shopCountryCode: true,
                            },
                        });
                    const row = await readSettingsRow();
                    const opts = row?.languageOptions;
                    if (Array.isArray(opts) && opts.length > 0) return row;
                    await ensureDefaultLanguageFromShopifyStore(admin, shop);
                    invalidateCache(shopKey(shop, "appSettings"));
                    return readSettingsRow();
                })(),
                getEmailTemplatesBySlugs(shop, ["rejection", "approval"]),
            ]);
            settings = settingsResult;
            rejectionTemplate = emailTemplatesBySlug.get("rejection") ?? null;
            approvalTemplate = emailTemplatesBySlug.get("approval") ?? null;
            smtpSettings = null;
            if (!shouldSkipEnsureRegistrationStorefront(shop)) {
                scheduleBackgroundTask(ensureRegistrationStorefrontPage(admin, shop), (err) => {
                    console.warn("[Settings] ensureRegistrationStorefrontPage failed:", err);
                });
            }
            if (cachedShopMeta) {
                shopMetaPromise = Promise.resolve({
                    storeName: cachedShopMeta.storeName,
                    storeEmail: cachedShopMeta.storeEmail,
                    storeLogoUrl: cachedShopMeta.storeLogoUrl,
                });
            } else {
                shopMetaPromise = fetchShopMetaFromAdmin(admin, shop);
            }
        } catch (dbErr) {
            console.warn("Settings load failed:", dbErr);
        }
        if (settings) {
                appSettingsUpdatedAt = settings.updatedAt.toISOString();
                settingsRevision = settingsDocumentRevision(settings);
                settingsSectionRevisionsState = settingsSectionRevisions(settings);
                defaultLanguage = (settings.defaultLanguage as string) || "en";
                const opts = settings.languageOptions as unknown;
                if (Array.isArray(opts) && opts.length > 0) {
                    languageOptions = sanitizeLanguageOptions(opts as Array<{ code?: string; name?: string }>);
                    if (languageOptions.length === 0) languageOptions = [{ code: "en", name: "English" }];
                }
                const ft = settings.formTranslations as unknown;
                if (ft && typeof ft === "object" && !Array.isArray(ft)) {
                    formTranslations = sanitizeFormTranslations(ft);
                }
                let cas = (settings as { customerApprovalSettings?: unknown }).customerApprovalSettings;
                if (typeof cas === "string") {
                    try {
                        cas = JSON.parse(cas) as Record<string, unknown>;
                    } catch {
                        cas = undefined;
                    }
                }
                if (cas && typeof cas === "object" && !Array.isArray(cas)) {
                    const o = cas as Record<string, unknown>;
                    postLoginRedirectPath = sanitizeSafeReturnToPath(
                        typeof o.postLoginRedirectPath === "string" ? o.postLoginRedirectPath : "/",
                        { fallback: "/" },
                    );
                    const afterSubmitLoaded = (o.afterSubmit === "redirect" ? "redirect" : "message") as
                        | "redirect"
                        | "message";
                    customerApprovalSettings = {
                        approvalMode:
                            o.approvalMode === "auto"
                                ? "auto"
                                : o.approvalMode === "conditional"
                                  ? "conditional"
                                  : "manual",
                        automaticApprovalRules:
                            sanitizeAutomaticApprovalRules(o.automaticApprovalRules) ??
                            emptyAutomaticApprovalRules(),
                        approvedTag:
                            typeof o.approvedTag === "string" && o.approvedTag.trim()
                                ? o.approvedTag.trim()
                                : CUSTOMER_APPROVAL_DEFAULTS.approvedTag,
                        afterSubmit: afterSubmitLoaded,
                        afterRegistrationBehavior: resolveAfterRegistrationBehavior({
                            afterSubmit: afterSubmitLoaded,
                            afterRegistrationBehavior: o.afterRegistrationBehavior,
                        }),
                        redirectUrl: typeof o.redirectUrl === "string" ? o.redirectUrl : CUSTOMER_APPROVAL_DEFAULTS.redirectUrl,
                        successMessage: typeof o.successMessage === "string" ? o.successMessage : CUSTOMER_APPROVAL_DEFAULTS.successMessage,
                        pendingRegistrationScreenTitle:
                            typeof o.pendingRegistrationScreenTitle === "string"
                                ? o.pendingRegistrationScreenTitle.trim()
                                : CUSTOMER_APPROVAL_DEFAULTS.pendingRegistrationScreenTitle,
                        pendingRegistrationScreenMessage:
                            typeof o.pendingRegistrationScreenMessage === "string"
                                ? o.pendingRegistrationScreenMessage.trim()
                                : CUSTOMER_APPROVAL_DEFAULTS.pendingRegistrationScreenMessage,
                        appearanceTemplateId: getAppearanceTemplateId(o.appearanceTemplateId),
                        redirectGuestsFromCheckout: readStorefrontRedirectBooleanSetting(
                            o,
                            "redirectGuestsFromCheckout",
                        ),
                        guestCheckoutRedirectUrl:
                            typeof o.guestCheckoutRedirectUrl === "string" ? o.guestCheckoutRedirectUrl : CUSTOMER_APPROVAL_DEFAULTS.guestCheckoutRedirectUrl,
                        blockLoggedInWithoutApprovedTag: readStorefrontRedirectBooleanSetting(
                            o,
                            "blockLoggedInWithoutApprovedTag",
                        ),
                        loggedInCheckoutBlockedMessage:
                            typeof o.loggedInCheckoutBlockedMessage === "string" && o.loggedInCheckoutBlockedMessage.trim()
                                ? o.loggedInCheckoutBlockedMessage.trim()
                                : CUSTOMER_APPROVAL_DEFAULTS.loggedInCheckoutBlockedMessage,
                        checkoutExperienceMode: inferCheckoutExperienceMode(o),
                        postLoginRedirectPath: sanitizeSafeReturnToPath(
                            typeof o.postLoginRedirectPath === "string" ? o.postLoginRedirectPath : "/",
                            { fallback: "/" },
                        ),
                        ...readCheckoutApprovalPopupSettings(o),
                        showAuthTabsOnRegistration:
                            typeof o.showAuthTabsOnRegistration === "boolean"
                                ? o.showAuthTabsOnRegistration
                                : CUSTOMER_APPROVAL_DEFAULTS.showAuthTabsOnRegistration,
                        customerAccountExperience: resolveCustomerAccountExperience(o),
                        redirectSignInLinksToFormPage: readStorefrontRedirectBooleanSetting(
                            o,
                            "redirectSignInLinksToFormPage",
                        ),
                        ...readPriceVisibilitySettings(o),
                        emailOnReject: o.emailOnReject === true,
                        rejectionEmailPresetId: typeof o.rejectionEmailPresetId === "string" ? o.rejectionEmailPresetId.trim() : "",
                        // Prefer email_template table for subject/body so reload always shows last-saved template
                        rejectEmailSubject: (typeof o.rejectEmailSubject === "string" && o.rejectEmailSubject.trim())
                            ? o.rejectEmailSubject.trim()
                            : (rejectionTemplate?.subject?.trim() || DEFAULT_REJECT_SUBJECT),
                        rejectEmailBody: (typeof o.rejectEmailBody === "string" && o.rejectEmailBody.trim())
                            ? o.rejectEmailBody.trim()
                            : (rejectionTemplate?.bodyHtml ?? rejectionTemplate?.bodyText ?? DEFAULT_REJECT_BODY),
                        rejectEmailLogoUrl: typeof o.rejectEmailLogoUrl === "string" ? o.rejectEmailLogoUrl : "",
                        rejectEmailLogoSize: typeof o.rejectEmailLogoSize === "string" && o.rejectEmailLogoSize ? o.rejectEmailLogoSize : "200",
                        rejectEmailHeaderTitle: typeof o.rejectEmailHeaderTitle === "string" ? o.rejectEmailHeaderTitle : "",
                        rejectEmailHeaderTitleSize: typeof o.rejectEmailHeaderTitleSize === "string" && o.rejectEmailHeaderTitleSize ? o.rejectEmailHeaderTitleSize : "24",
                        rejectEmailHeaderTitleColor: typeof o.rejectEmailHeaderTitleColor === "string" ? o.rejectEmailHeaderTitleColor : "",
                        rejectEmailHeaderBgColor: typeof o.rejectEmailHeaderBgColor === "string" ? o.rejectEmailHeaderBgColor : "",
                        rejectEmailLogoAlign: (o.rejectEmailLogoAlign === "center" || o.rejectEmailLogoAlign === "right") ? o.rejectEmailLogoAlign : "left",
                        rejectEmailButtonText: typeof o.rejectEmailButtonText === "string" ? o.rejectEmailButtonText : "",
                        rejectEmailButtonUrl: typeof o.rejectEmailButtonUrl === "string" ? o.rejectEmailButtonUrl : "",
                        rejectEmailButtonColor: typeof o.rejectEmailButtonColor === "string" ? o.rejectEmailButtonColor : "",
                        rejectEmailButtonTextColor: typeof o.rejectEmailButtonTextColor === "string" ? o.rejectEmailButtonTextColor : "",
                        rejectEmailButtonAlign: (o.rejectEmailButtonAlign === "center" || o.rejectEmailButtonAlign === "right") ? o.rejectEmailButtonAlign : "left",
                        rejectEmailFooterText: typeof o.rejectEmailFooterText === "string" ? o.rejectEmailFooterText : "",
                        rejectEmailShowPoweredBy: o.rejectEmailShowPoweredBy !== false,
                        emailOnApprove: o.emailOnApprove === true,
                        approveEmailSubject: (typeof o.approveEmailSubject === "string" && o.approveEmailSubject.trim())
                            ? o.approveEmailSubject.trim()
                            : (approvalTemplate?.subject?.trim() || DEFAULT_APPROVE_SUBJECT),
                        approveEmailBody: (typeof o.approveEmailBody === "string" && o.approveEmailBody.trim())
                            ? o.approveEmailBody.trim()
                            : (approvalTemplate?.bodyHtml ?? approvalTemplate?.bodyText ?? DEFAULT_APPROVE_BODY),
                        approveEmailLogoUrl: typeof o.approveEmailLogoUrl === "string" ? o.approveEmailLogoUrl : "",
                        approveEmailLogoSize: typeof o.approveEmailLogoSize === "string" && o.approveEmailLogoSize ? o.approveEmailLogoSize : "200",
                        approveEmailHeaderTitle: typeof o.approveEmailHeaderTitle === "string" ? o.approveEmailHeaderTitle : "",
                        approveEmailHeaderTitleSize: typeof o.approveEmailHeaderTitleSize === "string" && o.approveEmailHeaderTitleSize ? o.approveEmailHeaderTitleSize : "24",
                        approveEmailHeaderTitleColor: typeof o.approveEmailHeaderTitleColor === "string" ? o.approveEmailHeaderTitleColor : "",
                        approveEmailHeaderBgColor: typeof o.approveEmailHeaderBgColor === "string" ? o.approveEmailHeaderBgColor : "",
                        approveEmailLogoAlign: (o.approveEmailLogoAlign === "center" || o.approveEmailLogoAlign === "right") ? o.approveEmailLogoAlign : "left",
                        approveEmailButtonText: typeof o.approveEmailButtonText === "string" ? o.approveEmailButtonText : "",
                        approveEmailButtonUrl: typeof o.approveEmailButtonUrl === "string" ? o.approveEmailButtonUrl : "",
                        approveEmailButtonColor: typeof o.approveEmailButtonColor === "string" ? o.approveEmailButtonColor : "",
                        approveEmailButtonTextColor: typeof o.approveEmailButtonTextColor === "string" ? o.approveEmailButtonTextColor : "",
                        approveEmailButtonAlign: (o.approveEmailButtonAlign === "center" || o.approveEmailButtonAlign === "right") ? o.approveEmailButtonAlign : "left",
                        approveEmailFooterText: typeof o.approveEmailFooterText === "string" ? o.approveEmailFooterText : "",
                        approveEmailShowPoweredBy: o.approveEmailShowPoweredBy !== false,
                        approvalEmailPresetId: typeof o.approvalEmailPresetId === "string" ? o.approvalEmailPresetId.trim() : "",
                        ...readPersistedEmailExtensions(o),
                    };
                } else if (rejectionTemplate || approvalTemplate) {
                    customerApprovalSettings = {
                        ...customerApprovalSettings,
                        rejectionEmailPresetId: "",
                        approvalEmailPresetId: "",
                        ...(rejectionTemplate && {
                            rejectEmailSubject: rejectionTemplate.subject ?? DEFAULT_REJECT_SUBJECT,
                            rejectEmailBody: rejectionTemplate.bodyHtml ?? rejectionTemplate.bodyText ?? DEFAULT_REJECT_BODY,
                        }),
                        ...(approvalTemplate && {
                            approveEmailSubject: approvalTemplate.subject ?? DEFAULT_APPROVE_SUBJECT,
                            approveEmailBody: approvalTemplate.bodyHtml ?? approvalTemplate.bodyText ?? DEFAULT_APPROVE_BODY,
                        }),
                    };
                }
            } else if (rejectionTemplate || approvalTemplate) {
                // No AppSettings row (settings is null): load from EmailTemplate so reload shows last-saved template
                customerApprovalSettings = {
                    ...CUSTOMER_APPROVAL_DEFAULTS,
                    rejectionEmailPresetId: "",
                    approvalEmailPresetId: "",
                    ...(rejectionTemplate && {
                        rejectEmailSubject: rejectionTemplate.subject ?? DEFAULT_REJECT_SUBJECT,
                        rejectEmailBody: rejectionTemplate.bodyHtml ?? rejectionTemplate.bodyText ?? DEFAULT_REJECT_BODY,
                    }),
                    ...(approvalTemplate && {
                        approveEmailSubject: approvalTemplate.subject ?? DEFAULT_APPROVE_SUBJECT,
                        approveEmailBody: approvalTemplate.bodyHtml ?? approvalTemplate.bodyText ?? DEFAULT_APPROVE_BODY,
                    }),
                };
            }
            // Infer preset id when empty (run whether we had settings or not): strip HTML from stored body, compare as plain text; if no body match, use subject. So last-saved template shows after reload.
            if (customerApprovalSettings.rejectionEmailPresetId === "" && ((customerApprovalSettings.rejectEmailBody ?? "").trim() || (customerApprovalSettings.rejectEmailSubject ?? "").trim())) {
                const inferred = inferRejectionPresetId(customerApprovalSettings.rejectEmailBody ?? "", customerApprovalSettings.rejectEmailSubject);
                if (inferred) customerApprovalSettings = { ...customerApprovalSettings, rejectionEmailPresetId: inferred };
            }
            if (customerApprovalSettings.approvalEmailPresetId === "" && ((customerApprovalSettings.approveEmailBody ?? "").trim() || (customerApprovalSettings.approveEmailSubject ?? "").trim())) {
                const inferred = inferApprovalPresetId(customerApprovalSettings.approveEmailBody ?? "", customerApprovalSettings.approveEmailSubject);
                if (inferred) customerApprovalSettings = { ...customerApprovalSettings, approvalEmailPresetId: inferred };
            }
            // Email preview: when preset id is set but stored body is empty or default, fill from preset so preview shows full template (log evidence: casRejectBodyLen 0, templateBodyLen 0, finalBody was DEFAULT_REJECT_BODY)
            const rid = (customerApprovalSettings.rejectionEmailPresetId ?? "").trim();
            if (rid) {
                const rPreset = getRejectionPresetById(rid);
                const currentRejectBody = (customerApprovalSettings.rejectEmailBody ?? "").trim();
                if (rPreset && (currentRejectBody === "" || currentRejectBody === DEFAULT_REJECT_BODY)) {
                    customerApprovalSettings = {
                        ...customerApprovalSettings,
                        rejectEmailSubject: rPreset.subject ?? customerApprovalSettings.rejectEmailSubject,
                        rejectEmailBody: rPreset.bodyHtml ?? customerApprovalSettings.rejectEmailBody,
                        rejectEmailFooterText: rPreset.footerText ?? customerApprovalSettings.rejectEmailFooterText,
                        rejectEmailButtonText: rPreset.buttonText ?? customerApprovalSettings.rejectEmailButtonText,
                        rejectEmailButtonUrl: rPreset.buttonUrl ?? customerApprovalSettings.rejectEmailButtonUrl,
                        rejectEmailHeaderTitle: rPreset.headerTitle ?? customerApprovalSettings.rejectEmailHeaderTitle ?? "",
                        rejectEmailHeaderTitleSize: rPreset.headerTitleSize ?? customerApprovalSettings.rejectEmailHeaderTitleSize ?? "24",
                        rejectEmailHeaderTitleColor: rPreset.headerTitleColor ?? customerApprovalSettings.rejectEmailHeaderTitleColor ?? "",
                        rejectEmailHeaderBgColor: rPreset.headerBgColor ?? customerApprovalSettings.rejectEmailHeaderBgColor ?? "",
                        rejectEmailLogoAlign: (rPreset.logoAlign as "left" | "center" | "right") ?? customerApprovalSettings.rejectEmailLogoAlign ?? "left",
                        rejectEmailButtonColor: rPreset.buttonColor ?? customerApprovalSettings.rejectEmailButtonColor ?? "",
                        rejectEmailButtonTextColor: rPreset.buttonTextColor ?? customerApprovalSettings.rejectEmailButtonTextColor ?? "",
                        rejectEmailButtonAlign: (rPreset.buttonAlign as "left" | "center" | "right") ?? customerApprovalSettings.rejectEmailButtonAlign ?? "left",
                    };
                }
            }
            const aid = (customerApprovalSettings.approvalEmailPresetId ?? "").trim();
            if (aid) {
                const aPreset = getApprovalPresetById(aid);
                const currentApproveBody = (customerApprovalSettings.approveEmailBody ?? "").trim();
                if (aPreset) {
                    customerApprovalSettings = {
                        ...customerApprovalSettings,
                        approveEmailSubject:
                            customerApprovalSettings.approveEmailSubject?.trim() ||
                            aPreset.subject ||
                            customerApprovalSettings.approveEmailSubject,
                        approveEmailBody:
                            currentApproveBody && currentApproveBody !== DEFAULT_APPROVE_BODY
                                ? customerApprovalSettings.approveEmailBody
                                : aPreset.bodyHtml ?? customerApprovalSettings.approveEmailBody,
                        approveEmailFooterText:
                            customerApprovalSettings.approveEmailFooterText?.trim() ||
                            aPreset.footerText ||
                            customerApprovalSettings.approveEmailFooterText,
                        approveEmailButtonText:
                            customerApprovalSettings.approveEmailButtonText?.trim() ||
                            aPreset.buttonText ||
                            customerApprovalSettings.approveEmailButtonText,
                        approveEmailButtonUrl:
                            customerApprovalSettings.approveEmailButtonUrl?.trim() ||
                            aPreset.buttonUrl ||
                            customerApprovalSettings.approveEmailButtonUrl,
                        approveEmailHeaderTitle:
                            customerApprovalSettings.approveEmailHeaderTitle?.trim() ||
                            aPreset.headerTitle ||
                            customerApprovalSettings.approveEmailHeaderTitle ||
                            "",
                        approveEmailHeaderTitleSize:
                            customerApprovalSettings.approveEmailHeaderTitleSize?.trim() ||
                            aPreset.headerTitleSize ||
                            customerApprovalSettings.approveEmailHeaderTitleSize ||
                            "24",
                        approveEmailHeaderTitleColor:
                            customerApprovalSettings.approveEmailHeaderTitleColor?.trim() ||
                            aPreset.headerTitleColor ||
                            customerApprovalSettings.approveEmailHeaderTitleColor ||
                            "",
                        approveEmailHeaderBgColor:
                            customerApprovalSettings.approveEmailHeaderBgColor?.trim() ||
                            aPreset.headerBgColor ||
                            customerApprovalSettings.approveEmailHeaderBgColor ||
                            "",
                        approveEmailLogoAlign:
                            customerApprovalSettings.approveEmailLogoAlign ||
                            aPreset.logoAlign ||
                            customerApprovalSettings.approveEmailLogoAlign ||
                            "left",
                        approveEmailButtonColor:
                            customerApprovalSettings.approveEmailButtonColor?.trim() ||
                            aPreset.buttonColor ||
                            customerApprovalSettings.approveEmailButtonColor ||
                            "",
                        approveEmailButtonTextColor:
                            customerApprovalSettings.approveEmailButtonTextColor?.trim() ||
                            aPreset.buttonTextColor ||
                            customerApprovalSettings.approveEmailButtonTextColor ||
                            "",
                        approveEmailButtonAlign:
                            customerApprovalSettings.approveEmailButtonAlign ||
                            aPreset.buttonAlign ||
                            customerApprovalSettings.approveEmailButtonAlign ||
                            "left",
                    };
                }
            }
        }

    defaultLanguage = normalizeLangCode(defaultLanguage) || "en";
    languageOptions = ensureDefaultLanguageEnabled(languageOptions, defaultLanguage);
    formTranslations = sanitizeFormTranslations(formTranslations);
    translationsRevision = translationDocumentRevision(sanitizeStoredFormTranslations(formTranslations));

    const uiDefaultsForShop = getSettingsStoreUiStrings(defaultLanguage);
    if (
        customerApprovalSettings.loggedInCheckoutBlockedMessage.trim() ===
        BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE.trim()
    ) {
        customerApprovalSettings = {
            ...customerApprovalSettings,
            loggedInCheckoutBlockedMessage: uiDefaultsForShop.defaultLoggedInBlockedMessage,
        };
    }

    const limitedLanguageSettings = applyPlanLanguageLimitsForShop(merchantPlan, {
        defaultLanguage,
        languageOptions,
        formTranslations,
    });
    defaultLanguage = limitedLanguageSettings.defaultLanguage;
    languageOptions = limitedLanguageSettings.languageOptions;
    formTranslations = limitedLanguageSettings.formTranslations;

    const allLangs = [...CORE_LANGUAGES];

    // Non-destructive in-memory migration only — no DB write on Settings load.
    const repaired = repairEnglishPackInMemory(formTranslations, {
        defaultLanguage,
        catalogEn: DEFAULT_TRANSLATIONS_EN,
    });
    formTranslations = repaired.formTranslations;

    const translationProvider = getTranslationProviderStatus();
    const translationFormIdParam = new URL(request.url).searchParams.get("tf");

    const storeHandle = shop.replace(/\.myshopify\.com$/i, "");
    if (shop) {
        // Best-effort storefront Liquid metafield repair on Settings load.
        // Does not mutate protection mode / blockOnFailure. Failures are logged only.
        scheduleBackgroundTask(
            syncCheckoutGuardMetafield(admin, customerApprovalSettings, {
                shop,
                source: "settings_loader",
            }).then((guardSync) => {
                if (!guardSync.ok) {
                    console.warn("[Settings] checkout guard loader sync incomplete:", {
                        correlationId: guardSync.correlationId,
                        status: guardSync.status,
                        detail: guardSync.detail,
                    });
                }
            }),
        );
    }

    const { loadPersistedCheckoutProtectionUi } = await import(
        "../lib/settings-section-diagnostics.server"
    );
    let checkoutProtection: CheckoutProtectionUiData = shop
        ? await loadPersistedCheckoutProtectionUi(shop)
        : await loadPersistedCheckoutProtectionUi("__missing__");

    const destinationWarning: string | null = null;
    const destinationOk = true;
    const registrationPageDestination: RegistrationPageDestinationUi = {
        ok: true,
        warning: null,
        pageExists: false,
        pagePublished: false,
        targetsRegistrationPage: false,
    };
    const appEmbedEnabled = false;
    const themeSetupCheckAvailable = false;

    checkoutProtection = {
        ...checkoutProtection,
        authSettings: {
            postLoginRedirectPath,
            showAuthTabsOnRegistration: customerApprovalSettings.showAuthTabsOnRegistration !== false,
            destinationWarning,
            destinationOk,
        },
    };

    // Align derived intercept flags with experience mode + current protection policy (UI + metafield consistency).
    customerApprovalSettings = applyCheckoutExperienceToCas(
        customerApprovalSettings as unknown as Record<string, unknown>,
        {
            protectionMode: checkoutProtection.desiredMode,
            requireAuthentication: checkoutProtection.requireAuthentication,
            experienceMode: customerApprovalSettings.checkoutExperienceMode,
        },
    ) as CustomerApprovalSettings;

    const defaultTranslationsEnMerged = {
        ...DEFAULT_TRANSLATIONS_EN,
        ...(formTranslations.en || {}),
    };
    const discovered = {
        keys: [] as string[],
        entries: [] as DiscoveredTranslationEntry[],
        sections: [] as Array<{ id: TranslationSectionId; heading: string; entryKeys: string[] }>,
        forms: [] as TranslationFormSummary[],
        selectedFormId: translationFormIdParam,
        catalogKeyCount: 0,
        identityIssues: [] as CustomFieldIdentityIssue[],
    };

    const { durableRateLimitStatusForAdmin } = await import("../lib/rate-limit-durable.server");
    const spamProtection = durableRateLimitStatusForAdmin();

    let approvalRuleSourceFields: Array<{
        label: string;
        type: string;
        sortKey?: string | null;
        translationKey?: string | null;
        enabled?: boolean | null;
        options?: unknown;
    }> = [];
    if (shop) {
        try {
            const primaryForm = await prisma.formConfig.findFirst({
                where: { shop },
                orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
                select: { fields: true },
            });
            const rawFields = primaryForm?.fields;
            if (Array.isArray(rawFields)) {
                approvalRuleSourceFields = rawFields.flatMap((raw) => {
                    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
                    const f = raw as Record<string, unknown>;
                    return [
                        {
                            label: typeof f.label === "string" ? f.label : "",
                            type: typeof f.type === "string" ? f.type : "text",
                            sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
                            translationKey:
                                typeof f.translationKey === "string" ? f.translationKey : null,
                            enabled: f.enabled !== false,
                            options: Array.isArray(f.options) ? f.options : undefined,
                        },
                    ];
                });
            }
        } catch {
            approvalRuleSourceFields = [];
        }
    }

    const customerAccountMenuIntegration: CustomerAccountMenuIntegrationUi | null = null;

    const policyLinks = buildPrivacyPolicyLinks(process.cwd());
    const legalDocuments = loadLegalDocuments(process.cwd());
    const acceptedDpaDocument = loadAcceptedDpaDocument(process.cwd());
    let legalDpa: MerchantDpaAcceptanceStatus = {
        shop,
        currentVersion: CURRENT_DPA_VERSION,
        accepted: false,
        acceptedVersion: null,
        acceptedAt: null,
        actorId: null,
    };
    let legalDeliveries: Awaited<ReturnType<typeof listDsarDeliveriesForShop>> = [];
    if (shop) {
        try {
            const [dpaStatus, deliveries] = await Promise.all([
                getMerchantDpaAcceptanceStatus(shop),
                listDsarDeliveriesForShop({ shop, limit: 40 }),
            ]);
            legalDpa = dpaStatus;
            legalDeliveries = deliveries;
        } catch (legalErr) {
            console.warn("[Settings] legal section load failed:", legalErr);
        }
    }

    return {
        defaultLanguage,
        languageOptions,
        allLanguages: allLangs,
        formTranslations,
        translationKeys: discovered.keys,
        translationEntries: discovered.entries,
        translationSections: discovered.sections,
        translationForms: discovered.forms,
        selectedTranslationFormId: discovered.selectedFormId,
        translationCatalogKeyCount: discovered.catalogKeyCount,
        translationIdentityIssues: discovered.identityIssues || [],
        defaultTranslationsEn: defaultTranslationsEnMerged,
        defaultTranslationsByLang: DEFAULT_TRANSLATIONS_BY_LANG,
        translationProvider,
        customerApprovalSettings,
        smtpSettings,
        appSettingsUpdatedAt,
        translationsRevision,
        settingsRevision,
        settingsSectionRevisions: settingsSectionRevisionsState,
        storeDomain: storeHandle,
        merchantPlan,
        checkoutProtection,
        registrationPageDestination,
        appEmbedEnabled,
        themeSetupCheckAvailable,
        customerAccountMenuIntegration,
        spamProtection,
        approvalRuleSourceFields,
        legalDpa,
        legalDeliveries,
        policyLinks,
        legalDocuments,
        acceptedDpaDocument,
        /** Resolved after DB work — stream first paint via `<Await>` + `<Suspense>`. */
        shopMeta: shopMetaPromise,
    };
};

function mapCheckoutReadinessToUi(
    readiness: CheckoutValidationReadinessReport,
): CheckoutProtectionUiData {
    const s = readiness.desiredSettings;
    return {
        desiredMode: normalizeCheckoutProtectionMode(s.checkoutProtectionMode),
        requireAuthentication: s.checkoutRequireAuthentication !== false,
        approvedTags: s.checkoutApprovedTags ?? ["status:approved"],
        requireCompanyContact: s.checkoutRequireCompanyContact !== false,
        blockedGuestMessage:
            s.checkoutBlockedGuestMessage || DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
        blockedUnapprovedMessage:
            s.checkoutBlockedUnapprovedMessage ||
            DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
        blockedStrictB2bMessage:
            s.checkoutBlockedStrictB2bMessage || DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
        configRevision: s.checkoutConfigRevision ?? 0,
        capabilities: {
            isShopifyPlus: readiness.capabilities.shopifyPlus,
            hasCompaniesAccess: readiness.capabilities.b2bCompaniesAccessible,
            customerAccountsVersion: readiness.capabilities.customerAccountsVersion,
            supportedForStrictB2bMode: readiness.capabilities.supportedForStrictB2bMode,
            planDisplayName: readiness.capabilities.planDisplayName,
        },
        scopes: {
            hasRequiredScopes: readiness.scopes.hasRequiredScopes,
            missingScopes: readiness.scopes.missingScopes,
            checkFailed: readiness.scopes.checkFailed === true,
        },
        verifiedLive: true,
        functionInfo: {
            installed: readiness.functionInfo.installed,
            title: readiness.functionInfo.title,
            apiVersion: readiness.functionInfo.apiVersion,
        },
        remote: readiness.remote,
        eligibility: readiness.eligibility,
    };
}

export const action = async ({ request }: ActionFunctionArgs) => {
    const { session, admin } = await authenticate.admin(request);
    const shop = session?.shop || "";
    if (!shop) {
        return { error: "No shop" };
    }

    const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);

    const formData = await request.formData();
    const intent = formData.get("intent") as string;

    if (intent === "acceptDpa") {
        const confirmed =
            formData.get("confirmDpa") === "on" || formData.get("confirmDpa") === "true";
        if (!confirmed) {
            return {
                ok: false,
                intent,
                error: "Confirm the checkbox to accept the current DPA version.",
            };
        }
        const result = await recordMerchantDpaAcceptance({
            shop,
            actorId: session?.id ?? null,
            metadata: { source: "settings_legal", ui: "explicit_accept" },
        });
        if (!result.ok) {
            return { ok: false, intent, error: result.errorCode || "ACCEPT_FAILED" };
        }
        const dpa = await getMerchantDpaAcceptanceStatus(shop);
        return { ok: true, intent, dpa, alreadyAccepted: result.alreadyAccepted };
    }

    if (intent === "downloadDsar") {
        const deliveryId = String(formData.get("deliveryId") || "").trim();
        const result = await downloadDsarPackageForMerchant({
            shop,
            deliveryId,
            actorId: session?.id ?? null,
        });
        if (!result.ok || !result.json) {
            return { ok: false, error: result.errorCode || "DOWNLOAD_FAILED", intent };
        }
        return {
            ok: true,
            intent,
            deliveryId,
            packageJson: result.json,
        };
    }

    if (intent === "refreshCheckoutValidation") {
        await detectShopifyCustomerAccountsVersion(admin, shop, { forceRefresh: true }).catch(() => {});
        const readiness = await inspectCheckoutValidationReadiness(admin, shop, {
            persistSnapshot: true,
        });
        await syncSessionFeatureScopes(session, readiness.scopes.granted);
        invalidateCache(shopKey(shop, "appSettings"));
        return {
            ok: true,
            intent,
            checkoutProtection: mapCheckoutReadinessToUi(readiness),
        };
    }

    if (intent === "inspectCustomerAccountMenu") {
        const menuHandle = String(formData.get("menuHandle") || "").trim();
        const existing = await prisma.appSettings.findUnique({ where: { shop } });
        const cas =
            existing?.customerApprovalSettings &&
            typeof existing.customerApprovalSettings === "object" &&
            !Array.isArray(existing.customerApprovalSettings)
                ? (existing.customerApprovalSettings as Record<string, unknown>)
                : {};
        const registrationPath =
            typeof cas.guestCheckoutRedirectUrl === "string"
                ? cas.guestCheckoutRedirectUrl
                : "/pages/customer-registration";
        const { mapCustomerAccountMenuToUi, resolveMenuCustomerAccountsVersion } = await import(
            "../lib/settings-section-diagnostics.server"
        );
        const inspection = await inspectCustomerAccountMenuIntegration(admin, {
            shop,
            preferredHandle: menuHandle || undefined,
            registrationPath,
            customerAccountsVersion: await resolveMenuCustomerAccountsVersion(admin, shop),
        });
        await syncSessionFeatureScopes(session, inspection.grantedScopes);
        return {
            ok: inspection.ok,
            intent,
            customerAccountMenuIntegration: mapCustomerAccountMenuToUi(inspection),
        };
    }

    if (
        intent === "addRegisterToCustomerAccountMenu" ||
        intent === "removeRegisterFromCustomerAccountMenu"
    ) {
        const confirmed = String(formData.get("confirm") || "") === "1";
        const menuHandle = String(formData.get("menuHandle") || "").trim();
        const menuId = String(formData.get("menuId") || "").trim();
        const expectedFingerprint = String(formData.get("expectedFingerprint") || "").trim();
        const registerLabel = String(formData.get("registerLabel") || "Register").trim() || "Register";
        const existing = await prisma.appSettings.findUnique({ where: { shop } });
        const cas =
            existing?.customerApprovalSettings &&
            typeof existing.customerApprovalSettings === "object" &&
            !Array.isArray(existing.customerApprovalSettings)
                ? (existing.customerApprovalSettings as Record<string, unknown>)
                : {};
        const registrationPath =
            typeof cas.guestCheckoutRedirectUrl === "string"
                ? cas.guestCheckoutRedirectUrl
                : "/pages/customer-registration";
        const { mapCustomerAccountMenuToUi, resolveMenuCustomerAccountsVersion } = await import(
            "../lib/settings-section-diagnostics.server"
        );
        const customerAccountsVersion = await resolveMenuCustomerAccountsVersion(admin, shop);
        const result =
            intent === "removeRegisterFromCustomerAccountMenu"
                ? await removeRegisterLinkFromCustomerAccountMenu(admin, {
                      shop,
                      confirmed,
                      menuHandle: menuHandle || undefined,
                      menuId: menuId || undefined,
                      expectedFingerprint: expectedFingerprint || undefined,
                      registrationPath,
                  })
                : await addRegisterLinkToCustomerAccountMenu(admin, {
                      shop,
                      confirmed,
                      menuHandle: menuHandle || undefined,
                      menuId: menuId || undefined,
                      expectedFingerprint: expectedFingerprint || undefined,
                      registrationPath,
                      registerLabel,
                      customerAccountsVersion,
                  });
        const inspection = await inspectCustomerAccountMenuIntegration(admin, {
            shop,
            preferredHandle: result.menuHandle || menuHandle || undefined,
            registrationPath,
            customerAccountsVersion,
        });
        await syncSessionFeatureScopes(session, inspection.grantedScopes);
        return {
            ok: result.ok,
            intent,
            menuMutation: {
                status: result.status,
                message: result.message,
                missingScopes: result.missingScopes,
                removedCount: result.removedCount ?? null,
            },
            customerAccountMenuIntegration: mapCustomerAccountMenuToUi(inspection),
        };
    }

    if (intent === "savePostLoginRedirectPath") {
        const rawPath = String(formData.get("postLoginRedirectPath") ?? "/");
        const safePath = sanitizeSafeReturnToPath(rawPath, { fallback: "/" });
        const existingRow = await prisma.appSettings.findUnique({ where: { shop } });
        const currentCas =
            existingRow?.customerApprovalSettings &&
            typeof existingRow.customerApprovalSettings === "object" &&
            !Array.isArray(existingRow.customerApprovalSettings)
                ? (existingRow.customerApprovalSettings as Record<string, unknown>)
                : {};
        await prisma.appSettings.upsert({
            where: { shop },
            create: {
                shop,
                customerApprovalSettings: toDbJson({
                    ...currentCas,
                    postLoginRedirectPath: safePath,
                }),
            },
            update: {
                customerApprovalSettings: toDbJson({
                    ...currentCas,
                    postLoginRedirectPath: safePath,
                }),
            },
        });
        invalidateCache(shopKey(shop, "appSettings"));
        const postLoginLock = settingsLockPayload(
            await prisma.appSettings.findUnique({
                where: { shop },
                select: {
                    updatedAt: true,
                    defaultLanguage: true,
                    languageOptions: true,
                    customerApprovalSettings: true,
                    formTranslations: true,
                },
            }),
        );

        let destinationWarning: string | null = null;
        let destinationOk = true;
        try {
            let destStatus = await inspectRegistrationPageDestination(admin, safePath, shop);
            if (!destStatus.ok && destStatus.targetsRegistrationPage) {
                await ensureRegistrationStorefrontPage(admin, shop);
                destStatus = await inspectRegistrationPageDestination(admin, safePath, shop);
            }
            destinationWarning = destStatus.warning;
            destinationOk = destStatus.ok;
        } catch (destErr) {
            console.warn("[Settings] post-login destination validation failed:", destErr);
        }

        const readiness = await inspectCheckoutValidationReadiness(admin, shop, {
            persistSnapshot: false,
        });
        return {
            ok: true,
            intent,
            error: destinationOk
                ? undefined
                : destinationWarning || "Post-login destination page is missing or unpublished.",
            ...postLoginLock,
            checkoutProtection: {
                ...mapCheckoutReadinessToUi(readiness),
                authSettings: {
                    postLoginRedirectPath: safePath,
                    showAuthTabsOnRegistration: currentCas.showAuthTabsOnRegistration !== false,
                    destinationWarning,
                    destinationOk,
                },
            },
        };
    }

    if (intent === "disableCheckoutValidation") {
        const res = await disableCheckoutValidation(admin, shop);
        // Preserve experience mode; re-derive intercept for protectionMode=off (legacy storefront-only stays on).
        try {
            if (normalizeCheckoutProtectionMode(res.desiredSettings.checkoutProtectionMode) === "off") {
                const row = await prisma.appSettings.findUnique({ where: { shop } });
                const cas = parseCustomerApprovalSettings(row?.customerApprovalSettings);
                const nextCas = applyCheckoutExperienceToCas(cas, {
                    protectionMode: "off",
                    requireAuthentication: true,
                    experienceMode: normalizeCheckoutExperienceMode(cas.checkoutExperienceMode, cas),
                });
                await prisma.appSettings.upsert({
                    where: { shop },
                    create: { shop, customerApprovalSettings: toDbJson(nextCas) },
                    update: { customerApprovalSettings: toDbJson(nextCas) },
                });
                const guardSync = await syncCheckoutGuardMetafield(admin, nextCas, {
                    shop,
                    source: "disableCheckoutValidation",
                });
                if (!guardSync.ok) {
                    console.warn("[Settings] checkout guard sync after protection disable failed:", {
                        correlationId: guardSync.correlationId,
                        status: guardSync.status,
                        detail: guardSync.detail,
                    });
                }
            }
        } catch (syncErr) {
            console.warn("[Settings] experience re-derive after protection disable failed:", syncErr);
        }
        const readiness = await inspectCheckoutValidationReadiness(admin, shop, {
            persistSnapshot: true,
        });
        invalidateCache(shopKey(shop, "appSettings"));
        return {
            ok: res.ok,
            intent,
            error: res.error,
            ...settingsLockPayload(
                await prisma.appSettings.findUnique({
                    where: { shop },
                    select: {
                        updatedAt: true,
                        defaultLanguage: true,
                        languageOptions: true,
                        customerApprovalSettings: true,
                        formTranslations: true,
                    },
                }),
            ),
            checkoutProtection: mapCheckoutReadinessToUi(readiness),
        };
    }

    // Idempotent storefront Liquid metafield repair — no protection mode / revision / blockOnFailure change.
    if (intent === "resyncCheckoutGuardMetafields") {
        const row = await prisma.appSettings.findUnique({ where: { shop } });
        const cas = parseCustomerApprovalSettings(row?.customerApprovalSettings);
        const guardSync = await syncCheckoutGuardMetafield(admin, cas, {
            shop,
            source: "resyncCheckoutGuardMetafields",
        });
        const readiness = await inspectCheckoutValidationReadiness(admin, shop, {
            persistSnapshot: false,
        });
        invalidateCache(shopKey(shop, "appSettings"));
        return {
            ok: guardSync.ok,
            intent,
            error: guardSync.ok
                ? undefined
                : guardSync.detail ||
                  "Storefront checkout guard metafield synchronization failed.",
            checkoutGuardSync: summarizeCheckoutGuardSyncForUi(guardSync),
            checkoutProtection: mapCheckoutReadinessToUi(readiness),
        };
    }

    if (intent === "syncCheckoutValidation") {
        const mode = normalizeCheckoutProtectionMode(formData.get("checkoutProtectionMode"));
        const requireAuthentication = formData.get("checkoutRequireAuthentication") !== "false";
        if (!planAllowsCheckoutProtection(merchantPlan, mode)) {
            return {
                ok: false,
                intent,
                error: "Checkout Protection is not included in your Approvefy plan.",
                errorCode: "PLAN_NOT_ENTITLED",
            };
        }
        const res = await syncCheckoutValidationConfiguration(admin, shop, {
            mode,
            requireAuthentication,
            approvedTags: String(formData.get("checkoutApprovedTags") ?? "status:approved"),
            requireCompanyContact: formData.get("checkoutRequireCompanyContact") !== "false",
            blockedGuestMessage: String(formData.get("checkoutBlockedGuestMessage") ?? ""),
            blockedUnapprovedMessage: String(formData.get("checkoutBlockedUnapprovedMessage") ?? ""),
            blockedStrictB2bMessage: String(formData.get("checkoutBlockedStrictB2bMessage") ?? ""),
            confirmStrictB2bActivation: formData.get("confirmStrictB2bActivation") === "true",
        });
        // Persist checkout experience + popup copy from this tab, then derive intercept flags.
        let guardSyncResult: Awaited<ReturnType<typeof syncCheckoutGuardMetafield>> | undefined;
        // Derive storefront flags from the mode that was actually saved.
        const savedMode = normalizeCheckoutProtectionMode(
            res.desiredSettings.checkoutProtectionMode,
        );
        const refused =
            !res.ok &&
            (res.errorCode === "MISSING_VALIDATION_SCOPES" ||
                res.errorCode === "SCOPE_CHECK_FAILED" ||
                res.errorCode === "REMOTE_STATE_UNVERIFIED");
        try {
            if (!refused) {
                const row = await prisma.appSettings.findUnique({ where: { shop } });
                const cas = parseCustomerApprovalSettings(row?.customerApprovalSettings);
                const experienceMode = normalizeCheckoutExperienceMode(
                    formData.get("checkoutExperienceMode") ?? cas.checkoutExperienceMode,
                    cas,
                );
                const withExperienceFields: Record<string, unknown> = {
                    ...cas,
                    checkoutExperienceMode: experienceMode,
                };
                const popupTitle = String(formData.get("checkoutApprovalPopupTitle") ?? "").trim();
                const popupMessage = String(formData.get("checkoutApprovalPopupMessage") ?? "").trim();
                const popupPending = String(
                    formData.get("checkoutApprovalPopupPendingMessage") ?? "",
                ).trim();
                const popupRegister = String(
                    formData.get("checkoutApprovalPopupRegisterLabel") ?? "",
                ).trim();
                const popupSignIn = String(
                    formData.get("checkoutApprovalPopupSignInLabel") ?? "",
                ).trim();
                if (popupTitle) withExperienceFields.checkoutApprovalPopupTitle = popupTitle;
                if (popupMessage) {
                    withExperienceFields.checkoutApprovalPopupMessage = popupMessage;
                    withExperienceFields.loggedInCheckoutBlockedMessage = popupMessage;
                }
                if (popupPending) withExperienceFields.checkoutApprovalPopupPendingMessage = popupPending;
                if (popupRegister) withExperienceFields.checkoutApprovalPopupRegisterLabel = popupRegister;
                if (popupSignIn) withExperienceFields.checkoutApprovalPopupSignInLabel = popupSignIn;

                const nextCas = applyCheckoutExperienceToCas(withExperienceFields, {
                    protectionMode: savedMode,
                    requireAuthentication:
                        savedMode === mode
                            ? requireAuthentication
                            : res.desiredSettings.checkoutRequireAuthentication !== false,
                    experienceMode,
                });
                await prisma.appSettings.upsert({
                    where: { shop },
                    create: { shop, customerApprovalSettings: toDbJson(nextCas) },
                    update: { customerApprovalSettings: toDbJson(nextCas) },
                });
                guardSyncResult = await syncCheckoutGuardMetafield(admin, nextCas, {
                    shop,
                    source: "syncCheckoutValidation",
                });
                if (!guardSyncResult.ok) {
                    console.warn("[Settings] checkout guard sync after protection save failed:", {
                        correlationId: guardSyncResult.correlationId,
                        status: guardSyncResult.status,
                        detail: guardSyncResult.detail,
                    });
                }
            }
        } catch (syncErr) {
            console.warn("[Settings] experience re-derive after protection save failed:", syncErr);
        }
        const readiness = await inspectCheckoutValidationReadiness(admin, shop, {
            persistSnapshot: false,
        });
        invalidateCache(shopKey(shop, "appSettings"));
        const guardSummary = guardSyncResult
            ? summarizeCheckoutGuardSyncForUi(guardSyncResult)
            : undefined;
        // Validation ok + guard sync failure → still return validation ok, but surface guard status
        // so the UI does not claim full Checkout Protection save success.
        return {
            ok: res.ok,
            intent,
            error: res.error,
            errorCode: res.errorCode,
            checkoutGuardSync: guardSummary,
            ...settingsLockPayload(
                await prisma.appSettings.findUnique({
                    where: { shop },
                    select: {
                        updatedAt: true,
                        defaultLanguage: true,
                        languageOptions: true,
                        customerApprovalSettings: true,
                        formTranslations: true,
                    },
                }),
            ),
            checkoutProtection: mapCheckoutReadinessToUi(readiness),
        };
    }

    // Phase 02: return a review draft only — never persist until merchant Save.
    if (intent === "autoTranslate") {
        if (!planAllowsMultipleStorefrontLanguages(merchantPlan)) {
            return { error: "Multiple storefront languages are not available on this plan." };
        }
        const targetLang = normalizeLangCode(String(formData.get("targetLang") || ""));
        if (!targetLang) {
            return { error: "Select a language tab to auto-translate." };
        }
        try {
            const existing = await prisma.appSettings.findUnique({ where: { shop } });
            const formTranslations = sanitizeFormTranslations(existing?.formTranslations);
            const shopDefaultLang =
                normalizeLangCode(
                    (existing as { defaultLanguage?: string } | null)?.defaultLanguage || "en",
                ) || "en";
            if (targetLang === shopDefaultLang) {
                return {
                    error: "This tab is the source language. Open another language tab to auto-translate.",
                };
            }
            const sourceLang = shopDefaultLang;
            const mode = String(formData.get("translateMode") || "missing") === "outdated" ? "outdated" : "missing";
            const requestId = String(formData.get("requestId") || "").trim();
            const cas = parseCustomerApprovalSettings(existing?.customerApprovalSettings);
            const popup = readCheckoutApprovalPopupSettings(
                (existing?.customerApprovalSettings || {}) as Record<string, unknown>,
            );
            // Prefer client-provided capability from Settings loader — avoid a second Shopify readiness call.
            const accountsVersion = String(
                formData.get("customerAccountsVersion") || "unknown",
            ) as ExtendedCustomerAccountsVersion;
            const formId = String(formData.get("translationFormId") || "").trim() || null;
            const passwordCollectionAllowed = await resolveCollectRegistrationPassword(
                admin,
                shop,
                accountsVersion,
            );
            const discovered = await discoverShopTranslationContent(shop, {
                formId,
                features: {
                    showAuthTabs: cas.showAuthTabsOnRegistration !== false,
                    showCheckoutApprovalPopup: popup.showCheckoutApprovalPopup !== false,
                    passwordCollectionAllowed,
                    showPriceVisibility: cas.priceRestrictionEnabled === true,
                },
                formTranslations,
            });
            const migrated = migrateLegacyOptionKeysInPacks(
                formTranslations,
                discovered.legacyOptionMigrations,
            );
            const packs = { ...migrated.formTranslations };
            const editorJson = String(formData.get("editorTranslations") || "");
            if (editorJson) {
                try {
                    const editorPacks = JSON.parse(editorJson) as Record<string, Record<string, string>>;
                    if (editorPacks && typeof editorPacks === "object") {
                        for (const [lang, pack] of Object.entries(editorPacks)) {
                            const code = normalizeLangCode(lang);
                            if (!code || isReservedTranslationPackCode(code) || !pack || typeof pack !== "object") continue;
                            packs[code] = { ...(packs[code] || {}), ...pack };
                        }
                    }
                } catch {
                    // Ignore malformed editor overlay; saved packs remain the source of truth.
                }
            }
            const sourceStrings: Record<string, string> = {};
            for (const entry of discovered.entries) {
                const v = String(entry.sourceText || discovered.sourceDefaultsEn[entry.key] || "").trim();
                if (v) sourceStrings[entry.key] = v;
            }
            const outdatedKeys = discovered.entries
                .filter((e) =>
                    isTranslationOutdated({
                        key: e.key,
                        lang: targetLang,
                        sourceText: e.sourceText,
                        formTranslations: packs,
                    }),
                )
                .map((e) => e.key);
            const result = await buildAutoTranslateDraft({
                keys: discovered.keys,
                targetLang,
                sourceLang,
                formTranslations: packs,
                sourceStrings,
                sourceSnapshots: readSourceSnapshots(packs),
                outdatedKeys,
                mode,
            });
            return {
                success: true,
                autoTranslateDraft: true,
                alreadyTranslated: result.translatedCount === 0 && result.failedCount === 0,
                targetLang: result.targetLang,
                formId,
                draft: result.draft,
                translatedCount: result.translatedCount,
                skippedCount: result.skippedCount,
                failedCount: result.failedCount,
                partialError: result.partialError,
                requestId,
                translateMode: mode,
                // Review-before-save: no settingsUpdatedAt / DB mutation.
            };
        } catch (e) {
            console.error("Auto-translate failed:", e);
            if (e instanceof TranslationProviderError) {
                return { error: e.message };
            }
            return {
                error:
                    e instanceof Error && e.message
                        ? e.message
                        : "Auto-translation failed. Try again or edit translations manually.",
            };
        }
    }

    if (intent === "resetLanguageTranslations") {
        if (!planAllowsMultipleStorefrontLanguages(merchantPlan)) {
            return { error: "Multiple storefront languages are not available on this plan." };
        }
        const targetLang = normalizeLangCode(String(formData.get("targetLang") || ""));
        if (!targetLang) {
            return { error: "Select a language tab to reset." };
        }
        try {
            const formId = String(formData.get("translationFormId") || "").trim() || null;
            const existing = await prisma.appSettings.findUnique({ where: { shop } });
            const cas = parseCustomerApprovalSettings(existing?.customerApprovalSettings);
            const popup = readCheckoutApprovalPopupSettings(
                (existing?.customerApprovalSettings || {}) as Record<string, unknown>,
            );
            const accountsVersion = String(
                formData.get("customerAccountsVersion") || "unknown",
            ) as ExtendedCustomerAccountsVersion;
            const passwordCollectionAllowed = await resolveCollectRegistrationPassword(
                admin,
                shop,
                accountsVersion,
            );
            const discovered = await discoverShopTranslationContent(shop, {
                formId,
                features: {
                    showAuthTabs: cas.showAuthTabsOnRegistration !== false,
                    showCheckoutApprovalPopup: popup.showCheckoutApprovalPopup !== false,
                    passwordCollectionAllowed,
                    showPriceVisibility: cas.priceRestrictionEnabled === true,
                },
                formTranslations: sanitizeFormTranslations(existing?.formTranslations),
            });
            const resetKeys = discovered.entries
                .filter((e) => e.section === "form_fields" || e.key.startsWith("f_"))
                .map((e) => e.key);
            const draft = buildResetLanguageDraft({
                targetLang,
                keys: resetKeys,
                sourceDefaultsEn: discovered.sourceDefaultsEn,
            });
            return {
                success: true,
                languageResetDraft: true,
                targetLang,
                draft,
                requestId: String(formData.get("requestId") || "").trim(),
            };
        } catch (e) {
            console.error("Reset language translations failed:", e);
            return { error: "Failed to reset language translations." };
        }
    }

    if (intent === "repairFormTranslationIdentities") {
        const formId = String(formData.get("translationFormId") || "").trim();
        if (!formId) {
            return { error: "Select a form before repairing field identities." };
        }
        try {
            const row = await prisma.formConfig.findFirst({
                where: { id: formId, shop },
                select: {
                    id: true,
                    fields: true,
                    name: true,
                    formType: true,
                    isDefault: true,
                    enabled: true,
                    showProgressBar: true,
                    storefrontHeading: true,
                    storefrontDescription: true,
                    storefrontSubmitButtonText: true,
                    customerTags: true,
                },
            });
            if (!row) {
                return { error: "Form not found for this shop." };
            }
            const rawFields = Array.isArray(row.fields) ? (row.fields as unknown[]) : [];
            const fields = rawFields.filter(
                (raw): raw is Record<string, unknown> =>
                    !!raw && typeof raw === "object" && !Array.isArray(raw),
            );
            const plan = planCustomFieldIdentityRepairs(fields, { formId: row.id });
            if (!plan.changed) {
                return {
                    success: true,
                    identityRepair: true,
                    repairedCount: 0,
                    identityIssues: [],
                    message: "All custom fields already have unique translation identities.",
                };
            }
            const { updateFormConfigWithRevision } = await import("../lib/form-config-revision.server");
            const persist = await updateFormConfigWithRevision({
                shop,
                formId: row.id,
                data: {
                    name: row.name || "Registration Form",
                    formType: row.formType || "wholesale",
                    fields: plan.fields,
                    isDefault: row.isDefault === true,
                    enabled: row.enabled !== false,
                    showProgressBar: row.showProgressBar !== false,
                    storefrontHeading: row.storefrontHeading ?? null,
                    storefrontDescription: row.storefrontDescription ?? null,
                    storefrontSubmitButtonText: row.storefrontSubmitButtonText ?? null,
                    customerTags: row.customerTags,
                },
                changeSource: "save",
                changeSummary: "Repaired field translation identities",
                skipIfUnchanged: true,
            });
            if (!persist.ok) {
                return { error: persist.error || "Failed to repair field identities." };
            }
            invalidateFormFieldsCache(shop);
            invalidateCache(shopKey(shop, "appSettings"));
            invalidateCache(shopKey(shop, `formConfig:${row.id}`));
            const discovered = await discoverShopTranslationContent(shop, {
                formId: row.id,
            });
            return {
                success: true,
                identityRepair: true,
                repairedCount: plan.issues.length,
                identityIssues: discovered.identityIssues,
                translationEntries: discovered.entries,
                translationKeys: discovered.keys,
                translationSections: discovered.sections,
                message: `Repaired ${plan.issues.length} field identit${plan.issues.length === 1 ? "y" : "ies"}. Existing translations were preserved on their original keys.`,
            };
        } catch (e) {
            console.error("Identity repair failed:", e);
            return { error: "Failed to repair field identities." };
        }
    }

    if (intent === "saveTranslations") {
        const translationsJson = formData.get("formTranslations") as string;
        try {
            const parsed = translationsJson ? (JSON.parse(translationsJson) as Record<string, Record<string, string>>) : {};
            let formTranslations = sanitizeFormTranslations(parsed);
            const clientTranslationsRevision = String(formData.get("translationsRevision") || "").trim();
            const clientSettingsRevision = String(formData.get("settingsUpdatedAt") || "").trim();
            const submittedTranslations = formTranslations;
            let existing = await prisma.appSettings.findUnique({ where: { shop } });
            let saved = false;
            for (let attempt = 0; attempt < 3 && !saved; attempt++) {
                const latestTranslations = sanitizeFormTranslations(existing?.formTranslations);
                if (clientTranslationsRevision) {
                    if (isStaleTranslationRevision(sanitizeStoredFormTranslations(existing?.formTranslations), clientTranslationsRevision)) {
                        return {
                            error: "Translations were updated in another session. Reload Settings and save again.",
                        };
                    }
                } else if (isStaleSettingsRevision(existing?.updatedAt, clientSettingsRevision)) {
                    return {
                        error: "Translations were updated in another session. Reload Settings and save again.",
                    };
                }
                formTranslations = sanitizeFormTranslations(
                    mergeTranslationDocuments(latestTranslations, submittedTranslations),
                );
                const base = existing || { defaultLanguage: "en", languageOptions: [] };
                const existingLanguageOptions = sanitizeLanguageOptions(
                    Array.isArray((base as { languageOptions?: unknown }).languageOptions)
                        ? ((base as { languageOptions: Array<{ code?: string; name?: string }> }).languageOptions)
                        : [],
                );
                const cas = parseCustomerApprovalSettings(existing?.customerApprovalSettings);
                const popup = readCheckoutApprovalPopupSettings(
                    (existing?.customerApprovalSettings || {}) as Record<string, unknown>,
                );
                const accountsVersion = String(
                    formData.get("customerAccountsVersion") || "unknown",
                ) as ExtendedCustomerAccountsVersion;
                const formId = String(formData.get("translationFormId") || "").trim() || null;
                const passwordCollectionAllowed = await resolveCollectRegistrationPassword(
                    admin,
                    shop,
                    accountsVersion,
                );
                const discovered = await discoverShopTranslationContent(shop, {
                    formId,
                    features: {
                        showAuthTabs: cas.showAuthTabsOnRegistration !== false,
                        showCheckoutApprovalPopup: popup.showCheckoutApprovalPopup !== false,
                        passwordCollectionAllowed,
                        showPriceVisibility: cas.priceRestrictionEnabled === true,
                    },
                    formTranslations,
                });
                formTranslations = migrateLegacyOptionKeysInPacks(
                    formTranslations,
                    discovered.legacyOptionMigrations,
                ).formTranslations;
                const selectedLangForReview = normalizeLangCode(String(formData.get("targetLang") || "")) || "";
                const reviewedKeys = String(formData.get("reviewedKeys") || "")
                    .split(",")
                    .map((k) => k.trim())
                    .filter(Boolean);
                const skipReviewKeys = discovered.entries
                    .filter((entry) => {
                        const outdated = isTranslationOutdated({
                            key: entry.key,
                            lang: selectedLangForReview,
                            sourceText: entry.sourceText,
                            formTranslations: latestTranslations,
                        });
                        return outdated && !reviewedKeys.includes(entry.key);
                    })
                    .map((entry) => entry.key);
                formTranslations = applyTranslationReviewOnSave({
                    formTranslations,
                    langs: existingLanguageOptions.map((option) => option.code),
                    selectedLang: selectedLangForReview,
                    currentSources: discovered.sourceDefaultsEn,
                    skipKeys: skipReviewKeys,
                });
                const limited = applyPlanLanguageLimitsForShop(merchantPlan, {
                    defaultLanguage: (base as { defaultLanguage?: string }).defaultLanguage || "en",
                    languageOptions: existingLanguageOptions,
                    formTranslations,
                });
                formTranslations = limited.formTranslations;
                if (existing) {
                    const locked = await prisma.appSettings.updateMany({
                        where: { shop, updatedAt: existing.updatedAt },
                        data: { formTranslations, updatedAt: new Date() },
                    });
                    if (optimisticLockHeld(locked.count)) {
                        saved = true;
                        break;
                    }
                    existing = await prisma.appSettings.findUnique({ where: { shop } });
                    continue;
                }
                await prisma.appSettings.create({
                    data: {
                        shop,
                        defaultLanguage: (base as { defaultLanguage?: string }).defaultLanguage || "en",
                        languageOptions: (base as { languageOptions?: unknown }).languageOptions || [],
                        formTranslations,
                    },
                });
                saved = true;
            }
            if (!saved) {
                return {
                    error: "Translations were updated in another session. Reload Settings and save again.",
                };
            }
            invalidateCache(shopKey(shop, "appSettings"));
            const snapshotPublish = await publishStorefrontFormSnapshotSafe(admin, shop);
            if (!snapshotPublish.ok) {
                console.warn("[Settings] storefront form snapshot publish failed:", snapshotPublish.error);
            }
            const fresh = await prisma.appSettings.findUnique({
                where: { shop },
                select: {
                    updatedAt: true,
                    defaultLanguage: true,
                    languageOptions: true,
                    customerApprovalSettings: true,
                    formTranslations: true,
                },
            });
            const lock = settingsLockPayload(fresh);
            return {
                success: true,
                translationsSaved: true,
                formTranslations,
                settingsUpdatedAt: lock.settingsUpdatedAt,
                translationsRevision: translationDocumentRevision(
                    sanitizeStoredFormTranslations(fresh?.formTranslations ?? formTranslations),
                ),
                settingsRevision: lock.settingsRevision,
                settingsSectionRevisions: lock.settingsSectionRevisions,
                storefrontSnapshotPublished: snapshotPublish.ok === true,
                storefrontSnapshotError: snapshotPublish.ok ? null : snapshotPublish.error,
            };
        } catch (e) {
            console.error("Translations save failed:", e);
            return { error: "Failed to save translations" };
        }
    }

    if (intent !== "save") {
        return { error: "Invalid request" };
    }

    let existingRow = await prisma.appSettings.findUnique({ where: { shop } });
    const clientSectionRevisions = parseSettingsSectionRevisions(formData.get("settingsSectionRevisions"));
    const dirtySettingsSections = parseDirtySettingsSections(formData.get("dirtySettingsSections"));
    const clientSettingsRevision = String(formData.get("settingsRevision") || "").trim();
    const clientTranslationsRevision = String(formData.get("translationsRevision") || "").trim();
    const translationsDirty = String(formData.get("translationsDirty") || "") === "1";
    const hasSectionLock = Object.keys(clientSectionRevisions).length > 0;
    if (hasSectionLock) {
        if (staleDirtySettingsSections(existingRow, clientSectionRevisions, dirtySettingsSections).length > 0) {
            return {
                error: "Settings were updated in another session. Reload Settings and save again.",
            };
        }
    } else if (clientSettingsRevision && settingsDocumentRevision(existingRow) !== clientSettingsRevision) {
        return {
            error: "Settings were updated in another session. Reload Settings and save again.",
        };
    }
    if (
        translationsDirty &&
        clientTranslationsRevision &&
        isStaleTranslationRevision(
            sanitizeStoredFormTranslations(existingRow?.formTranslations),
            clientTranslationsRevision,
        )
    ) {
        return {
            error: "Settings were updated in another session. Reload Settings and save again.",
        };
    }

    const defaultLanguage = (formData.get("defaultLanguage") as string) || "en";
    let themeSettings: ThemeSettings = THEME_DEFAULTS;
    const rawTheme = formData.get("themeSettings") as string | null;
    if (rawTheme && rawTheme.length > 0) {
        try {
            themeSettings = normalizeThemeSettings(JSON.parse(rawTheme) as unknown);
        } catch {
            themeSettings = THEME_DEFAULTS;
        }
    } else if (existingRow?.themeSettings) {
        try {
            themeSettings = normalizeThemeSettings(existingRow.themeSettings);
        } catch {
            themeSettings = THEME_DEFAULTS;
        }
    }
    let customCss = "";
    const rawCustomCss = formData.get("customCss");
    if (rawCustomCss !== null && typeof rawCustomCss === "string") {
        customCss = rawCustomCss;
    } else if (typeof existingRow?.customCss === "string") {
        customCss = existingRow.customCss;
    }
    const enabledCodes = formData.getAll("languageEnabled[]") as string[];
    const customLangCodes = formData.getAll("customLangCode[]") as string[];
    const customLangNames = formData.getAll("customLangName[]") as string[];
    let formTranslations: Record<string, Record<string, string>> | undefined;
    try {
        const translationsJson = formData.get("formTranslations") as string | null;
        if (translationsJson && typeof translationsJson === "string") {
            const parsed = JSON.parse(translationsJson);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) formTranslations = parsed as Record<string, Record<string, string>>;
        }
    } catch {
        formTranslations = undefined;
    }

    const coreByCode = new Map(CORE_LANGUAGES.map((l) => [l.code, l]));
    const customByCode = new Map<string, string>();
    customLangCodes.forEach((code, i) => {
        const c = normalizeCustomLanguageCode(code);
        if (!c || !isValidCustomLanguageCode(c)) return;
        customByCode.set(c, (customLangNames[i] || code).trim() || c);
    });

    let languageOptions: LanguageOption[] = enabledCodes
        .map((code) => {
            const c = normalizeLangCode(code);
            const fromCore = coreByCode.get(c);
            if (fromCore) return fromCore;
            const customName = customByCode.get(c);
            if (customName) return { code: c, name: customName };
            return null;
        })
        .filter((l): l is LanguageOption => !!l);
    languageOptions = ensureDefaultLanguageEnabled(
        sanitizeLanguageOptions(languageOptions),
        defaultLanguage,
    );
    const limitedLanguageSettings = applyPlanLanguageLimitsForShop(merchantPlan, {
        defaultLanguage: normalizeLangCode(defaultLanguage) || "en",
        languageOptions,
        formTranslations:
            formTranslations && typeof formTranslations === "object" && !Array.isArray(formTranslations)
                ? sanitizeFormTranslations(
                      mergeTranslationDocuments(
                          sanitizeFormTranslations(existingRow?.formTranslations),
                          sanitizeFormTranslations(formTranslations),
                      ),
                  )
                : sanitizeFormTranslations(existingRow?.formTranslations),
    });
    languageOptions = limitedLanguageSettings.languageOptions;
    const safeDefaultLanguage = limitedLanguageSettings.defaultLanguage;
    formTranslations = limitedLanguageSettings.formTranslations;
    if (formTranslations && typeof formTranslations === "object") {
        try {
            const discoveredForSave = await discoverShopTranslationContent(shop, {
                formTranslations,
            });
            formTranslations = migrateLegacyReviewSnapshots(
                formTranslations,
                languageOptions.map((option) => option.code),
            );
            formTranslations = writeSourceSnapshots(
                formTranslations,
                discoveredForSave.sourceDefaultsEn,
            );
        } catch (snapshotErr) {
            console.warn("[Settings] translation source snapshot write skipped:", snapshotErr);
        }
    }

    let customerApprovalSettings: CustomerApprovalSettings | undefined;
    const rawCas = formData.get("customerApprovalSettings") as string | null;
    if (rawCas && typeof rawCas === "string") {
        try {
            const parsed = JSON.parse(rawCas) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                const o = parsed as Record<string, unknown>;
                const afterSubmitIncoming = o.afterSubmit === "redirect" ? "redirect" : "message";
                const behaviorIncoming =
                    normalizeAfterRegistrationBehavior(o.afterRegistrationBehavior) ??
                    resolveAfterRegistrationBehavior({
                        afterSubmit: afterSubmitIncoming,
                        afterRegistrationBehavior: o.afterRegistrationBehavior,
                    });
                customerApprovalSettings = {
                    approvalMode:
                        o.approvalMode === "auto"
                            ? "auto"
                            : o.approvalMode === "conditional"
                              ? "conditional"
                              : "manual",
                    automaticApprovalRules:
                        sanitizeAutomaticApprovalRules(o.automaticApprovalRules) ??
                        emptyAutomaticApprovalRules(),
                    approvedTag:
                        typeof o.approvedTag === "string" && o.approvedTag.trim()
                            ? o.approvedTag.trim()
                            : CUSTOMER_APPROVAL_DEFAULTS.approvedTag,
                    afterSubmit: afterSubmitIncoming,
                    afterRegistrationBehavior: behaviorIncoming,
                    redirectUrl: typeof o.redirectUrl === "string" ? o.redirectUrl : "",
                    successMessage:
                        typeof o.successMessage === "string"
                            ? sanitizeMerchantHtml(o.successMessage)
                            : CUSTOMER_APPROVAL_DEFAULTS.successMessage,
                    pendingRegistrationScreenTitle:
                        typeof o.pendingRegistrationScreenTitle === "string"
                            ? o.pendingRegistrationScreenTitle.trim()
                            : CUSTOMER_APPROVAL_DEFAULTS.pendingRegistrationScreenTitle,
                    pendingRegistrationScreenMessage:
                        typeof o.pendingRegistrationScreenMessage === "string"
                            ? o.pendingRegistrationScreenMessage.trim()
                            : CUSTOMER_APPROVAL_DEFAULTS.pendingRegistrationScreenMessage,
                    appearanceTemplateId: getAppearanceTemplateId(o.appearanceTemplateId),
                    redirectGuestsFromCheckout: readStorefrontRedirectBooleanSetting(
                        o,
                        "redirectGuestsFromCheckout",
                    ),
                    guestCheckoutRedirectUrl:
                        typeof o.guestCheckoutRedirectUrl === "string"
                            ? o.guestCheckoutRedirectUrl
                            : CUSTOMER_APPROVAL_DEFAULTS.guestCheckoutRedirectUrl,
                    blockLoggedInWithoutApprovedTag: readStorefrontRedirectBooleanSetting(
                        o,
                        "blockLoggedInWithoutApprovedTag",
                    ),
                    loggedInCheckoutBlockedMessage:
                        typeof o.loggedInCheckoutBlockedMessage === "string" && o.loggedInCheckoutBlockedMessage.trim()
                            ? o.loggedInCheckoutBlockedMessage.trim()
                            : CUSTOMER_APPROVAL_DEFAULTS.loggedInCheckoutBlockedMessage,
                    checkoutExperienceMode: normalizeCheckoutExperienceMode(
                        o.checkoutExperienceMode,
                        o,
                    ),
                    postLoginRedirectPath: sanitizeSafeReturnToPath(
                        typeof o.postLoginRedirectPath === "string" ? o.postLoginRedirectPath : "/",
                        { fallback: "/" },
                    ),
                    ...readCheckoutApprovalPopupSettings(o),
                    showAuthTabsOnRegistration:
                        typeof o.showAuthTabsOnRegistration === "boolean"
                            ? o.showAuthTabsOnRegistration
                            : CUSTOMER_APPROVAL_DEFAULTS.showAuthTabsOnRegistration,
                    customerAccountExperience: resolveCustomerAccountExperience(o),
                    redirectSignInLinksToFormPage: readStorefrontRedirectBooleanSetting(
                        o,
                        "redirectSignInLinksToFormPage",
                    ),
                    ...readPriceVisibilitySettings(o),
                    emailOnReject: o.emailOnReject === true,
                    rejectionEmailPresetId: typeof o.rejectionEmailPresetId === "string" ? o.rejectionEmailPresetId.trim() : "",
                    rejectEmailSubject: typeof o.rejectEmailSubject === "string" ? o.rejectEmailSubject : DEFAULT_REJECT_SUBJECT,
                    rejectEmailBody: typeof o.rejectEmailBody === "string" ? o.rejectEmailBody : DEFAULT_REJECT_BODY,
                    rejectEmailLogoUrl: typeof o.rejectEmailLogoUrl === "string" ? o.rejectEmailLogoUrl : "",
                    rejectEmailLogoSize: typeof o.rejectEmailLogoSize === "string" && o.rejectEmailLogoSize ? o.rejectEmailLogoSize : "200",
                    rejectEmailHeaderTitle: typeof o.rejectEmailHeaderTitle === "string" ? o.rejectEmailHeaderTitle : "",
                    rejectEmailHeaderTitleSize: typeof o.rejectEmailHeaderTitleSize === "string" && o.rejectEmailHeaderTitleSize ? o.rejectEmailHeaderTitleSize : "24",
                    rejectEmailHeaderTitleColor: typeof o.rejectEmailHeaderTitleColor === "string" ? o.rejectEmailHeaderTitleColor : "",
                    rejectEmailHeaderBgColor: typeof o.rejectEmailHeaderBgColor === "string" ? o.rejectEmailHeaderBgColor : "",
                    rejectEmailLogoAlign: (o.rejectEmailLogoAlign === "center" || o.rejectEmailLogoAlign === "right") ? o.rejectEmailLogoAlign : "left",
                    rejectEmailButtonText: typeof o.rejectEmailButtonText === "string" ? o.rejectEmailButtonText : "",
                    rejectEmailButtonUrl: typeof o.rejectEmailButtonUrl === "string" ? o.rejectEmailButtonUrl : "",
                    rejectEmailButtonColor: typeof o.rejectEmailButtonColor === "string" ? o.rejectEmailButtonColor : "",
                    rejectEmailButtonTextColor: typeof o.rejectEmailButtonTextColor === "string" ? o.rejectEmailButtonTextColor : "",
                    rejectEmailButtonAlign: (o.rejectEmailButtonAlign === "center" || o.rejectEmailButtonAlign === "right") ? o.rejectEmailButtonAlign : "left",
                    rejectEmailFooterText: typeof o.rejectEmailFooterText === "string" ? o.rejectEmailFooterText : "",
                    rejectEmailShowPoweredBy: o.rejectEmailShowPoweredBy !== false,
                    emailOnApprove: o.emailOnApprove === true,
                    approveEmailSubject: typeof o.approveEmailSubject === "string" ? o.approveEmailSubject : DEFAULT_APPROVE_SUBJECT,
                    approveEmailBody: typeof o.approveEmailBody === "string" ? o.approveEmailBody : DEFAULT_APPROVE_BODY,
                    approveEmailLogoUrl: typeof o.approveEmailLogoUrl === "string" ? o.approveEmailLogoUrl : "",
                    approveEmailLogoSize: typeof o.approveEmailLogoSize === "string" && o.approveEmailLogoSize ? o.approveEmailLogoSize : "200",
                    approveEmailHeaderTitle: typeof o.approveEmailHeaderTitle === "string" ? o.approveEmailHeaderTitle : "",
                    approveEmailHeaderTitleSize: typeof o.approveEmailHeaderTitleSize === "string" && o.approveEmailHeaderTitleSize ? o.approveEmailHeaderTitleSize : "24",
                    approveEmailHeaderTitleColor: typeof o.approveEmailHeaderTitleColor === "string" ? o.approveEmailHeaderTitleColor : "",
                    approveEmailHeaderBgColor: typeof o.approveEmailHeaderBgColor === "string" ? o.approveEmailHeaderBgColor : "",
                    approveEmailLogoAlign: (o.approveEmailLogoAlign === "center" || o.approveEmailLogoAlign === "right") ? o.approveEmailLogoAlign : "left",
                    approveEmailButtonText: typeof o.approveEmailButtonText === "string" ? o.approveEmailButtonText : "",
                    approveEmailButtonUrl: typeof o.approveEmailButtonUrl === "string" ? o.approveEmailButtonUrl : "",
                    approveEmailButtonColor: typeof o.approveEmailButtonColor === "string" ? o.approveEmailButtonColor : "",
                    approveEmailButtonTextColor: typeof o.approveEmailButtonTextColor === "string" ? o.approveEmailButtonTextColor : "",
                    approveEmailButtonAlign: (o.approveEmailButtonAlign === "center" || o.approveEmailButtonAlign === "right") ? o.approveEmailButtonAlign : "left",
                    approveEmailFooterText: typeof o.approveEmailFooterText === "string" ? o.approveEmailFooterText : "",
                    approveEmailShowPoweredBy: o.approveEmailShowPoweredBy !== false,
                    approvalEmailPresetId: typeof o.approvalEmailPresetId === "string" ? o.approvalEmailPresetId.trim() : "",
                    ...readPersistedEmailExtensions(o),
                };
            }
        } catch {
            // ignore invalid JSON
        }
    }
    let settingsToPersist = {
        ...(customerApprovalSettings ?? CUSTOMER_APPROVAL_DEFAULTS),
        ...readPriceVisibilitySettings(customerApprovalSettings ?? CUSTOMER_APPROVAL_DEFAULTS),
    };
    {
        const mode = settingsToPersist.approvalMode;
        const sanitizedRules =
            sanitizeAutomaticApprovalRules(settingsToPersist.automaticApprovalRules) ??
            emptyAutomaticApprovalRules();
        settingsToPersist = {
            ...settingsToPersist,
            approvalMode:
                mode === "auto" ? "auto" : mode === "conditional" ? "conditional" : "manual",
            automaticApprovalRules: {
                ...sanitizedRules,
                enabled: mode === "conditional",
            },
        };
    }

    let previousCasForBasic: Record<string, unknown> | null = null;
    const rawPrevCas = existingRow?.customerApprovalSettings;
    if (rawPrevCas && typeof rawPrevCas === "object" && !Array.isArray(rawPrevCas)) {
        previousCasForBasic = rawPrevCas as Record<string, unknown>;
    } else if (typeof rawPrevCas === "string") {
        previousCasForBasic = parseCustomerApprovalSettings(rawPrevCas);
    }
    if (merchantPlan === "basic") {
        settingsToPersist = mergeIncomingApprovalSettingsForBasicSave(
            settingsToPersist as unknown as Record<string, unknown>,
            previousCasForBasic,
        ) as CustomerApprovalSettings;
    }

    // Keep Step 3 / Step 4 onboarding flags — Settings form JSON does not include them.
    settingsToPersist = withPreservedOnboardingFlags(
        settingsToPersist as unknown as Record<string, unknown>,
        previousCasForBasic,
    ) as CustomerApprovalSettings;
    settingsToPersist = preserveEmailConfiguration(
        settingsToPersist as unknown as Record<string, unknown>,
        previousCasForBasic,
    ) as CustomerApprovalSettings;

    // Derive storefront intercept flags from experience mode + native protection policy.
    const { settings: b2bForExperience } = await getB2bAccessSettingsForShop(shop);
    settingsToPersist = applyCheckoutExperienceToCas(
        settingsToPersist as unknown as Record<string, unknown>,
        {
            protectionMode: normalizeCheckoutProtectionMode(b2bForExperience.checkoutProtectionMode),
            requireAuthentication: b2bForExperience.checkoutRequireAuthentication !== false,
            experienceMode: settingsToPersist.checkoutExperienceMode,
        },
    ) as CustomerApprovalSettings;

    // Same-store post-registration redirect + keep afterRegistrationBehavior in sync.
    {
        const redirectSanitized = sanitizeRegistrationRedirectForResponse(
            settingsToPersist.afterSubmit,
            settingsToPersist.redirectUrl,
            { allowedHosts: [shop, shop.replace(/\.myshopify\.com$/i, "")] },
        );
        const nextBehavior = resolveAfterRegistrationBehavior({
            afterSubmit: redirectSanitized.afterSubmit,
            afterRegistrationBehavior:
                redirectSanitized.afterSubmit === "redirect"
                    ? "redirect"
                    : settingsToPersist.afterRegistrationBehavior === "redirect"
                      ? "status"
                      : settingsToPersist.afterRegistrationBehavior,
        });
        settingsToPersist = {
            ...settingsToPersist,
            afterSubmit: redirectSanitized.afterSubmit,
            redirectUrl: redirectSanitized.redirectUrl,
            afterRegistrationBehavior: nextBehavior,
            successMessage: sanitizeMerchantHtml(settingsToPersist.successMessage || ""),
            pendingRegistrationScreenTitle: (settingsToPersist.pendingRegistrationScreenTitle || "").trim(),
            pendingRegistrationScreenMessage: (
                settingsToPersist.pendingRegistrationScreenMessage || ""
            ).trim(),
        };
    }

    function isValidGuestCheckoutRedirectUrl(s: string): boolean {
        const t = s.trim();
        if (!t) return false;
        if (t.startsWith("/") && !t.startsWith("//")) return true;
        try {
            const u = new URL(t);
            return u.protocol === "http:" || u.protocol === "https:";
        } catch {
            return false;
        }
    }
    if (experienceRequiresRegistrationDestination(settingsToPersist.checkoutExperienceMode)) {
        const u = (settingsToPersist.guestCheckoutRedirectUrl ?? "").trim();
        if (!isValidGuestCheckoutRedirectUrl(u)) {
            return {
                error: "Enter a valid registration page URL (https://... or a path like /pages/customer-registration) when using the approval popup or redirect checkout experience.",
            };
        }
        try {
            const destStatus = await inspectRegistrationPageDestination(
                admin,
                u || "/pages/customer-registration",
                shop,
            );
            if (destStatus.targetsRegistrationPage && !destStatus.ok) {
                await ensureRegistrationStorefrontPage(admin, shop);
                const healed = await inspectRegistrationPageDestination(
                    admin,
                    u || "/pages/customer-registration",
                    shop,
                );
                if (!healed.ok) {
                    return {
                        error:
                            healed.warning ||
                            "Registration destination page is missing or unpublished. Publish /pages/customer-registration before enabling the popup or redirect experience.",
                    };
                }
            }
        } catch (destErr) {
            console.warn("[Settings] registration destination validation failed:", destErr);
        }
    }
    {
        const experience = resolveCustomerAccountExperience(
            settingsToPersist as unknown as Record<string, unknown>,
        );
        const synced = applyCustomerAccountExperienceToSettings(
            settingsToPersist as unknown as Record<string, unknown>,
            experience,
        );
        settingsToPersist = {
            ...settingsToPersist,
            customerAccountExperience: experience,
            redirectSignInLinksToFormPage: synced.redirectSignInLinksToFormPage === true,
        };
    }
    if (settingsToPersist.redirectSignInLinksToFormPage) {
        const u = (settingsToPersist.guestCheckoutRedirectUrl ?? "").trim();
        if (!isValidGuestCheckoutRedirectUrl(u)) {
            return {
                error: "Enter a valid registration form page URL when redirecting customer account / sign-in links.",
            };
        }
        // Soft availability check — preference may stay enabled; storefront skips redirect when unavailable.
        try {
            const accountDest = await inspectRegistrationPageDestination(
                admin,
                u || "/pages/customer-registration",
                shop,
            );
            settingsToPersist = {
                ...settingsToPersist,
                registrationDestinationAvailable:
                    !accountDest.targetsRegistrationPage || accountDest.ok,
            };
        } catch (accountDestErr) {
            console.warn("[Settings] account-icon destination availability check failed:", accountDestErr);
            settingsToPersist = {
                ...settingsToPersist,
                registrationDestinationAvailable: true,
            };
        }
    } else {
        settingsToPersist = {
            ...settingsToPersist,
            registrationDestinationAvailable: true,
        };
    }

    const logoUrl = (settingsToPersist.rejectEmailLogoUrl ?? "").trim();
    if (logoUrl && isSvgLogoUrl(logoUrl)) {
        return { error: "Rejection email logo URL must be PNG, JPG or WebP only. SVG is not allowed." };
    }
    if (logoUrl && !isAllowedLogoUrl(logoUrl)) {
        return { error: "Rejection email logo URL must be a PNG, JPG or WebP image link." };
    }
    const approveLogoUrl = (settingsToPersist.approveEmailLogoUrl ?? "").trim();
    if (approveLogoUrl && isSvgLogoUrl(approveLogoUrl)) {
        return { error: "Approval email logo URL must be PNG, JPG or WebP only. SVG is not allowed." };
    }
    if (approveLogoUrl && !isAllowedLogoUrl(approveLogoUrl)) {
        return { error: "Approval email logo URL must be a PNG, JPG or WebP image link." };
    }
    if (settingsToPersist.emailBranding) {
        const brandingError = validateEmailBranding(settingsToPersist.emailBranding);
        if (brandingError) return { error: brandingError };
    }

    let smtpHost = (formData.get("smtpHost") as string)?.trim() ?? "";
    const smtpPort = parseInt((formData.get("smtpPort") as string) || "587", 10) || 587;
    const smtpSecure = formData.get("smtpSecure") === "true" || formData.get("smtpSecure") === "on";
    let smtpUser = (formData.get("smtpUser") as string)?.trim() ?? "";
    const smtpPassword = (formData.get("smtpPassword") as string) || "";
    const smtpFromEmail = (formData.get("smtpFromEmail") as string)?.trim() ?? "";
    const smtpFromName = (formData.get("smtpFromName") as string)?.trim() ?? "";
    const emailProvider = parseEmailDeliveryProvider(formData.get("emailProvider"));

    // Infer Gmail SMTP when From email is Gmail but host was not filled (so save is not skipped)
    if (smtpFromEmail && /@gmail\.com$/i.test(smtpFromEmail) && !smtpHost) {
        smtpHost = "smtp.gmail.com";
        if (!smtpUser) smtpUser = smtpFromEmail;
    }

    if (smtpHost) {
        const smtpCheck = await assertSafePublicSmtpHost(smtpHost, smtpPort);
        if (!smtpCheck.ok) return { error: smtpCheck.error };
    }

    try {
        const languageDirty =
            dirtySettingsSections.length === 0 || dirtySettingsSections.includes("language");
        const persistTranslations = translationsDirty || languageDirty;
        let saved = false;
        for (let attempt = 0; attempt < 3 && !saved; attempt++) {
            if (attempt > 0) {
                existingRow = await prisma.appSettings.findUnique({ where: { shop } });
            }
            if (hasSectionLock) {
                if (staleDirtySettingsSections(existingRow, clientSectionRevisions, dirtySettingsSections).length > 0) {
                    return {
                        error: "Settings were updated in another session. Reload Settings and save again.",
                    };
                }
            } else if (clientSettingsRevision && settingsDocumentRevision(existingRow) !== clientSettingsRevision) {
                return {
                    error: "Settings were updated in another session. Reload Settings and save again.",
                };
            }
            if (
                persistTranslations &&
                clientTranslationsRevision &&
                isStaleTranslationRevision(
                    sanitizeStoredFormTranslations(existingRow?.formTranslations),
                    clientTranslationsRevision,
                )
            ) {
                return {
                    error: "Settings were updated in another session. Reload Settings and save again.",
                };
            }

            const mergedCas = mergeSettingsSectionsForSave({
                latestCas: existingRow?.customerApprovalSettings,
                incomingCas: settingsToPersist as unknown as Record<string, unknown>,
                dirtySections: dirtySettingsSections,
            });
            if (
                dirtySettingsSections.length === 0 ||
                dirtySettingsSections.includes("store") ||
                dirtySettingsSections.includes("checkout")
            ) {
                if (
                    Object.prototype.hasOwnProperty.call(
                        settingsToPersist as unknown as Record<string, unknown>,
                        "registrationDestinationAvailable",
                    )
                ) {
                    mergedCas.registrationDestinationAvailable = (
                        settingsToPersist as unknown as Record<string, unknown>
                    ).registrationDestinationAvailable;
                }
            }
            const preservedCas = withPreservedOnboardingFlags(
                mergedCas,
                existingRow?.customerApprovalSettings &&
                    typeof existingRow.customerApprovalSettings === "object" &&
                    !Array.isArray(existingRow.customerApprovalSettings)
                    ? (existingRow.customerApprovalSettings as Record<string, unknown>)
                    : null,
            );
            settingsToPersist = withOnboardingSettingsSaved(preservedCas) as CustomerApprovalSettings;
            const customerApprovalJson = toDbJson(settingsToPersist as unknown as Record<string, unknown>);

            const writeLanguage = languageDirty;
            const nextDefaultLanguage = writeLanguage
                ? safeDefaultLanguage
                : existingRow?.defaultLanguage || safeDefaultLanguage;
            const nextLanguageOptions = writeLanguage
                ? languageOptions
                : Array.isArray(existingRow?.languageOptions)
                  ? existingRow.languageOptions
                  : languageOptions;
            const clientSentTheme = Boolean(rawTheme && rawTheme.length > 0);
            const clientSentCss = rawCustomCss !== null && typeof rawCustomCss === "string";
            const nextThemeSettings = clientSentTheme
                ? themeSettings
                : existingRow?.themeSettings
                  ? normalizeThemeSettings(existingRow.themeSettings)
                  : themeSettings;
            const nextCustomCss = clientSentCss
                ? customCss
                : typeof existingRow?.customCss === "string"
                  ? existingRow.customCss
                  : customCss;
            const nextFormTranslations = persistTranslations
                ? formTranslations
                : existingRow?.formTranslations;

            const updatePayload: {
                defaultLanguage: string;
                languageOptions: ReturnType<typeof toDbJson>;
                updatedAt: Date;
                customCss: string;
                themeSettings: ReturnType<typeof toDbJson>;
                formTranslations?: ReturnType<typeof toDbJson>;
                customerApprovalSettings?: ReturnType<typeof toDbJson>;
            } = {
                defaultLanguage: nextDefaultLanguage,
                languageOptions: toDbJson(nextLanguageOptions),
                updatedAt: new Date(),
                customCss: nextCustomCss,
                themeSettings: toDbJson(nextThemeSettings),
                customerApprovalSettings: customerApprovalJson,
            };
            if (persistTranslations && nextFormTranslations && typeof nextFormTranslations === "object") {
                updatePayload.formTranslations = toDbJson(nextFormTranslations);
            }
            if (existingRow) {
                const locked = await prisma.appSettings.updateMany({
                    where: { shop, updatedAt: existingRow.updatedAt },
                    data: updatePayload,
                });
                if (optimisticLockHeld(locked.count)) {
                    saved = true;
                    break;
                }
                continue;
            }
            await prisma.appSettings.create({
                data: {
                    shop,
                    defaultLanguage: nextDefaultLanguage,
                    languageOptions: toDbJson(nextLanguageOptions),
                    formTranslations: nextFormTranslations ? toDbJson(nextFormTranslations) : undefined,
                    customCss: nextCustomCss,
                    themeSettings: toDbJson(nextThemeSettings),
                    customerApprovalSettings: customerApprovalJson,
                },
            });
            saved = true;
        }
        if (!saved) {
            return {
                error: "Settings were updated in another session. Reload Settings and save again.",
            };
        }
        invalidateCustomerApprovalModeCache(shop);
        invalidateCache(shopKey(shop, "appSettings"));
        invalidateCache(shopKey(shop, "registrationAfterSubmit"));
        invalidateCache(shopKey(shop, "approvalMode"));
        invalidateCache(shopKey(shop, "approvedTags"));
        try {
            schedulePriceVisibilityStorefrontSync(admin, shop, settingsToPersist);
        } catch (priceVisErr) {
            console.warn("[Settings] price visibility sync failed:", priceVisErr);
        }
        try {
            const guardSync = await syncCheckoutGuardMetafield(admin, settingsToPersist, {
                shop,
                source: "settings_main_save",
            });
            if (!guardSync.ok) {
                console.warn("[Settings] checkout guard metafield sync failed:", {
                    correlationId: guardSync.correlationId,
                    status: guardSync.status,
                    detail: guardSync.detail,
                });
            }
        } catch (guardErr) {
            console.warn("[Settings] checkout guard metafield sync failed:", guardErr);
        }
        try {
            const guardPayload = checkoutGuardPayloadFromSettings(settingsToPersist);
            await syncAppEmbedCheckoutGuardSettings(admin, guardPayload);
        } catch (embedGuardErr) {
            console.warn("[Settings] app embed guard settings sync failed:", embedGuardErr);
        }
        try {
            await syncCheckoutGuardThemeFiles(admin, settingsToPersist, {
                shop,
                accessToken: session.accessToken,
            });
        } catch (themeGuardErr) {
            console.warn("[Settings] checkout guard theme sync failed:", themeGuardErr);
        }
        try {
            // Registration page availability is independent of account-icon / guest-checkout redirects.
            // Never unpublish on redirectSignInLinksToFormPage=false (that caused storefront 404 → home bounce).
            await ensureRegistrationStorefrontPage(admin, shop);
        } catch (visibilityErr) {
            console.warn("[Settings] registration page visibility sync failed:", visibilityErr);
        }
        if (merchantPlan !== "basic") {
            const smtpDeferred = formData.get("smtpDeferred") === "1";
            if (!smtpDeferred && smtpHost && smtpFromEmail) {
                await upsertSmtpSettings(shop, {
                    host: smtpHost,
                    port: smtpPort,
                    secure: smtpSecure,
                    user: smtpUser || undefined,
                    password: smtpPassword || undefined,
                    fromEmail: smtpFromEmail,
                    fromName: smtpFromName || undefined,
                });
            }
            if (!smtpDeferred && emailProvider) {
                if (emailProvider === "smtp") {
                    const smtpReady = Boolean((await getSmtpSettings(shop))?.host && (await getSmtpSettings(shop))?.fromEmail);
                    if (!smtpReady) {
                        return { error: "Custom SMTP is selected but the server details are incomplete." };
                    }
                }
                await upsertEmailDeliveryProvider(shop, emailProvider);
            }
            // Store subject + body in email_template so loader can read last-saved template and infer preset if needed
            await upsertRejectionTemplate(shop, {
                subject: settingsToPersist.rejectEmailSubject,
                bodyHtml: settingsToPersist.rejectEmailBody,
            });
            await upsertApprovalTemplate(shop, {
                subject: settingsToPersist.approveEmailSubject,
                bodyHtml: settingsToPersist.approveEmailBody,
            });
        }
        const snapshotPublish = await publishStorefrontFormSnapshotSafe(admin, shop);
        if (!snapshotPublish.ok) {
            console.warn("[Settings] storefront form snapshot publish failed:", snapshotPublish.error);
        }
        const fresh = await prisma.appSettings.findUnique({
            where: { shop },
            select: {
                updatedAt: true,
                defaultLanguage: true,
                languageOptions: true,
                customerApprovalSettings: true,
                formTranslations: true,
            },
        });
        const lock = settingsLockPayload(fresh);
        return {
            success: true,
            settingsUpdatedAt: lock.settingsUpdatedAt,
            settingsRevision: lock.settingsRevision,
            settingsSectionRevisions: lock.settingsSectionRevisions,
            translationsRevision: lock.translationsRevision,
            storefrontSnapshotPublished: snapshotPublish.ok === true,
            storefrontSnapshotError: snapshotPublish.ok ? null : snapshotPublish.error,
        };
    } catch (e) {
        console.error("Settings save failed:", e);
        return { error: "Failed to save settings" };
    }
};

/** Normalized JSON.stringify for comparisons — ignores object key insertion order so Save Bar stays hidden when values match. */
function sortKeysDeep(value: unknown): unknown {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(sortKeysDeep);
    const o = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) {
        const v = o[k];
        if (v === undefined) continue;
        out[k] = sortKeysDeep(v);
    }
    return out;
}

function serializedSettingsEqual(a: unknown, b: unknown): boolean {
    return JSON.stringify(sortKeysDeep(a)) === JSON.stringify(sortKeysDeep(b));
}

/** Same optional-field coercion as the loader→state sync effect so dirty checks match hydrated form state. */
function coerceApprovalSettingsUiDefaults(cas: CustomerApprovalSettings): CustomerApprovalSettings {
    return {
        ...cas,
        rejectEmailLogoUrl: cas.rejectEmailLogoUrl ?? "",
        rejectEmailLogoSize: cas.rejectEmailLogoSize ?? "200",
        rejectEmailHeaderTitle: cas.rejectEmailHeaderTitle ?? "",
        rejectEmailHeaderTitleSize: cas.rejectEmailHeaderTitleSize ?? "24",
        rejectEmailHeaderTitleColor: cas.rejectEmailHeaderTitleColor ?? "",
        rejectEmailHeaderBgColor: cas.rejectEmailHeaderBgColor ?? "",
        rejectEmailLogoAlign: cas.rejectEmailLogoAlign ?? "left",
        rejectEmailButtonText: cas.rejectEmailButtonText ?? "",
        rejectEmailButtonUrl: cas.rejectEmailButtonUrl ?? "",
        rejectEmailButtonColor: cas.rejectEmailButtonColor ?? "",
        rejectEmailButtonTextColor: cas.rejectEmailButtonTextColor ?? "",
        rejectEmailButtonAlign: cas.rejectEmailButtonAlign ?? "left",
        rejectEmailFooterText: cas.rejectEmailFooterText ?? "",
        rejectEmailShowPoweredBy: cas.rejectEmailShowPoweredBy ?? true,
        approveEmailLogoUrl: cas.approveEmailLogoUrl ?? "",
        approveEmailLogoSize: cas.approveEmailLogoSize ?? "200",
        approveEmailHeaderTitle: cas.approveEmailHeaderTitle ?? "",
        approveEmailHeaderTitleSize: cas.approveEmailHeaderTitleSize ?? "24",
        approveEmailHeaderTitleColor: cas.approveEmailHeaderTitleColor ?? "",
        approveEmailHeaderBgColor: cas.approveEmailHeaderBgColor ?? "",
        approveEmailLogoAlign: cas.approveEmailLogoAlign ?? "left",
        approveEmailButtonText: cas.approveEmailButtonText ?? "",
        approveEmailButtonUrl: cas.approveEmailButtonUrl ?? "",
        approveEmailButtonColor: cas.approveEmailButtonColor ?? "",
        approveEmailButtonTextColor: cas.approveEmailButtonTextColor ?? "",
        approveEmailButtonAlign: cas.approveEmailButtonAlign ?? "left",
        approveEmailFooterText: cas.approveEmailFooterText ?? "",
        approveEmailShowPoweredBy: cas.approveEmailShowPoweredBy ?? true,
        ...readPriceVisibilitySettings(cas),
    };
}

function resolveDefaultLanguageForForm(defaultLanguage: string, languageOptions: LanguageOption[]): string {
    const codes = new Set(languageOptions.map((l) => normalizeLangCode(l.code)));
    const def = normalizeLangCode(defaultLanguage) || "en";
    if (codes.has(def)) return def;
    return normalizeLangCode(languageOptions[0]?.code) || "en";
}

function normalizedLanguageSetKey(codes: Set<string>): string {
    return [...codes]
        .map((c) => normalizeLangCode(c))
        .filter(Boolean)
        .sort()
        .join("\0");
}

/** Programmatic Save Bar id (do not combine with data-save-bar on the same form). */
const SETTINGS_SAVE_BAR_ID = "approvefy-settings-save-bar";

/** Settings form id for save handling. */
const SETTINGS_FORM_ID = "approvefy-settings-form";

type SettingsPageLoaderData = {
    defaultLanguage: string;
    languageOptions: LanguageOption[];
    allLanguages: LanguageOption[];
    formTranslations: Record<string, Record<string, string>>;
    translationKeys: readonly string[];
    translationEntries: DiscoveredTranslationEntry[];
    translationSections: Array<{ id: TranslationSectionId; heading: string; entryKeys: string[] }>;
    translationForms: TranslationFormSummary[];
    selectedTranslationFormId: string | null;
    translationCatalogKeyCount: number;
    translationIdentityIssues: CustomFieldIdentityIssue[];
    defaultTranslationsEn: Record<string, string>;
    defaultTranslationsByLang: Record<string, Record<string, string>>;
    translationProvider: { configured: boolean; provider: string; message: string };
    customerApprovalSettings: CustomerApprovalSettings;
    smtpSettings: Awaited<ReturnType<typeof getSmtpSettings>>;
    /** Server `AppSettings.updatedAt` when a row exists (for “last saved” + discard reset). */
    appSettingsUpdatedAt: string | null;
    translationsRevision: string;
    settingsRevision: string;
    settingsSectionRevisions: Record<SettingsSectionId, string>;
    storeDomain: string;
    merchantPlan: MerchantPlanId;
    checkoutProtection: CheckoutProtectionUiData;
    registrationPageDestination: RegistrationPageDestinationUi;
    appEmbedEnabled: boolean;
    themeSetupCheckAvailable: boolean;
    customerAccountMenuIntegration: CustomerAccountMenuIntegrationUi | null;
    spamProtection: {
        enabled: boolean;
        modeLabel: string;
        pepperConfigured: boolean;
        pepperSource: "dedicated" | "local_derived" | "missing";
    };
    approvalRuleSourceFields: Array<{
        label: string;
        type: string;
        sortKey?: string | null;
        translationKey?: string | null;
        enabled?: boolean | null;
        options?: unknown;
    }>;
    storeName: string;
    storeEmail: string;
    storeLogoUrl: string | null;
    legalDpa: MerchantDpaAcceptanceStatus;
    legalDeliveries: Array<{
        id: string;
        status: string;
        matchedRegistrationCount: number;
        expiresAt: string;
        createdAt: string;
    }>;
    policyLinks: PrivacyPolicyLink[];
    legalDocuments: LegalDocumentView[];
    acceptedDpaDocument: LegalDocumentView;
};

function SettingsRouteSkeleton() {
    return (
        <s-section>
            <s-stack direction="inline" gap="small" alignItems="center">
                <s-spinner accessibilityLabel="Loading settings" />
                <s-text color="subdued">Loading settings...</s-text>
            </s-stack>
        </s-section>
    );
}

export default function Settings() {
    // Email customizer is a nested child (`settings/email/:kind`). Render it via Outlet
    // so React Router Single Fetch always has parent routeId `routes/app.settings`.
    const outlet = useOutlet();
    const raw = useLoaderData<typeof loader>();
    const adminUi = useAdminUiStrings();
    if (outlet) return outlet;
    const { shopMeta, ...staticPart } = raw;
    // One s-page outside the boundary: streamed content is parked in a hidden node before it
    // replaces the fallback, so a page inside both would briefly mount two Page components.
    return (
        <s-page heading={adminUi.settings} inlineSize="base">
            <PageBreadcrumbLink to="/app">{adminUi.home}</PageBreadcrumbLink>
            <Suspense fallback={<SettingsRouteSkeleton />}>
                <Await resolve={shopMeta}>
                    {(meta) => <SettingsPage data={{ ...staticPart, ...meta } as SettingsPageLoaderData} />}
                </Await>
            </Suspense>
        </s-page>
    );
}

function SettingsPage({ data }: { data: SettingsPageLoaderData }) {
    const {
        defaultLanguage,
        languageOptions,
        allLanguages,
        formTranslations: loaderFormTranslations,
        translationEntries: loaderTranslationEntries,
        translationSections: loaderTranslationSections,
        translationForms: loaderTranslationForms,
        selectedTranslationFormId: loaderSelectedTranslationFormId,
        translationIdentityIssues: loaderIdentityIssues,
        defaultTranslationsEn: loaderDefaultTranslationsEn,
        defaultTranslationsByLang,
        translationProvider,
        customerApprovalSettings: initialCustomerApprovalSettings,
        smtpSettings: loaderSmtpSettings,
        appSettingsUpdatedAt: initialAppSettingsUpdatedAt,
        translationsRevision: loaderTranslationsRevision,
        settingsRevision: loaderSettingsRevision,
        settingsSectionRevisions: loaderSettingsSectionRevisions,
        registrationPageDestination: loaderRegistrationPageDestination,
        appEmbedEnabled: loaderAppEmbedEnabled = false,
        themeSetupCheckAvailable: loaderThemeSetupCheckAvailable = false,
        customerAccountMenuIntegration: loaderCustomerAccountMenuIntegration = null,
        storeName: initialStoreName,
        storeDomain: initialStoreDomain,
        merchantPlan,
        checkoutProtection: loaderCheckoutProtection,
        spamProtection,
        approvalRuleSourceFields = [],
        legalDpa = {
            shop: "",
            currentVersion: CURRENT_DPA_VERSION,
            accepted: false,
            acceptedVersion: null,
            acceptedAt: null,
            actorId: null,
        },
        legalDeliveries = [],
        legalDocuments = [],
        acceptedDpaDocument = {
            id: "dpa-accepted",
            title: "Merchant Data Processing Agreement",
            version: CURRENT_DPA_VERSION,
            effectiveDate: "pending publication",
            reviewStatus: "pending_review",
            reviewStatusLabel: "Draft — pending review",
            markdown: "",
            publicUrl: null,
        },
    } = data;
    const [formTranslations, setFormTranslations] = useState(loaderFormTranslations);
    const [translationEntries, setTranslationEntries] = useState(loaderTranslationEntries);
    const [translationSections, setTranslationSections] = useState(loaderTranslationSections);
    const [translationForms, setTranslationForms] = useState(loaderTranslationForms);
    const [selectedTranslationFormId, setSelectedTranslationFormId] = useState(
        loaderSelectedTranslationFormId,
    );
    const [initialIdentityIssues, setInitialIdentityIssues] = useState(loaderIdentityIssues);
    const [defaultTranslationsEn, setDefaultTranslationsEn] = useState(loaderDefaultTranslationsEn);
    const [languageSectionReady, setLanguageSectionReady] = useState(
        loaderTranslationEntries.length > 0,
    );
    const [checkoutProtection, setCheckoutProtection] = useState(loaderCheckoutProtection);
    const [checkoutSectionReady, setCheckoutSectionReady] = useState(false);
    const [registrationPageDestination, setRegistrationPageDestination] = useState(
        loaderRegistrationPageDestination,
    );
    const [appEmbedEnabled, setAppEmbedEnabled] = useState(loaderAppEmbedEnabled);
    const [themeSetupCheckAvailable, setThemeSetupCheckAvailable] = useState(
        loaderThemeSetupCheckAvailable,
    );
    const [publishedThemeName, setPublishedThemeName] = useState<string | null>(null);
    const [customerAccountMenuIntegration, setCustomerAccountMenuIntegration] = useState(
        loaderCustomerAccountMenuIntegration,
    );
    const [initialSmtpSettings, setInitialSmtpSettings] = useState(loaderSmtpSettings);
    const [smtpLoaded, setSmtpLoaded] = useState(loaderSmtpSettings != null);
    const sectionRequestSeqRef = useRef(0);
    const expectedSectionRequestRef = useRef({ rid: "", part: "", tf: "" });
    const sectionFetcher = useFetcher<{
        ok?: boolean;
        part?: string;
        rid?: string;
        tf?: string;
        smtpSettings?: SettingsPageLoaderData["smtpSettings"];
        emailDelivery?: EmailDeliveryPublicStatus;
        checkoutProtection?: CheckoutProtectionUiData;
        registrationPageDestination?: RegistrationPageDestinationUi;
        destinationWarning?: string | null;
        destinationOk?: boolean;
        appEmbedEnabled?: boolean;
        themeSetupCheckAvailable?: boolean;
        publishedThemeName?: string | null;
        customerAccountMenuIntegration?: CustomerAccountMenuIntegrationUi | null;
        translationEntries?: DiscoveredTranslationEntry[];
        translationSections?: Array<{ id: TranslationSectionId; heading: string; entryKeys: string[] }>;
        translationForms?: TranslationFormSummary[];
        selectedTranslationFormId?: string | null;
        translationIdentityIssues?: CustomFieldIdentityIssue[];
        defaultTranslationsEn?: Record<string, string>;
        formTranslations?: Record<string, Record<string, string>>;
        translationsRevision?: string;
    }>();
    const planBasic = merchantPlan === "basic";
    const planLanguageLocked = !planAllowsMultipleStorefrontLanguages(merchantPlan);
    const planCustomLanguageLocked = !planAllowsCustomManualLanguages(merchantPlan);
    const planManualApprovalLocked = !planAllowsManualApproval(merchantPlan);
    const planSmtpLocked = !planAllowsSmtpAndEmailCustomization(merchantPlan);
    const actionData = useActionData<typeof action>();
    const submit = useSubmit();
    const navigation = useNavigation();
    const navigate = useNavigate();
    const location = useLocation();
    const autoTranslateFetcher = useFetcher<typeof action>();
    const resetLanguageFetcher = useFetcher<typeof action>();
    const identityRepairFetcher = useFetcher<typeof action>();
    const isSaving =
        navigation.state === "submitting" &&
        navigation.formMethod != null &&
        String(navigation.formMethod).toLowerCase() === "post" &&
        navigation.formData?.get("intent") !== "autoTranslate" &&
        navigation.formData?.get("intent") !== "resetLanguageTranslations" &&
        navigation.formData?.get("intent") !== "repairFormTranslationIdentities" &&
        navigation.formData?.get("intent") !== "acceptDpa" &&
        navigation.formData?.get("intent") !== "downloadDsar";
    const isAutoTranslating = autoTranslateFetcher.state !== "idle";
    const isResettingLanguage = resetLanguageFetcher.state !== "idle";
    const isRepairingIdentities = identityRepairFetcher.state !== "idle";

    const [selectedDefault, setSelectedDefault] = useState(() =>
        resolveDefaultLanguageForForm(defaultLanguage, languageOptions),
    );
    const [enabledCodes, setEnabledCodes] = useState<Set<string>>(
        () => new Set(languageOptions.map((l) => l.code))
    );
    const [customLanguages, setCustomLanguages] = useState<LanguageOption[]>(() =>
        languageOptions.filter((l) => !CORE_CODE_SET.has(normalizeLangCode(l.code)))
    );
    const [newLangCode, setNewLangCode] = useState("");
    const [newLangName, setNewLangName] = useState("");
    const [customerApprovalSettings, setCustomerApprovalSettings] = useState<CustomerApprovalSettings>(
        initialCustomerApprovalSettings ?? CUSTOMER_APPROVAL_DEFAULTS
    );
    const [smtpHost, setSmtpHost] = useState(initialSmtpSettings?.host ?? "");
    const [smtpPort, setSmtpPort] = useState(String(initialSmtpSettings?.port ?? 587));
    const [smtpSecure, setSmtpSecure] = useState(initialSmtpSettings?.secure ?? false);
    const [smtpUser, setSmtpUser] = useState(initialSmtpSettings?.user ?? "");
    const [smtpPassword, setSmtpPassword] = useState("");
    const [smtpFromEmail, setSmtpFromEmail] = useState(initialSmtpSettings?.fromEmail ?? "");
    const [smtpFromName, setSmtpFromName] = useState(initialSmtpSettings?.fromName ?? "");
    const [emailProvider, setEmailProvider] = useState<EmailDeliveryProvider>(
        initialSmtpSettings?.host && initialSmtpSettings?.fromEmail ? "smtp" : "approvefy",
    );
    const [emailDelivery, setEmailDelivery] = useState<EmailDeliveryPublicStatus | null>(null);
    const [savedEmailProvider, setSavedEmailProvider] = useState<EmailDeliveryProvider>(
        initialSmtpSettings?.host && initialSmtpSettings?.fromEmail ? "smtp" : "approvefy",
    );
    /** Shown as “Last saved”; restored to server/save-bar baseline on Discard. */
    const [lastSavedAtDisplay, setLastSavedAtDisplay] = useState<string | null>(initialAppSettingsUpdatedAt ?? null);
    const [translationsRevision, setTranslationsRevision] = useState(loaderTranslationsRevision);
    const [settingsRevision, setSettingsRevision] = useState(loaderSettingsRevision);
    const [settingsSectionRevisions, setSettingsSectionRevisions] = useState(loaderSettingsSectionRevisions);
    const hydrated = useHydrated();
    const buildTranslationsFromLoader = useCallback(() => {
        const langs = new Set(["en", ...languageOptions.map((l) => l.code), ...Object.keys(formTranslations || {})]);
        return hydrateMerchantTranslationState(formTranslations || {}, langs);
    }, [formTranslations, languageOptions]);
    const [translations, setTranslations] = useState<Record<string, Record<string, string>>>(buildTranslationsFromLoader);
    /** Prevents loader→translations overwrite after save / while editing (same race as form-builder). */
    const lastSyncedTranslationsRevisionRef = useRef<string | null>(null);
    const lastHandledTranslationsSaveRef = useRef<string | null>(null);
    const skipSyncAfterSaveRef = useRef(false);
    const hasUnsavedChangesRef = useRef(false);

    const enabledCodesList = useMemo(() => {
        const codesArray = Array.from(enabledCodes);
        return codesArray.length > 0 ? codesArray : ["en"];
    }, [enabledCodes]);
    const [selectedLangTab, setSelectedLangTab] = useState<string>(() => enabledCodesList[0] ?? "en");
    const [translationSearch, setTranslationSearch] = useState("");
    const [editorEntries, setEditorEntries] = useState(translationEntries);
    const [editorSections, setEditorSections] = useState(translationSections);
    const [identityIssues, setIdentityIssues] = useState<CustomFieldIdentityIssue[]>(
        () => initialIdentityIssues || [],
    );
    const [identityRepairNotice, setIdentityRepairNotice] = useState<string | null>(null);
    const lastHandledIdentityRepairRef = useRef<string | null>(null);

    useEffect(() => {
        setEditorEntries(translationEntries);
        setEditorSections(translationSections);
        setIdentityIssues(initialIdentityIssues || []);
    }, [translationEntries, translationSections, initialIdentityIssues, selectedTranslationFormId]);

    // Sync translations from loader only when server revision changes and the user is not mid-edit.
    useEffect(() => {
        const revision = loaderTranslationsRevision || initialAppSettingsUpdatedAt || "__none__";
        if (lastSyncedTranslationsRevisionRef.current === revision) return;
        if (hasUnsavedChangesRef.current) return;
        lastSyncedTranslationsRevisionRef.current = revision;
        const next = buildTranslationsFromLoader();
        setTranslations((prev) => (serializedSettingsEqual(prev, next) ? prev : next));
    }, [buildTranslationsFromLoader, initialAppSettingsUpdatedAt, loaderTranslationsRevision]);

    useEffect(() => {
        if (!languageSectionReady) return;
        if (hasUnsavedChangesRef.current) return;
        if (skipSyncAfterSaveRef.current) return;
        const next = buildTranslationsFromLoader();
        setTranslations((prev) => (serializedSettingsEqual(prev, next) ? prev : next));
    }, [languageSectionReady, buildTranslationsFromLoader]);

    useEffect(() => {
        if (!enabledCodesList.includes(selectedLangTab)) {
            setSelectedLangTab(enabledCodesList[0] ?? "en");
        }
    }, [enabledCodesList, selectedLangTab]);

    useEffect(() => {
        const normSel = normalizeLangCode(selectedDefault);
        const selOk = [...enabledCodes].some((c) => normalizeLangCode(c) === normSel);
        if (!selOk) {
            const pick =
                languageOptions.find((l) => enabledCodes.has(l.code))?.code ??
                Array.from(enabledCodes)[0] ??
                "en";
            setSelectedDefault(pick);
        }
    }, [enabledCodes, selectedDefault, languageOptions]);

    useEffect(() => {
        const data = actionData as
            | {
                  success?: boolean;
                  translationsSaved?: boolean;
                  formTranslations?: Record<string, Record<string, string>>;
                  settingsUpdatedAt?: string | null;
                  translationsRevision?: string | null;
                  settingsRevision?: string | null;
                  settingsSectionRevisions?: Record<SettingsSectionId, string> | null;
              }
            | undefined;
        if (!data?.translationsSaved || !data?.formTranslations) return;
        const at = data.settingsUpdatedAt ?? "";
        const handleKey = `${at}|translations`;
        if (lastHandledTranslationsSaveRef.current === handleKey) return;
        lastHandledTranslationsSaveRef.current = handleKey;

        const langs = new Set(["en", ...Object.keys(data.formTranslations)]);
        setTranslations(hydrateMerchantTranslationState(data.formTranslations, langs));
        lastSyncedTranslationsRevisionRef.current = data.translationsRevision ?? data.settingsUpdatedAt ?? "__none__";
        if (data.settingsUpdatedAt) setLastSavedAtDisplay(data.settingsUpdatedAt);
        if (data.translationsRevision) setTranslationsRevision(data.translationsRevision);
        if (data.settingsRevision) setSettingsRevision(data.settingsRevision);
        if (data.settingsSectionRevisions) setSettingsSectionRevisions(data.settingsSectionRevisions);
    }, [actionData]);

    const [showToast, setShowToast] = useState(false);
    const [translationsSavedToast, setTranslationsSavedToast] = useState(false);
    const [autoTranslateNotice, setAutoTranslateNotice] = useState<string | null>(null);
    const [autoTranslateError, setAutoTranslateError] = useState<string | null>(null);
    const [resetLanguageModalOpen, setResetLanguageModalOpen] = useState(false);
    const [langDropdownActive, setLangDropdownActive] = useState(false);
    const [langSearchQuery, setLangSearchQuery] = useState("");
    const lastHandledAutoTranslateRef = useRef<string | null>(null);
    const lastHandledLanguageResetRef = useRef<string | null>(null);
    const pendingAutoTranslateRequestRef = useRef<string | null>(null);
    const pendingAutoTranslateOriginalRef = useRef<Record<string, string>>({});
    const reviewedTranslationKeysRef = useRef<string[]>([]);
    const pendingResetRequestRef = useRef<string | null>(null);
    const discardedAutoTranslateRef = useRef(false);
    const resetLanguageModalRef = useRef<(HTMLElement & { showOverlay?: () => void; hideOverlay?: () => void }) | null>(null);

    const settingsFormRef = useRef<HTMLFormElement>(null);

    useEffect(() => {
        const data = actionData as
            | {
                  success?: boolean;
                  translationsSaved?: boolean;
              }
            | undefined;
        if (data?.success && !data.translationsSaved) {
            setShowToast(true);
        }
    }, [actionData]);

    useEffect(() => {
        const data = actionData as { translationsSaved?: boolean } | undefined;
        if (data?.translationsSaved) {
            setTranslationsSavedToast(true);
        }
    }, [actionData]);

    useEffect(() => {
        const el = resetLanguageModalRef.current;
        if (!el) return;
        if (resetLanguageModalOpen) el.showOverlay?.();
        else el.hideOverlay?.();
    }, [resetLanguageModalOpen]);

    // Apply auto-translate draft into local state for review (Save Bar / Save translations persists).
    useEffect(() => {
        const data = autoTranslateFetcher.data as
            | {
                  success?: boolean;
                  autoTranslateDraft?: boolean;
                  alreadyTranslated?: boolean;
                  targetLang?: string;
                  formId?: string | null;
                  draft?: Record<string, string>;
                  translatedCount?: number;
                  failedCount?: number;
                  partialError?: string | null;
                  requestId?: string;
                  error?: string;
              }
            | undefined;
        if (!data || autoTranslateFetcher.state !== "idle") return;
        const kind = data.autoTranslateDraft
            ? `draft:${data.requestId || ""}:${data.targetLang}:${data.translatedCount ?? 0}`
            : data.alreadyTranslated
              ? `already:${data.requestId || ""}:${data.targetLang}`
              : data.error
                ? `err:${data.requestId || ""}:${data.error}`
                : null;
        if (!kind) return;
        if (lastHandledAutoTranslateRef.current === kind) return;
        lastHandledAutoTranslateRef.current = kind;
        if (data.requestId && pendingAutoTranslateRequestRef.current && data.requestId !== pendingAutoTranslateRequestRef.current) {
            return;
        }
        if (discardedAutoTranslateRef.current) {
            discardedAutoTranslateRef.current = false;
            return;
        }

        if (data.error) {
            setAutoTranslateError(data.error);
            setAutoTranslateNotice(null);
            return;
        }
        setAutoTranslateError(null);
        const targetLang = normalizeLangCode(data.targetLang || "") || selectedLangTab;
        if (normalizeLangCode(selectedLangTab) !== targetLang) {
            setAutoTranslateNotice("Translation finished for another language tab. Open that tab to review.");
            return;
        }
        if (
            data.formId &&
            selectedTranslationFormId &&
            data.formId !== selectedTranslationFormId
        ) {
            return;
        }
        if (data.alreadyTranslated || !data.draft || Object.keys(data.draft).length === 0) {
            setAutoTranslateNotice(
                data.partialError
                    ? data.partialError
                    : "Already up to date — nothing new to translate.",
            );
            return;
        }
        setTranslations((prev) => {
            const current = { ...(prev[targetLang] || {}) };
            const originals = pendingAutoTranslateOriginalRef.current || {};
            for (const [key, value] of Object.entries(data.draft || {})) {
                const now = String(current[key] || "");
                const original = String(originals[key] || "");
                if (now.trim() !== original.trim()) continue;
                current[key] = value;
            }
            return { ...prev, [targetLang]: current };
        });
        const n = data.translatedCount ?? Object.keys(data.draft).length;
        const failed = data.failedCount ?? 0;
        setAutoTranslateNotice(
            failed > 0
                ? `Generated ${n} translation${n === 1 ? "" : "s"} for review. ${failed} could not be translated. Save when ready.`
                : `Generated ${n} translation${n === 1 ? "" : "s"} for review. Save when ready.`,
        );
        if (data.partialError) setAutoTranslateError(data.partialError);
    }, [autoTranslateFetcher.data, autoTranslateFetcher.state, selectedLangTab]);

    useEffect(() => {
        const data = resetLanguageFetcher.data as
            | {
                  success?: boolean;
                  languageResetDraft?: boolean;
                  targetLang?: string;
                  draft?: Record<string, string>;
                  requestId?: string;
                  error?: string;
              }
            | undefined;
        if (!data || resetLanguageFetcher.state !== "idle") return;
        const kind = data.languageResetDraft
            ? `reset:${data.requestId || ""}:${data.targetLang}:${Object.keys(data.draft || {}).length}`
            : data.error
              ? `err:${data.requestId || ""}:${data.error}`
              : null;
        if (!kind) return;
        if (lastHandledLanguageResetRef.current === kind) return;
        lastHandledLanguageResetRef.current = kind;
        if (data.requestId && pendingResetRequestRef.current && data.requestId !== pendingResetRequestRef.current) {
            return;
        }
        setResetLanguageModalOpen(false);
        if (data.error) {
            setAutoTranslateError(data.error);
            return;
        }
        const targetLang = normalizeLangCode(data.targetLang || "") || selectedLangTab;
        if (data.draft) {
            setTranslations((prev) => ({
                ...prev,
                [targetLang]: mergeResetDraftIntoPack(prev[targetLang] || {}, data.draft || {}),
            }));
            setAutoTranslateNotice(
                "Language reset to built-in defaults for this form. Other forms and languages were kept. Save when ready.",
            );
        }
    }, [resetLanguageFetcher.data, resetLanguageFetcher.state, selectedLangTab]);

    useEffect(() => {
        const data = identityRepairFetcher.data as
            | {
                  success?: boolean;
                  identityRepair?: boolean;
                  repairedCount?: number;
                  identityIssues?: CustomFieldIdentityIssue[];
                  translationEntries?: DiscoveredTranslationEntry[];
                  translationSections?: Array<{
                      id: TranslationSectionId;
                      heading: string;
                      entryKeys: string[];
                  }>;
                  message?: string;
                  error?: string;
              }
            | undefined;
        if (!data || identityRepairFetcher.state !== "idle") return;
        const kind = data.identityRepair
            ? `repair:${data.repairedCount ?? 0}:${(data.identityIssues || []).length}`
            : data.error
              ? `err:${data.error}`
              : null;
        if (!kind) return;
        if (lastHandledIdentityRepairRef.current === kind) return;
        lastHandledIdentityRepairRef.current = kind;
        if (data.error) {
            setAutoTranslateError(data.error);
            setIdentityRepairNotice(null);
            return;
        }
        if (data.translationEntries) setEditorEntries(data.translationEntries);
        if (data.translationSections) setEditorSections(data.translationSections);
        setIdentityIssues(data.identityIssues || []);
        setIdentityRepairNotice(data.message || "Field identities repaired.");
    }, [identityRepairFetcher.data, identityRepairFetcher.state]);

    const handleAddCustomLanguage = () => {
        if (planCustomLanguageLocked) return;
        const code = normalizeCustomLanguageCode(newLangCode);
        const name = newLangName.trim() || code;
        if (!code) return;
        if (!isValidCustomLanguageCode(code)) {
            setAutoTranslateError("Enter a valid language code such as ja or pt-BR. Built-in languages cannot be added as custom.");
            return;
        }
        if (
            customLanguages.some((l) => l.code.toLowerCase() === code) ||
            allLanguages.some((l) => l.code.toLowerCase() === code)
        ) {
            setAutoTranslateError("That language code is already in use.");
            return;
        }
        setCustomLanguages((prev) => [...prev, { code, name }]);
        setEnabledCodes((prev) => new Set([...prev, code]));
        setNewLangCode("");
        setNewLangName("");
    };

    const handleRemoveCustomLanguage = (code: string) => {
        setCustomLanguages((prev) => prev.filter((l) => l.code !== code));
        setEnabledCodes((prev) => {
            const next = new Set(prev);
            next.delete(code);
            return next.size > 0 ? next : new Set(["en"]);
        });
    };

    const initialApprovalForCompare = useMemo(() => initialCustomerApprovalSettings ?? CUSTOMER_APPROVAL_DEFAULTS, [initialCustomerApprovalSettings]);
    const initialTranslations = useMemo(() => buildTranslationsFromLoader(), [buildTranslationsFromLoader]);

    // After a successful save, don't overwrite form with loader data (revalidation may still have stale data).
    const syncedServerRevisionRef = useRef<string | null>(null);

    const applyApprovalSettingsFromLoader = useCallback((approval: CustomerApprovalSettings) => {
        setCustomerApprovalSettings({
            ...approval,
            rejectEmailLogoUrl: approval.rejectEmailLogoUrl ?? "",
            rejectEmailLogoSize: approval.rejectEmailLogoSize ?? "200",
            rejectEmailHeaderTitle: approval.rejectEmailHeaderTitle ?? "",
            rejectEmailHeaderTitleSize: approval.rejectEmailHeaderTitleSize ?? "24",
            rejectEmailHeaderTitleColor: approval.rejectEmailHeaderTitleColor ?? "",
            rejectEmailHeaderBgColor: approval.rejectEmailHeaderBgColor ?? "",
            rejectEmailLogoAlign: approval.rejectEmailLogoAlign ?? "left",
            rejectEmailButtonText: approval.rejectEmailButtonText ?? "",
            rejectEmailButtonUrl: approval.rejectEmailButtonUrl ?? "",
            rejectEmailButtonColor: approval.rejectEmailButtonColor ?? "",
            rejectEmailButtonTextColor: approval.rejectEmailButtonTextColor ?? "",
            rejectEmailButtonAlign: approval.rejectEmailButtonAlign ?? "left",
            rejectEmailFooterText: approval.rejectEmailFooterText ?? "",
            rejectEmailShowPoweredBy: approval.rejectEmailShowPoweredBy ?? true,
            approveEmailLogoUrl: approval.approveEmailLogoUrl ?? "",
            approveEmailLogoSize: approval.approveEmailLogoSize ?? "200",
            approveEmailHeaderTitle: approval.approveEmailHeaderTitle ?? "",
            approveEmailHeaderTitleSize: approval.approveEmailHeaderTitleSize ?? "24",
            approveEmailHeaderTitleColor: approval.approveEmailHeaderTitleColor ?? "",
            approveEmailHeaderBgColor: approval.approveEmailHeaderBgColor ?? "",
            approveEmailLogoAlign: approval.approveEmailLogoAlign ?? "left",
            approveEmailButtonText: approval.approveEmailButtonText ?? "",
            approveEmailButtonUrl: approval.approveEmailButtonUrl ?? "",
            approveEmailButtonColor: approval.approveEmailButtonColor ?? "",
            approveEmailButtonTextColor: approval.approveEmailButtonTextColor ?? "",
            approveEmailButtonAlign: approval.approveEmailButtonAlign ?? "left",
            approveEmailFooterText: approval.approveEmailFooterText ?? "",
            approveEmailShowPoweredBy: approval.approveEmailShowPoweredBy ?? true,
        });
    }, []);

    // Sync email/SMTP and approval settings from loader on first paint or when server revision changes — never while the user has unsaved edits.
    useEffect(() => {
        const justSaved = actionData && (actionData as { success?: boolean }).success;
        if (justSaved) {
            skipSyncAfterSaveRef.current = true;
            const at =
                (actionData as { settingsRevision?: string | null }).settingsRevision ??
                loaderSettingsRevision ??
                null;
            syncedServerRevisionRef.current = at ?? "__none__";
            return;
        }
        if (skipSyncAfterSaveRef.current) {
            skipSyncAfterSaveRef.current = false;
        }

        const revision = loaderSettingsRevision ?? "__none__";
        const isFirstHydration = syncedServerRevisionRef.current === null;
        const serverRevisionChanged = syncedServerRevisionRef.current !== revision;

        if (!isFirstHydration && !serverRevisionChanged) {
            return;
        }
        if (!isFirstHydration && hasUnsavedChangesRef.current) {
            return;
        }

        syncedServerRevisionRef.current = revision;

        if (initialSmtpSettings) {
            setSmtpHost(initialSmtpSettings.host ?? "");
            setSmtpPort(String(initialSmtpSettings.port ?? 587));
            setSmtpSecure(initialSmtpSettings.secure ?? false);
            setSmtpUser(initialSmtpSettings.user ?? "");
            setSmtpPassword("");
            setSmtpFromEmail(initialSmtpSettings.fromEmail ?? "");
            setSmtpFromName(initialSmtpSettings.fromName ?? "");
        } else {
            setSmtpHost("");
            setSmtpPort("587");
            setSmtpSecure(false);
            setSmtpUser("");
            setSmtpPassword("");
            setSmtpFromEmail("");
            setSmtpFromName("");
        }

        applyApprovalSettingsFromLoader(initialCustomerApprovalSettings ?? CUSTOMER_APPROVAL_DEFAULTS);
    }, [
        initialSmtpSettings,
        initialCustomerApprovalSettings,
        loaderSettingsRevision,
        actionData,
        applyApprovalSettingsFromLoader,
    ]);

    /** After a successful save, we use this as the baseline so Discard hides until the user edits again. */
    const lastSavedBaselineRef = useRef<{
        customerApprovalSettings: CustomerApprovalSettings;
        selectedDefault: string;
        enabledCodes: string[];
        customLanguages: LanguageOption[];
        translations: Record<string, Record<string, string>>;
        smtp: { host: string; port: number; secure: boolean; user: string; fromEmail: string; fromName: string };
        appSettingsUpdatedAt: string | null;
    } | null>(null);

    const [baselineVersion, setBaselineVersion] = useState(0);
    // Only update baseline when we receive a new success from the server (Save clicked).
    // Do NOT depend on customerApprovalSettings etc., or Reset would re-run this and overwrite baseline with reset state, hiding Discard.
    useEffect(() => {
        const data = actionData as {
            success?: boolean;
            settingsUpdatedAt?: string | null;
            translationsSaved?: boolean;
            formTranslations?: Record<string, Record<string, string>>;
            translationsRevision?: string | null;
            settingsRevision?: string | null;
            settingsSectionRevisions?: Record<SettingsSectionId, string> | null;
        } | undefined;
        if (data?.success) {
            const at = data.settingsUpdatedAt ?? null;
            if (at) setLastSavedAtDisplay(at);
            if (data.translationsRevision) setTranslationsRevision(data.translationsRevision);
            if (data.settingsRevision) setSettingsRevision(data.settingsRevision);
            if (data.settingsSectionRevisions) setSettingsSectionRevisions(data.settingsSectionRevisions);

            let translationsForBaseline = translations;
            if (data.translationsSaved && data.formTranslations) {
                const langs = new Set(["en", ...Object.keys(data.formTranslations)]);
                translationsForBaseline = hydrateMerchantTranslationState(data.formTranslations, langs);
            }

            lastSavedBaselineRef.current = {
                customerApprovalSettings: {
                    ...customerApprovalSettings,
                },
                selectedDefault,
                enabledCodes: [...enabledCodes],
                customLanguages: [...customLanguages],
                translations: JSON.parse(JSON.stringify(translationsForBaseline)),
                smtp: {
                    host: smtpHost,
                    port: parseInt(smtpPort, 10) || 587,
                    secure: smtpSecure,
                    user: smtpUser,
                    fromEmail: smtpFromEmail,
                    fromName: smtpFromName,
                },
                appSettingsUpdatedAt: at,
            };
            setBaselineVersion((v) => v + 1);
            // Mark loader revision synced so revalidation cannot clobber the just-saved UI.
            syncedServerRevisionRef.current = data.settingsRevision ?? loaderSettingsRevision ?? "__none__";
            lastSyncedTranslationsRevisionRef.current =
                (data.translationsSaved && data.translationsRevision) || at || "__none__";
            skipSyncAfterSaveRef.current = true;
            // Password is only for “pending change”; after full settings save it is persisted and must be cleared
            // so hasUnsavedChanges does not stay true. (Skip when only translations were saved — user may still be editing SMTP.)
            if (!data.translationsSaved) {
                setSmtpPassword("");
                setSavedEmailProvider(emailProvider);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally only on actionData so Reset doesn't overwrite baseline
    }, [actionData]);

    const hasUnsavedChanges = useMemo(() => {
        const base = lastSavedBaselineRef.current;
        const initialApprovalRaw = base ? base.customerApprovalSettings : initialApprovalForCompare;
        const initialApproval = coerceApprovalSettingsUiDefaults(initialApprovalRaw);
        const initialDefLang = base ? base.selectedDefault : resolveDefaultLanguageForForm(defaultLanguage, languageOptions);
        const initialCodes = base ? new Set(base.enabledCodes.map((c) => normalizeLangCode(c))) : new Set(languageOptions.map((l) => normalizeLangCode(l.code)));
        const initialTrans = base ? base.translations : initialTranslations;
        const initialSmtp = base
            ? base.smtp
            : {
                  host: initialSmtpSettings?.host ?? "",
                  port: initialSmtpSettings?.port ?? 587,
                  secure: initialSmtpSettings?.secure ?? false,
                  user: initialSmtpSettings?.user ?? "",
                  fromEmail: initialSmtpSettings?.fromEmail ?? "",
                  fromName: initialSmtpSettings?.fromName ?? "",
              };

        if (
            !serializedSettingsEqual(
                coerceApprovalSettingsUiDefaults(customerApprovalSettings),
                initialApproval,
            )
        )
            return true;
        if (normalizeLangCode(selectedDefault) !== normalizeLangCode(initialDefLang)) return true;
        if (normalizedLanguageSetKey(enabledCodes) !== normalizedLanguageSetKey(initialCodes)) return true;
        if (!serializedSettingsEqual(translations, initialTrans)) return true;
        if ((smtpHost || "").trim() !== (initialSmtp.host || "").trim()) return true;
        if ((parseInt(smtpPort, 10) || 587) !== initialSmtp.port) return true;
        if (smtpSecure !== initialSmtp.secure) return true;
        if ((smtpUser || "").trim() !== (initialSmtp.user || "").trim()) return true;
        if ((smtpFromEmail || "").trim() !== (initialSmtp.fromEmail || "").trim()) return true;
        if ((smtpFromName || "").trim() !== (initialSmtp.fromName || "").trim()) return true;
        if ((smtpPassword || "").trim() !== "") return true;
        if (emailProvider !== savedEmailProvider) return true;
        return false;
    // baselineVersion: re-run after save so we read updated lastSavedBaselineRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        customerApprovalSettings,
        selectedDefault,
        enabledCodes,
        translations,
        smtpHost,
        smtpPort,
        smtpSecure,
        smtpUser,
        smtpFromEmail,
        smtpFromName,
        smtpPassword,
        emailProvider,
        savedEmailProvider,
        initialApprovalForCompare,
        defaultLanguage,
        languageOptions,
        initialTranslations,
        initialSmtpSettings,
        baselineVersion,
    ]);

    useEffect(() => {
        hasUnsavedChangesRef.current = hasUnsavedChanges;
    }, [hasUnsavedChanges]);

    const handleDiscard = useCallback(() => {
        const base = lastSavedBaselineRef.current;
        if (base) {
            setCustomerApprovalSettings(base.customerApprovalSettings);
            setSelectedDefault(base.selectedDefault);
            setEnabledCodes(new Set(base.enabledCodes));
            setCustomLanguages(base.customLanguages);
            setTranslations(JSON.parse(JSON.stringify(base.translations)));
            setSmtpHost(base.smtp.host);
            setSmtpPort(String(base.smtp.port));
            setSmtpSecure(base.smtp.secure);
            setSmtpUser(base.smtp.user);
            setSmtpPassword("");
            setSmtpFromEmail(base.smtp.fromEmail);
            setSmtpFromName(base.smtp.fromName);
            setEmailProvider(savedEmailProvider);
            setLastSavedAtDisplay(base.appSettingsUpdatedAt);
        } else {
            setCustomerApprovalSettings(initialApprovalForCompare);
            setSelectedDefault(resolveDefaultLanguageForForm(defaultLanguage, languageOptions));
            setEnabledCodes(new Set(languageOptions.map((l) => l.code)));
            setCustomLanguages(languageOptions.filter((l) => !CORE_CODE_SET.has(normalizeLangCode(l.code))));
            setTranslations(buildTranslationsFromLoader());
            if (initialSmtpSettings) {
                setSmtpHost(initialSmtpSettings.host ?? "");
                setSmtpPort(String(initialSmtpSettings.port ?? 587));
                setSmtpSecure(initialSmtpSettings.secure ?? false);
                setSmtpUser(initialSmtpSettings.user ?? "");
                setSmtpPassword("");
                setSmtpFromEmail(initialSmtpSettings.fromEmail ?? "");
                setSmtpFromName(initialSmtpSettings.fromName ?? "");
            }
            setEmailProvider(savedEmailProvider);
            setLastSavedAtDisplay(initialAppSettingsUpdatedAt ?? null);
        }
        discardedAutoTranslateRef.current = true;
        pendingAutoTranslateRequestRef.current = null;
        setAutoTranslateNotice(null);
        setBaselineVersion((v) => v + 1);
        // Align translation sync revision so discard is not immediately overwritten by loader.
        lastSyncedTranslationsRevisionRef.current = initialAppSettingsUpdatedAt ?? "__none__";
        discardedAutoTranslateRef.current = true;
        pendingAutoTranslateRequestRef.current = null;
        setAutoTranslateNotice(null);
    }, [
        initialApprovalForCompare,
        defaultLanguage,
        languageOptions,
        buildTranslationsFromLoader,
        initialSmtpSettings,
        initialAppSettingsUpdatedAt,
        savedEmailProvider,
    ]);

    const handleSave = useCallback(async () => {
        const formData = new FormData();
        formData.set("intent", "save");
        formData.set("defaultLanguage", selectedDefault);
        formData.set(
            "customerApprovalSettings",
            JSON.stringify({
                ...customerApprovalSettings,
            })
        );
        if (!smtpLoaded) {
            formData.set("smtpDeferred", "1");
        } else {
            formData.set("smtpHost", smtpHost);
            formData.set("smtpPort", smtpPort);
            formData.set("smtpSecure", smtpSecure ? "true" : "false");
            formData.set("smtpUser", smtpUser);
            formData.set("smtpPassword", smtpPassword);
            formData.set("smtpFromEmail", smtpFromEmail);
            formData.set("smtpFromName", smtpFromName);
            formData.set("emailProvider", emailProvider);
        }
        enabledCodes.forEach((code) => formData.append("languageEnabled[]", code));
        customLanguages.filter((l) => enabledCodes.has(l.code)).forEach((l) => {
            formData.append("customLangCode[]", l.code);
            formData.append("customLangName[]", l.name);
        });
        if (enabledCodes.size === 0) {
            formData.append("languageEnabled[]", "en");
        }
        formData.set("formTranslations", JSON.stringify(translations));
        if (lastSavedAtDisplay) formData.set("settingsUpdatedAt", lastSavedAtDisplay);
        if (settingsRevision) formData.set("settingsRevision", settingsRevision);
        formData.set("settingsSectionRevisions", JSON.stringify(settingsSectionRevisions));
        if (translationsRevision) formData.set("translationsRevision", translationsRevision);
        const baseline = lastSavedBaselineRef.current;
        const baselineCas = baseline?.customerApprovalSettings ?? initialApprovalForCompare;
        const translationsDirty = !serializedSettingsEqual(
            translations,
            baseline?.translations ?? initialTranslations,
        );
        const dirtySections = computeDirtySettingsSections({
            baselineCas,
            currentCas: customerApprovalSettings,
            baselineLanguage: {
                defaultLanguage: baseline?.selectedDefault ?? resolveDefaultLanguageForForm(defaultLanguage, languageOptions),
                enabledCodes: baseline?.enabledCodes ?? languageOptions.map((l) => l.code),
                customLanguages: baseline?.customLanguages ?? [],
            },
            currentLanguage: {
                defaultLanguage: selectedDefault,
                enabledCodes: [...enabledCodes],
                customLanguages,
            },
            baselineSmtp: {
                ...(baseline?.smtp ?? {
                    host: initialSmtpSettings?.host ?? "",
                    port: initialSmtpSettings?.port ?? 587,
                    secure: initialSmtpSettings?.secure ?? false,
                    user: initialSmtpSettings?.user ?? "",
                    fromEmail: initialSmtpSettings?.fromEmail ?? "",
                    fromName: initialSmtpSettings?.fromName ?? "",
                }),
                password: "",
                provider: savedEmailProvider,
            },
            currentSmtp: {
                host: smtpHost,
                port: parseInt(smtpPort, 10) || 587,
                secure: smtpSecure,
                user: smtpUser,
                fromEmail: smtpFromEmail,
                fromName: smtpFromName,
                password: smtpPassword,
                provider: emailProvider,
            },
            translationsDirty,
        });
        formData.set("dirtySettingsSections", dirtySections.join(","));
        formData.set("translationsDirty", translationsDirty ? "1" : "0");
        submit(formData, { method: "POST" });
    }, [
        customerApprovalSettings,
        customLanguages,
        enabledCodes,
        selectedDefault,
        smtpFromEmail,
        smtpFromName,
        smtpHost,
        smtpPassword,
        smtpPort,
        smtpSecure,
        smtpUser,
        smtpLoaded,
        emailProvider,
        submit,
        translations,
        lastSavedAtDisplay,
        settingsRevision,
        settingsSectionRevisions,
        translationsRevision,
        initialApprovalForCompare,
        initialTranslations,
        defaultLanguage,
        languageOptions,
        initialSmtpSettings,
        savedEmailProvider,
    ]);

    const handleSaveBarSubmit = useCallback(
        (event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            if (isSaving) return;
            void handleSave();
        },
        [isSaving, handleSave],
    );

    const handleSaveBarReset = useCallback(
        (event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            if (isSaving) return;
            handleDiscard();
        },
        [isSaving, handleDiscard],
    );

    useProgrammaticSaveBar(SETTINGS_SAVE_BAR_ID, hasUnsavedChanges, isSaving);

    const shopify = useAppBridge();

    useEffect(() => {
        if (!showToast) return;
        shopify.toast.show("Settings saved successfully!");
        setShowToast(false);
    }, [showToast, shopify]);

    useEffect(() => {
        if (!translationsSavedToast) return;
        shopify.toast.show("Translations saved successfully! Form labels will update on the storefront.");
        setTranslationsSavedToast(false);
    }, [translationsSavedToast, shopify]);

    useEffect(() => {
        if (!autoTranslateNotice) return;
        if (isAutoTranslating) return;
        shopify.toast.show(autoTranslateNotice);
    }, [autoTranslateNotice, isAutoTranslating, shopify]);

    // URL is the single source of truth for the active Settings section (Back/Forward safe).
    const { sectionId: activeMainSectionId, emailSub: emailSettingSubIndex } = useMemo(
        () => resolveSettingsSectionFromSearch(location.search),
        [location.search],
    );

    useEffect(() => {
        const part =
            activeMainSectionId === "email-setting"
                ? "email"
                : activeMainSectionId === "checkout-protection"
                  ? "checkout"
                  : activeMainSectionId === "language"
                    ? "language"
                    : activeMainSectionId === "store-setting"
                      ? "store"
                      : null;
        if (!part) return;
        const params = new URLSearchParams({ part });
        const tf =
            part === "language"
                ? sanitizeSettingsSectionFormId(new URLSearchParams(location.search).get("tf"))
                : "";
        const rid = String(++sectionRequestSeqRef.current);
        expectedSectionRequestRef.current = { rid, part, tf };
        params.set("rid", rid);
        if (part === "language" && tf) params.set("tf", tf);
        sectionFetcher.load(`/app/api/settings-section?${params.toString()}`);
        // Load Shopify/SMTP/translation diagnostics only for the visible section.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeMainSectionId, location.search]);

    useEffect(() => {
        const payload = sectionFetcher.data;
        if (!payload?.ok || !payload.part) return;
        const expected = expectedSectionRequestRef.current;
        if (
            !shouldApplySettingsSectionPayload({
                payloadRid: payload.rid,
                payloadPart: payload.part,
                payloadTf: payload.tf,
                expectedRid: expected.rid,
                expectedPart: expected.part,
                expectedTf: expected.tf,
            })
        ) {
            return;
        }
        if (payload.part === "email") {
            const smtp = payload.smtpSettings ?? null;
            setInitialSmtpSettings(smtp);
            setSmtpLoaded(true);
            if (payload.emailDelivery) {
                setEmailDelivery(payload.emailDelivery);
            }
            if (!hasUnsavedChangesRef.current) {
                setSmtpHost(smtp?.host ?? "");
                setSmtpPort(String(smtp?.port ?? 587));
                setSmtpSecure(smtp?.secure ?? false);
                setSmtpUser(smtp?.user ?? "");
                setSmtpFromEmail(smtp?.fromEmail ?? "");
                setSmtpFromName(smtp?.fromName ?? "");
                const nextProvider = payload.emailDelivery?.provider
                    ?? (smtp?.host && smtp?.fromEmail ? "smtp" : "approvefy");
                setEmailProvider(nextProvider);
                setSavedEmailProvider(nextProvider);
            }
        }
        if (payload.part === "checkout" && payload.checkoutProtection) {
            setCheckoutProtection(payload.checkoutProtection);
            setCheckoutSectionReady(true);
        }
        if (payload.part === "store") {
            if (payload.registrationPageDestination) {
                setRegistrationPageDestination(payload.registrationPageDestination);
            }
            setAppEmbedEnabled(payload.appEmbedEnabled === true);
            setThemeSetupCheckAvailable(payload.themeSetupCheckAvailable === true);
            setPublishedThemeName(
                typeof payload.publishedThemeName === "string" ? payload.publishedThemeName : null,
            );
            setCustomerAccountMenuIntegration(payload.customerAccountMenuIntegration ?? null);
            setCheckoutProtection((current) => ({
                ...current,
                capabilities: payload.checkoutProtection?.capabilities ?? current.capabilities,
                authSettings: {
                    postLoginRedirectPath:
                        current.authSettings?.postLoginRedirectPath || "/",
                    showAuthTabsOnRegistration:
                        current.authSettings?.showAuthTabsOnRegistration !== false,
                    destinationWarning: payload.destinationWarning ?? null,
                    destinationOk: payload.destinationOk !== false,
                },
            }));
        }
        if (payload.part === "language") {
            if (payload.formTranslations && !hasUnsavedChangesRef.current) {
                setFormTranslations(payload.formTranslations);
            }
            if (payload.defaultTranslationsEn) setDefaultTranslationsEn(payload.defaultTranslationsEn);
            if (payload.translationEntries) setTranslationEntries(payload.translationEntries);
            if (payload.translationSections) setTranslationSections(payload.translationSections);
            if (payload.translationForms) setTranslationForms(payload.translationForms);
            if (payload.selectedTranslationFormId !== undefined) {
                setSelectedTranslationFormId(payload.selectedTranslationFormId);
            }
            if (payload.translationIdentityIssues) {
                setInitialIdentityIssues(payload.translationIdentityIssues);
            }
            if (payload.translationsRevision && !hasUnsavedChangesRef.current) {
                setTranslationsRevision(payload.translationsRevision);
            }
            setLanguageSectionReady(true);
        }
    }, [sectionFetcher.data]);

    // Legacy Email → Branding bookmarks open the unified notification editor Branding tab.
    useEffect(() => {
        const redirect = legacyEmailBrandingRedirectPath(location.search);
        if (redirect) {
            navigate(redirect, { replace: true });
        }
    }, [location.search, navigate]);

    const selectSettingsSection = useCallback(
        (sectionId: SettingsSidebarSectionId, emailSub?: 0 | 1) => {
            const next = buildSettingsSectionHref(
                location.pathname,
                location.search,
                sectionId,
                emailSub,
            );
            const current = `${location.pathname}${location.search}`;
            if (next !== current) {
                navigate(next);
            }
        },
        [location.pathname, location.search, navigate],
    );

    const customerAccountsVersionForTranslate =
        checkoutProtection.capabilities.customerAccountsVersion || "unknown";

    const handleSaveTranslations = () => {
        if (isSaving) return;
        const formData = new FormData();
        formData.set("intent", "saveTranslations");
        formData.set("formTranslations", JSON.stringify(translations));
        formData.set("customerAccountsVersion", customerAccountsVersionForTranslate);
        formData.set("targetLang", selectedLangTab);
        if (translationsRevision) formData.set("translationsRevision", translationsRevision);
        if (lastSavedAtDisplay) formData.set("settingsUpdatedAt", lastSavedAtDisplay);
        if (settingsRevision) formData.set("settingsRevision", settingsRevision);
        if (reviewedTranslationKeysRef.current.length > 0) {
            formData.set("reviewedKeys", reviewedTranslationKeysRef.current.join(","));
        }
        if (selectedTranslationFormId) {
            formData.set("translationFormId", selectedTranslationFormId);
        }
        submit(formData, { method: "POST" });
    };

    const handleSelectTranslationForm = (formId: string) => {
        const params = new URLSearchParams(location.search);
        params.set("section", "language");
        params.set("tf", formId);
        navigate(`${location.pathname}?${params.toString()}`, { replace: true });
    };

    const handleAutoTranslate = () => {
        if (planLanguageLocked || isAutoTranslating || isResettingLanguage) return;
        if (!translationProvider.configured) {
            setAutoTranslateError(translationProvider.message);
            return;
        }
        const targetLang = normalizeLangCode(selectedLangTab);
        if (!targetLang) return;
        const shopDefault = normalizeLangCode(selectedDefault) || "en";
        if (targetLang === shopDefault) return;
        if (autoTranslateFetcher.state !== "idle") return;
        discardedAutoTranslateRef.current = false;
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        pendingAutoTranslateRequestRef.current = requestId;
        pendingAutoTranslateOriginalRef.current = { ...(translations[targetLang] || {}) };
        setAutoTranslateError(null);
        setAutoTranslateNotice("Translating missing fields…");
        const formData = new FormData();
        formData.set("intent", "autoTranslate");
        formData.set("targetLang", targetLang);
        formData.set("translateMode", "missing");
        formData.set("requestId", requestId);
        formData.set("editorTranslations", JSON.stringify(translations));
        formData.set("customerAccountsVersion", customerAccountsVersionForTranslate);
        if (selectedTranslationFormId) {
            formData.set("translationFormId", selectedTranslationFormId);
        }
        autoTranslateFetcher.submit(formData, { method: "POST" });
    };

    const handleReviewOutdated = () => {
        if (planLanguageLocked || isAutoTranslating || isResettingLanguage) return;
        if (!translationProvider.configured) {
            setAutoTranslateError(translationProvider.message);
            return;
        }
        const targetLang = normalizeLangCode(selectedLangTab);
        if (!targetLang) return;
        const shopDefault = normalizeLangCode(selectedDefault) || "en";
        if (targetLang === shopDefault) return;
        if (autoTranslateFetcher.state !== "idle") return;
        discardedAutoTranslateRef.current = false;
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        pendingAutoTranslateRequestRef.current = requestId;
        pendingAutoTranslateOriginalRef.current = { ...(translations[targetLang] || {}) };
        setAutoTranslateError(null);
        setAutoTranslateNotice("Updating outdated translations for review…");
        const formData = new FormData();
        formData.set("intent", "autoTranslate");
        formData.set("targetLang", targetLang);
        formData.set("translateMode", "outdated");
        formData.set("requestId", requestId);
        formData.set("editorTranslations", JSON.stringify(translations));
        formData.set("customerAccountsVersion", customerAccountsVersionForTranslate);
        if (selectedTranslationFormId) {
            formData.set("translationFormId", selectedTranslationFormId);
        }
        autoTranslateFetcher.submit(formData, { method: "POST" });
    };

    const handleConfirmResetLanguage = () => {
        if (planLanguageLocked || isResettingLanguage || isAutoTranslating) return;
        const targetLang = normalizeLangCode(selectedLangTab);
        if (!targetLang) return;
        setAutoTranslateError(null);
        const formData = new FormData();
        formData.set("intent", "resetLanguageTranslations");
        formData.set("targetLang", targetLang);
        formData.set("customerAccountsVersion", customerAccountsVersionForTranslate);
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        pendingResetRequestRef.current = requestId;
        formData.set("requestId", requestId);
        if (selectedTranslationFormId) {
            formData.set("translationFormId", selectedTranslationFormId);
        }
        resetLanguageFetcher.submit(formData, { method: "POST" });
    };

    const handleRepairIdentities = () => {
        if (isRepairingIdentities || !selectedTranslationFormId) return;
        setIdentityRepairNotice(null);
        setAutoTranslateError(null);
        const formData = new FormData();
        formData.set("intent", "repairFormTranslationIdentities");
        formData.set("translationFormId", selectedTranslationFormId);
        identityRepairFetcher.submit(formData, { method: "POST" });
    };

    const handleMarkReviewed = () => {
        const targetLang = normalizeLangCode(selectedLangTab) || "en";
        const keys = editorEntries
            .filter((e) =>
                isTranslationOutdated({
                    key: e.key,
                    lang: targetLang,
                    sourceText: e.sourceText,
                    formTranslations: translations,
                }),
            )
            .map((e) => e.key);
        reviewedTranslationKeysRef.current = keys;
        setTranslations((prev) =>
            writeLanguageReviewSnapshots(
                prev,
                targetLang,
                Object.fromEntries(editorEntries.map((e) => [e.key, e.sourceText])),
            ),
        );
        setAutoTranslateNotice("Marked current source text as reviewed for this language. Save when ready.");
    };

    const updateTranslation = (lang: string, key: string, value: string) => {
        setTranslations((prev) => ({
            ...prev,
            [lang]: { ...(prev[lang] || {}), [key]: value },
        }));
    };

    const allLangsWithCustom = [...allLanguages, ...customLanguages];
    const filteredLangs = langSearchQuery.trim()
        ? allLangsWithCustom.filter(
              (l) =>
                  l.name.toLowerCase().includes(langSearchQuery.toLowerCase()) ||
                  l.code.toLowerCase().includes(langSearchQuery.toLowerCase())
          )
        : allLangsWithCustom;
    const enabledDefaultOptions = allLangsWithCustom
        .filter((l) => enabledCodes.has(l.code))
        .map((l) => ({ label: l.name, value: l.code }));
    const effectiveDefault = enabledCodes.has(selectedDefault)
        ? selectedDefault
        : Array.from(enabledCodes)[0] || "en";

    // Admin chrome follows Shopify Admin locale; storefront defaultLanguage stays independent.
    const adminUiLanguage = useAdminUiLanguage();
    const adminUi = useAdminUiStrings();
    const settingsChrome = useMemo(
        () => getSettingsChromeUiStrings(adminUiLanguage),
        [adminUiLanguage],
    );
    const storeUi = useMemo(() => getSettingsStoreUiStrings(adminUiLanguage), [adminUiLanguage]);
    const navUi = useMemo(() => getSettingsNavUiStrings(adminUiLanguage), [adminUiLanguage]);
    const emailDeliveryUi = useMemo(() => getEmailDeliveryUiStrings(adminUiLanguage), [adminUiLanguage]);

    useEffect(() => {
        // Don't clobber "Last saved" from a stale loader revalidation after a successful save.
        if (hasUnsavedChangesRef.current) return;
        if (skipSyncAfterSaveRef.current) return;
        if (lastSavedBaselineRef.current?.appSettingsUpdatedAt) {
            const baselineAt = lastSavedBaselineRef.current.appSettingsUpdatedAt;
            if (
                initialAppSettingsUpdatedAt &&
                baselineAt &&
                new Date(initialAppSettingsUpdatedAt).getTime() < new Date(baselineAt).getTime()
            ) {
                return;
            }
        }
        setLastSavedAtDisplay(initialAppSettingsUpdatedAt ?? null);
        if (loaderSettingsRevision) setSettingsRevision(loaderSettingsRevision);
        if (loaderSettingsSectionRevisions) setSettingsSectionRevisions(loaderSettingsSectionRevisions);
    }, [initialAppSettingsUpdatedAt, loaderSettingsRevision, loaderSettingsSectionRevisions]);

    const lastSavedAt = formatDateForRender(lastSavedAtDisplay, hydrated, DATE_TIME_MEDIUM);
    const lastSavedSubtitle =
        lastSavedAt != null ? adminUi.lastSaved.replace("{datetime}", lastSavedAt) : undefined;

    return (
        <>
            <AppSaveBar
                id={SETTINGS_SAVE_BAR_ID}
                isSaving={isSaving}
                onSave={() => settingsFormRef.current?.requestSubmit()}
                onDiscard={() => {
                    flushSync(() => {
                        handleDiscard();
                    });
                }}
            />
                <form
                    id={SETTINGS_FORM_ID}
                    ref={settingsFormRef}
                    onSubmit={handleSaveBarSubmit}
                    onReset={handleSaveBarReset}
                >
                <s-stack gap="base">
                {lastSavedSubtitle ? (
                    <s-text color="subdued">{lastSavedSubtitle}</s-text>
                ) : null}
                {planBasic && (
                    <PlanUpgradeBanner
                        requiredPlan="Standard"
                        message={settingsChrome.planBasicBanner}
                    />
                )}
                {(actionData as { error?: string })?.error && (
                    <s-banner tone="critical">
                        <s-paragraph>{(actionData as { error?: string }).error}</s-paragraph>
                    </s-banner>
                )}

                    <s-query-container>
                        <s-stack gap="base">
                            {/* Mobile / narrow: compact Polaris section selector */}
                            <s-box display="@container (inline-size > 560px) none, auto">
                                <SettingsMobileNavSelect
                                    search={location.search}
                                    onSelect={selectSettingsSection}
                                    navUi={navUi}
                                />
                            </s-box>
                            <s-grid
                                gridTemplateColumns="@container (inline-size > 560px) auto 1fr, 1fr"
                                gap="base"
                                alignItems="start"
                            >
                            {/* Desktop / tablet: interstitial-nav sidebar (no hardcoded width, no custom CSS) */}
                            <s-box display="@container (inline-size > 560px) auto, none">
                                <SettingsSidebarNav
                                    activeSectionId={activeMainSectionId}
                                    emailSubIndex={emailSettingSubIndex}
                                    pathname={location.pathname}
                                    search={location.search}
                                    onSelect={selectSettingsSection}
                                    navUi={navUi}
                                />
                            </s-box>
                            <s-box>
                        {activeMainSectionId === "checkout-protection" &&
                            (checkoutSectionReady ? (
                            <CheckoutProtectionSection
                                initialData={checkoutProtection}
                                settings={customerApprovalSettings}
                                setSettings={setCustomerApprovalSettings}
                                adminUiLanguage={adminUiLanguage}
                                merchantPlan={merchantPlan}
                                onSettingsLockSync={(lock) => {
                                    if (lock.settingsUpdatedAt) setLastSavedAtDisplay(lock.settingsUpdatedAt);
                                    if (lock.settingsRevision) setSettingsRevision(lock.settingsRevision);
                                    if (lock.settingsSectionRevisions) {
                                        setSettingsSectionRevisions(
                                            lock.settingsSectionRevisions as Record<SettingsSectionId, string>,
                                        );
                                    }
                                }}
                            />
                            ) : (
                            <s-section>
                                <s-stack direction="inline" gap="small" alignItems="center">
                                    <s-spinner accessibilityLabel="Loading checkout protection" />
                                    <s-text color="subdued">Loading checkout protection...</s-text>
                                </s-stack>
                            </s-section>
                            ))}
                        {activeMainSectionId === "language" && !languageSectionReady && (
                            <s-section>
                                <s-stack direction="inline" gap="small" alignItems="center">
                                    <s-spinner accessibilityLabel="Loading translations" />
                                    <s-text color="subdued">Loading translations...</s-text>
                                </s-stack>
                            </s-section>
                        )}
                        {activeMainSectionId === "language" && languageSectionReady && (
                            <s-stack gap="base">
                                {planLanguageLocked && (
                                    <PlanUpgradeBanner
                                        requiredPlan="Standard"
                                        message={settingsChrome.planLanguageLockedBanner}
                                    />
                                )}
                                <s-section>
                                    <s-stack gap="base">
                                        <s-heading>{adminUi.languagesHeading}</s-heading>
                                        <s-paragraph color="subdued">
                                            {adminUi.languagesHelp}
                                        </s-paragraph>

                                        <s-select
                                            label={adminUi.defaultLanguage}
                                            value={effectiveDefault}
                                            disabled={planLanguageLocked}
                                            onChange={(e) => setSelectedDefault(e.currentTarget.value)}
                                        >
                                            {(enabledDefaultOptions.length > 0
                                                ? enabledDefaultOptions
                                                : [{ label: "English", value: "en" }]
                                            ).map((opt) => (
                                                <s-option key={opt.value} value={opt.value}>
                                                    {opt.label}
                                                </s-option>
                                            ))}
                                        </s-select>

                                        <s-stack gap="small">
                                            <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="small">
                                                <s-heading>{adminUi.activeLanguages}</s-heading>
                                                <s-stack direction="inline" gap="small" alignItems="center">
                                                    <s-text color="subdued">
                                                        {Array.from(enabledCodes).length} selected
                                                    </s-text>
                                                    <s-button
                                                        variant="secondary"
                                                        commandFor="settings-languages-popover"
                                                        command="--toggle"
                                                        disabled={planLanguageLocked}
                                                        onClick={() => setLangDropdownActive(!langDropdownActive)}
                                                    >
                                                        Manage
                                                    </s-button>
                                                    <s-popover
                                                        id="settings-languages-popover"
                                                        onHide={() => {
                                                            setLangDropdownActive(false);
                                                            setLangSearchQuery("");
                                                        }}
                                                    >
                                                        <s-box padding="small" inlineSize="300px">
                                                            <s-stack gap="small">
                                                                <s-search-field
                                                                    label={settingsChrome.searchLanguages}
                                                                    labelAccessibilityVisibility="exclusive"
                                                                    value={langSearchQuery}
                                                                    placeholder="Search by name or code"
                                                                    onInput={(e) =>
                                                                        setLangSearchQuery(e.currentTarget.value)
                                                                    }
                                                                />
                                                                {filteredLangs.length > 0 ? (
                                                                    <s-scroll-box maxBlockSize="260px">
                                                                        <s-choice-list
                                                                            multiple
                                                                            values={Array.from(enabledCodes)}
                                                                            onChange={(e) => {
                                                                                const selectedValues = Array.from(
                                                                                    (e.currentTarget.values ?? []) as string[],
                                                                                );
                                                                                const visibleCodes = new Set(
                                                                                    filteredLangs.map((l) => l.code),
                                                                                );
                                                                                const next = new Set<string>(
                                                                                    Array.from(enabledCodes).filter(
                                                                                        (c) => !visibleCodes.has(c),
                                                                                    ),
                                                                                );
                                                                                selectedValues.forEach((c) => next.add(c));
                                                                                const keepDefault = normalizeLangCode(selectedDefault) || "en";
                                                                                next.add(keepDefault);
                                                                                setEnabledCodes(
                                                                                    next.size > 0 ? next : new Set([keepDefault]),
                                                                                );
                                                                            }}
                                                                        >
                                                                            {filteredLangs.map((l) => (
                                                                                <s-choice key={l.code} value={l.code}>
                                                                                    {`${l.name} (${l.code})`}
                                                                                </s-choice>
                                                                            ))}
                                                                        </s-choice-list>
                                                                    </s-scroll-box>
                                                                ) : (
                                                                    <s-paragraph color="subdued">
                                                                        No languages found. Try another search, or add a custom language below.
                                                                    </s-paragraph>
                                                                )}
                                                            </s-stack>
                                                        </s-box>
                                                    </s-popover>
                                                </s-stack>
                                            </s-stack>
                                            <s-stack direction="inline" gap="small-200">
                                                {Array.from(enabledCodes).map((c) => {
                                                    const label =
                                                        allLangsWithCustom.find((l) => l.code === c)?.name ?? c;
                                                    return (
                                                        <s-badge key={c} tone="info">
                                                            {label}
                                                        </s-badge>
                                                    );
                                                })}
                                            </s-stack>
                                        </s-stack>

                                        <s-divider />

                                        <s-stack gap="small">
                                            <s-heading>Custom language</s-heading>
                                            {planCustomLanguageLocked && !planLanguageLocked && (
                                                <PlanUpgradeBanner
                                                    requiredPlan="Premium"
                                                    message="Add manual language codes on Premium."
                                                />
                                            )}
                                            <s-grid gridTemplateColumns="1fr 1fr auto" gap="small" alignItems="end">
                                                <s-text-field
                                                    label="Code"
                                                    value={newLangCode}
                                                    placeholder="e.g. fr"
                                                    disabled={planCustomLanguageLocked}
                                                    maxLength={12}
                                                    onInput={(e) => setNewLangCode(e.currentTarget.value)}
                                                />
                                                <s-text-field
                                                    label="Name"
                                                    value={newLangName}
                                                    placeholder="e.g. French"
                                                    disabled={planCustomLanguageLocked}
                                                    onInput={(e) => setNewLangName(e.currentTarget.value)}
                                                />
                                                <s-button
                                                    variant="primary"
                                                    onClick={handleAddCustomLanguage}
                                                    disabled={planCustomLanguageLocked}
                                                >
                                                    Add
                                                </s-button>
                                            </s-grid>
                                            {customLanguages.length > 0 && (
                                                <s-stack gap="small-200">
                                                    {customLanguages.map((l) => (
                                                        <s-stack
                                                            key={l.code}
                                                            direction="inline"
                                                            justifyContent="space-between"
                                                            alignItems="center"
                                                        >
                                                            <s-text>
                                                                {l.name}{" "}
                                                                <s-text color="subdued">({l.code})</s-text>
                                                            </s-text>
                                                            <s-button
                                                                variant="tertiary"
                                                                tone="critical"
                                                                onClick={() => handleRemoveCustomLanguage(l.code)}
                                                                disabled={planCustomLanguageLocked}
                                                            >
                                                                Remove
                                                            </s-button>
                                                        </s-stack>
                                                    ))}
                                                </s-stack>
                                            )}
                                        </s-stack>

                                        {enabledCodes.size === 0 && (
                                            <s-banner tone="warning">
                                                <s-paragraph>
                                                    At least one language must be enabled. English will be used if none selected.
                                                </s-paragraph>
                                            </s-banner>
                                        )}
                                    </s-stack>
                                </s-section>

                                <s-section>
                                    <LanguageTranslationsPanel
                                        forms={translationForms}
                                        selectedFormId={selectedTranslationFormId}
                                        onSelectForm={handleSelectTranslationForm}
                                        entries={editorEntries}
                                        sections={editorSections}
                                        selectedLangTab={selectedLangTab}
                                        onSelectLang={setSelectedLangTab}
                                        enabledLangs={enabledCodesList.map((code) => ({
                                            code,
                                            name:
                                                allLangsWithCustom.find((l) => l.code === code)?.name ||
                                                code,
                                        }))}
                                        translations={translations}
                                        sourceLanguage={selectedDefault}
                                        defaultLanguage={selectedDefault}
                                        defaultTranslationsEn={defaultTranslationsEn}
                                        defaultTranslationsByLang={defaultTranslationsByLang}
                                        onUpdateTranslation={updateTranslation}
                                        translationSearch={translationSearch}
                                        onSearchChange={setTranslationSearch}
                                        translationProviderConfigured={translationProvider.configured}
                                        translationProviderMessage={translationProvider.message}
                                        autoTranslateError={autoTranslateError}
                                        onDismissAutoTranslateError={() => setAutoTranslateError(null)}
                                        autoTranslateNotice={autoTranslateNotice}
                                        isAutoTranslating={isAutoTranslating}
                                        isResettingLanguage={isResettingLanguage}
                                        planLanguageLocked={planLanguageLocked}
                                        onAutoTranslate={handleAutoTranslate}
                                        onReviewOutdated={handleReviewOutdated}
                                        onMarkReviewed={handleMarkReviewed}
                                        adminLanguage={adminUiLanguage}
                                        onOpenReset={() => setResetLanguageModalOpen(true)}
                                        onSaveTranslations={handleSaveTranslations}
                                        isSavingTranslations={isSaving}
                                        showAutoTranslateButton={
                                            normalizeLangCode(selectedLangTab) !==
                                            (normalizeLangCode(selectedDefault) || "en")
                                        }
                                        identityIssues={identityIssues}
                                        onRepairIdentities={handleRepairIdentities}
                                        isRepairingIdentities={isRepairingIdentities}
                                        identityRepairNotice={identityRepairNotice}
                                    />
                                    <s-modal
                                        id="reset-language-modal"
                                        ref={(el) => {
                                            resetLanguageModalRef.current = el as
                                                | (HTMLElement & {
                                                      showOverlay?: () => void;
                                                      hideOverlay?: () => void;
                                                  })
                                                | null;
                                        }}
                                        heading={getTranslationPanelUiStrings(adminUiLanguage).resetHeading}
                                        onHide={() => {
                                            if (!isResettingLanguage) setResetLanguageModalOpen(false);
                                        }}
                                    >
                                        <s-paragraph>
                                            {getTranslationPanelUiStrings(adminUiLanguage)
                                                .resetBody.replace(
                                                    "{language}",
                                                    [...allLanguages, ...customLanguages].find(
                                                        (l) => l.code === selectedLangTab,
                                                    )?.name || selectedLangTab,
                                                )
                                                .replace(
                                                    "{form}",
                                                    translationForms.find((f) => f.id === selectedTranslationFormId)
                                                        ?.name || "this form",
                                                )}
                                        </s-paragraph>
                                        <s-button
                                            slot="secondary-actions"
                                            commandFor="reset-language-modal"
                                            command="--hide"
                                            disabled={isResettingLanguage}
                                            onClick={() => setResetLanguageModalOpen(false)}
                                        >
                                            Cancel
                                        </s-button>
                                        <s-button
                                            slot="primary-action"
                                            variant="primary"
                                            tone="critical"
                                            loading={isResettingLanguage}
                                            disabled={isResettingLanguage || planLanguageLocked}
                                            onClick={handleConfirmResetLanguage}
                                        >
                                            {isResettingLanguage ? "Resetting…" : "Reset language"}
                                        </s-button>
                                    </s-modal>
                                </s-section>
                            </s-stack>
                        )}

                        {activeMainSectionId === "customer-approval" && (
                            <s-stack gap="base">
                                <ApprovalSettingsPanel
                                    settings={customerApprovalSettings}
                                    setSettings={setCustomerApprovalSettings}
                                    planManualApprovalLocked={planManualApprovalLocked}
                                    emailOnApprove={customerApprovalSettings.emailOnApprove === true}
                                    translations={translations}
                                    defaultLanguage={selectedDefault || defaultLanguage || "en"}
                                    defaultTranslationsEn={defaultTranslationsEn}
                                    onUpdateTranslation={updateTranslation}
                                    onResetCustomerMessages={() => {
                                        const lang = selectedDefault || defaultLanguage || "en";
                                        setTranslations((prev) => {
                                            const nextLang = { ...(prev[lang] || {}) };
                                            for (const key of APPROVAL_CUSTOMER_MESSAGE_KEYS) {
                                                nextLang[key] = defaultTranslationsEn[key] || "";
                                            }
                                            return { ...prev, [lang]: nextLang };
                                        });
                                        setCustomerApprovalSettings((prev) => ({
                                            ...prev,
                                            successMessage:
                                                defaultTranslationsEn.success_message ||
                                                CUSTOMER_APPROVAL_DEFAULTS.successMessage,
                                            pendingRegistrationScreenTitle:
                                                defaultTranslationsEn.registration_pending_heading ||
                                                CUSTOMER_APPROVAL_DEFAULTS.pendingRegistrationScreenTitle,
                                            pendingRegistrationScreenMessage:
                                                defaultTranslationsEn.registration_pending_message ||
                                                CUSTOMER_APPROVAL_DEFAULTS.pendingRegistrationScreenMessage,
                                        }));
                                    }}
                                    storeDomain={initialStoreDomain || ""}
                                    allowedRedirectHosts={[
                                        initialStoreDomain || "",
                                        `${initialStoreDomain || ""}.myshopify.com`,
                                    ]}
                                    adminUiLanguage={adminUiLanguage}
                                    ruleSourceFields={approvalRuleSourceFields as never[]}
                                />
                                <ShopifyFlowIntegrationSection />
                                <SpamProtectionSection {...spamProtection} />
                            </s-stack>
                        )}
                        {activeMainSectionId === "email-setting" && (
                            <s-section>
                                <s-stack gap="base">
                                    <s-heading>
                                        {emailSettingSubIndex === 1 ? navUi.delivery : navUi.notifications}
                                    </s-heading>
                                {emailSettingSubIndex === 0 ? (
                                    <EmailNotificationCards
                                        disabled={planSmtpLocked}
                                        settings={customerApprovalSettings}
                                        setSettings={setCustomerApprovalSettings}
                                        shopDisplayName={initialStoreName ?? "Store"}
                                    />
                                ) : (
                                    <fieldset disabled={planSmtpLocked} style={{ border: "none", margin: 0, padding: 0, minWidth: 0 }}>
                                        <s-stack gap="base">
                                            <s-choice-list
                                                label={emailDeliveryUi.deliveryMethodLabel}
                                                name="emailProvider"
                                                values={[emailProvider]}
                                                onChange={(e) => {
                                                    const selected = Array.from((e.currentTarget.values ?? []) as string[])[0];
                                                    setEmailProvider(selected === "smtp" ? "smtp" : "approvefy");
                                                }}
                                            >
                                                <s-choice value="approvefy">
                                                    {emailDeliveryUi.approvefyEmail}
                                                    <s-text slot="details">
                                                        {emailDeliveryUi.approvefyEmailDefault}. {emailDeliveryUi.approvefyEmailHelp}
                                                    </s-text>
                                                </s-choice>
                                                <s-choice value="smtp">
                                                    {emailDeliveryUi.customSmtp}
                                                    <s-text slot="details">{emailDeliveryUi.customSmtpHelp}</s-text>
                                                </s-choice>
                                            </s-choice-list>
                                            {emailProvider === "approvefy" ? (
                                                <s-stack gap="small">
                                                    <s-stack direction="inline" gap="small" alignItems="center">
                                                        <s-badge tone={emailDelivery?.resendEnabled && emailDelivery?.resendConfigured && !emailDelivery?.usageLimited ? "success" : undefined}>
                                                            {emailDelivery?.usageLimited
                                                                ? emailDeliveryUi.statusLimitReached
                                                                : emailDelivery?.resendEnabled && emailDelivery?.resendConfigured
                                                                  ? emailDeliveryUi.statusReady
                                                                  : emailDelivery?.resendEnabled
                                                                    ? emailDeliveryUi.statusResendUnavailable
                                                                    : emailDeliveryUi.statusResendDisabled}
                                                        </s-badge>
                                                    </s-stack>
                                                    <s-paragraph color="subdued">
                                                        {emailDeliveryUi.defaultSenderLabel}: {(initialStoreName || "Store").trim()} &lt;{emailDelivery?.defaultFromEmail || "notifications@approvefy.xloxi.com"}&gt;
                                                    </s-paragraph>
                                                    <s-paragraph color="subdued">{emailDeliveryUi.replyToNote}</s-paragraph>
                                                    {smtpHost && smtpFromEmail ? (
                                                        <s-paragraph color="subdued">{emailDeliveryUi.savedSmtpPreserved}</s-paragraph>
                                                    ) : null}
                                                </s-stack>
                                            ) : (
                                                <>
                                            <s-paragraph color="subdued">{emailDeliveryUi.customSmtpHelp}</s-paragraph>
                                            {emailDelivery?.smtpConfigured ? (
                                                <s-badge tone="success">{emailDeliveryUi.statusSmtpActive}</s-badge>
                                            ) : (
                                                <s-banner tone="warning">{emailDeliveryUi.statusSmtpIncomplete}</s-banner>
                                            )}
                                            <SmtpSetupNotice />
                                            <s-stack direction="inline" gap="small" alignItems="center">
                                                <s-button
                                                    variant="secondary"
                                                    onClick={() => {
                                                        setSmtpHost("smtp.gmail.com");
                                                        setSmtpPort("587");
                                                        setSmtpSecure(true);
                                                        if (smtpFromEmail && /@gmail\.com$/i.test(smtpFromEmail.trim())) {
                                                            setSmtpUser(smtpFromEmail.trim());
                                                        }
                                                    }}
                                                >
                                                    Use Gmail
                                                </s-button>
                                                <s-text color="subdued">
                                                    Gmail needs an{" "}
                                                    <s-link href="https://support.google.com/accounts/answer/185833" target="_blank">
                                                        App Password
                                                    </s-link>
                                                    , not your regular password.
                                                </s-text>
                                            </s-stack>
                                            <s-text-field
                                                label={adminUi.smtpHost}
                                                value={smtpHost}
                                                placeholder="smtp.gmail.com"
                                                onInput={(e) => setSmtpHost(e.currentTarget.value)}
                                            />
                                            <s-grid gridTemplateColumns="1fr 1fr" gap="small" alignItems="end">
                                                <s-number-field
                                                    label={adminUi.port}
                                                    value={smtpPort}
                                                    onInput={(e) => setSmtpPort(e.currentTarget.value)}
                                                />
                                                <s-checkbox
                                                    label={adminUi.useTls}
                                                    checked={smtpSecure}
                                                    onChange={(e) =>
                                                        setSmtpSecure(readPolarisCheckboxChecked(e))
                                                    }
                                                />
                                            </s-grid>
                                            <s-grid gridTemplateColumns="1fr 1fr" gap="small">
                                                <s-email-field
                                                    label={adminUi.fromEmail}
                                                    value={smtpFromEmail}
                                                    placeholder="you@gmail.com"
                                                    onInput={(e) => {
                                                        const val = e.currentTarget.value;
                                                        setSmtpFromEmail(val);
                                                        if (val && /@gmail\.com$/i.test(val.trim()) && !smtpHost) {
                                                            setSmtpHost("smtp.gmail.com");
                                                            setSmtpPort("587");
                                                            setSmtpSecure(true);
                                                            setSmtpUser(val.trim());
                                                        }
                                                    }}
                                                />
                                                <s-text-field
                                                    label={adminUi.fromName}
                                                    value={smtpFromName}
                                                    placeholder="Your Store"
                                                    onInput={(e) => setSmtpFromName(e.currentTarget.value)}
                                                />
                                            </s-grid>
                                            <s-grid gridTemplateColumns="1fr 1fr" gap="small">
                                                <s-text-field
                                                    label={adminUi.username}
                                                    value={smtpUser}
                                                    placeholder="Same as from email"
                                                    onInput={(e) => setSmtpUser(e.currentTarget.value)}
                                                />
                                                <s-password-field
                                                    label={adminUi.password}
                                                    value={smtpPassword}
                                                    placeholder={
                                                        /@gmail\.com$/i.test(smtpFromEmail.trim())
                                                            ? "App Password"
                                                            : "Leave blank to keep existing"
                                                    }
                                                    onInput={(e) => setSmtpPassword(e.currentTarget.value)}
                                                />
                                            </s-grid>
                                                </>
                                            )}
                                        </s-stack>
                                    </fieldset>
                                )}
                                </s-stack>
                            </s-section>
                        )}
                        {activeMainSectionId === "store-setting" && (
                            <StoreSettingsPanel
                                storeUi={storeUi}
                                settings={customerApprovalSettings}
                                setSettings={setCustomerApprovalSettings}
                                storeDomain={initialStoreDomain ?? ""}
                                registrationDestination={registrationPageDestination}
                                customerAccountsVersion={
                                    checkoutProtection.capabilities.customerAccountsVersion
                                }
                                postLoginDestinationWarning={
                                    checkoutProtection.authSettings?.destinationWarning ?? null
                                }
                                appEmbedEnabled={appEmbedEnabled}
                                themeSetupCheckAvailable={themeSetupCheckAvailable}
                                publishedThemeName={publishedThemeName}
                                customerAccountMenuIntegration={customerAccountMenuIntegration}
                                registerMenuLabel={
                                    (formTranslations[defaultLanguage] || {})
                                        .account_menu_register ||
                                    (defaultTranslationsByLang[defaultLanguage] || {})
                                        .account_menu_register ||
                                    defaultTranslationsEn.account_menu_register ||
                                    "Register"
                                }
                            />
                        )}
                        {activeMainSectionId === "legal" && (
                            <SettingsLegalSection
                                shop={legalDpa?.shop || initialStoreDomain || ""}
                                dpa={legalDpa}
                                deliveries={legalDeliveries}
                                documents={legalDocuments}
                                acceptedDpaDocument={acceptedDpaDocument}
                                actionFlash={actionData as SettingsLegalActionFlash | null}
                            />
                        )}
                            </s-box>
                        </s-grid>
                        </s-stack>
                    </s-query-container>
                </s-stack>
                </form>
        </>
    );
}
