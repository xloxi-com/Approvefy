import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG } from "../lib/translations.server";
import { CORE_LANGUAGES, isCoreLanguageCode, normalizeLangCode } from "../lib/languages";
import { buildThemeCss, getGoogleFontName, normalizeThemeSettings } from "../lib/theme-settings";
import { appendAppearanceTemplateCss, getAppearanceTemplateId } from "../lib/appearance-templates";
import { BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE } from "../lib/settings-ui-i18n";
import { REGISTRATION_PAGE_PATH } from "../lib/registration-page.constants";
import { shopHasActiveAppSubscription } from "../lib/app-subscription.server";
import {
    filterStorefrontFieldsForPlan,
    sanitizeFormTypeForPlan,
} from "../lib/merchant-plan.server";
import { getMerchantPlanForShop } from "../lib/merchant-plan.server";
import {
    buildPlanLimitsPayload,
    planAllowsCustomManualLanguages,
    planAllowsMultipleStorefrontLanguages,
} from "../lib/plan-limits.server";
import { planAllowsMultipleForms } from "../lib/plan-limits";
import {
    enforceFormPlanLimitsForShop,
    isFormIdAllowedForPlan,
} from "../lib/enforce-plan-limits.server";
import { getCachedAppSettings, getCachedFormConfig } from "../lib/cached-settings.server";
import {
    readStorefrontRedirectBooleanSetting,
    STOREFRONT_REDIRECT_DEFAULTS,
} from "../lib/storefront-redirect-settings";
import { fetchStorefrontCustomerTags } from "../lib/storefront-customer-tags.server";
import {
    resolveLocalizedStorefrontDescription,
    resolveLocalizedStorefrontHeading,
    resolveLocalizedStorefrontSubmitButton,
} from "../lib/storefront-form-defaults";
import { filterFieldsForFormType } from "../lib/default-form-config";
import { fetchActiveMarketCountryCodes } from "../lib/shopify-market-countries.server";
/** App proxy JSON — no cache when response includes per-customer pending state. */
const CONFIG_JSON_NO_CACHE: Record<string, string> = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "private, no-cache, no-store, must-revalidate",
    Pragma: "no-cache",
};

/** Public config (no logged-in pending lookup) — CDN + browser cache with revalidation. */
function configJsonCacheHeaders(etag: string): Record<string, string> {
    return {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
        ETag: etag,
    };
}

function buildConfigEtag(
    settingsUpdatedAt: string | null,
    formUpdatedAt: string | null,
    merchantPlan: string,
): string {
    const s = settingsUpdatedAt || "0";
    const f = formUpdatedAt || "0";
    return `"${s}-${f}-${merchantPlan}"`;
}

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

function getLangTranslations(
    formTranslations: Record<string, Record<string, string>>,
    lang: string,
    defaultEn: Record<string, string>,
    defaultByLang: Record<string, Record<string, string>>
): Record<string, string> {
    const defaults = defaultByLang[lang] ?? defaultEn;
    return { ...defaults, ...(formTranslations[lang] || {}) };
}

/** When merchants never customized copy, DB still has English defaults — use resolved `translations` for `locale`. */
function localizePendingRegistrationScreenCopy<
    T extends {
        pendingRegistrationScreenTitle: string;
        pendingRegistrationScreenMessage: string;
    },
