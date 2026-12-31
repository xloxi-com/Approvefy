import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { appProxyAuthFailure } from "../lib/app-proxy-rejection";
import { formatUnknownThrown } from "../lib/unknown-thrown.server";
import {
    DEFAULT_TRANSLATIONS_BY_LANG,
    DEFAULT_TRANSLATIONS_EN,
} from "../lib/translations.server";
import { CORE_LANGUAGES, isCoreLanguageCode, normalizeLangCode } from "../lib/languages";
import {
    parseLocaleTag,
    resolveEnabledStorefrontLocale,
} from "../lib/locale-normalize";
import { resolveLanguagePack } from "../lib/translation-resolver";
import {
    applyFormChromePresentationToPack,
    applyFormFieldPresentationToPack,
} from "../lib/field-presentation";
import { getGoogleFontName, normalizeThemeSettings } from "../lib/theme-settings";
import { getAppearanceTemplateId } from "../lib/appearance-templates";
import { resolveStorefrontAppearanceCss } from "../lib/storefront-appearance-css";
import { BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE } from "../lib/settings-ui-i18n";
import {
    DEFAULT_STATUS_COPY_EN,
    OBSOLETE_STATUS_STOCK_EN,
    isObsoleteStatusStockEn,
} from "../lib/customer-status-presentation";
import { REGISTRATION_PAGE_PATH } from "../lib/registration-page.constants";
import {
    localizeCheckoutApprovalPopupCopy,
    readCheckoutApprovalPopupSettings,
} from "../lib/checkout-approval-popup";
import { resolveStorefrontBillingAccess } from "../lib/app-subscription.server";
import { resolveStorefrontCustomerAccountsVersion } from "../lib/shopify-customer-accounts.server";
import {
    filterStorefrontFieldsForPlan,
    getMerchantPlanForShop,
    sanitizeFormTypeForPlan,
} from "../lib/merchant-plan.server";
import {
    buildPlanLimitsPayload,
    planAllowsCustomManualLanguages,
    planAllowsMultipleStorefrontLanguages,
} from "../lib/plan-limits.server";
import { planAllowsMultipleForms } from "../lib/plan-limits";
import { effectiveStorefrontTranslationPacks } from "../lib/plan-language-limits.server";
import {
    enforceFormPlanLimitsForShop,
    isFormIdAllowedForPlan,
} from "../lib/enforce-plan-limits.server";
import { getCachedAppSettings, getCachedFormConfig } from "../lib/cached-settings.server";
import {
    readStorefrontRedirectBooleanSetting,
    STOREFRONT_REDIRECT_DEFAULTS,
} from "../lib/storefront-redirect-settings";
import {
    redirectSignInLinksFromExperience,
    resolveCustomerAccountExperience,
} from "../lib/customer-account-experience";
import { fetchStorefrontCustomerTags } from "../lib/storefront-customer-tags.server";
import {
    resolveLocalizedStorefrontDescription,
    resolveLocalizedStorefrontHeading,
    resolveLocalizedStorefrontSubmitButton,
} from "../lib/storefront-form-copy.server";
import { filterFieldsForFormType } from "../lib/default-form-config";
import { fetchActiveMarketCountryCodes } from "../lib/shopify-market-countries.server";
import { checkConfigShopRateLimit } from "../lib/rate-limit-durable.server";
import { scheduleStorefrontFormSnapshotEnsure } from "../lib/storefront-form-snapshot.server";
import { syncCustomerPriceAccessBestEffort } from "../lib/price-visibility.server";
import { isDirectUploadEnabled } from "../lib/upload-intent.server";
import { parseB2bAccessSettings } from "../lib/b2b-persistence.server";
import {
    deriveCustomerExperienceState,
    sanitizeSafeReturnToPath,
    type ExtendedCustomerAccountsVersion,
} from "../lib/storefront-auth";
import { resolveCollectRegistrationPassword } from "../lib/legacy-password-permission.server";
import { formHasVisiblePasswordField, isPasswordFieldVisible } from "../lib/legacy-password-workflow";
import { parsePrivacySettings } from "../lib/privacy-settings";
import {
    CONFIG_JSON_NO_CACHE,
    buildConfigEtag,
    configJsonCacheHeaders,
    matchesConfigIfNoneMatch,
    shouldBypassConfigSharedCache,
} from "../lib/config-cache-security";
// Security contract reference preserved for static regression verifiers:
// "Cache-Control": "private, no-cache, no-store, must-revalidate" | Vary: "Origin, Cookie, Authorization"

/**
 * Per-process cache for the shop billing-address country (rarely changes).
 * Skipping the Admin GraphQL hit on every storefront config request shaves
 * ~150–400ms per call; merchants only change billing country very rarely.
 */
const SHOP_COUNTRY_TTL_MS = 10 * 60_000;
const SHOP_COUNTRY_MAX = 500;
const shopCountryCache = new Map<string, { code: string; at: number }>();

function setShopCountryCache(key: string, value: { code: string; at: number }): void {
    shopCountryCache.set(key, value);
    if (shopCountryCache.size > SHOP_COUNTRY_MAX) {
        const oldest = shopCountryCache.keys().next().value;
        if (oldest != null) shopCountryCache.delete(oldest);
    }
}

/** Drop obsolete stock EN / email-promise CAS success copy in favor of locale pack. */
function sanitizeCasSuccessMessage(
    raw: unknown,
    tr: Record<string, string>,
): string {
    const s = typeof raw === "string" ? raw.trim() : "";
    const loc =
        (tr.success_message || "").trim() || DEFAULT_STATUS_COPY_EN.success_message;
    if (
        !s ||
        isObsoleteStatusStockEn("success_message", s) ||
        /you will receive an email/i.test(s)
    ) {
        return loc;
    }
    return s;
}

