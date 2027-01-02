/**
 * Settings section diagnostics. Kept off the critical Settings loader path so
 * saved merchant settings can render before Shopify inspections complete.
 */
import type { CheckoutProtectionUiData } from "../components/CheckoutProtectionSection";
import type { CustomerAccountMenuIntegrationUi, RegistrationPageDestinationUi } from "../components/StoreSettingsPanel";
import { DEFAULT_CHECKOUT_MESSAGES, normalizeCheckoutProtectionMode } from "./checkout-validation-config";
import { getB2bAccessSettingsForShop } from "./b2b-persistence.server";
import { inspectCheckoutValidationReadiness } from "./checkout-validation-lifecycle.server";
import {
  inspectCustomerAccountMenuIntegration,
  type CustomerAccountMenuIntegrationInspection,
} from "./customer-account-menu-integration.server";
import { detectShopifyCustomerAccountsVersion } from "./shopify-customer-accounts.server";
import {
  ensureRegistrationStorefrontPage,
  inspectRegistrationPageDestination,
} from "./registration-page.server";
import { getSmtpSettings } from "./smtp.server";
import { getThemeSetupStatus } from "./theme-setup-status.server";
import { discoverShopTranslationContent } from "./translation-content-discovery.server";
import { migrateLegacyOptionKeysInPacks } from "./translation-option-identity";
import { resolveCollectRegistrationPassword } from "./legacy-password-permission.server";
import type { ExtendedCustomerAccountsVersion } from "./storefront-auth";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { getCachedAppSettings } from "./cached-settings.server";

type AdminGraphql = {
  graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;
};

const EMPTY_REMOTE = {
  shopifyValidationId: null,
  functionId: null,
  functionInstalled: false,
  duplicateValidationIds: [] as string[],
  remoteEnabled: false,
  remoteBlockOnFailure: false,
  remoteMode: null,
  remoteConfigRevision: null,
  remoteConfigValid: false,
  hasRequiredScopes: false,
  missingScopes: ["read_validations", "write_validations"],
  activationStatus: "not_configured" as const,
  lastVerifiedAt: null,
  lastError: null,
};