>(cas: T, tr: Record<string, string>): T {
    const enTitle = DEFAULT_TRANSLATIONS_EN.registration_pending_heading.trim();
    const enMsg = DEFAULT_TRANSLATIONS_EN.registration_pending_message.trim();
    const title = (cas.pendingRegistrationScreenTitle || "").trim();
    const msg = (cas.pendingRegistrationScreenMessage || "").trim();
    const locTitle = (tr.registration_pending_heading || "").trim() || enTitle;
    const locMsg = (tr.registration_pending_message || "").trim() || enMsg;
    return {
        ...cas,
        pendingRegistrationScreenTitle: title === enTitle ? locTitle : title,
        pendingRegistrationScreenMessage: msg === enMsg ? locMsg : msg,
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
    try {
        const { admin, session } = await authenticate.public.appProxy(request);
        const url = new URL(request.url);
        const shop = session?.shop || url.searchParams.get("shop");
        const locale = (url.searchParams.get("locale") || url.searchParams.get("lang") || "en").toLowerCase().split("-")[0];
        const customerShopifyIdForPending = (url.searchParams.get("customerShopifyId") || "").trim();
        const customerEmailForPendingRaw = (url.searchParams.get("customerEmail") || "").trim();
        const customerEmailForPending =
            customerEmailForPendingRaw.length > 3 &&
            customerEmailForPendingRaw.length <= 254 &&
            customerEmailForPendingRaw.includes("@")
                ? customerEmailForPendingRaw.toLowerCase()
                : "";

        if (!shop) {
             console.error("Config fetch failed: No shop provided");
             return new Response(JSON.stringify({ fields: [], error: "No shop provided" }), {
                status: 400,
                headers: CONFIG_JSON_NO_CACHE,
            });
        }

        const themeEditorPreview = url.searchParams.get("themeEditorPreview") === "1";
        const guardOnly = url.searchParams.get("guardOnly") === "1";

        if (
            !themeEditorPreview &&
            !guardOnly &&
            admin &&
            !(await shopHasActiveAppSubscription(admin, shop))
        ) {
            return new Response(
                JSON.stringify({
                    fields: [],
                    subscriptionRequired: true,
                    error: "Choose a subscription plan in Approvefy admin (Pricing) to activate the registration form.",
                }),
                { status: 200, headers: CONFIG_JSON_NO_CACHE },
            );
        }

        /** Computed early so pending-registration lookup can run in parallel with form + settings. */
        const pendingCheckDigits =
            customerShopifyIdForPending && /^\d{1,20}$/.test(customerShopifyIdForPending)
                ? customerShopifyIdForPending
                : "";
        const doPendingRegistrationLookup = !!(pendingCheckDigits || customerEmailForPending);
        const configNoStore = doPendingRegistrationLookup;

        const pendingRegistrationPromise =
            doPendingRegistrationLookup
                ? (async () => {
                      try {
                          const orClauses: Array<
                              | { customerId: string }
                              | { email: { equals: string; mode: "insensitive" } }
                          > = [];
                          if (pendingCheckDigits) {
                              const gid = `gid://shopify/Customer/${pendingCheckDigits}`;
                              orClauses.push({ customerId: gid }, { customerId: pendingCheckDigits });
                          }
                          if (customerEmailForPending) {
                              orClauses.push({
                                  email: { equals: customerEmailForPending, mode: "insensitive" },
                              });
                          }
                          return prisma.registration.findFirst({
                              where: {
                                  shop,
                                  status: "pending",
                                  OR: orClauses,
                              },
                              select: { id: true },
                          });
                      } catch {
                          return null;
                      }
                  })()
                : Promise.resolve(null);

        const storefrontCustomerTagsPromise = pendingCheckDigits
            ? fetchStorefrontCustomerTags(shop, pendingCheckDigits, admin ?? null)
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

        const formConfigPromise = shop
            ? getCachedFormConfig(shop, { formId, formType }).then((dbConfig) => {
                  if (!dbConfig) {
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

        const [formConfigResult, settings, pendingForCustomerRow, storefrontCustomerTags] =
            await Promise.all([
            formConfigPromise,
            settingsPromise,
            pendingRegistrationPromise,
            storefrontCustomerTagsPromise,
        ]);
        const merchantPlan = shop
            ? await getMerchantPlanForShop(shop)
            : "standard";
        const allowedFormId =
            shop && !planAllowsMultipleForms(merchantPlan)
                ? await enforceFormPlanLimitsForShop(shop, merchantPlan)
                : null;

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
        const planLimits = shop ? await buildPlanLimitsPayload(shop, merchantPlan) : null;

        let shopCountryCode = "US";
        try {
            const savedCountry = (settings as { shopCountryCode?: string } | null)?.shopCountryCode;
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
            } else if (admin) {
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
                        if (settings) {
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

        let marketCountryCodes: string[] | null = null;
        if (admin && shop) {
            marketCountryCodes = await fetchActiveMarketCountryCodes(admin, shop);
        }

        // 2. Fallback to Metafields if DB result is empty (legacy/migration). Skip when a specific formId was requested or plan-locked.
        if (
            admin &&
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
        let customCss: string | null = null;
        let googleFont: string | null = null;
        let appearanceTemplateId = "clean";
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
            showAuthTabsOnRegistration: boolean;
            redirectSignInLinksToFormPage: boolean;
            registrationPagePath: string;
        } | null = null;
        if (shop && settings) {
            try {
                const ft = (settings.formTranslations as Record<string, Record<string, string>>) || {};
                    translations = getLangTranslations(ft, locale, DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG);

                    const opts = (settings.languageOptions as Array<{ code: string }>) || [];
                    if (Array.isArray(opts) && opts.length > 0) {
                        const fromSettings = opts
                            .map((o) => normalizeLangCode(o?.code))
                            .filter(Boolean);
                        const merged = [...CORE_LANGUAGES.map((l) => l.code), ...fromSettings];
                        const seen = new Set<string>();
                        availableLocales = merged.filter((c) => {
                            const code = normalizeLangCode(c);
                            if (!code || seen.has(code)) return false;
                            seen.add(code);
                            return true;
                        });
                    }
                    if (!planAllowsCustomManualLanguages(merchantPlan)) {
                        availableLocales = availableLocales.filter((c) => isCoreLanguageCode(c));
                    }
                    if (!availableLocales.includes("en")) availableLocales.unshift("en");

                    const savedCss = (settings as { customCss?: string | null }).customCss;
                    let themeSettingsNorm: ReturnType<typeof normalizeThemeSettings> | null = null;
                    const rawTheme = (settings as { themeSettings?: unknown }).themeSettings;
                    if (rawTheme) {
                        themeSettingsNorm = normalizeThemeSettings(rawTheme);
                        const fontName = getGoogleFontName(themeSettingsNorm.fontFamily);
                        if (fontName) googleFont = fontName;
                    }

                    const cas = (settings as { customerApprovalSettings?: unknown }).customerApprovalSettings;
                    if (cas && typeof cas === "object" && !Array.isArray(cas)) {
                        const o = cas as Record<string, unknown>;
                        appearanceTemplateId = getAppearanceTemplateId(o.appearanceTemplateId);
                        const defaultBlockedMsg = BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE;
                        const modeRaw = String(o.approvalMode ?? "")
                            .trim()
                            .toLowerCase();
                        customerApprovalSettings = {
                            approvalMode: modeRaw === "auto" ? "auto" : "manual",
                            afterSubmit: o.afterSubmit === "redirect" ? "redirect" : "message",
                            redirectUrl: typeof o.redirectUrl === "string" ? o.redirectUrl : "",
                            successMessage:
                                typeof o.successMessage === "string"
                                    ? o.successMessage
                                    : "Registration successful! Your account is pending approval. You will receive an email once approved.",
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
                            showAuthTabsOnRegistration:
                                typeof o.showAuthTabsOnRegistration === "boolean"
                                    ? o.showAuthTabsOnRegistration
                                    : true,
                            redirectSignInLinksToFormPage: readStorefrontRedirectBooleanSetting(
                                o,
                                "redirectSignInLinksToFormPage",
                            ),
                            registrationPagePath:
                                typeof o.registrationPagePath === "string" && o.registrationPagePath.trim()
                                    ? o.registrationPagePath.trim()
                                    : typeof o.guestCheckoutRedirectUrl === "string" &&
                                        o.guestCheckoutRedirectUrl.trim()
                                      ? o.guestCheckoutRedirectUrl.trim()
                                      : REGISTRATION_PAGE_PATH,
                        };
                    }

                    if (typeof savedCss === "string" && savedCss.trim().length > 0) {
                        // Respect explicit overrides (Custom CSS field). Do not force template CSS on top.
                        customCss = savedCss;
                    } else if (themeSettingsNorm) {
                        customCss = appendAppearanceTemplateCss(buildThemeCss(themeSettingsNorm), appearanceTemplateId);
                    }
            } catch (e) {
                console.warn("AppSettings (translations) fetch failed:", e);
            }
        }

        if (shop && !settings) {
            translations = getLangTranslations({}, locale, DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG);
        }

        /** Storefront + checkout guard need a stable object so approved-tag detection never silently fails. */
        if (shop && !customerApprovalSettings) {
            customerApprovalSettings = {
                approvalMode: "manual",
                afterSubmit: "message",
                redirectUrl: "",
                successMessage:
                    "Registration successful! Your account is pending approval. You will receive an email once approved.",
                pendingRegistrationScreenTitle: defaultPendingTitle,
                pendingRegistrationScreenMessage: defaultPendingMessage,
                approvedTag: "status:approved",
                redirectGuestsFromCheckout: STOREFRONT_REDIRECT_DEFAULTS.redirectGuestsFromCheckout,
                guestCheckoutRedirectUrl: STOREFRONT_REDIRECT_DEFAULTS.guestCheckoutRedirectUrl,
                blockLoggedInWithoutApprovedTag: STOREFRONT_REDIRECT_DEFAULTS.blockLoggedInWithoutApprovedTag,
                loggedInCheckoutBlockedMessage: BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE,
                showAuthTabsOnRegistration: true,
                redirectSignInLinksToFormPage: STOREFRONT_REDIRECT_DEFAULTS.redirectSignInLinksToFormPage,
                registrationPagePath: REGISTRATION_PAGE_PATH,
            };
        }

        /** Logged-in storefront: true when Approvefy has a pending registration for this customer (by Shopify id and/or account email; survives cleared sessionStorage). */
        const loggedInCustomerHasPendingRegistration = !!pendingForCustomerRow;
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
        /** Storefront: password must appear when present in the builder (merchants often leave "Show in form" off by mistake). */
        const fieldsForStorefront = rawFields.map((f) => {
            if (!f || typeof f !== "object") return f;
            const o = f as Record<string, unknown>;
            const t = String(o.type ?? "")
                .trim()
                .toLowerCase();
            if (t === "password") {
                return { ...o, enabled: true };
            }
            return f;
        });

        let effectiveLocale = locale;
        let effectiveAvailableLocales = availableLocales;
        if (!planAllowsMultipleStorefrontLanguages(merchantPlan)) {
            effectiveLocale = "en";
            effectiveAvailableLocales = ["en"];
            const ftAll =
                shop && settings
                    ? ((settings.formTranslations as Record<string, Record<string, string>>) || {})
                    : {};
            const enOnly: Record<string, Record<string, string>> = {};
            if (ftAll.en && typeof ftAll.en === "object") {
                enOnly.en = ftAll.en;
            }
            translations = getLangTranslations(enOnly, "en", DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG);
        } else if (!planAllowsCustomManualLanguages(merchantPlan)) {
            effectiveAvailableLocales = effectiveAvailableLocales.filter((c) => isCoreLanguageCode(c));
            if (!effectiveAvailableLocales.includes("en")) effectiveAvailableLocales.unshift("en");
            if (!isCoreLanguageCode(effectiveLocale)) effectiveLocale = "en";
            const ftAll =
                shop && settings
                    ? ((settings.formTranslations as Record<string, Record<string, string>>) || {})
                    : {};
            const coreOnly: Record<string, Record<string, string>> = {};
            for (const [k, v] of Object.entries(ftAll)) {
                if (isCoreLanguageCode(k)) coreOnly[normalizeLangCode(k)] = v;
            }
            translations = getLangTranslations(
                coreOnly,
                effectiveLocale,
                DEFAULT_TRANSLATIONS_EN,
                DEFAULT_TRANSLATIONS_BY_LANG,
            );
        }
        if (merchantPlan === "basic") {
            if (customerApprovalSettings) {
                customerApprovalSettings = {
                    ...customerApprovalSettings,
                    approvalMode: "auto",
                    approvedTag: "status:approved",
                    showAuthTabsOnRegistration: true,
                };
            }
        }

        if (customerApprovalSettings) {
            customerApprovalSettings = {
                ...customerApprovalSettings,
                showAuthTabsOnRegistration: true,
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
        const resolvedStorefrontHeading = resolveLocalizedStorefrontHeading(
            resolvedFormType,
            config.storefrontHeading,
            translations,
        );
        const resolvedStorefrontDescription = resolveLocalizedStorefrontDescription(
            resolvedFormType,
            config.storefrontDescription,
            translations,
        );
        const resolvedStorefrontSubmitButtonText = resolveLocalizedStorefrontSubmitButton(
            config.storefrontSubmitButtonText,
            translations,
        );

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

        const payload = {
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
        };

        const responseHeaders = configNoStore
            ? CONFIG_JSON_NO_CACHE
            : configJsonCacheHeaders(buildConfigEtag(settingsUpdatedAt, formConfigUpdatedAt, merchantPlan));

        if (!configNoStore) {
            const ifNoneMatch = request.headers.get("If-None-Match");
            const etag = buildConfigEtag(settingsUpdatedAt, formConfigUpdatedAt, merchantPlan);
            if (ifNoneMatch && ifNoneMatch === etag) {
                return new Response(null, { status: 304, headers: responseHeaders });
            }
        }

        return new Response(JSON.stringify(payload), {
            status: 200,
            headers: responseHeaders,
        });
    } catch (error) {
        console.error("Config fetch error:", error);
        return new Response(
            JSON.stringify({
                fields: [],
                error: error instanceof Error ? error.message : "Failed to load config",
            }),
            {
                status: 200,
                headers: CONFIG_JSON_NO_CACHE,
            }
        );
    }
};