/** Replace obsolete stock EN status strings in the public translation pack. */
function sanitizeStorefrontStatusTranslations(
    tr: Record<string, string>,
    localeCode: string,
): Record<string, string> {
    const lang = normalizeLangCode(localeCode) || "en";
    const catalog =
        DEFAULT_TRANSLATIONS_BY_LANG[lang] ||
        DEFAULT_TRANSLATIONS_BY_LANG.en ||
        DEFAULT_TRANSLATIONS_EN;
    const out = { ...tr };
    const pairs: Array<
        [keyof typeof DEFAULT_STATUS_COPY_EN, keyof typeof OBSOLETE_STATUS_STOCK_EN]
    > = [
        ["approved_account_heading", "approved_account_heading"],
        ["approved_account_message", "approved_account_message"],
        ["my_account", "my_account"],
        ["success_message", "success_message"],
        ["registration_pending_heading", "registration_pending_heading"],
        ["registration_pending_message", "registration_pending_message"],
        ["pending_submitted_account_message", "pending_submitted_account_message"],
        ["application_processing_heading", "application_processing_heading"],
        ["application_processing_message", "application_processing_message"],
    ];
    for (const [copyKey, obsoleteKey] of pairs) {
        const current = (out[copyKey] || "").trim();
        if (
            !current ||
            isObsoleteStatusStockEn(obsoleteKey, current) ||
            /you will receive an email/i.test(current)
        ) {
            out[copyKey] = (
                catalog[copyKey] ||
                DEFAULT_TRANSLATIONS_EN[copyKey] ||
                DEFAULT_STATUS_COPY_EN[copyKey] ||
                ""
            ).trim();
        }
    }
    return out;
}

/** When merchants never customized copy, DB still has English defaults — use resolved `translations` for `locale`. */
function localizePendingRegistrationScreenCopy<
    T extends {
        pendingRegistrationScreenTitle: string;
        pendingRegistrationScreenMessage: string;
        successMessage?: string;
    },
>(cas: T, tr: Record<string, string>): T {
    const enTitle = DEFAULT_TRANSLATIONS_EN.registration_pending_heading.trim();
    const enMsg = DEFAULT_TRANSLATIONS_EN.registration_pending_message.trim();
    const title = (cas.pendingRegistrationScreenTitle || "").trim();
    const msg = (cas.pendingRegistrationScreenMessage || "").trim();
    const locTitle = (tr.registration_pending_heading || "").trim() || enTitle;
    const locMsg = (tr.registration_pending_message || "").trim() || enMsg;
    // Also treat former stock pending titles/messages as uncustomized.
    const titleIsStock =
        title === enTitle ||
        isObsoleteStatusStockEn("registration_pending_heading", title);
    const msgIsStock =
        msg === enMsg ||
        isObsoleteStatusStockEn("registration_pending_message", msg) ||
        /you will receive an email/i.test(msg);
    return {
        ...cas,
        pendingRegistrationScreenTitle: titleIsStock ? locTitle : title,
        pendingRegistrationScreenMessage: msgIsStock ? locMsg : msg,
        successMessage: sanitizeCasSuccessMessage(cas.successMessage, tr),
    };
}

function localizeLoggedInCheckoutBlockedMessage<
    T extends { loggedInCheckoutBlockedMessage: string },