export function mapCheckoutReadinessToUi(
  readiness: Awaited<ReturnType<typeof inspectCheckoutValidationReadiness>>,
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
      s.checkoutBlockedUnapprovedMessage || DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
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

export async function loadPersistedCheckoutProtectionUi(
  shop: string,
): Promise<CheckoutProtectionUiData> {
  const { settings, customerAccountsVersion } = await getB2bAccessSettingsForShop(shop);
  const remote = settings.checkoutValidationRemote;
  return {
    desiredMode: normalizeCheckoutProtectionMode(settings.checkoutProtectionMode),
    requireAuthentication: settings.checkoutRequireAuthentication !== false,
    approvedTags: settings.checkoutApprovedTags ?? ["status:approved"],
    requireCompanyContact: settings.checkoutRequireCompanyContact !== false,
    blockedGuestMessage:
      settings.checkoutBlockedGuestMessage || DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
    blockedUnapprovedMessage:
      settings.checkoutBlockedUnapprovedMessage || DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
    blockedStrictB2bMessage:
      settings.checkoutBlockedStrictB2bMessage || DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
    configRevision: settings.checkoutConfigRevision ?? 0,
    capabilities: {
      isShopifyPlus: false,
      hasCompaniesAccess: false,
      customerAccountsVersion,
      supportedForStrictB2bMode: false,
      planDisplayName: null,
    },
    scopes: {
      hasRequiredScopes: remote?.hasRequiredScopes === true,
      missingScopes:
        normalizeCheckoutProtectionMode(settings.checkoutProtectionMode) === "off" &&
        remote?.unverifiedRemoteRule !== true
          ? []
          : remote?.hasRequiredScopes === true
            ? []
            : remote?.missingScopes ?? ["read_validations", "write_validations"],
    },
    verifiedLive: false,
    functionInfo: {
      installed: false,
      title: null,
      apiVersion: null,
    },
    remote: remote ?? EMPTY_REMOTE,
    eligibility: {
      legacyTagSupported: false,
      strictB2bSupported: false,
      legacyTagBlockers: ["Checkout diagnostics load when this section is opened."],
      strictB2bBlockers: ["Checkout diagnostics load when this section is opened."],
      functionAvailabilityNote:
        "Tag protection works on all Shopify plans. Strict B2B needs a Shopify Plus plan and New Customer Accounts.",
      nativeValidationCompatibility: "unknown",
    },
  };
}

export async function inspectSettingsCheckoutSection(
  admin: AdminGraphql,
  shop: string,
): Promise<CheckoutProtectionUiData> {
  try {
    const readiness = await inspectCheckoutValidationReadiness(admin, shop, {
      persistSnapshot: false,
    });
    return mapCheckoutReadinessToUi(readiness);
  } catch (err) {
    console.warn("[Settings] Checkout validation readiness check failed:", err);
    return loadPersistedCheckoutProtectionUi(shop);
  }
}

/** Live account version, so a recent migration is respected. Read-only. */
export async function resolveMenuCustomerAccountsVersion(
  admin: AdminGraphql,
  shop: string,
): Promise<ExtendedCustomerAccountsVersion> {
  try {
    return (await detectShopifyCustomerAccountsVersion(admin, shop, { persist: false })).version;
  } catch {
    return "unknown";
  }
}

export function mapCustomerAccountMenuToUi(
  inspection: CustomerAccountMenuIntegrationInspection,
): CustomerAccountMenuIntegrationUi {
  return {
    ok: inspection.ok,
    status: inspection.status,
    requiredScopes: [...inspection.requiredScopes],
    missingScopes: inspection.missingScopes,
    hasNavigationScopes: inspection.hasNavigationScopes,
    menuHandle: inspection.menuHandle,
    menus: inspection.menus,
    selectedMenu: inspection.selectedMenu,
    registrationPath: inspection.registrationPath,
    registrationPagePublished: inspection.registrationPagePublished,
    message: inspection.message,
    manualSetupSteps: inspection.manualSetupSteps,
    customerAccountsVersion: inspection.customerAccountsVersion,
  };
}

export async function inspectSettingsStoreSection(
  admin: AdminGraphql,
  shop: string,
): Promise<{
  registrationPageDestination: RegistrationPageDestinationUi;
  destinationWarning: string | null;
  destinationOk: boolean;
  appEmbedEnabled: boolean;
  themeSetupCheckAvailable: boolean;
  publishedThemeName: string | null;
  customerAccountMenuIntegration: CustomerAccountMenuIntegrationUi | null;
  registrationDestinationAvailable: boolean;
}> {
  const settingsRow = await getCachedAppSettings(shop);
  const cas = parseCustomerApprovalSettings(settingsRow?.customerApprovalSettings);
  const guestCheckoutRedirectUrl =
    typeof cas.guestCheckoutRedirectUrl === "string" && cas.guestCheckoutRedirectUrl.trim()
      ? cas.guestCheckoutRedirectUrl
      : "/pages/customer-registration";
  const postLoginRedirectPath =
    typeof cas.postLoginRedirectPath === "string" ? cas.postLoginRedirectPath : "/";

  let destinationWarning: string | null = null;
  let destinationOk = true;
  let registrationPageDestination: RegistrationPageDestinationUi = {
    ok: true,
    warning: null,
    pageExists: false,
    pagePublished: false,
    targetsRegistrationPage: false,
  };
  let appEmbedEnabled = false;
  let themeSetupCheckAvailable = false;
  let publishedThemeName: string | null = null;
  let registrationDestinationAvailable = true;

  try {
    const themeSetup = await getThemeSetupStatus(admin, shop);
    appEmbedEnabled = themeSetup.appEmbedEnabled === true;
    themeSetupCheckAvailable = themeSetup.themeCheckAvailable === true;
    publishedThemeName = themeSetup.mainThemeName;
  } catch (themeErr) {
    console.warn("[Settings] theme setup status failed:", themeErr);
  }

  try {
    let guestDest = await inspectRegistrationPageDestination(admin, guestCheckoutRedirectUrl, shop);
    let destStatus = await inspectRegistrationPageDestination(admin, postLoginRedirectPath, shop);
    destinationWarning = destStatus.warning;
    destinationOk = destStatus.ok;
    const needsHeal =
      (!guestDest.ok &&
        guestDest.targetsRegistrationPage &&
        guestDest.pageExists &&
        !guestDest.pagePublished) ||
      (!destStatus.ok &&
        destStatus.targetsRegistrationPage &&
        destStatus.pageExists &&
        !destStatus.pagePublished);
    if (needsHeal) {
      await ensureRegistrationStorefrontPage(admin, shop);
      guestDest = await inspectRegistrationPageDestination(admin, guestCheckoutRedirectUrl, shop);
      destStatus = await inspectRegistrationPageDestination(admin, postLoginRedirectPath, shop);
      destinationWarning = destStatus.warning;
      destinationOk = destStatus.ok;
    }
    registrationPageDestination = {
      ok: guestDest.ok,
      warning: guestDest.warning,
      pageExists: guestDest.pageExists,
      pagePublished: guestDest.pagePublished,
      targetsRegistrationPage: guestDest.targetsRegistrationPage,
    };
    registrationDestinationAvailable = !guestDest.targetsRegistrationPage || guestDest.ok;
  } catch (destErr) {
    console.warn("[Settings] registration destination inspection failed:", destErr);
  }

  let customerAccountMenuIntegration: CustomerAccountMenuIntegrationUi | null = null;
  try {
    const inspection = await inspectCustomerAccountMenuIntegration(admin, {
      shop,
      registrationPath: guestCheckoutRedirectUrl,
      customerAccountsVersion: await resolveMenuCustomerAccountsVersion(admin, shop),
    });
    customerAccountMenuIntegration = mapCustomerAccountMenuToUi(inspection);
  } catch (menuErr) {
    console.warn("[Settings] customer account menu inspection failed:", menuErr);
  }

  return {
    registrationPageDestination,
    destinationWarning,
    destinationOk,
    appEmbedEnabled,
    themeSetupCheckAvailable,
    publishedThemeName,
    customerAccountMenuIntegration,
    registrationDestinationAvailable,
  };
}

export async function loadSettingsLanguageSection(input: {
  shop: string;
  formId?: string | null;
  showAuthTabs: boolean;
  showCheckoutApprovalPopup: boolean;
  showPriceVisibility?: boolean;
  customerAccountsVersion: string;
  formTranslations: Record<string, Record<string, string>>;
  admin?: AdminGraphql | null;
}) {
  const discovered = await discoverShopTranslationContent(input.shop, {
    formId: input.formId,
    features: {
      showAuthTabs: input.showAuthTabs,
      showCheckoutApprovalPopup: input.showCheckoutApprovalPopup,
      showPriceVisibility: input.showPriceVisibility === true,
      passwordCollectionAllowed: await resolveCollectRegistrationPassword(
        input.admin,
        input.shop,
        input.customerAccountsVersion as ExtendedCustomerAccountsVersion,
      ),
    },
    formTranslations: input.formTranslations,
  });
  // In-memory only — persist migrations on Save (never write on Settings load).
  const migratedPacks = migrateLegacyOptionKeysInPacks(
    input.formTranslations,
    discovered.legacyOptionMigrations,
  );
  return {
    translationKeys: discovered.keys,
    translationEntries: discovered.entries,
    translationSections: discovered.sections,
    translationForms: discovered.forms,
    selectedTranslationFormId: discovered.selectedFormId,
    translationCatalogKeyCount: discovered.catalogKeyCount,
    translationIdentityIssues: discovered.identityIssues || [],
    defaultTranslationsEn: {
      ...discovered.sourceDefaultsEn,
      ...(migratedPacks.formTranslations.en || {}),
    },
    formTranslations: migratedPacks.formTranslations,
  };
}

export async function loadSettingsEmailSection(shop: string) {
  const { getEmailDeliveryPublicStatus } = await import("./email-delivery.server");
  const [smtpSettings, emailDelivery] = await Promise.all([
    getSmtpSettings(shop),
    getEmailDeliveryPublicStatus(shop),
  ]);
  return { smtpSettings, emailDelivery };
}