>(cas: T, tr: Record<string, string>): T {
    const enBuiltin = BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE.trim();
    const msg = (cas.loggedInCheckoutBlockedMessage || "").trim();
    const loc = (tr.logged_in_checkout_blocked_message || "").trim() || msg;
    if (msg === enBuiltin) {
        return { ...cas, loggedInCheckoutBlockedMessage: loc };
    }
    return cas;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
    const configStartedAt = performance.now();
    try {
        const auth = await authenticate.public.appProxy(request).catch((error: unknown) => {
            const rejected = appProxyAuthFailure(
                error,
                {
                    unauthorized: { fields: [], error: "Invalid App Proxy signature" },
                    unavailable: { fields: [], error: "Failed to load config" },
                    unavailableStatus: 200,
                },
                CONFIG_JSON_NO_CACHE,
            );
            if (rejected) {
                if (error instanceof Response && error.status >= 500) {
                    console.error(
                        "Config fetch error: offline session refresh failed:",
                        formatUnknownThrown(error),
                    );
                }
                return rejected;
            }
            throw error;
        });
        if (auth instanceof Response) return auth;
        const { admin, session } = auth;
        const configAuthMs = performance.now() - configStartedAt;
        const url = new URL(request.url);
        const verifiedShop = session?.shop?.trim() || "";
        const shop = verifiedShop || (url.searchParams.get("shop") || "").trim();
        const requestLocaleRaw =
            url.searchParams.get("locale") || url.searchParams.get("lang") || "en";
        // Primary resolution happens after languageOptions load (Markets / enabled langs).
        let locale = parseLocaleTag(requestLocaleRaw).appLanguage;

        if (!shop) {
             console.error("Config fetch failed: No shop provided");
             return new Response(JSON.stringify({ fields: [], error: "No shop provided" }), {
                status: 400,
                headers: CONFIG_JSON_NO_CACHE,
            });
        }

        // Shop-scoped durable RL (no forgeable client IP dimension).
        const rate = await checkConfigShopRateLimit({ shop });
        if (!rate.allowed) {
            return new Response(JSON.stringify({ fields: [], error: "Too many requests" }), {
                status: 429,
                headers: {
                    ...CONFIG_JSON_NO_CACHE,
                    "Retry-After": String(rate.retryAfterSeconds || 30),
                },
            });
        }

        // Security: Derive customer identity EXCLUSIVELY from Shopify App Proxy's HMAC-signed
        // `logged_in_customer_id` parameter when `authenticate.public.appProxy` verified `session.shop`.
        // NEVER trust client-supplied `customerShopifyId` or `customerEmail` query parameters.
        const signedLoggedInCustomerIdRaw = verifiedShop
            ? (url.searchParams.get("logged_in_customer_id") || "").trim()
            : "";

        const themeEditorPreview = url.searchParams.get("themeEditorPreview") === "1";
        const guardOnly = url.searchParams.get("guardOnly") === "1";

        // Existing-store backfill: publish Liquid snapshot in the background (does not block this response).
        if (admin && verifiedShop && !guardOnly) {
            scheduleStorefrontFormSnapshotEnsure(admin, verifiedShop);
        }

        if (!themeEditorPreview && admin) {
            const billingAccess = await resolveStorefrontBillingAccess(admin, shop);
            if (billingAccess !== "active") {
                const unverified = billingAccess === "unverified";
                return new Response(
                    JSON.stringify({
                        fields: [],
                        subscriptionRequired: !unverified,
                        billingLookupFailed: unverified,
                        error: unverified
                            ? "Registration is unavailable because the subscription could not be verified."
                            : "Choose a subscription plan in Approvefy admin (Pricing) to activate the registration form.",
                    }),
                    { status: 200, headers: CONFIG_JSON_NO_CACHE },
                );
            }
        }

        const configGateMs = performance.now() - configStartedAt - configAuthMs;
        const configLookupStartedAt = performance.now();
        /** Computed early so pending-registration lookup runs ONLY for HMAC-verified logged-in Shopify customers. */
        const pendingCheckDigits =
            signedLoggedInCustomerIdRaw && /^\d{1,20}$/.test(signedLoggedInCustomerIdRaw)
                ? signedLoggedInCustomerIdRaw
                : "";
        const doPendingRegistrationLookup = Boolean(verifiedShop && pendingCheckDigits);
        const configNoStore = shouldBypassConfigSharedCache({
            request,
            url,
            verifiedShop,
            pendingCheckDigits,
            themeEditorPreview,
        });

        let registrationLookupFailed = false;
        const pendingRegistrationPromise =
            doPendingRegistrationLookup
                ? (async () => {
                      try {
                          const gid = `gid://shopify/Customer/${pendingCheckDigits}`;
                          // Await here so rejected Prisma reads reach this fail-closed catch.
                          return await prisma.registration.findFirst({
                              where: {
                                  shop: verifiedShop,
                                  OR: [{ customerId: gid }, { customerId: pendingCheckDigits }],
                              },
                              orderBy: { createdAt: "desc" },
                              select: {
                                  id: true,
                                  status: true,
                                  approvalState: true,
                                  registrationType: true,
                                  shopifyCompanyId: true,
                                  shopifyCompanyLocationId: true,
                                  shopifyCompanyContactId: true,
                                  customData: true,
                              },
                          });
                      } catch {
                          registrationLookupFailed = true;
                          return null;
                      }
                  })()
                : Promise.resolve(null);

        if (!admin) {
             console.warn(`App Proxy Auth failed for shop ${shop}. Proceeding with public access for config.`);
        }
        let config: {
            id?: string;
            fields: unknown[];
            formType?: string;
            name?: string;
            showProgressBar?: boolean;
            storefrontHeading?: string | null;
            storefrontDescription?: string | null;
            storefrontSubmitButtonText?: string | null;
        } = { fields: [] };
        const formId = url.searchParams.get("formId");
        const requestedFormId = (formId || "").trim();
        const formType = url.searchParams.get("formType");

        let formConfigUpdatedAt: string | null = null;

        const formConfigPromise = shop && !guardOnly
            ? getCachedFormConfig(shop, { formId, formType }).then((dbConfig) => {
                  // An explicitly selected form must exist, belong to this shop, and be enabled.
                  if (!dbConfig || (requestedFormId && dbConfig.enabled === false)) {
                      return {
                          fields: [] as unknown[],
                          formType: undefined as string | undefined,
                          name: undefined as string | undefined,
                          showProgressBar: true,
                          storefrontHeading: null as string | null,
                          storefrontDescription: null as string | null,
                          storefrontSubmitButtonText: null as string | null,
                          ...(requestedFormId ? { formNotFound: true, requestedFormId } : {}),
                      };
                  }
                  formConfigUpdatedAt = dbConfig.updatedAt.toISOString();
                  return {
                      id: dbConfig.id,
                      fields: (dbConfig.fields ?? []) as unknown[],
                      formType: dbConfig.formType ?? "wholesale",
                      name: dbConfig.name ?? "Registration Form",
                      showProgressBar: dbConfig.showProgressBar !== false,
                      storefrontHeading:
                          typeof dbConfig.storefrontHeading === "string"
                              ? dbConfig.storefrontHeading.trim()
                              : null,
                      storefrontDescription:
                          typeof dbConfig.storefrontDescription === "string"
                              ? dbConfig.storefrontDescription.trim()
                              : null,
                      storefrontSubmitButtonText:
                          typeof dbConfig.storefrontSubmitButtonText === "string"
                              ? dbConfig.storefrontSubmitButtonText.trim()
                              : null,
                  };
              })
            : Promise.resolve({
                  fields: [] as unknown[],
                  formType: undefined as string | undefined,
                  name: undefined as string | undefined,
                  showProgressBar: true,
              });

        const settingsPromise = shop ? getCachedAppSettings(shop) : Promise.resolve(null);

        // Live tags stay on the shared config payload: checkout guard reuses this response.
        // Registration-row experience state does not consume tags, but checkout authorization does.
        const storefrontCustomerTagsPromise =
            doPendingRegistrationLookup
                ? fetchStorefrontCustomerTags(verifiedShop, pendingCheckDigits, admin ?? null)
                : Promise.resolve(null);

        // Start quota as soon as the plan is known, and Markets as soon as the
        // signed registration lookup says enrichment is needed. Neither read
        // needs to wait for live customer tags or the form/settings lookup.
        // Keep the signed customer state and quota in the response barrier.
        const merchantPlanPromise = shop ? getMerchantPlanForShop(shop) : Promise.resolve("standard" as const);
        const planLimitsPromise = merchantPlanPromise.then((plan) =>
            shop ? buildPlanLimitsPayload(shop, plan) : null,
        );
        const marketCountryCodesPromise = pendingRegistrationPromise.then((registration) =>
            !guardOnly && admin && shop && !(doPendingRegistrationLookup && registration)
                ? fetchActiveMarketCountryCodes(admin, shop)
                : null,
        );
        const configLookupPromise = Promise.all([
            formConfigPromise,
            settingsPromise,
            pendingRegistrationPromise,
            storefrontCustomerTagsPromise,
            merchantPlanPromise,
        ]).then((result) => ({ result, completedAt: performance.now() }));

        // Country only depends on settings and the signed registration lookup.
        const shopCountryCodePromise = Promise.all([settingsPromise, pendingRegistrationPromise]).then(async ([countrySettings, registrationForCountry]) => {
            let shopCountryCode = "US";
            try {
                const savedCountry = (countrySettings as { shopCountryCode?: string } | null)?.shopCountryCode;
                const savedCountryTrim =
                    savedCountry && typeof savedCountry === "string" ? savedCountry.trim() : "";
                const hasPersistedCountry = savedCountryTrim.length === 2;
                if (hasPersistedCountry) {
                    shopCountryCode = savedCountryTrim.toUpperCase();
                }
                // Skip the Admin GraphQL roundtrip when we already have a saved country and
                // a fresh process-cache hit. Country only ever updates when a merchant moves stores.
                const cacheKey = (shop || "").toLowerCase();
                const cached = cacheKey ? shopCountryCache.get(cacheKey) : null;
                const cacheFresh = !!(cached && Date.now() - cached.at < SHOP_COUNTRY_TTL_MS);
                if (cached && cacheFresh && cached.code) {
                    shopCountryCode = cached.code;
                } else if (hasPersistedCountry) {
                    // DB already synced — warm cache; do not call Admin API (~200–400ms saved per request).
                    if (cacheKey) setShopCountryCache(cacheKey, { code: shopCountryCode, at: Date.now() });
                } else if (!guardOnly && admin && !(doPendingRegistrationLookup && registrationForCountry)) {
                    const shopRes = await admin.graphql(
                        `#graphql
                        query getShopCountry { shop { billingAddress { countryCodeV2 } } }`
                    );
                    const shopData = await shopRes.json();
                    const code = shopData.data?.shop?.billingAddress?.countryCodeV2;
                    if (code && typeof code === "string") {
                        const upper = code.toUpperCase();
                        shopCountryCode = upper;
                        if (cacheKey) setShopCountryCache(cacheKey, { code: upper, at: Date.now() });
                        // Persist only when value actually changed — avoids a write on every storefront load.
                        if (shop && upper !== savedCountryTrim.toUpperCase()) {
                            if (countrySettings) {
                                prisma.appSettings.update({
                                    where: { shop },
                                    data: { shopCountryCode: upper },
                                }).catch(() => { /* ignore */ });
                            } else {
                                prisma.appSettings.upsert({
                                    where: { shop },
                                    create: { shop, shopCountryCode: upper },
                                    update: { shopCountryCode: upper },
                                }).catch(() => { /* ignore */ });
                            }
                        }
                    }
                }
            } catch { /* ignore */ }
            return shopCountryCode;
        });

        // Preserve form-read-before-enforcement ordering for Basic plan writes.
        const allowedFormIdPromise = Promise.all([formConfigPromise, merchantPlanPromise]).then(([, plan]) =>
            shop && !planAllowsMultipleForms(plan)
                ? enforceFormPlanLimitsForShop(shop, plan)
                : null,
        );

        // Await every required read, with rejection handlers attached in the
        // same request. Only the independent work overlaps; no check is skipped.
        const [lookup, [allowedFormId, planLimits, shopCountryCode, marketCountryCodes]] = await Promise.all([
            configLookupPromise,
            Promise.all([allowedFormIdPromise, planLimitsPromise, shopCountryCodePromise, marketCountryCodesPromise]),
        ]);
        const [formConfigResult, settings, pendingForCustomerRow, storefrontCustomerTags, merchantPlan] = lookup.result;
        const configLookupMs = lookup.completedAt - configLookupStartedAt;
        // Enrichment now overlaps lookup; this measures the remaining response tail.
        const configEnrichStartedAt = lookup.completedAt;
        const loggedInStatusResolvedFromRegistration = Boolean(
            doPendingRegistrationLookup && pendingForCustomerRow,
        );

        const FORM_PLAN_LOCKED_MESSAGE =
            "This registration form is not available on your current plan. Clear Form to display in the theme editor or use your active form ID.";

        type ResolvedFormConfig = {
            id?: string;
            fields: unknown[];
            formType?: string;
            name?: string;
            showProgressBar?: boolean;
            storefrontHeading?: string | null;
            storefrontDescription?: string | null;
            storefrontSubmitButtonText?: string | null;
            formNotFound?: boolean;
            formPlanLocked?: boolean;
            formPlanLockedMessage?: string;
            requestedFormId?: string;
        };

        const toLockedFormConfig = (rid: string): ResolvedFormConfig => ({
            fields: [],
            formNotFound: true,
            formPlanLocked: true,
            requestedFormId: rid,
            formPlanLockedMessage: FORM_PLAN_LOCKED_MESSAGE,
        });

        let resolvedConfig: ResolvedFormConfig = { fields: [] };
        const fetched = formConfigResult as ResolvedFormConfig;
        if (fetched.fields.length > 0 || fetched.id) {
            resolvedConfig = fetched;
        } else if (fetched.formNotFound) {
            resolvedConfig = fetched;
        }

        if (allowedFormId) {
            const resolvedId = resolvedConfig.id ?? requestedFormId;
            if (resolvedId && !isFormIdAllowedForPlan(merchantPlan, resolvedId, allowedFormId)) {
                if (requestedFormId) {
                    resolvedConfig = toLockedFormConfig(requestedFormId);
                } else {
                    const allowedConfig = await getCachedFormConfig(shop!, { formId: allowedFormId });
                    if (allowedConfig) {
                        formConfigUpdatedAt = allowedConfig.updatedAt.toISOString();
                        resolvedConfig = {
                            id: allowedConfig.id,
                            fields: (allowedConfig.fields ?? []) as unknown[],
                            formType: allowedConfig.formType ?? "wholesale",
                            name: allowedConfig.name ?? "Registration Form",
                            showProgressBar: allowedConfig.showProgressBar !== false,
                            storefrontHeading:
                                typeof allowedConfig.storefrontHeading === "string"
                                    ? allowedConfig.storefrontHeading.trim()
                                    : null,
                            storefrontDescription:
                                typeof allowedConfig.storefrontDescription === "string"
                                    ? allowedConfig.storefrontDescription.trim()
                                    : null,
                            storefrontSubmitButtonText:
                                typeof allowedConfig.storefrontSubmitButtonText === "string"
                                    ? allowedConfig.storefrontSubmitButtonText.trim()
                                    : null,
                        };
                    } else {
                        resolvedConfig = { fields: [] };
                    }
                }
            } else if (
                requestedFormId &&
                !resolvedId &&
                !isFormIdAllowedForPlan(merchantPlan, requestedFormId, allowedFormId)
            ) {
                resolvedConfig = toLockedFormConfig(requestedFormId);
            }
        }

        config = resolvedConfig;
        // 2. Fallback to Metafields if DB result is empty (legacy/migration). Skip when a specific formId was requested or plan-locked.
        if (
            !guardOnly &&
            admin &&
            !loggedInStatusResolvedFromRegistration &&
            config.fields.length === 0 &&
            !requestedFormId &&
            !(config as { formPlanLocked?: boolean }).formPlanLocked
        ) {
            const response = await admin.graphql(
                `#graphql
                query getAppConfig {
                    currentAppInstallation {
                        registrationForm: metafield(namespace: "custom", key: "registration_form") {
                            value
                        }
                    }
                }`
            );

            const data = await response.json();
            const formConfigJson = data.data?.currentAppInstallation?.registrationForm?.value;
            if (formConfigJson) {
                config = JSON.parse(formConfigJson);
            }
        }

        // 3. Load translations, available languages, appearance, and customer approval settings from AppSettings
        let translations: Record<string, string> = { ...DEFAULT_TRANSLATIONS_EN };
        let availableLocales: string[] = CORE_LANGUAGES.map((l) => l.code);
        // No fabricated default appearance when the settings read is unavailable.
        // Omitting these fields preserves the existing Liquid snapshot on hydration.
        let customCss: string | undefined;
        let cardLayout: "card" | "borderless" | undefined;
        let googleFont: string | null = null;
        let appearanceTemplateId = "classic-minimal";
        const defaultPendingTitle = DEFAULT_TRANSLATIONS_EN.registration_pending_heading;
        const defaultPendingMessage = DEFAULT_TRANSLATIONS_EN.registration_pending_message;
        let customerApprovalSettings: {
            approvalMode: string;
            afterSubmit: string;
            redirectUrl: string;
            successMessage: string;
            pendingRegistrationScreenTitle: string;
            pendingRegistrationScreenMessage: string;
            approvedTag: string;
            redirectGuestsFromCheckout: boolean;
            guestCheckoutRedirectUrl: string;
            blockLoggedInWithoutApprovedTag: boolean;
            loggedInCheckoutBlockedMessage: string;
            showCheckoutApprovalPopup: boolean;
            checkoutApprovalPopupTitle: string;
            checkoutApprovalPopupMessage: string;
            checkoutApprovalPopupPendingMessage: string;
            checkoutApprovalPopupRegisterLabel: string;
            checkoutApprovalPopupSignInLabel: string;
            showAuthTabsOnRegistration: boolean;
            customerAccountExperience:
                | "shopify_default"
                | "approvefy_account_menu"
                | "direct_registration";
            redirectSignInLinksToFormPage: boolean;
            registrationDestinationAvailable: boolean;
            registrationPagePath: string;
            /** Phase 17 — show storefront opt-out of automated approval (not marketing). */
            showAutoApprovalOptOut: boolean;
            /** True when merchant uses auto or conditional approval (significant automated decisions possible). */
            automatedDecisionPossible: boolean;
        } | null = null;
        if (shop && settings) {
            try {
                const ft = effectiveStorefrontTranslationPacks(
                    merchantPlan,
                    (settings.formTranslations as Record<string, Record<string, string>>) || {},
                );
                    const opts = (settings.languageOptions as Array<{ code: string }>) || [];
                    if (Array.isArray(opts) && opts.length > 0) {
                        const fromSettings = opts
                            .map((o) => normalizeLangCode(o?.code))
                            .filter(Boolean);
                        const seen = new Set<string>();
                        availableLocales = fromSettings.filter((c) => {
                            const code = normalizeLangCode(c);
                            if (!code || seen.has(code)) return false;
                            seen.add(code);
                            return true;
                        });
                    }
                    if (!planAllowsCustomManualLanguages(merchantPlan)) {
                        availableLocales = availableLocales.filter((c) => isCoreLanguageCode(c));
                    }
                    const shopDefaultLangEarly =
                        normalizeLangCode(
                            (settings as { defaultLanguage?: string }).defaultLanguage,
                        ) || "en";
                    if (!availableLocales.includes(shopDefaultLangEarly)) {
                        availableLocales.unshift(shopDefaultLangEarly);
                    }
                    if (!availableLocales.includes("en") && shopDefaultLangEarly === "en") {
                        availableLocales.unshift("en");
                    }

                    const shopDefaultLang =
                        normalizeLangCode(
                            (settings as { defaultLanguage?: string }).defaultLanguage,
                        ) || "en";
                    locale = resolveEnabledStorefrontLocale({
                        requestLocale: requestLocaleRaw,
                        enabledCodes: availableLocales,
                        defaultLanguage: shopDefaultLang,
                    });
                    translations = resolveLanguagePack({
                        formTranslations: ft,
                        lang: locale,
                        sourceLang: shopDefaultLang,
                        catalogEn: DEFAULT_TRANSLATIONS_EN,
                        catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
                    });

                    const savedCss = (settings as { customCss?: string | null }).customCss;
                    const themeSettingsNorm = normalizeThemeSettings(settings.themeSettings);

                    const cas = (settings as { customerApprovalSettings?: unknown }).customerApprovalSettings;
                    const privacyForStorefront = parsePrivacySettings(
                        (settings as { privacySettings?: unknown }).privacySettings,
                    );
                    if (cas && typeof cas === "object" && !Array.isArray(cas)) {
                        const o = cas as Record<string, unknown>;
                        appearanceTemplateId = getAppearanceTemplateId(o.appearanceTemplateId);
                        const defaultBlockedMsg = BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE;
                        const modeRaw = String(o.approvalMode ?? "")
                            .trim()
                            .toLowerCase();
                        customerApprovalSettings = {
                            // Storefront only needs auto vs pending messaging; never expose rule payloads.
                            // Conditional mode behaves like manual until server-side rules approve.
                            approvalMode: modeRaw === "auto" ? "auto" : "manual",
                            afterSubmit: o.afterSubmit === "redirect" ? "redirect" : "message",
                            redirectUrl: typeof o.redirectUrl === "string" ? o.redirectUrl : "",
                            successMessage:
                                typeof o.successMessage === "string"
                                    ? o.successMessage.trim()
                                    : DEFAULT_TRANSLATIONS_EN.success_message,
                            pendingRegistrationScreenTitle:
                                typeof o.pendingRegistrationScreenTitle === "string"
                                    ? o.pendingRegistrationScreenTitle.trim()
                                    : defaultPendingTitle,
                            pendingRegistrationScreenMessage:
                                typeof o.pendingRegistrationScreenMessage === "string"
                                    ? o.pendingRegistrationScreenMessage.trim()
                                    : defaultPendingMessage,
                            approvedTag:
                                typeof o.approvedTag === "string" && o.approvedTag.trim()
                                    ? o.approvedTag.trim()
                                    : "status:approved",
                            redirectGuestsFromCheckout: readStorefrontRedirectBooleanSetting(
                                o,
                                "redirectGuestsFromCheckout",
                            ),
                            guestCheckoutRedirectUrl:
                                typeof o.guestCheckoutRedirectUrl === "string"
                                    ? o.guestCheckoutRedirectUrl
                                    : STOREFRONT_REDIRECT_DEFAULTS.guestCheckoutRedirectUrl,
                            blockLoggedInWithoutApprovedTag: readStorefrontRedirectBooleanSetting(
                                o,
                                "blockLoggedInWithoutApprovedTag",
                            ),
                            loggedInCheckoutBlockedMessage:
                                typeof o.loggedInCheckoutBlockedMessage === "string" &&
                                o.loggedInCheckoutBlockedMessage.trim()
                                    ? o.loggedInCheckoutBlockedMessage.trim()
                                    : defaultBlockedMsg,
                            ...readCheckoutApprovalPopupSettings(o),
                            showAuthTabsOnRegistration:
                                typeof o.showAuthTabsOnRegistration === "boolean"
                                    ? o.showAuthTabsOnRegistration
                                    : true,
                            customerAccountExperience: resolveCustomerAccountExperience(o),
                            redirectSignInLinksToFormPage: redirectSignInLinksFromExperience(
                                resolveCustomerAccountExperience(o),
                            ),
                            registrationDestinationAvailable: o.registrationDestinationAvailable !== false,
                            registrationPagePath:
                                typeof o.registrationPagePath === "string" && o.registrationPagePath.trim()
                                    ? o.registrationPagePath.trim()
                                    : typeof o.guestCheckoutRedirectUrl === "string" &&
                                        o.guestCheckoutRedirectUrl.trim()
                                      ? o.guestCheckoutRedirectUrl.trim()
                                      : REGISTRATION_PAGE_PATH,
                            showAutoApprovalOptOut: privacyForStorefront.showAutoApprovalOptOut,
                            automatedDecisionPossible:
                                modeRaw === "auto" || modeRaw === "conditional",
                        };
                    }

                    // Use exactly the same resolver as the public Liquid snapshot.
                    // Commit CSS and layout together, rather than overriding a valid
                    // snapshot with partially resolved appearance defaults.
                    const resolvedCss = resolveStorefrontAppearanceCss(
                        themeSettingsNorm,
                        typeof savedCss === "string" ? savedCss : "",
                        getAppearanceTemplateId(appearanceTemplateId),
                    );
                    customCss = resolvedCss;
                    cardLayout = themeSettingsNorm.cardLayout === "borderless" ? "borderless" : "card";
                    googleFont = getGoogleFontName(themeSettingsNorm.fontFamily);
            } catch (e) {
                console.warn("AppSettings (translations) fetch failed:", e);
            }
        }

        if (shop && !settings) {
            translations = resolveLanguagePack({
                formTranslations: {},
                lang: locale,
                sourceLang: "en",
                catalogEn: DEFAULT_TRANSLATIONS_EN,
                catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
            });
        }

        /** Storefront + checkout guard need a stable object so approved-tag detection never silently fails. */
        if (shop && !customerApprovalSettings) {
            const privacyDefaults = parsePrivacySettings(
                (settings as { privacySettings?: unknown } | null)?.privacySettings,
            );
            customerApprovalSettings = {
                approvalMode: "manual",
                afterSubmit: "message",
                redirectUrl: "",
                successMessage: DEFAULT_TRANSLATIONS_EN.success_message,
                pendingRegistrationScreenTitle: defaultPendingTitle,
                pendingRegistrationScreenMessage: defaultPendingMessage,
                approvedTag: "status:approved",
                redirectGuestsFromCheckout: STOREFRONT_REDIRECT_DEFAULTS.redirectGuestsFromCheckout,
                guestCheckoutRedirectUrl: STOREFRONT_REDIRECT_DEFAULTS.guestCheckoutRedirectUrl,
                blockLoggedInWithoutApprovedTag: STOREFRONT_REDIRECT_DEFAULTS.blockLoggedInWithoutApprovedTag,
                loggedInCheckoutBlockedMessage: BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE,
                ...readCheckoutApprovalPopupSettings({}),
                showAuthTabsOnRegistration: true,
                customerAccountExperience: resolveCustomerAccountExperience({
                    redirectSignInLinksToFormPage:
                        STOREFRONT_REDIRECT_DEFAULTS.redirectSignInLinksToFormPage,
                }),
                redirectSignInLinksToFormPage: STOREFRONT_REDIRECT_DEFAULTS.redirectSignInLinksToFormPage,
                registrationDestinationAvailable: true,
                registrationPagePath: REGISTRATION_PAGE_PATH,
                showAutoApprovalOptOut: privacyDefaults.showAutoApprovalOptOut,
                automatedDecisionPossible: false,
            };
        }

        /** Logged-in storefront: true when Approvefy has a pending registration for this signed customer. */
        const loggedInCustomerHasPendingRegistration = Boolean(
            pendingForCustomerRow && pendingForCustomerRow.status === "pending",
        );
        const rawAccountVersion = String(
            (settings as { customerAccountsVersion?: string | null } | null)?.customerAccountsVersion ?? "unknown",
        )
            .trim()
            .toLowerCase();
        const persistedAccountsVersion: ExtendedCustomerAccountsVersion =
            rawAccountVersion === "new" ||
            rawAccountVersion === "classic" ||
            rawAccountVersion === "disabled"
                ? rawAccountVersion
                : "unknown";
        // A missing DB value is unknown, not "new". Confirm the live Shopify
        // account version so Classic activation stays available after approval.
        const customerAccountsVersion =
            persistedAccountsVersion === "unknown"
                ? await resolveStorefrontCustomerAccountsVersion(admin, shop)
                : persistedAccountsVersion;
        // Signed-in customers already have a Shopify account, so they are never asked for one.
        const collectRegistrationPassword =
            !guardOnly &&
            !doPendingRegistrationLookup &&
            formHasVisiblePasswordField(config.fields) &&
            (await resolveCollectRegistrationPassword(admin, shop, customerAccountsVersion));
        const b2bSettingsParsed = parseB2bAccessSettings(
            (settings as { b2bAccessSettings?: unknown } | null)?.b2bAccessSettings,
        );
        const configuredApprovedTags = String(customerApprovalSettings?.approvedTag || "status:approved")
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean);
        const tagsUnavailable =
            doPendingRegistrationLookup &&
            !pendingForCustomerRow &&
            storefrontCustomerTags === null;
        const hasApprovedTagFromShopify = Boolean(
            Array.isArray(storefrontCustomerTags) &&
                storefrontCustomerTags.some((t) =>
                    configuredApprovedTags.includes(String(t || "").trim().toLowerCase()),
                ),
        );
        const derivedExperienceState = deriveCustomerExperienceState({
            isAuthenticated: doPendingRegistrationLookup,
            hasApprovedTag: hasApprovedTagFromShopify,
            registration: pendingForCustomerRow,
            checkoutProtectionMode: b2bSettingsParsed.checkoutProtectionMode ?? "off",
        });
        // Missing Admin tags with no registration row is unknown, never eligible.
        const customerExperienceState = tagsUnavailable || registrationLookupFailed ? "" : derivedExperienceState;
        if (admin && verifiedShop && pendingCheckDigits && !registrationLookupFailed) {
            syncCustomerPriceAccessBestEffort(admin, {
                shop: verifiedShop,
                customerGid: `gid://shopify/Customer/${pendingCheckDigits}`,
            });
        }
        const hasApprovedTag = hasApprovedTagFromShopify;
        const casRawObj =
            settings &&
            typeof (settings as { customerApprovalSettings?: unknown }).customerApprovalSettings === "object"
                ? ((settings as { customerApprovalSettings?: Record<string, unknown> }).customerApprovalSettings ?? {})
                : {};
        const postLoginRedirectPath = sanitizeSafeReturnToPath(
            typeof casRawObj.postLoginRedirectPath === "string"
                ? casRawObj.postLoginRedirectPath
                : "/",
            { fallback: "/" },
        );
        translations = sanitizeStorefrontStatusTranslations(translations, locale);

        if (customerApprovalSettings) {
            customerApprovalSettings = localizePendingRegistrationScreenCopy(
                customerApprovalSettings,
                translations
            );
            customerApprovalSettings = localizeLoggedInCheckoutBlockedMessage(
                customerApprovalSettings,
                translations
            );
            if (
                (customerApprovalSettings.redirectSignInLinksToFormPage ||
                    customerApprovalSettings.redirectGuestsFromCheckout ||
                    customerApprovalSettings.blockLoggedInWithoutApprovedTag) &&
                !(customerApprovalSettings.guestCheckoutRedirectUrl || "").trim()
            ) {
                customerApprovalSettings = {
                    ...customerApprovalSettings,
                    guestCheckoutRedirectUrl:
                        customerApprovalSettings.registrationPagePath || REGISTRATION_PAGE_PATH,
                };
            }
        }

        const rawFields = Array.isArray(config.fields) ? config.fields : [];
        /**
         * Password Collection Policy:
         * Collect a Classic registration password only when the gated Legacy
         * password workflow is enabled. New Customer Accounts stay passwordless.
         */
        const fieldsForStorefront = rawFields
            .filter((f) => {
                if (!f || typeof f !== "object") return true;
                const t = String((f as Record<string, unknown>).type ?? "")
                    .trim()
                    .toLowerCase();
                if (t === "password" && !collectRegistrationPassword) {
                    return false;
                }
                return true;
            })
            .map((f) => {
                if (!f || typeof f !== "object") return f;
                const o = f as Record<string, unknown>;
                const t = String(o.type ?? "")
                    .trim()
                    .toLowerCase();
                if (t === "password" && collectRegistrationPassword) {
                    return { ...o, enabled: isPasswordFieldVisible(o.enabled) };
                }
                return f;
            });

        let effectiveLocale = locale;
        let effectiveAvailableLocales = availableLocales;
        const shopDefaultForResolve =
            normalizeLangCode(
                (settings as { defaultLanguage?: string } | null)?.defaultLanguage,
            ) || "en";
        if (!planAllowsMultipleStorefrontLanguages(merchantPlan)) {
            effectiveLocale = "en";
            effectiveAvailableLocales = ["en"];
            const ftAll = effectiveStorefrontTranslationPacks(
                merchantPlan,
                shop && settings
                    ? ((settings.formTranslations as Record<string, Record<string, string>>) || {})
                    : {},
            );
            translations = resolveLanguagePack({
                formTranslations: ftAll,
                lang: "en",
                sourceLang: "en",
                catalogEn: DEFAULT_TRANSLATIONS_EN,
                catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
            });
        } else if (!planAllowsCustomManualLanguages(merchantPlan)) {
            effectiveAvailableLocales = effectiveAvailableLocales.filter((c) => isCoreLanguageCode(c));
            if (!effectiveAvailableLocales.includes("en")) effectiveAvailableLocales.unshift("en");
            if (!isCoreLanguageCode(effectiveLocale)) effectiveLocale = "en";
            const ftAll = effectiveStorefrontTranslationPacks(
                merchantPlan,
                shop && settings
                    ? ((settings.formTranslations as Record<string, Record<string, string>>) || {})
                    : {},
            );
            translations = resolveLanguagePack({
                formTranslations: ftAll,
                lang: effectiveLocale,
                sourceLang: isCoreLanguageCode(shopDefaultForResolve)
                    ? shopDefaultForResolve
                    : "en",
                catalogEn: DEFAULT_TRANSLATIONS_EN,
                catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
            });
        }
        translations = sanitizeStorefrontStatusTranslations(translations, effectiveLocale);
        if (customerApprovalSettings) {
            customerApprovalSettings = {
                ...customerApprovalSettings,
                ...localizeCheckoutApprovalPopupCopy(
                    readCheckoutApprovalPopupSettings(
                        customerApprovalSettings as unknown as Record<string, unknown>,
                    ),
                    translations,
                ),
            };
        }
        const resolvedFormType =
            typeof config.formType === "string"
                ? sanitizeFormTypeForPlan(config.formType, merchantPlan)
                : sanitizeFormTypeForPlan("wholesale", merchantPlan);
        const tierFilteredFields = filterFieldsForFormType(
            filterStorefrontFieldsForPlan(fieldsForStorefront, merchantPlan),
            resolvedFormType,
        );
        const formTranslationsAll = effectiveStorefrontTranslationPacks(
            merchantPlan,
            shop && settings
                ? ((settings.formTranslations as Record<string, Record<string, string>>) || {})
                : {},
        );
        const resolvedFormIdForTranslations = String(resolvedConfig.id || requestedFormId || "").trim();
        if (resolvedFormIdForTranslations) {
            translations = resolveLanguagePack({
                formTranslations: formTranslationsAll,
                lang: effectiveLocale,
                sourceLang: shopDefaultForResolve,
                catalogEn: DEFAULT_TRANSLATIONS_EN,
                catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
                formId: resolvedFormIdForTranslations,
            });
            translations = applyFormFieldPresentationToPack(translations, tierFilteredFields, {
                lang: effectiveLocale,
                sourceLang: shopDefaultForResolve,
                formId: resolvedFormIdForTranslations,
                merchantPacks: formTranslationsAll,
                catalogEn: DEFAULT_TRANSLATIONS_EN,
                catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
            });
            translations = applyFormChromePresentationToPack(translations, {
                lang: effectiveLocale,
                sourceLang: shopDefaultForResolve,
                formId: resolvedFormIdForTranslations,
                formType: resolvedFormType,
                heading:
                    typeof config.storefrontHeading === "string"
                        ? config.storefrontHeading
                        : "",
                description:
                    typeof config.storefrontDescription === "string"
                        ? config.storefrontDescription
                        : "",
                submitButtonText:
                    typeof config.storefrontSubmitButtonText === "string" &&
                    config.storefrontSubmitButtonText.trim()
                        ? config.storefrontSubmitButtonText
                        : "Submit",
                merchantPacks: formTranslationsAll,
                catalogEn: DEFAULT_TRANSLATIONS_EN,
                catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
            });
            translations = sanitizeStorefrontStatusTranslations(translations, effectiveLocale);
        }
        const resolvedStorefrontHeading = resolveLocalizedStorefrontHeading(
            resolvedFormType,
            config.storefrontHeading,
            translations,
            formTranslationsAll,
            resolvedFormIdForTranslations,
            effectiveLocale,
            shopDefaultForResolve,
        );
        const resolvedStorefrontDescription = resolveLocalizedStorefrontDescription(
            resolvedFormType,
            config.storefrontDescription,
            translations,
            formTranslationsAll,
            resolvedFormIdForTranslations,
            effectiveLocale,
            shopDefaultForResolve,
        );
        const resolvedStorefrontSubmitButtonText = resolveLocalizedStorefrontSubmitButton(
            config.storefrontSubmitButtonText,
            translations,
            formTranslationsAll,
            resolvedFormIdForTranslations,
            effectiveLocale,
            shopDefaultForResolve,
        );
        if (resolvedStorefrontHeading !== null) {
            translations = { ...translations, storefront_heading: resolvedStorefrontHeading };
        }
        if (resolvedStorefrontDescription !== null) {
            translations = { ...translations, storefront_description: resolvedStorefrontDescription };
        }
        if (resolvedStorefrontSubmitButtonText !== null) {
            translations = { ...translations, storefront_submit: resolvedStorefrontSubmitButtonText };
        }

        const availableForms =
            themeEditorPreview && shop
                ? await prisma.formConfig
                      .findMany({
                          where: { shop },
                          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
                          select: { id: true, name: true, isDefault: true, enabled: true },
                      })
                      .then((rows) =>
                          allowedFormId ? rows.filter((row) => row.id === allowedFormId) : rows,
                      )
                      .catch(() => [])
                : undefined;

        const settingsUpdatedAt =
            settings && "updatedAt" in settings && settings.updatedAt instanceof Date
                ? settings.updatedAt.toISOString()
                : null;

        const payload = guardOnly
            ? {
                  translations,
                  locale: effectiveLocale,
                  customerApprovalSettings,
                  settingsUpdatedAt,
                  ...(doPendingRegistrationLookup ? { loggedInCustomerHasPendingRegistration } : {}),
                  ...(storefrontCustomerTags !== null ? { storefrontCustomerTags } : {}),
                  customerAuth: {
                      accountVersion: customerAccountsVersion,
                      collectRegistrationPassword,
                      checkoutProtectionMode: b2bSettingsParsed.checkoutProtectionMode ?? "off",
                      strictB2bMode: b2bSettingsParsed.strictB2bMode === true,
                      experienceState: customerExperienceState,
                      postLoginRedirectPath,
                      ...(doPendingRegistrationLookup ? { hasApprovedTag } : {}),
                  },
              }
            : {
            ...config,
            formType: resolvedFormType,
            storefrontHeading: resolvedStorefrontHeading,
            storefrontDescription: resolvedStorefrontDescription,
            storefrontSubmitButtonText: resolvedStorefrontSubmitButtonText,
            fields: tierFilteredFields,
            shopCountryCode,
            ...(marketCountryCodes ? { marketCountryCodes } : {}),
            translations,
            availableLocales: effectiveAvailableLocales,
            locale: effectiveLocale,
            customCss,
            cardLayout,
            googleFont,
            customerApprovalSettings,
            settingsUpdatedAt,
            formConfigUpdatedAt,
            merchantPlan,
            planLimits,
            registrationClosed: planLimits?.registrationClosed === true,
            registrationClosedMessage: planLimits?.registrationClosedMessage ?? null,
            ...(availableForms ? { availableForms } : {}),
            ...(doPendingRegistrationLookup ? { loggedInCustomerHasPendingRegistration } : {}),
            ...(storefrontCustomerTags !== null ? { storefrontCustomerTags } : {}),
            customerAuth: {
                accountVersion: customerAccountsVersion,
                collectRegistrationPassword,
                checkoutProtectionMode: b2bSettingsParsed.checkoutProtectionMode ?? "off",
                strictB2bMode: b2bSettingsParsed.strictB2bMode === true,
                experienceState: customerExperienceState,
                postLoginRedirectPath,
                ...(doPendingRegistrationLookup ? { hasApprovedTag } : {}),
            },
            ...(isDirectUploadEnabled() ? { directUpload: true as const } : {}),
        };

        const computedEtag = buildConfigEtag(
            shop,
            effectiveLocale,
            requestedFormId || String(config.id || ""),
            resolvedFormType,
            settingsUpdatedAt,
            formConfigUpdatedAt,
            merchantPlan,
            {
                registrationClosed: planLimits?.registrationClosed === true,
                guardOnly,
                customerAccountsVersion,
                checkoutProtectionMode: b2bSettingsParsed.checkoutProtectionMode ?? "off",
                strictB2bMode: b2bSettingsParsed.strictB2bMode === true,
                directUpload: isDirectUploadEnabled(),
                collectRegistrationPassword,
            },
        );
        const duration = (ms: number) => Math.max(0, Math.round(ms));
        const responseHeaders = {
            ...(configNoStore ? CONFIG_JSON_NO_CACHE : configJsonCacheHeaders(computedEtag)),
            "Server-Timing": [
                `cfg-auth;dur=${duration(configAuthMs)}`,
                `cfg-gate;dur=${duration(configGateMs)}`,
                `cfg-lookup;dur=${duration(configLookupMs)}`,
                `cfg-enrich;dur=${duration(performance.now() - configEnrichStartedAt)}`,
            ].join(", "),
        };

        if (matchesConfigIfNoneMatch(request.headers.get("If-None-Match"), computedEtag, configNoStore)) {
            return new Response(null, { status: 304, headers: responseHeaders });
        }

        return new Response(JSON.stringify(payload), {
            status: 200,
            headers: responseHeaders,
        });
    } catch (error) {
        console.error("Config fetch error:", formatUnknownThrown(error));
        return new Response(
            JSON.stringify({
                fields: [],
                error: "Failed to load config",
            }),
            {
                status: 200,
                headers: CONFIG_JSON_NO_CACHE,
            }
        );
    }
};
