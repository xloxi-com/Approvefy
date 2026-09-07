import { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { Await, useLoaderData, useSubmit, useNavigation, useActionData, useNavigate, useLocation, useFetcher } from "react-router";
import {
    Page,
    Card,
    Select,
    Banner,
    Toast,
    Tabs,
    TextField,
    BlockStack,
    InlineStack,
    Box,
    Text,
    Popover,
    OptionList,
    Button,
    EmptySearchResult,
    Icon,
    ChoiceList,
    Checkbox,
    FormLayout,
    InlineGrid,
    Link,
    Badge,
    Divider,
    Modal,
} from "@shopify/polaris";
import { SectionCard } from "../components/SectionCard";
import {
    SearchIcon,
    StoreIcon,
    LanguageIcon,
    CheckCircleIcon,
    EmailIcon,
    SendIcon,
    ThemeTemplateIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { PlanUpgradeBanner } from "../components/PlanUpgradeBanner";
import { resolveMerchantPlanForAdmin } from "../lib/merchant-plan.server";
import {
    mergeIncomingApprovalSettingsForBasicSave,
    type MerchantPlanId,
} from "../lib/merchant-plan";
import {
    planAllowsCustomManualLanguages,
    planAllowsManualApproval,
    planAllowsMultipleStorefrontLanguages,
    planAllowsSmtpAndEmailCustomization,
} from "../lib/plan-limits";
import { applyPlanLanguageLimitsForShop } from "../lib/plan-language-limits.server";
import { getSmtpSettings, upsertSmtpSettings } from "../lib/smtp.server";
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
import type { RichTextEditorProps } from "../components/RichTextEditor";
import { getShopDisplayName } from "../lib/liquid-placeholders";
import { invalidateCustomerApprovalModeCache } from "../models/approval.server";
import { invalidateCache, shopKey } from "../lib/cache.server";
import { getCachedAppSettings } from "../lib/cached-settings.server";
import {
    customFieldEntriesToEnglishDefaults,
    loadShopCustomFieldTranslationEntries,
} from "../lib/custom-field-translations.server";
import { ensureRegistrationStorefrontPage, shouldSkipEnsureRegistrationStorefront, syncRegistrationPageStorefrontVisibility } from "../lib/registration-page.server";
import { withOnboardingSettingsSaved, withPreservedOnboardingFlags } from "../lib/onboarding-status.server";
import { parseCustomerApprovalSettings } from "../lib/customer-approval-settings.server";
import { checkoutGuardPayloadFromSettings, syncCheckoutGuardMetafield } from "../lib/checkout-guard-metafield.server";
import { syncCheckoutGuardThemeFiles } from "../lib/checkout-guard-theme.server";
import { syncAppEmbedCheckoutGuardSettings } from "../lib/theme-app-embed.server";
import {
    readStorefrontRedirectBooleanSetting,
    STOREFRONT_REDIRECT_DEFAULTS,
} from "../lib/storefront-redirect-settings";
import { toDbJson } from "../lib/prisma-json.server";
import {
    BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE,
    getSettingsStoreUiStrings,
} from "../lib/settings-ui-i18n";
import "../styles/settings.css";
import { REJECTION_EMAIL_PRESETS, getRejectionPresetById } from "../lib/rejection-email-presets";
import { APPROVAL_EMAIL_PRESETS, getApprovalPresetById } from "../lib/approval-email-presets";
import { EmailTemplatesPanel } from "../components/email-templates/EmailTemplatesPanel";
import { SmtpSetupNotice } from "../components/SmtpSetupNotice";
import { AppSaveBar, useProgrammaticSaveBar } from "../components/AppSaveBar";
import {
    DEFAULT_APPROVE_BODY,
    DEFAULT_APPROVE_SUBJECT,
    DEFAULT_REJECT_BODY,
    DEFAULT_REJECT_SUBJECT,
    isAllowedLogoUrl,
    isSvgLogoUrl,
} from "../lib/email-template-ui";
import { Skeleton } from "@/components/ui/skeleton";

const LazyRichTextEditor = lazy(() =>
    import("../components/RichTextEditor").then((m) => ({ default: m.RichTextEditor })),
);

function DeferredRichTextEditor(props: RichTextEditorProps) {
    const min = props.minHeight ?? 120;
    return (
        <Suspense
            fallback={
                <Box paddingBlockStart="200" minHeight={`${min}px`}>
                    <Skeleton className="h-24 w-full rounded-md" />
                </Box>
            }
        >
            <LazyRichTextEditor {...props} />
        </Suspense>
    );
}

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

function ensureCoreLanguagesEnabled(options: LanguageOption[]): LanguageOption[] {
    const byCode = new Map(options.map((l) => [normalizeLangCode(l.code), l]));
    for (const core of CORE_LANGUAGES) {
        if (!byCode.has(core.code)) byCode.set(core.code, core);
    }
    return Array.from(byCode.values());
}

function sanitizeFormTranslations(input: unknown): Record<string, Record<string, string>> {
    const out: Record<string, Record<string, string>> = {};
    if (!input || typeof input !== "object" || Array.isArray(input)) return out;
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
        const code = normalizeLangCode(k);
        if (!code || !v || typeof v !== "object" || Array.isArray(v)) continue;
        out[code] = v as Record<string, string>;
    }
    // Ensure core language keys exist in JSON (even if empty)
    for (const core of CORE_LANGUAGES) {
        if (!out[core.code]) out[core.code] = {};
    }
    return out;
}

export type CustomerApprovalSettings = {
    approvalMode: "manual" | "auto";
    approvedTag: string;
    afterSubmit: "redirect" | "message";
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
    /** When true, guests clicking checkout / Buy it now are redirected to `guestCheckoutRedirectUrl` instead. */
    redirectGuestsFromCheckout: boolean;
    /** Storefront redirect for guests (same source as admin; loaded via app proxy config). */
    guestCheckoutRedirectUrl: string;
    /** Logged-in customers without `approvedTag` see `loggedInCheckoutBlockedMessage` then go to `guestCheckoutRedirectUrl`. */
    blockLoggedInWithoutApprovedTag: boolean;
    /** Alert shown before redirect from checkout / Buy it now (guests and customers without the approved tag). */
    loggedInCheckoutBlockedMessage: string;
    /** Show/hide the storefront auth switch (Log in / Sign up) above the registration form. */
    showAuthTabsOnRegistration: boolean;
    /** When true with guest checkout redirect, storefront sign-in / register links go to `guestCheckoutRedirectUrl`. */
    redirectSignInLinksToFormPage: boolean;
};

const CUSTOMER_APPROVAL_DEFAULTS: CustomerApprovalSettings = {
    approvalMode: "manual",
    approvedTag: "status:approved",
    afterSubmit: "message",
    redirectUrl: "",
    successMessage: "Registration successful! Your account is pending approval. You will receive an email once approved.",
    pendingRegistrationScreenTitle: "Your registration has been submitted successfully.",
    pendingRegistrationScreenMessage:
        "Your account is currently pending approval. Please check your email for updates and further instructions.",
    appearanceTemplateId: "clean",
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
    redirectGuestsFromCheckout: STOREFRONT_REDIRECT_DEFAULTS.redirectGuestsFromCheckout,
    guestCheckoutRedirectUrl: STOREFRONT_REDIRECT_DEFAULTS.guestCheckoutRedirectUrl,
    blockLoggedInWithoutApprovedTag: STOREFRONT_REDIRECT_DEFAULTS.blockLoggedInWithoutApprovedTag,
    loggedInCheckoutBlockedMessage: BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE,
    showAuthTabsOnRegistration: true,
    redirectSignInLinksToFormPage: STOREFRONT_REDIRECT_DEFAULTS.redirectSignInLinksToFormPage,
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
    let storeLogoUrl: string | null = null;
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
              brand { logo { image { url } } }
              billingAddress { countryCodeV2 }
            }
          }`);
        const shopData = (await shopMetaRes.json()) as {
            errors?: unknown;
            data?: {
                shop?: {
                    name?: string | null;
                    contactEmail?: string | null;
                    brand?: { logo?: { image?: { url?: string } } };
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
            const logoUrl = s.brand?.logo?.image?.url;
            if (typeof logoUrl === "string" && logoUrl.trim()) storeLogoUrl = logoUrl.trim();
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
    if (formMethod && formMethod.toUpperCase() !== "GET") return true;
    if (currentUrl.pathname === nextUrl.pathname && currentUrl.search === nextUrl.search) {
        return false;
    }
    return defaultShouldRevalidate;
}

/** Loader returns only the last-saved state from DB. Reset-to-defaults and other UI changes are not persisted until the user clicks Save; refresh or navigate-away shows this saved state. */
export const loader = async ({ request }: LoaderFunctionArgs) => {
    const [{ DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG, TRANSLATION_KEYS }, { admin, session }] = await Promise.all([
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
    let smtpSettings: Awaited<ReturnType<typeof getSmtpSettings>> = null;
    let appSettingsUpdatedAt: string | null = null;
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
        let smtp: Awaited<ReturnType<typeof getSmtpSettings>> = null;
        let rejectionTemplate: EmailTemplateRecord | null = null;
        let approvalTemplate: EmailTemplateRecord | null = null;
        const cachedShopMeta = getCachedShopMeta(shop);
        try {
            const { ensureDefaultLanguageFromShopifyStore } = await import(
                "../lib/shop-default-language.server"
            );

            const [settingsResult, smtpResult, emailTemplatesBySlug] = await Promise.all([
                (async () => {
                    const row = await getCachedAppSettings(shop);
                    const opts = row?.languageOptions;
                    if (Array.isArray(opts) && opts.length > 0) return row;
                    await ensureDefaultLanguageFromShopifyStore(admin, shop);
                    invalidateCache(shopKey(shop, "appSettings"));
                    return getCachedAppSettings(shop);
                })(),
                getSmtpSettings(shop),
                getEmailTemplatesBySlugs(shop, ["rejection", "approval"]),
            ]);
            settings = settingsResult;
            smtp = smtpResult;
            rejectionTemplate = emailTemplatesBySlug.get("rejection") ?? null;
            approvalTemplate = emailTemplatesBySlug.get("approval") ?? null;
            smtpSettings = smtp;
            if (!shouldSkipEnsureRegistrationStorefront(shop)) {
                void ensureRegistrationStorefrontPage(admin, shop).catch((err) => {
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
                    customerApprovalSettings = {
                        approvalMode: (o.approvalMode === "auto" ? "auto" : "manual") as "manual" | "auto",
                        approvedTag:
                            typeof o.approvedTag === "string" && o.approvedTag.trim()
                                ? o.approvedTag.trim()
                                : CUSTOMER_APPROVAL_DEFAULTS.approvedTag,
                        afterSubmit: (o.afterSubmit === "redirect" ? "redirect" : "message") as "redirect" | "message",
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
                        showAuthTabsOnRegistration:
                            typeof o.showAuthTabsOnRegistration === "boolean"
                                ? o.showAuthTabsOnRegistration
                                : CUSTOMER_APPROVAL_DEFAULTS.showAuthTabsOnRegistration,
                        redirectSignInLinksToFormPage: readStorefrontRedirectBooleanSetting(
                            o,
                            "redirectSignInLinksToFormPage",
                        ),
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
    languageOptions = ensureCoreLanguagesEnabled(languageOptions);
    formTranslations = sanitizeFormTranslations(formTranslations);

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

    const customFieldEntries = await loadShopCustomFieldTranslationEntries(shop);
    const customFieldDefaults = customFieldEntriesToEnglishDefaults(customFieldEntries);
    // English tab labels / auto-translate source must stay English.
    // Form Builder edits for a non-English default language live in formTranslations[defaultLanguage]
    // — never merge those over English labels (that showed "Prénom" on the English tab).
    const sourceLang = normalizeLangCode(defaultLanguage) || "en";
    const sourceLangBlock =
        sourceLang !== "en" &&
        formTranslations[sourceLang] &&
        typeof formTranslations[sourceLang] === "object"
            ? formTranslations[sourceLang]
            : null;
    const enBlockRaw =
        formTranslations.en && typeof formTranslations.en === "object" ? formTranslations.en : {};
    const trimmedFormSource: Record<string, string> = {};
    const repairedEn: Record<string, string> = { ...enBlockRaw };
    let enRepaired = false;
    for (const [k, v] of Object.entries(enBlockRaw)) {
        if (typeof v !== "string") continue;
        const val = v.trim();
        if (!val) {
            if (repairedEn[k] !== undefined) {
                delete repairedEn[k];
                enRepaired = true;
            }
            continue;
        }
        const srcVal =
            sourceLangBlock && typeof sourceLangBlock[k] === "string"
                ? sourceLangBlock[k].trim()
                : "";
        const builtinEn = String(DEFAULT_TRANSLATIONS_EN[k] ?? "").trim();
        // Polluted EN: same text as default-language Form Builder copy (e.g. French labels).
        if (srcVal && val === srcVal && builtinEn && builtinEn !== val) {
            repairedEn[k] = builtinEn;
            trimmedFormSource[k] = builtinEn;
            enRepaired = true;
            continue;
        }
        trimmedFormSource[k] = val;
    }
    if (enRepaired) {
        formTranslations = { ...formTranslations, en: repairedEn };
        // Persist repair so storefront English + next Settings load stay correct.
        try {
            await prisma.appSettings.update({
                where: { shop },
                data: { formTranslations: formTranslations as never, updatedAt: new Date() },
            });
            invalidateCache(shopKey(shop, "appSettings"));
        } catch (err) {
            console.warn(
                "[Settings] Failed to persist repaired English formTranslations:",
                err instanceof Error ? err.message : err,
            );
        }
    }
    const defaultTranslationsEnMerged = {
        ...DEFAULT_TRANSLATIONS_EN,
        ...customFieldDefaults,
        ...trimmedFormSource,
    };
    // Built-in keys first, then custom / help / placeholder keys from form builder sync.
    const translationKeysMerged = [
        ...TRANSLATION_KEYS,
        ...Object.keys(customFieldDefaults).filter((k) => !TRANSLATION_KEYS.includes(k)),
        ...Object.keys(trimmedFormSource).filter(
            (k) => !TRANSLATION_KEYS.includes(k) && !(k in customFieldDefaults),
        ),
    ];

    const storeHandle = shop.replace(/\.myshopify\.com$/i, "");
    if (shop) {
        void syncCheckoutGuardMetafield(admin, customerApprovalSettings).catch((err) => {
            console.warn("[Settings] checkout guard metafield sync failed:", err);
        });
    }
    return {
        defaultLanguage,
        languageOptions,
        allLanguages: allLangs,
        formTranslations,
        translationKeys: translationKeysMerged,
        defaultTranslationsEn: defaultTranslationsEnMerged,
        defaultTranslationsByLang: DEFAULT_TRANSLATIONS_BY_LANG,
        customerApprovalSettings,
        smtpSettings,
        appSettingsUpdatedAt,
        storeDomain: storeHandle,
        merchantPlan,
        /** Resolved after DB work — stream first paint via `<Await>` + `<Suspense>`. */
        shopMeta: shopMetaPromise,
    };
};

export const action = async ({ request }: ActionFunctionArgs) => {
    const { session, admin } = await authenticate.admin(request);
    const shop = session?.shop || "";
    if (!shop) {
        return { error: "No shop" };
    }

    const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);

    const formData = await request.formData();
    const intent = formData.get("intent") as string;
    if (intent === "autoTranslate") {
        const targetLang = normalizeLangCode(String(formData.get("targetLang") || ""));
        if (!targetLang) {
            return { error: "Select a language tab to auto-translate." };
        }
        try {
            const [
                { DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG, TRANSLATION_KEYS },
                { translateBatch },
            ] = await Promise.all([
                import("../lib/translations.server"),
                import("../lib/translate.server"),
            ]);

            const existing = await prisma.appSettings.findUnique({ where: { shop } });
            let formTranslations = sanitizeFormTranslations(existing?.formTranslations);
            if (!formTranslations.en) formTranslations.en = {};
            if (!formTranslations[targetLang]) formTranslations[targetLang] = {};

            const shopDefaultLang =
                normalizeLangCode(
                    (existing as { defaultLanguage?: string } | null)?.defaultLanguage || "en",
                ) || "en";

            // English tab: translate from shop default language → English (when default isn't EN).
            // Other tabs: translate from English → target (existing behavior).
            const translatingToEnglish = targetLang === "en";
            if (translatingToEnglish && shopDefaultLang === "en") {
                return {
                    error: "English is the source language. Open another language tab to auto-translate.",
                };
            }

            const sourceLang = translatingToEnglish ? shopDefaultLang : "en";
            const customDefaults = customFieldEntriesToEnglishDefaults(
                await loadShopCustomFieldTranslationEntries(shop),
            );
            const sourcePack = DEFAULT_TRANSLATIONS_BY_LANG[sourceLang] || {};
            const sourceBlock = formTranslations[sourceLang] || {};
            const sourceStrings: Record<string, string> = {};
            const allKeys = new Set<string>([
                ...TRANSLATION_KEYS,
                ...Object.keys(customDefaults),
                ...Object.keys(formTranslations.en),
                ...Object.keys(sourceBlock),
                ...(translatingToEnglish ? [] : Object.keys(formTranslations[targetLang] || {})),
            ]);
            for (const key of allKeys) {
                const fromSaved = String(sourceBlock[key] ?? "").trim();
                const fromPack = String(sourcePack[key] ?? "").trim();
                const fromCustom = translatingToEnglish
                    ? ""
                    : String(customDefaults[key] ?? "").trim();
                const fromEnBuiltin = translatingToEnglish
                    ? ""
                    : String(DEFAULT_TRANSLATIONS_EN[key] ?? "").trim();
                const srcVal = (
                    fromSaved ||
                    fromPack ||
                    fromCustom ||
                    fromEnBuiltin ||
                    ""
                ).trim();
                if (srcVal) sourceStrings[key] = srcVal;
            }
            if (Object.keys(sourceStrings).length === 0) {
                return {
                    error: translatingToEnglish
                        ? `No ${shopDefaultLang.toUpperCase()} strings found to translate into English.`
                        : "No English strings found to translate.",
                };
            }

            // Only translate missing keys (newly added fields). Leave existing translations alone,
            // except EN values that still match the non-English source (polluted copy).
            const missing: Record<string, string> = {};
            const targetBlock = formTranslations[targetLang] || {};
            const enBuiltinPack = DEFAULT_TRANSLATIONS_EN;
            for (const [key, srcVal] of Object.entries(sourceStrings)) {
                const current = String(targetBlock[key] ?? "").trim();
                const isCustom = key.startsWith("custom_field_");
                const pollutedEn =
                    translatingToEnglish &&
                    !!current &&
                    current === srcVal &&
                    String(enBuiltinPack[key] ?? "").trim() !== current;
                if (!current || pollutedEn || (isCustom && !translatingToEnglish && current === srcVal)) {
                    missing[key] = srcVal;
                }
            }

            if (Object.keys(missing).length === 0) {
                return {
                    success: true,
                    alreadyTranslated: true,
                    targetLang,
                    formTranslations,
                    settingsUpdatedAt:
                        existing?.updatedAt instanceof Date ? existing.updatedAt.toISOString() : null,
                    translatedCount: 0,
                };
            }

            const translated = await translateBatch(missing, targetLang, sourceLang);
            formTranslations[targetLang] = {
                ...targetBlock,
                ...translated,
            };

            const limited = applyPlanLanguageLimitsForShop(merchantPlan, {
                defaultLanguage: shopDefaultLang,
                languageOptions: sanitizeLanguageOptions(
                    Array.isArray((existing as { languageOptions?: unknown } | null)?.languageOptions)
                        ? ((existing as { languageOptions: Array<{ code?: string; name?: string }> })
                              .languageOptions)
                        : [],
                ),
                formTranslations,
            });
            formTranslations = limited.formTranslations;

            await prisma.appSettings.upsert({
                where: { shop },
                update: { formTranslations, updatedAt: new Date() },
                create: {
                    shop,
                    defaultLanguage: shopDefaultLang,
                    languageOptions: (existing as { languageOptions?: unknown } | null)?.languageOptions || [],
                    formTranslations,
                },
            });
            invalidateCache(shopKey(shop, "appSettings"));
            const fresh = await prisma.appSettings.findUnique({
                where: { shop },
                select: { updatedAt: true },
            });
            return {
                success: true,
                autoTranslated: true,
                targetLang,
                formTranslations,
                settingsUpdatedAt: fresh?.updatedAt.toISOString() ?? null,
                translatedCount: Object.keys(translated).length,
            };
        } catch (e) {
            console.error("Auto-translate failed:", e);
            const { MyMemoryLimitError } = await import("../lib/translate.server");
            if (e instanceof MyMemoryLimitError) {
                return { error: e.message || "Translation limit reached. Try again later." };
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
        const targetLang = normalizeLangCode(String(formData.get("targetLang") || ""));
        if (!targetLang) {
            return { error: "Select a language tab to reset." };
        }
        try {
            const { DEFAULT_TRANSLATIONS_EN, DEFAULT_TRANSLATIONS_BY_LANG, TRANSLATION_KEYS } =
                await import("../lib/translations.server");

            const existing = await prisma.appSettings.findUnique({ where: { shop } });
            let formTranslations = sanitizeFormTranslations(existing?.formTranslations);
            if (!formTranslations.en) formTranslations.en = {};

            const pack = {
                ...(DEFAULT_TRANSLATIONS_BY_LANG[targetLang] || DEFAULT_TRANSLATIONS_EN),
            };
            const resetBlock: Record<string, string> = {};
            for (const key of TRANSLATION_KEYS) {
                const val = String(pack[key] ?? DEFAULT_TRANSLATIONS_EN[key] ?? "").trim();
                if (val) resetBlock[key] = val;
            }

            // Keep Form Builder custom keys (custom_field_*, help, placeholder) for English only.
            // Other languages drop them so Auto-translate can refill from English.
            if (targetLang === "en") {
                const enPrev = formTranslations.en || {};
                for (const [key, val] of Object.entries(enPrev)) {
                    if (TRANSLATION_KEYS.includes(key)) continue;
                    if (typeof val === "string" && val.trim()) resetBlock[key] = val.trim();
                }
                const customDefaults = customFieldEntriesToEnglishDefaults(
                    await loadShopCustomFieldTranslationEntries(shop),
                );
                for (const [key, val] of Object.entries(customDefaults)) {
                    if (typeof val === "string" && val.trim() && !resetBlock[key]) {
                        resetBlock[key] = val.trim();
                    }
                }
            }

            formTranslations[targetLang] = resetBlock;

            const shopDefaultLang =
                normalizeLangCode(
                    (existing as { defaultLanguage?: string } | null)?.defaultLanguage || "en",
                ) || "en";
            const limited = applyPlanLanguageLimitsForShop(merchantPlan, {
                defaultLanguage: shopDefaultLang,
                languageOptions: sanitizeLanguageOptions(
                    Array.isArray((existing as { languageOptions?: unknown } | null)?.languageOptions)
                        ? ((existing as { languageOptions: Array<{ code?: string; name?: string }> })
                              .languageOptions)
                        : [],
                ),
                formTranslations,
            });
            formTranslations = limited.formTranslations;

            await prisma.appSettings.upsert({
                where: { shop },
                update: { formTranslations, updatedAt: new Date() },
                create: {
                    shop,
                    defaultLanguage: shopDefaultLang,
                    languageOptions:
                        (existing as { languageOptions?: unknown } | null)?.languageOptions || [],
                    formTranslations,
                },
            });
            invalidateCache(shopKey(shop, "appSettings"));
            const fresh = await prisma.appSettings.findUnique({
                where: { shop },
                select: { updatedAt: true },
            });
            return {
                success: true,
                languageReset: true,
                targetLang,
                formTranslations,
                settingsUpdatedAt: fresh?.updatedAt.toISOString() ?? null,
            };
        } catch (e) {
            console.error("Reset language translations failed:", e);
            return { error: "Failed to reset language translations." };
        }
    }

    if (intent === "saveTranslations") {
        const translationsJson = formData.get("formTranslations") as string;
        try {
            const parsed = translationsJson ? (JSON.parse(translationsJson) as Record<string, Record<string, string>>) : {};
            let formTranslations = sanitizeFormTranslations(parsed);
            const existing = await prisma.appSettings.findUnique({ where: { shop } });
            const base = existing || { defaultLanguage: "en", languageOptions: [] };
            const existingLanguageOptions = sanitizeLanguageOptions(
                Array.isArray((base as { languageOptions?: unknown }).languageOptions)
                    ? ((base as { languageOptions: Array<{ code?: string; name?: string }> }).languageOptions)
                    : [],
            );
            const limited = applyPlanLanguageLimitsForShop(merchantPlan, {
                defaultLanguage: (base as { defaultLanguage?: string }).defaultLanguage || "en",
                languageOptions: existingLanguageOptions,
                formTranslations,
            });
            formTranslations = limited.formTranslations;
            await prisma.appSettings.upsert({
                where: { shop },
                update: { formTranslations, updatedAt: new Date() },
                create: {
                    shop,
                    defaultLanguage: (base as { defaultLanguage?: string }).defaultLanguage || "en",
                    languageOptions: (base as { languageOptions?: unknown }).languageOptions || [],
                    formTranslations,
                },
            });
            invalidateCache(shopKey(shop, "appSettings"));
            const fresh = await prisma.appSettings.findUnique({ where: { shop }, select: { updatedAt: true } });
            return {
                success: true,
                translationsSaved: true,
                formTranslations,
                settingsUpdatedAt: fresh?.updatedAt.toISOString() ?? null,
            };
        } catch (e) {
            console.error("Translations save failed:", e);
            return { error: "Failed to save translations" };
        }
    }

    if (intent !== "save") {
        return { error: "Invalid request" };
    }

    const existingRow = await prisma.appSettings.findUnique({ where: { shop } });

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
        const c = code?.trim().toLowerCase();
        if (c) customByCode.set(c, (customLangNames[i] || code).trim() || c);
    });

    let languageOptions: LanguageOption[] = enabledCodes
        .map((code) => {
            const c = normalizeLangCode(code);
            const fromCore = coreByCode.get(c);
            if (fromCore) return fromCore;
            const customName = customByCode.get(c);
            if (customName) return { code: c, name: customName };
            return { code: c, name: c };
        })
        .filter((l): l is LanguageOption => !!l);
    languageOptions = ensureCoreLanguagesEnabled(sanitizeLanguageOptions(languageOptions));
    const limitedLanguageSettings = applyPlanLanguageLimitsForShop(merchantPlan, {
        defaultLanguage: normalizeLangCode(defaultLanguage) || "en",
        languageOptions,
        formTranslations:
            formTranslations && typeof formTranslations === "object" && !Array.isArray(formTranslations)
                ? sanitizeFormTranslations(formTranslations)
                : {},
    });
    languageOptions = limitedLanguageSettings.languageOptions;
    const safeDefaultLanguage = limitedLanguageSettings.defaultLanguage;
    formTranslations = limitedLanguageSettings.formTranslations;

    let customerApprovalSettings: CustomerApprovalSettings | undefined;
    const rawCas = formData.get("customerApprovalSettings") as string | null;
    if (rawCas && typeof rawCas === "string") {
        try {
            const parsed = JSON.parse(rawCas) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                const o = parsed as Record<string, unknown>;
                customerApprovalSettings = {
                    approvalMode: o.approvalMode === "auto" ? "auto" : "manual",
                    approvedTag:
                        typeof o.approvedTag === "string" && o.approvedTag.trim()
                            ? o.approvedTag.trim()
                            : CUSTOMER_APPROVAL_DEFAULTS.approvedTag,
                    afterSubmit: o.afterSubmit === "redirect" ? "redirect" : "message",
                    redirectUrl: typeof o.redirectUrl === "string" ? o.redirectUrl : "",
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
                    showAuthTabsOnRegistration:
                        typeof o.showAuthTabsOnRegistration === "boolean"
                            ? o.showAuthTabsOnRegistration
                            : CUSTOMER_APPROVAL_DEFAULTS.showAuthTabsOnRegistration,
                    redirectSignInLinksToFormPage: readStorefrontRedirectBooleanSetting(
                        o,
                        "redirectSignInLinksToFormPage",
                    ),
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
                };
            }
        } catch {
            // ignore invalid JSON
        }
    }
    let settingsToPersist = {
        ...(customerApprovalSettings ?? CUSTOMER_APPROVAL_DEFAULTS),
    };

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
    if (settingsToPersist.redirectGuestsFromCheckout || settingsToPersist.blockLoggedInWithoutApprovedTag) {
        const u = (settingsToPersist.guestCheckoutRedirectUrl ?? "").trim();
        if (!isValidGuestCheckoutRedirectUrl(u)) {
            return {
                error: "Enter a valid redirect URL (https://... or a path like /pages/contact) when guest redirect and/or blocking customers without the approved tag is enabled.",
            };
        }
    }
    if (settingsToPersist.redirectSignInLinksToFormPage) {
        const u = (settingsToPersist.guestCheckoutRedirectUrl ?? "").trim();
        if (!isValidGuestCheckoutRedirectUrl(u)) {
            return {
                error: "Enter a valid registration form page URL when redirecting customer account / sign-in links.",
            };
        }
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

    let smtpHost = (formData.get("smtpHost") as string)?.trim() ?? "";
    const smtpPort = parseInt((formData.get("smtpPort") as string) || "587", 10) || 587;
    const smtpSecure = formData.get("smtpSecure") === "true" || formData.get("smtpSecure") === "on";
    let smtpUser = (formData.get("smtpUser") as string)?.trim() ?? "";
    const smtpPassword = (formData.get("smtpPassword") as string) || "";
    const smtpFromEmail = (formData.get("smtpFromEmail") as string)?.trim() ?? "";
    const smtpFromName = (formData.get("smtpFromName") as string)?.trim() ?? "";

    // Infer Gmail SMTP when From email is Gmail but host was not filled (so save is not skipped)
    if (smtpFromEmail && /@gmail\.com$/i.test(smtpFromEmail) && !smtpHost) {
        smtpHost = "smtp.gmail.com";
        if (!smtpUser) smtpUser = smtpFromEmail;
    }

    try {
        const customerApprovalJson = toDbJson(
            withOnboardingSettingsSaved(settingsToPersist as unknown as Record<string, unknown>),
        );

        const updatePayload: {
            defaultLanguage: string;
            languageOptions: ReturnType<typeof toDbJson>;
            updatedAt: Date;
            customCss: string;
            themeSettings: ReturnType<typeof toDbJson>;
            formTranslations?: ReturnType<typeof toDbJson>;
            customerApprovalSettings?: ReturnType<typeof toDbJson>;
        } = {
            defaultLanguage: safeDefaultLanguage,
            languageOptions: toDbJson(languageOptions),
            updatedAt: new Date(),
            customCss,
            themeSettings: toDbJson(themeSettings),
        };
        if (formTranslations && typeof formTranslations === "object" && !Array.isArray(formTranslations)) {
            updatePayload.formTranslations = toDbJson(formTranslations);
        }
        updatePayload.customerApprovalSettings = customerApprovalJson;
        await prisma.appSettings.upsert({
            where: { shop },
            update: updatePayload,
            create: {
                shop,
                defaultLanguage: safeDefaultLanguage,
                languageOptions: toDbJson(languageOptions),
                formTranslations: formTranslations ? toDbJson(formTranslations) : undefined,
                customCss,
                themeSettings: toDbJson(themeSettings),
                customerApprovalSettings: customerApprovalJson,
            },
        });
        invalidateCustomerApprovalModeCache(shop);
        invalidateCache(shopKey(shop, "appSettings"));
        invalidateCache(shopKey(shop, "registrationAfterSubmit"));
        invalidateCache(shopKey(shop, "approvalMode"));
        invalidateCache(shopKey(shop, "approvedTags"));
        try {
            await syncCheckoutGuardMetafield(admin, settingsToPersist);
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
            if (settingsToPersist.redirectSignInLinksToFormPage === true) {
                await ensureRegistrationStorefrontPage(admin, shop);
            } else {
                await syncRegistrationPageStorefrontVisibility(admin, shop, false);
            }
        } catch (visibilityErr) {
            console.warn("[Settings] registration page visibility sync failed:", visibilityErr);
        }
        if (merchantPlan !== "basic") {
            if (smtpHost && smtpFromEmail) {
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
        const fresh = await prisma.appSettings.findUnique({ where: { shop }, select: { updatedAt: true } });
        return { success: true, settingsUpdatedAt: fresh?.updatedAt.toISOString() ?? null };
    } catch (e) {
        console.error("Settings save failed:", e);
        return { error: "Failed to save settings" };
    }
};

function getLangTranslations(
    formTranslations: Record<string, Record<string, string>>,
    lang: string,
    defaultTranslationsEn: Record<string, string>,
    defaultTranslationsByLang: Record<string, Record<string, string>>
): Record<string, string> {
    const defaults = defaultTranslationsByLang[lang] ?? defaultTranslationsEn;
    const out: Record<string, string> = { ...defaults };
    const override = formTranslations[lang] || {};
    // Empty strings must not wipe built-in defaults (English tab looked blank).
    // Also ignore English built-in values saved into non-English packs (form-save sync pollution).
    for (const [key, val] of Object.entries(override)) {
        if (typeof val !== "string" || !val.trim()) continue;
        const trimmed = val.trim();
        if (lang !== "en") {
            const enDefault =
                typeof defaultTranslationsEn[key] === "string" ? defaultTranslationsEn[key].trim() : "";
            if (enDefault && trimmed === enDefault) continue;
        }
        out[key] = val;
    }
    return out;
}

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
    defaultTranslationsEn: Record<string, string>;
    defaultTranslationsByLang: Record<string, Record<string, string>>;
    customerApprovalSettings: CustomerApprovalSettings;
    smtpSettings: Awaited<ReturnType<typeof getSmtpSettings>>;
    /** Server `AppSettings.updatedAt` when a row exists (for “last saved” + discard reset). */
    appSettingsUpdatedAt: string | null;
    storeDomain: string;
    merchantPlan: MerchantPlanId;
    storeName: string;
    storeEmail: string;
    storeLogoUrl: string | null;
};

function SettingsRouteSkeleton() {
    return (
        <Page title="Settings">
            <div
                className="settings-route-loading"
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: "min(60vh, 480px)",
                    width: "100%",
                }}
            >
                <s-spinner accessibilityLabel="Loading" size="large-100" />
            </div>
        </Page>
    );
}

export default function Settings() {
    const raw = useLoaderData<typeof loader>();
    const { shopMeta, ...staticPart } = raw;
    return (
        <Suspense fallback={<SettingsRouteSkeleton />}>
            <Await resolve={shopMeta}>
                {(meta) => <SettingsPage data={{ ...staticPart, ...meta } as SettingsPageLoaderData} />}
            </Await>
        </Suspense>
    );
}

function SettingsPage({ data }: { data: SettingsPageLoaderData }) {
    const {
        defaultLanguage,
        languageOptions,
        allLanguages,
        formTranslations,
        translationKeys,
        defaultTranslationsEn,
        defaultTranslationsByLang,
        customerApprovalSettings: initialCustomerApprovalSettings,
        smtpSettings: initialSmtpSettings,
        appSettingsUpdatedAt: initialAppSettingsUpdatedAt,
        storeLogoUrl: initialStoreLogoUrl,
        storeName: initialStoreName,
        storeEmail: initialStoreEmail,
        storeDomain: initialStoreDomain,
        merchantPlan,
    } = data;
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
    const isSaving =
        navigation.state === "submitting" &&
        navigation.formMethod != null &&
        String(navigation.formMethod).toLowerCase() === "post" &&
        navigation.formData?.get("intent") !== "autoTranslate" &&
        navigation.formData?.get("intent") !== "resetLanguageTranslations";
    const isAutoTranslating = autoTranslateFetcher.state !== "idle";
    const isResettingLanguage = resetLanguageFetcher.state !== "idle";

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
    const [mainTabIndex, setMainTabIndex] = useState(0);
    const [emailSettingSubIndex, setEmailSettingSubIndex] = useState<0 | 1>(0); // 0 = SMTP, 1 = TEMPLATE
    const handleBack = useCallback(() => {
        if (window.history.length > 1) {
            navigate(-1);
        } else {
            navigate("/app");
        }
    }, [navigate]);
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
    /** Shown as “Last saved”; restored to server/save-bar baseline on Discard. */
    const [lastSavedAtDisplay, setLastSavedAtDisplay] = useState<string | null>(initialAppSettingsUpdatedAt ?? null);
    /** Must match loader `customerApprovalSettings` (includes inferred preset ids). Do not re-fetch from `/app/api/template-selection` on mount — that API reads raw JSON and can disagree with the loader, which falsely triggers the Save Bar. */
    const [selectedRejectionPresetId, setSelectedRejectionPresetId] = useState(
        () => (initialCustomerApprovalSettings?.rejectionEmailPresetId ?? "").trim(),
    );
    const [selectedApprovalPresetId, setSelectedApprovalPresetId] = useState(
        () => (initialCustomerApprovalSettings?.approvalEmailPresetId ?? "").trim(),
    );
    const [approvedSectionOpen, setApprovedSectionOpen] = useState(false);
    const [rejectedSectionOpen, setRejectedSectionOpen] = useState(false);
    const [approvalTemplatePopoverActive, setApprovalTemplatePopoverActive] = useState(false);
    const [rejectionTemplatePopoverActive, setRejectionTemplatePopoverActive] = useState(false);
    // Keep preset ids on the main settings object in sync with the selected preset state so
    // baseline comparison and discard detection treat a saved template as "no unsaved changes".
    useEffect(() => {
        setCustomerApprovalSettings((prev) => {
            const r = selectedRejectionPresetId.trim();
            const a = selectedApprovalPresetId.trim();
            if (prev.rejectionEmailPresetId === r && prev.approvalEmailPresetId === a) return prev;
            return { ...prev, rejectionEmailPresetId: r, approvalEmailPresetId: a };
        });
    }, [selectedRejectionPresetId, selectedApprovalPresetId]);
    const buildTranslationsFromLoader = useCallback(() => {
        const init: Record<string, Record<string, string>> = {};
        const langs = new Set(["en", ...languageOptions.map((l) => l.code), ...Object.keys(formTranslations || {})]);
        langs.forEach((lang) => {
            init[lang] = getLangTranslations(formTranslations || {}, lang, defaultTranslationsEn, defaultTranslationsByLang);
        });
        return init;
    }, [formTranslations, languageOptions, defaultTranslationsEn, defaultTranslationsByLang]);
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

    const filteredTranslationKeys = useMemo(() => {
        const raw = translationSearch.trim();
        if (!raw) return translationKeys;
        const q = raw.toLowerCase();
        const qNormalized = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        return translationKeys.filter((key) => {
            const english = String(defaultTranslationsEn[key] ?? key.replace(/_/g, " "));
            const label = english.toLowerCase();
            const labelNorm = english.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            const translated = ((translations[selectedLangTab] || {})[key] ?? "").trim();
            const translatedLower = translated.toLowerCase();
            const translatedNorm = translated.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            const enTab = ((translations.en || {})[key] ?? "").trim().toLowerCase();
            return (
                label.includes(q) ||
                labelNorm.includes(qNormalized) ||
                key.toLowerCase().includes(q) ||
                enTab.includes(q) ||
                translatedLower.includes(q) ||
                translatedNorm.includes(qNormalized) ||
                translated.includes(raw)
            );
        });
    }, [translationKeys, defaultTranslationsEn, translationSearch, translations, selectedLangTab]);

    // Sync translations from loader only when server revision changes and the user is not mid-edit.
    useEffect(() => {
        const revision = initialAppSettingsUpdatedAt ?? "__none__";
        if (lastSyncedTranslationsRevisionRef.current === revision) return;
        if (hasUnsavedChangesRef.current) return;
        lastSyncedTranslationsRevisionRef.current = revision;
        const next = buildTranslationsFromLoader();
        setTranslations((prev) => (serializedSettingsEqual(prev, next) ? prev : next));
    }, [buildTranslationsFromLoader, initialAppSettingsUpdatedAt]);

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
              }
            | undefined;
        if (!data?.translationsSaved || !data?.formTranslations) return;
        const at = data.settingsUpdatedAt ?? "";
        const handleKey = `${at}|translations`;
        if (lastHandledTranslationsSaveRef.current === handleKey) return;
        lastHandledTranslationsSaveRef.current = handleKey;

        const init: Record<string, Record<string, string>> = {};
        const langs = new Set(["en", ...Object.keys(data.formTranslations)]);
        langs.forEach((lang) => {
            init[lang] = getLangTranslations(
                data.formTranslations!,
                lang,
                defaultTranslationsEn,
                defaultTranslationsByLang,
            );
        });
        setTranslations(init);
        lastSyncedTranslationsRevisionRef.current = data.settingsUpdatedAt ?? "__none__";
        if (data.settingsUpdatedAt) setLastSavedAtDisplay(data.settingsUpdatedAt);
    }, [actionData, defaultTranslationsEn, defaultTranslationsByLang]);

    const [showToast, setShowToast] = useState(false);
    const [translationsSavedToast, setTranslationsSavedToast] = useState(false);
    const [autoTranslatedToast, setAutoTranslatedToast] = useState(false);
    const [alreadyTranslatedToast, setAlreadyTranslatedToast] = useState(false);
    const [languageResetToast, setLanguageResetToast] = useState(false);
    const [languageResetToastMessage, setLanguageResetToastMessage] = useState(
        "Language reset to defaults.",
    );
    const [resetLanguageModalOpen, setResetLanguageModalOpen] = useState(false);
    const [autoTranslateToastMessage, setAutoTranslateToastMessage] = useState(
        "Auto-translation complete.",
    );
    const [autoTranslateBgNotice, setAutoTranslateBgNotice] = useState(false);
    const [autoTranslateBgLangLabel, setAutoTranslateBgLangLabel] = useState("");
    const [autoTranslateError, setAutoTranslateError] = useState<string | null>(null);
    const lastHandledAutoTranslateRef = useRef<string | null>(null);
    const lastHandledLanguageResetRef = useRef<string | null>(null);
    const [langDropdownActive, setLangDropdownActive] = useState(false);
    const [langSearchQuery, setLangSearchQuery] = useState("");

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

    // Apply background auto-translate results when the fetcher finishes.
    useEffect(() => {
        const data = autoTranslateFetcher.data as
            | {
                  success?: boolean;
                  autoTranslated?: boolean;
                  alreadyTranslated?: boolean;
                  formTranslations?: Record<string, Record<string, string>>;
                  settingsUpdatedAt?: string | null;
                  translatedCount?: number;
                  error?: string;
              }
            | undefined;
        if (!data) return;
        if (autoTranslateFetcher.state !== "idle") return;

        const at = data.settingsUpdatedAt ?? "";
        const kind = data.autoTranslated
            ? "auto"
            : data.alreadyTranslated
              ? "already"
              : data.error
                ? `err:${data.error}`
                : null;
        if (!kind) return;
        const handleKey = `${at}|${kind}`;
        if (lastHandledAutoTranslateRef.current === handleKey) return;
        lastHandledAutoTranslateRef.current = handleKey;

        setAutoTranslateBgNotice(false);

        if (data.error) {
            setAutoTranslateError(data.error);
            return;
        }
        setAutoTranslateError(null);

        if (data.formTranslations && (data.autoTranslated || data.alreadyTranslated)) {
            const init: Record<string, Record<string, string>> = {};
            const langs = new Set(["en", ...Object.keys(data.formTranslations)]);
            langs.forEach((lang) => {
                init[lang] = getLangTranslations(
                    data.formTranslations!,
                    lang,
                    defaultTranslationsEn,
                    defaultTranslationsByLang,
                );
            });
            setTranslations(init);
            lastSyncedTranslationsRevisionRef.current = data.settingsUpdatedAt ?? "__none__";
            if (data.settingsUpdatedAt) setLastSavedAtDisplay(data.settingsUpdatedAt);
        }

        if (data.alreadyTranslated) {
            setAlreadyTranslatedToast(true);
        }
        if (data.autoTranslated) {
            const n = typeof data.translatedCount === "number" ? data.translatedCount : 0;
            setAutoTranslateToastMessage(
                n > 0
                    ? `Translated ${n} new field${n === 1 ? "" : "s"}.`
                    : "Auto-translation complete.",
            );
            setAutoTranslatedToast(true);
        }
    }, [
        autoTranslateFetcher.data,
        autoTranslateFetcher.state,
        defaultTranslationsEn,
        defaultTranslationsByLang,
    ]);

    // Apply reset-language results when the fetcher finishes.
    useEffect(() => {
        const data = resetLanguageFetcher.data as
            | {
                  success?: boolean;
                  languageReset?: boolean;
                  targetLang?: string;
                  formTranslations?: Record<string, Record<string, string>>;
                  settingsUpdatedAt?: string | null;
                  error?: string;
              }
            | undefined;
        if (!data) return;
        if (resetLanguageFetcher.state !== "idle") return;

        const at = data.settingsUpdatedAt ?? "";
        const kind = data.languageReset
            ? "reset"
            : data.error
              ? `err:${data.error}`
              : null;
        if (!kind) return;
        const handleKey = `${at}|${kind}`;
        if (lastHandledLanguageResetRef.current === handleKey) return;
        lastHandledLanguageResetRef.current = handleKey;

        setResetLanguageModalOpen(false);

        if (data.error) {
            setAutoTranslateError(data.error);
            return;
        }

        if (data.formTranslations && data.languageReset) {
            const init: Record<string, Record<string, string>> = {};
            const langs = new Set(["en", ...Object.keys(data.formTranslations)]);
            langs.forEach((lang) => {
                init[lang] = getLangTranslations(
                    data.formTranslations!,
                    lang,
                    defaultTranslationsEn,
                    defaultTranslationsByLang,
                );
            });
            setTranslations(init);
            lastSyncedTranslationsRevisionRef.current = data.settingsUpdatedAt ?? "__none__";
            if (data.settingsUpdatedAt) setLastSavedAtDisplay(data.settingsUpdatedAt);
            const langLabel =
                [...allLanguages, ...customLanguages].find((l) => l.code === data.targetLang)?.name ||
                data.targetLang ||
                "language";
            setLanguageResetToastMessage(`${langLabel} reset to built-in defaults.`);
            setLanguageResetToast(true);
        }
    }, [
        resetLanguageFetcher.data,
        resetLanguageFetcher.state,
        defaultTranslationsEn,
        defaultTranslationsByLang,
        allLanguages,
        customLanguages,
    ]);

    const handleAddCustomLanguage = () => {
        if (planCustomLanguageLocked) return;
        const code = newLangCode.trim().toLowerCase();
        const name = newLangName.trim() || code;
        if (!code) return;
        if (customLanguages.some((l) => l.code === code) || allLanguages.some((l) => l.code === code)) return;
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
        setSelectedRejectionPresetId((approval.rejectionEmailPresetId ?? "").trim());
        setSelectedApprovalPresetId((approval.approvalEmailPresetId ?? "").trim());
        setRejectionTemplatePopoverActive(false);
        setApprovalTemplatePopoverActive(false);
    }, []);

    // Sync email/SMTP and approval settings from loader on first paint or when server revision changes — never while the user has unsaved edits.
    useEffect(() => {
        const justSaved = actionData && (actionData as { success?: boolean }).success;
        if (justSaved) {
            skipSyncAfterSaveRef.current = true;
            const at =
                (actionData as { settingsUpdatedAt?: string | null }).settingsUpdatedAt ??
                initialAppSettingsUpdatedAt ??
                null;
            syncedServerRevisionRef.current = at ?? "__none__";
            return;
        }
        if (skipSyncAfterSaveRef.current) {
            skipSyncAfterSaveRef.current = false;
        }

        const revision = initialAppSettingsUpdatedAt ?? "__none__";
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
        initialAppSettingsUpdatedAt,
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
        } | undefined;
        if (data?.success) {
            const at = data.settingsUpdatedAt ?? null;
            if (at) setLastSavedAtDisplay(at);

            let translationsForBaseline = translations;
            if (data.translationsSaved && data.formTranslations) {
                const init: Record<string, Record<string, string>> = {};
                const langs = new Set(["en", ...Object.keys(data.formTranslations)]);
                langs.forEach((lang) => {
                    init[lang] = getLangTranslations(
                        data.formTranslations!,
                        lang,
                        defaultTranslationsEn,
                        defaultTranslationsByLang,
                    );
                });
                translationsForBaseline = init;
            }

            lastSavedBaselineRef.current = {
                customerApprovalSettings: {
                    ...customerApprovalSettings,
                    rejectionEmailPresetId: (selectedRejectionPresetId ?? "").trim(),
                    approvalEmailPresetId: (selectedApprovalPresetId ?? "").trim(),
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
            syncedServerRevisionRef.current = at ?? "__none__";
            lastSyncedTranslationsRevisionRef.current = at ?? "__none__";
            skipSyncAfterSaveRef.current = true;
            // Password is only for “pending change”; after full settings save it is persisted and must be cleared
            // so hasUnsavedChanges does not stay true. (Skip when only translations were saved — user may still be editing SMTP.)
            if (!data.translationsSaved) {
                setSmtpPassword("");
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
            setSelectedRejectionPresetId((base.customerApprovalSettings.rejectionEmailPresetId ?? "").trim());
            setSelectedApprovalPresetId((base.customerApprovalSettings.approvalEmailPresetId ?? "").trim());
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
            setSelectedRejectionPresetId((initialApprovalForCompare.rejectionEmailPresetId ?? "").trim());
            setSelectedApprovalPresetId((initialApprovalForCompare.approvalEmailPresetId ?? "").trim());
            setLastSavedAtDisplay(initialAppSettingsUpdatedAt ?? null);
        }
        setBaselineVersion((v) => v + 1);
        // Align translation sync revision so discard is not immediately overwritten by loader.
        lastSyncedTranslationsRevisionRef.current = initialAppSettingsUpdatedAt ?? "__none__";
    }, [
        initialApprovalForCompare,
        defaultLanguage,
        languageOptions,
        buildTranslationsFromLoader,
        initialSmtpSettings,
        initialAppSettingsUpdatedAt,
    ]);

    const handleSave = useCallback(async () => {
        try {
            await fetch("/app/api/template-selection", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    rejectionEmailPresetId: (selectedRejectionPresetId ?? "").trim(),
                    approvalEmailPresetId: (selectedApprovalPresetId ?? "").trim(),
                }),
            });
        } catch (e) {
            console.warn("[Settings] Failed to persist template selection before save:", e);
        }
        const formData = new FormData();
        formData.set("intent", "save");
        formData.set("defaultLanguage", selectedDefault);
        formData.set(
            "customerApprovalSettings",
            JSON.stringify({
                ...customerApprovalSettings,
                rejectionEmailPresetId: selectedRejectionPresetId,
                approvalEmailPresetId: selectedApprovalPresetId,
            })
        );
        formData.set("smtpHost", smtpHost);
        formData.set("smtpPort", smtpPort);
        formData.set("smtpSecure", smtpSecure ? "true" : "false");
        formData.set("smtpUser", smtpUser);
        formData.set("smtpPassword", smtpPassword);
        formData.set("smtpFromEmail", smtpFromEmail);
        formData.set("smtpFromName", smtpFromName);
        enabledCodes.forEach((code) => formData.append("languageEnabled[]", code));
        customLanguages.filter((l) => enabledCodes.has(l.code)).forEach((l) => {
            formData.append("customLangCode[]", l.code);
            formData.append("customLangName[]", l.name);
        });
        if (enabledCodes.size === 0) {
            formData.append("languageEnabled[]", "en");
        }
        formData.set("formTranslations", JSON.stringify(translations));
        submit(formData, { method: "POST" });
    }, [
        selectedRejectionPresetId,
        selectedApprovalPresetId,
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
        submit,
        translations,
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

    const settingsSidebarNav = useMemo(
        () => [
            { id: "store-setting" as const, label: "Store", icon: StoreIcon },
            { id: "language" as const, label: "Language", icon: LanguageIcon },
            { id: "customer-approval" as const, label: "Approval", icon: CheckCircleIcon },
            { id: "email-setting" as const, label: "Email", icon: EmailIcon },
        ],
        [],
    );

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const section = (params.get("section") ?? "").toLowerCase();
        const sub = (params.get("sub") ?? "").toLowerCase();
        if (section !== "email") return;

        const emailIndex = settingsSidebarNav.findIndex((item) => item.id === "email-setting");
        if (emailIndex >= 0 && mainTabIndex !== emailIndex) {
            setMainTabIndex(emailIndex);
        }

        const targetSubIndex: 0 | 1 = sub === "template" ? 1 : 0; // default to SMTP
        if (emailSettingSubIndex !== targetSubIndex) {
            setEmailSettingSubIndex(targetSubIndex);
        }
    }, [location.search, settingsSidebarNav, mainTabIndex, emailSettingSubIndex]);

    const activeMainSectionId = settingsSidebarNav[mainTabIndex]?.id ?? "store-setting";

    const handleSaveTranslations = () => {
        const formData = new FormData();
        formData.set("intent", "saveTranslations");
        formData.set("formTranslations", JSON.stringify(translations));
        submit(formData, { method: "POST" });
    };

    const handleAutoTranslate = () => {
        if (planLanguageLocked || isAutoTranslating || isResettingLanguage) return;
        const targetLang = normalizeLangCode(selectedLangTab);
        if (!targetLang) return;
        const shopDefault = normalizeLangCode(selectedDefault) || "en";
        // English tab only when shop default is another language (translate default → EN).
        if (targetLang === "en" && shopDefault === "en") return;
        const langLabel =
            [...allLanguages, ...customLanguages].find((l) => l.code === targetLang)?.name ||
            targetLang;
        setAutoTranslateError(null);
        setAutoTranslateBgLangLabel(langLabel);
        setAutoTranslateBgNotice(true);
        const formData = new FormData();
        formData.set("intent", "autoTranslate");
        formData.set("targetLang", targetLang);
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
        resetLanguageFetcher.submit(formData, { method: "POST" });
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

    // Admin chrome is always English; storefront-facing strings live under Language / saved settings.
    const storeUi = useMemo(() => getSettingsStoreUiStrings("en"), []);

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
    }, [initialAppSettingsUpdatedAt]);

    const lastSavedSubtitle =
        lastSavedAtDisplay != null
            ? `Last saved: ${new Date(lastSavedAtDisplay).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
            : undefined;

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
            <div className="settings-page-wrapper">
            <Page
                title="Settings"
                subtitle={lastSavedSubtitle}
                backAction={{ content: "Back", onAction: handleBack }}
            >
                <form
                    id={SETTINGS_FORM_ID}
                    ref={settingsFormRef}
                    onSubmit={handleSaveBarSubmit}
                    onReset={handleSaveBarReset}
                >
                {planBasic && (
                    <Box paddingBlockEnd="400">
                        <PlanUpgradeBanner
                            requiredPlan="Standard"
                            message="Basic includes approval modes, approved customer tag, and multiple storefront languages. SMTP and editable email templates unlock on Standard. Custom manual languages unlock on Premium."
                        />
                    </Box>
                )}
                <div className="app-nav-tabs-mobile">
                <Box paddingBlockEnd="200">
                    <InlineStack gap="100" wrap>
                        <Button size="slim" onClick={() => navigate("/app")}>
                            Approvefy
                        </Button>
                        <Button size="slim" onClick={() => navigate("/app/customers")}>
                            Customers
                        </Button>
                        <Button size="slim" onClick={() => navigate("/app/form-config")}>
                            Form Builder
                        </Button>
                        <Button size="slim" variant="primary">
                            Settings
                        </Button>
                    </InlineStack>
                </Box>
                </div>
                {showToast && (
                    <Toast
                        content="Settings saved successfully!"
                        onDismiss={() => setShowToast(false)}
                    />
                )}
                <div className="settings-layout-main">
                {translationsSavedToast && (
                    <Toast
                        content="Translations saved successfully! Form labels will update on the storefront."
                        onDismiss={() => setTranslationsSavedToast(false)}
                    />
                )}
                {autoTranslatedToast && (
                    <Toast
                        content={autoTranslateToastMessage}
                        onDismiss={() => setAutoTranslatedToast(false)}
                    />
                )}
                {alreadyTranslatedToast && (
                    <Toast
                        content="Already translated. All fields for this language are up to date."
                        onDismiss={() => setAlreadyTranslatedToast(false)}
                    />
                )}
                {languageResetToast && (
                    <Toast
                        content={languageResetToastMessage}
                        onDismiss={() => setLanguageResetToast(false)}
                    />
                )}
                {autoTranslateBgNotice && (
                    <Box paddingBlockEnd="300">
                        <Banner
                            tone="info"
                            onDismiss={() => setAutoTranslateBgNotice(false)}
                        >
                            Auto-translation is running in the background
                            {autoTranslateBgLangLabel ? ` for ${autoTranslateBgLangLabel}` : ""}.
                            You can keep working — fields will update when it finishes.
                        </Banner>
                    </Box>
                )}
                {autoTranslateError && (
                    <Box paddingBlockEnd="300">
                        <Banner tone="critical" onDismiss={() => setAutoTranslateError(null)}>
                            {autoTranslateError}
                        </Banner>
                    </Box>
                )}
                {(actionData as { error?: string })?.error &&
                    !(actionData as { autoTranslated?: boolean; alreadyTranslated?: boolean })
                        ?.autoTranslated &&
                    !(actionData as { alreadyTranslated?: boolean })?.alreadyTranslated && (
                    <Banner tone="critical" onDismiss={() => {}}>
                        {(actionData as { error?: string }).error}
                    </Banner>
                )}

                    <div className="settings-layout-row">
                        <aside className="settings-sidebar-nav" aria-label="Settings sections">
                            <BlockStack gap="100">
                                {settingsSidebarNav.map((item, index) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        className={
                                            item.id === "email-setting"
                                                ? mainTabIndex === index
                                                    ? "settings-sidebar-nav__item settings-sidebar-nav__item--parent-active"
                                                    : "settings-sidebar-nav__item"
                                                : mainTabIndex === index
                                                  ? "settings-sidebar-nav__item settings-sidebar-nav__item--selected"
                                                  : "settings-sidebar-nav__item"
                                        }
                                        onClick={() => {
                                            setMainTabIndex(index);
                                            if (item.id === "email-setting") setEmailSettingSubIndex(0);
                                        }}
                                    >
                                        <InlineStack gap="200" blockAlign="center" wrap={false}>
                                            <Icon
                                                source={item.icon}
                                                tone={mainTabIndex === index ? "base" : "subdued"}
                                            />
                                            <span className="settings-sidebar-nav__label">{item.label}</span>
                                        </InlineStack>
                                    </button>
                                ))}
                                {activeMainSectionId === "email-setting" && (
                                    <div className="settings-sidebar-sub">
                                        <button
                                            type="button"
                                            className={
                                                emailSettingSubIndex === 0
                                                    ? "settings-sidebar-nav__item settings-sidebar-nav__item--selected settings-sidebar-nav__item--sub"
                                                    : "settings-sidebar-nav__item settings-sidebar-nav__item--sub"
                                            }
                                            onClick={() => setEmailSettingSubIndex(0)}
                                        >
                                            <InlineStack gap="200" blockAlign="center" wrap={false}>
                                                <Icon
                                                    source={SendIcon}
                                                    tone={emailSettingSubIndex === 0 ? "base" : "subdued"}
                                                />
                                                <span className="settings-sidebar-nav__label">SMTP</span>
                                            </InlineStack>
                                        </button>
                                        <button
                                            type="button"
                                            className={
                                                emailSettingSubIndex === 1
                                                    ? "settings-sidebar-nav__item settings-sidebar-nav__item--selected settings-sidebar-nav__item--sub"
                                                    : "settings-sidebar-nav__item settings-sidebar-nav__item--sub"
                                            }
                                            onClick={() => setEmailSettingSubIndex(1)}
                                        >
                                            <InlineStack gap="200" blockAlign="center" wrap={false}>
                                                <Icon
                                                    source={ThemeTemplateIcon}
                                                    tone={emailSettingSubIndex === 1 ? "base" : "subdued"}
                                                />
                                                <span className="settings-sidebar-nav__label">Template</span>
                                            </InlineStack>
                                        </button>
                                    </div>
                                )}
                            </BlockStack>
                        </aside>
                    <div className="settings-content-container">
                        {activeMainSectionId === "language" && (
                            <>
                                {planLanguageLocked && (
                                    <Box paddingBlockEnd="400">
                                        <PlanUpgradeBanner
                                            requiredPlan="Standard"
                                            message="Multiple storefront languages and per-language form translations are included on Standard. Basic uses English only."
                                        />
                                    </Box>
                                )}
                                <SectionCard title="Languages">
                                    <BlockStack gap="400">
                                        <Text as="p" tone="subdued" variant="bodySm">
                                            Choose storefront languages and the default for the registration form.
                                        </Text>

                                        <FormLayout>
                                            <Select
                                                label="Default language"
                                                options={
                                                    enabledDefaultOptions.length > 0
                                                        ? enabledDefaultOptions
                                                        : [{ label: "English", value: "en" }]
                                                }
                                                value={effectiveDefault}
                                                onChange={setSelectedDefault}
                                                disabled={planLanguageLocked}
                                            />
                                        </FormLayout>

                                        <BlockStack gap="200">
                                            <InlineStack align="space-between" blockAlign="center" wrap gap="200">
                                                <Text as="h3" variant="headingSm">
                                                    Active languages
                                                </Text>
                                                <InlineStack gap="200" blockAlign="center" wrap={false}>
                                                    <Text as="span" tone="subdued" variant="bodySm">
                                                        {Array.from(enabledCodes).length} selected
                                                    </Text>
                                                    <Popover
                                                        active={langDropdownActive}
                                                        activator={
                                                            <Button
                                                                size="slim"
                                                                onClick={() =>
                                                                    setLangDropdownActive(!langDropdownActive)
                                                                }
                                                                disclosure={langDropdownActive ? "up" : "down"}
                                                                disabled={planLanguageLocked}
                                                            >
                                                                Manage
                                                            </Button>
                                                        }
                                                        autofocusTarget="first-node"
                                                        onClose={() => {
                                                            setLangDropdownActive(false);
                                                            setLangSearchQuery("");
                                                        }}
                                                    >
                                                        <div style={{ width: 320 }}>
                                                            <Box padding="300" paddingBlockEnd="0">
                                                                <TextField
                                                                    label="Search languages"
                                                                    labelHidden
                                                                    value={langSearchQuery}
                                                                    onChange={setLangSearchQuery}
                                                                    placeholder="Search by name or code"
                                                                    autoComplete="off"
                                                                    clearButton
                                                                    onClearButtonClick={() => setLangSearchQuery("")}
                                                                    prefix={<Icon source={SearchIcon} tone="base" />}
                                                                />
                                                            </Box>
                                                            <div style={{ maxHeight: 280, overflowY: "auto" }}>
                                                                {filteredLangs.length > 0 ? (
                                                                    <OptionList
                                                                        options={filteredLangs.map((l) => ({
                                                                            value: l.code,
                                                                            label: `${l.name} (${l.code})`,
                                                                            disabled: false,
                                                                        }))}
                                                                        selected={Array.from(enabledCodes)}
                                                                        allowMultiple
                                                                        onChange={(selected) => {
                                                                            const codes = selected
                                                                                .map((c) => normalizeLangCode(c))
                                                                                .filter(Boolean);
                                                                            const next =
                                                                                codes.length > 0
                                                                                    ? new Set(codes)
                                                                                    : new Set(["en"]);
                                                                            setEnabledCodes(next);
                                                                        }}
                                                                    />
                                                                ) : (
                                                                    <EmptySearchResult
                                                                        title="No languages found"
                                                                        description="Try another search, or add a custom language below."
                                                                    />
                                                                )}
                                                            </div>
                                                        </div>
                                                    </Popover>
                                                </InlineStack>
                                            </InlineStack>
                                            <InlineStack gap="100" wrap>
                                                {Array.from(enabledCodes).map((c) => {
                                                    const label =
                                                        allLangsWithCustom.find((l) => l.code === c)?.name ?? c;
                                                    return (
                                                        <Badge key={c} tone="info">
                                                            {label}
                                                        </Badge>
                                                    );
                                                })}
                                            </InlineStack>
                                        </BlockStack>

                                        <Divider />

                                        <BlockStack gap="200">
                                            <Text as="h3" variant="headingSm">
                                                Custom language
                                            </Text>
                                            {planCustomLanguageLocked && !planLanguageLocked && (
                                                <PlanUpgradeBanner
                                                    requiredPlan="Premium"
                                                    message="Add manual language codes on Premium."
                                                />
                                            )}
                                            <InlineGrid columns={{ xs: 1, sm: "1fr 1fr auto" }} gap="200">
                                                <TextField
                                                    label="Code"
                                                    value={newLangCode}
                                                    onChange={setNewLangCode}
                                                    placeholder="e.g. fr"
                                                    autoComplete="off"
                                                    disabled={planCustomLanguageLocked}
                                                    maxLength={12}
                                                />
                                                <TextField
                                                    label="Name"
                                                    value={newLangName}
                                                    onChange={setNewLangName}
                                                    placeholder="e.g. French"
                                                    autoComplete="off"
                                                    disabled={planCustomLanguageLocked}
                                                />
                                                <Box paddingBlockStart="600">
                                                    <Button
                                                        variant="primary"
                                                        onClick={handleAddCustomLanguage}
                                                        disabled={planCustomLanguageLocked}
                                                    >
                                                        Add
                                                    </Button>
                                                </Box>
                                            </InlineGrid>
                                            {customLanguages.length > 0 && (
                                                <BlockStack gap="100">
                                                    {customLanguages.map((l) => (
                                                        <InlineStack
                                                            key={l.code}
                                                            align="space-between"
                                                            blockAlign="center"
                                                            wrap={false}
                                                        >
                                                            <Text as="span" variant="bodySm">
                                                                {l.name}{" "}
                                                                <Text as="span" tone="subdued" variant="bodySm">
                                                                    ({l.code})
                                                                </Text>
                                                            </Text>
                                                            <Button
                                                                type="button"
                                                                variant="plain"
                                                                tone="critical"
                                                                size="slim"
                                                                onClick={() => handleRemoveCustomLanguage(l.code)}
                                                                disabled={planCustomLanguageLocked}
                                                            >
                                                                Remove
                                                            </Button>
                                                        </InlineStack>
                                                    ))}
                                                </BlockStack>
                                            )}
                                        </BlockStack>
                                    </BlockStack>
                                    {enabledCodes.size === 0 && (
                                        <Box paddingBlockStart="300">
                                            <Banner tone="warning" onDismiss={() => {}}>
                                                At least one language must be enabled. English will be used if none
                                                selected.
                                            </Banner>
                                        </Box>
                                    )}
                                </SectionCard>
                                <SectionCard title="Form Translations">
                                    <p style={{ marginBottom: 16, color: "#6d7175" }}>
                                        Translate registration form labels and messages. Custom fields you add in the
                                        form builder appear here automatically.{" "}
                                        <strong>Auto-translate</strong> runs in the background and only fills new /
                                        missing fields. On English, it translates from your store default language when
                                        that is not English.
                                    </p>
                                    <InlineStack align="space-between" blockAlign="center" wrap gap="300">
                                        <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                                            <Tabs
                                                tabs={enabledCodesList.map((code) => {
                                                    const langName =
                                                        allLangsWithCustom.find((l) => l.code === code)?.name || code;
                                                    return { id: code, content: langName };
                                                })}
                                                selected={Math.max(0, enabledCodesList.indexOf(selectedLangTab))}
                                                onSelect={(index) =>
                                                    setSelectedLangTab(enabledCodesList[index] ?? "en")
                                                }
                                            />
                                        </div>
                                        <InlineStack gap="200" wrap={false} blockAlign="center">
                                            <Button
                                                onClick={() => setResetLanguageModalOpen(true)}
                                                loading={isResettingLanguage}
                                                disabled={
                                                    isResettingLanguage ||
                                                    isAutoTranslating ||
                                                    planLanguageLocked
                                                }
                                            >
                                                Reset language
                                            </Button>
                                            {selectedLangTab !== "en" ||
                                            (normalizeLangCode(selectedDefault) || "en") !== "en" ? (
                                                <Button
                                                    variant="primary"
                                                    onClick={handleAutoTranslate}
                                                    loading={isAutoTranslating}
                                                    disabled={
                                                        isAutoTranslating ||
                                                        isResettingLanguage ||
                                                        planLanguageLocked
                                                    }
                                                >
                                                    {isAutoTranslating ? "Translating…" : "Auto-translate"}
                                                </Button>
                                            ) : null}
                                        </InlineStack>
                                    </InlineStack>
                                    <Modal
                                        open={resetLanguageModalOpen}
                                        onClose={() => {
                                            if (!isResettingLanguage) setResetLanguageModalOpen(false);
                                        }}
                                        title="Reset language translations?"
                                        primaryAction={{
                                            content: isResettingLanguage ? "Resetting…" : "Reset language",
                                            onAction: handleConfirmResetLanguage,
                                            destructive: true,
                                            loading: isResettingLanguage,
                                            disabled: isResettingLanguage || planLanguageLocked,
                                        }}
                                        secondaryActions={[
                                            {
                                                content: "Cancel",
                                                onAction: () => setResetLanguageModalOpen(false),
                                                disabled: isResettingLanguage,
                                            },
                                        ]}
                                    >
                                        <Modal.Section>
                                            <Text as="p">
                                                This replaces all{" "}
                                                <Text as="span" fontWeight="semibold">
                                                    {[...allLanguages, ...customLanguages].find(
                                                        (l) => l.code === selectedLangTab,
                                                    )?.name || selectedLangTab}
                                                </Text>{" "}
                                                form translations with the built-in defaults for that language
                                                (for example French → Prénom, Mot de passe). Custom edits on this
                                                tab will be lost. Continue?
                                            </Text>
                                        </Modal.Section>
                                    </Modal>
                                    {enabledCodes.size === 0 && (
                                        <Banner tone="warning" onDismiss={() => {}}>
                                            At least one language must be enabled. English will be used if none selected.
                                        </Banner>
                                    )}
                                    <div style={{ marginTop: 16, marginBottom: 12 }}>
                                        <TextField
                                            label="Search fields"
                                            labelHidden
                                            value={translationSearch}
                                            onChange={setTranslationSearch}
                                            placeholder="Search by label or key..."
                                            autoComplete="off"
                                            prefix={<Icon source={SearchIcon} tone="base" />}
                                            clearButton
                                            onClearButtonClick={() => setTranslationSearch("")}
                                        />
                                    </div>
                                    <div style={{ marginTop: 16 }}>
                                        {enabledCodesList.map((code) => (
                                            <div key={code} style={{ display: code === selectedLangTab ? "block" : "none" }}>
                                                <BlockStack gap="400">
                                                    {filteredTranslationKeys.map((key) => {
                                                        const englishText = defaultTranslationsEn[key] ?? key.replace(/_/g, " ");
                                                        const isCustomField = key.startsWith("custom_field_");
                                                        const isHelp = key.endsWith("_help");
                                                        const isPlaceholder = key.endsWith("_placeholder");
                                                        const baseKey = isHelp
                                                            ? key.slice(0, -5)
                                                            : isPlaceholder
                                                              ? key.slice(0, -12)
                                                              : null;
                                                        const baseLabel = baseKey
                                                            ? (defaultTranslationsEn[baseKey] ?? baseKey.replace(/_/g, " "))
                                                            : null;
                                                        const fieldLabel = baseLabel
                                                            ? `${baseLabel} · ${isHelp ? "Help text" : "Placeholder"}`
                                                            : englishText;
                                                        return (
                                                            <TextField
                                                                key={key}
                                                                label={fieldLabel}
                                                                helpText={
                                                                    code !== "en"
                                                                        ? isCustomField
                                                                            ? `Custom field · Key: ${key}`
                                                                            : `Key: ${key}`
                                                                        : isCustomField
                                                                          ? "Custom field from form builder"
                                                                          : isHelp || isPlaceholder
                                                                            ? "Synced from Form Builder"
                                                                            : undefined
                                                                }
                                                                value={(translations[code] || {})[key] ?? (defaultTranslationsByLang[code]?.[key] ?? defaultTranslationsEn[key]) ?? ""}
                                                                onChange={(v) => updateTranslation(code, key, v)}
                                                                autoComplete="off"
                                                                placeholder={code !== "en" ? englishText : undefined}
                                                            />
                                                        );
                                                    })}
                                                </BlockStack>
                                            </div>
                                        ))}
                                    </div>
                                    <div style={{ marginTop: 20 }}>
                                        <button
                                            type="button"
                                            onClick={handleSaveTranslations}
                                            disabled={isSaving || planLanguageLocked}
                                            style={{
                                                padding: "10px 20px",
                                                background: "#008060",
                                                color: "white",
                                                border: "none",
                                                borderRadius: 6,
                                                cursor: isSaving ? "not-allowed" : "pointer",
                                                fontWeight: 600,
                                            }}
                                        >
                                            Save translations
                                        </button>
                                    </div>
                                </SectionCard>
                            </>
                        )}

                        {activeMainSectionId === "customer-approval" && (
                            <BlockStack gap="400">
                                <SectionCard title="Approval mode">
                                    <BlockStack gap="400">
                                        <Text as="p" tone="subdued">
                                            Choose how new registrations are approved and which Shopify customer tag
                                            marks approved customers.
                                        </Text>
                                        {planManualApprovalLocked ? (
                                            <Box>
                                                <Text as="p" variant="bodySm" tone="subdued">
                                                    <Text as="span" fontWeight="semibold">
                                                        Standard or Premium:
                                                    </Text>{" "}
                                                    Manual approval and the approved-customer tag below are editable on
                                                    Standard or Premium. Basic keeps automatic approval only—upgrade from
                                                    the banner at the top of Settings or open{" "}
                                                    <Text as="span" fontWeight="semibold">
                                                        Pricing
                                                    </Text>
                                                    .
                                                </Text>
                                            </Box>
                                        ) : null}
                                        <Card>
                                            <BlockStack gap="300">
                                                <Text as="h3" variant="headingSm">
                                                    Approval mode
                                                </Text>
                                                <ChoiceList
                                                    title="Approval mode"
                                                    titleHidden
                                                    choices={[
                                                        { label: "Manual approval", value: "manual" },
                                                        { label: "Auto approval", value: "auto" },
                                                    ]}
                                                    selected={[customerApprovalSettings.approvalMode]}
                                                    disabled={planManualApprovalLocked}
                                                    onChange={(selected) =>
                                                        setCustomerApprovalSettings((prev) => ({
                                                            ...prev,
                                                            approvalMode: (selected[0] as "manual" | "auto") || "manual",
                                                        }))
                                                    }
                                                />
                                            </BlockStack>
                                        </Card>
                                        <Card>
                                            <BlockStack gap="300">
                                                <Text as="h3" variant="headingSm">
                                                    Approved customer tag
                                                </Text>
                                                <TextField
                                                    label="Approved customer tag"
                                                    labelHidden
                                                    value={customerApprovalSettings.approvedTag}
                                                    disabled={planManualApprovalLocked}
                                                    onChange={(val) =>
                                                        setCustomerApprovalSettings((prev) => ({
                                                            ...prev,
                                                            approvedTag: val,
                                                        }))
                                                    }
                                                    placeholder="status:approved"
                                                    autoComplete="off"
                                                    helpText={
                                                        planManualApprovalLocked
                                                            ? "Standard or Premium: set the Shopify tag used to treat customers as approved. Upgrade to edit this value."
                                                            : "Customers with this Shopify customer tag are treated as approved. The storefront uses this to hide the registration form and allow approved-customer flows."
                                                    }
                                                />
                                            </BlockStack>
                                        </Card>
                                    </BlockStack>
                                </SectionCard>

                                <SectionCard title="After submit">
                                    <BlockStack gap="400">
                                        <Text as="p" tone="subdued">
                                            Choose what happens on the storefront after a customer submits the
                                            registration form.
                                        </Text>
                                        <Card>
                                            <BlockStack gap="300">
                                                <Text as="h3" variant="headingSm">
                                                    Behavior
                                                </Text>
                                                <ChoiceList
                                                    title="After submit"
                                                    titleHidden
                                                    choices={[
                                                        { label: "Redirect to URL", value: "redirect" },
                                                        { label: "Clear form, and show messages", value: "message" },
                                                    ]}
                                                    selected={[customerApprovalSettings.afterSubmit]}
                                                    onChange={(selected) =>
                                                        setCustomerApprovalSettings((prev) => ({
                                                            ...prev,
                                                            afterSubmit:
                                                                (selected[0] as "redirect" | "message") || "message",
                                                        }))
                                                    }
                                                />
                                            </BlockStack>
                                        </Card>
                                        {customerApprovalSettings.afterSubmit === "redirect" && (
                                            <Card>
                                                <BlockStack gap="300">
                                                    <Text as="h3" variant="headingSm">
                                                        Redirect URL
                                                    </Text>
                                                    <TextField
                                                        label="Redirect URL"
                                                        labelHidden
                                                        value={customerApprovalSettings.redirectUrl}
                                                        onChange={(val) =>
                                                            setCustomerApprovalSettings((prev) => ({
                                                                ...prev,
                                                                redirectUrl: val,
                                                            }))
                                                        }
                                                        placeholder="https://your-store.com/thank-you"
                                                        autoComplete="off"
                                                        type="url"
                                                        helpText="Prefer a page like /pages/thank-you. /account/login and /account/register on your storefront are allowed. Other /account paths (account home, orders, checkout callbacks) are ignored so customers are not sent into a broken sign-in flow."
                                                    />
                                                </BlockStack>
                                            </Card>
                                        )}
                                        {customerApprovalSettings.afterSubmit === "message" && (
                                            <>
                                                <Card>
                                                    <BlockStack gap="300">
                                                        <Text as="h3" variant="headingSm">
                                                            Thank you message
                                                        </Text>
                                                        <TextField
                                                            label="Thank you message"
                                                            labelHidden
                                                            value={customerApprovalSettings.successMessage}
                                                            onChange={(val) =>
                                                                setCustomerApprovalSettings((prev) => ({
                                                                    ...prev,
                                                                    successMessage: val,
                                                                }))
                                                            }
                                                            multiline={4}
                                                            placeholder="Registration successful! Your account is pending approval. You will receive an email once approved."
                                                            autoComplete="off"
                                                            helpText="Shown after successful registration when form is cleared. You can use simple HTML (e.g. <strong>bold</strong>)."
                                                        />
                                                    </BlockStack>
                                                </Card>
                                                <Card>
                                                    <BlockStack gap="300">
                                                        <Text as="h3" variant="headingSm">
                                                            Pending approval screen
                                                        </Text>
                                                        <Text as="p" tone="subdued" variant="bodySm">
                                                            Shown on a centered card when a registration is waiting for
                                                            approval (for example a logged-in customer on
                                                            /account/register).
                                                        </Text>
                                                        <TextField
                                                            label="Pending approval screen title"
                                                            value={
                                                                customerApprovalSettings.pendingRegistrationScreenTitle
                                                            }
                                                            onChange={(val) =>
                                                                setCustomerApprovalSettings((prev) => ({
                                                                    ...prev,
                                                                    pendingRegistrationScreenTitle: val,
                                                                }))
                                                            }
                                                            multiline={2}
                                                            autoComplete="off"
                                                            helpText="Plain text only. Clear both fields and save to use form translations for this card."
                                                        />
                                                        <TextField
                                                            label="Pending approval screen message"
                                                            value={
                                                                customerApprovalSettings.pendingRegistrationScreenMessage
                                                            }
                                                            onChange={(val) =>
                                                                setCustomerApprovalSettings((prev) => ({
                                                                    ...prev,
                                                                    pendingRegistrationScreenMessage: val,
                                                                }))
                                                            }
                                                            multiline={4}
                                                            autoComplete="off"
                                                            helpText="Clear both fields and save to use storefront language strings (Settings → Form translations) instead."
                                                        />
                                                    </BlockStack>
                                                </Card>
                                            </>
                                        )}
                                    </BlockStack>
                                </SectionCard>
                            </BlockStack>
                        )}
                        {activeMainSectionId === "email-setting" && (
                            <div className="settings-email-subcard">
                            <SectionCard title={emailSettingSubIndex === 0 ? "SMTP" : "Email templates"}>
                                        {emailSettingSubIndex === 0 ? (
                                <fieldset disabled={planSmtpLocked} style={{ border: "none", margin: 0, padding: 0, minWidth: 0 }}>
                                <BlockStack gap="400">
                                    <Text as="p" variant="bodyMd" tone="subdued">
                                        Connect your email server to send approval and rejection emails.
                                    </Text>
                                    <SmtpSetupNotice />
                                    <InlineStack gap="300" blockAlign="center" wrap>
                                        <Button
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
                                        </Button>
                                        <Text as="span" variant="bodySm" tone="subdued">
                                            Gmail needs an{" "}
                                            <Link url="https://support.google.com/accounts/answer/185833" target="_blank">
                                                App Password
                                            </Link>
                                            , not your regular password.
                                        </Text>
                                    </InlineStack>
                                    <FormLayout>
                                        <TextField
                                            label="SMTP host"
                                            value={smtpHost}
                                            onChange={setSmtpHost}
                                            placeholder="smtp.gmail.com"
                                            autoComplete="off"
                                        />
                                        <InlineGrid columns={{ xs: 1, sm: 2 }} gap="300">
                                            <TextField
                                                label="Port"
                                                type="number"
                                                value={smtpPort}
                                                onChange={setSmtpPort}
                                                autoComplete="off"
                                            />
                                            <Box paddingBlockStart="600">
                                                <Checkbox
                                                    label="Use TLS"
                                                    checked={smtpSecure}
                                                    onChange={setSmtpSecure}
                                                />
                                            </Box>
                                        </InlineGrid>
                                        <FormLayout.Group>
                                            <TextField
                                                label="From email"
                                                type="email"
                                                value={smtpFromEmail}
                                                onChange={(val) => {
                                                    setSmtpFromEmail(val);
                                                    if (val && /@gmail\.com$/i.test(val.trim()) && !smtpHost) {
                                                        setSmtpHost("smtp.gmail.com");
                                                        setSmtpPort("587");
                                                        setSmtpSecure(true);
                                                        setSmtpUser(val.trim());
                                                    }
                                                }}
                                                placeholder="you@gmail.com"
                                                autoComplete="off"
                                            />
                                            <TextField
                                                label="From name"
                                                value={smtpFromName}
                                                onChange={setSmtpFromName}
                                                placeholder="Your Store"
                                                autoComplete="off"
                                            />
                                        </FormLayout.Group>
                                        <FormLayout.Group>
                                            <TextField
                                                label="Username"
                                                value={smtpUser}
                                                onChange={setSmtpUser}
                                                placeholder="Same as from email"
                                                autoComplete="off"
                                            />
                                            <TextField
                                                label="Password"
                                                type="password"
                                                value={smtpPassword}
                                                onChange={setSmtpPassword}
                                                placeholder={
                                                    /@gmail\.com$/i.test(smtpFromEmail.trim())
                                                        ? "App Password"
                                                        : "Leave blank to keep existing"
                                                }
                                                autoComplete="new-password"
                                            />
                                        </FormLayout.Group>
                                    </FormLayout>
                                </BlockStack>
                                </fieldset>
                                        ) : (
                                <EmailTemplatesPanel
                                    disabled={planSmtpLocked}
                                    settings={customerApprovalSettings}
                                    setSettings={setCustomerApprovalSettings}
                                    selectedApprovalPresetId={selectedApprovalPresetId}
                                    setSelectedApprovalPresetId={setSelectedApprovalPresetId}
                                    selectedRejectionPresetId={selectedRejectionPresetId}
                                    setSelectedRejectionPresetId={setSelectedRejectionPresetId}
                                    approvedSectionOpen={approvedSectionOpen}
                                    setApprovedSectionOpen={setApprovedSectionOpen}
                                    rejectedSectionOpen={rejectedSectionOpen}
                                    setRejectedSectionOpen={setRejectedSectionOpen}
                                    approvalTemplateModalOpen={approvalTemplatePopoverActive}
                                    setApprovalTemplateModalOpen={setApprovalTemplatePopoverActive}
                                    rejectionTemplateModalOpen={rejectionTemplatePopoverActive}
                                    setRejectionTemplateModalOpen={setRejectionTemplatePopoverActive}
                                    shop={{
                                        storeName: initialStoreName ?? "Store",
                                        storeEmail: initialStoreEmail ?? "",
                                        storeDomain: initialStoreDomain ?? "",
                                        storeLogoUrl: initialStoreLogoUrl,
                                    }}
                                    richTextEditor={(props) => <DeferredRichTextEditor {...props} />}
                                />
                                        )}
                            </SectionCard>
                            </div>
                        )}
                        {activeMainSectionId === "store-setting" && (
                            <SectionCard title={storeUi.storeSettingCardTitle}>
                                <BlockStack gap="400">
                                    <Card>
                                        <BlockStack gap="300">
                                            <Text as="h3" variant="headingSm">
                                                {storeUi.guestCheckoutHeading}
                                            </Text>
                                            <Checkbox
                                                label={storeUi.redirectGuestsLabel}
                                                checked={customerApprovalSettings.redirectGuestsFromCheckout}
                                                onChange={(checked) =>
                                                    setCustomerApprovalSettings((prev) => ({
                                                        ...prev,
                                                        redirectGuestsFromCheckout: checked,
                                                        ...(checked
                                                            ? { blockLoggedInWithoutApprovedTag: true }
                                                            : { blockLoggedInWithoutApprovedTag: false }),
                                                    }))
                                                }
                                                helpText={storeUi.redirectGuestsHelp}
                                            />
                                            {customerApprovalSettings.redirectGuestsFromCheckout && (
                                                <>
                                                    <Checkbox
                                                        label={storeUi.blockLoggedInLabel}
                                                        checked={customerApprovalSettings.blockLoggedInWithoutApprovedTag}
                                                        onChange={(checked) =>
                                                            setCustomerApprovalSettings((prev) => ({
                                                                ...prev,
                                                                blockLoggedInWithoutApprovedTag: checked,
                                                            }))
                                                        }
                                                    />
                                                    {customerApprovalSettings.blockLoggedInWithoutApprovedTag && (
                                                        <TextField
                                                            label={storeUi.popupMessageLabel}
                                                            value={customerApprovalSettings.loggedInCheckoutBlockedMessage}
                                                            onChange={(val) =>
                                                                setCustomerApprovalSettings((prev) => ({
                                                                    ...prev,
                                                                    loggedInCheckoutBlockedMessage: val,
                                                                }))
                                                            }
                                                            placeholder={storeUi.defaultLoggedInBlockedMessage}
                                                            multiline={4}
                                                            autoComplete="off"
                                                            helpText={storeUi.popupMessageHelp}
                                                        />
                                                    )}
                                                </>
                                            )}
                                        </BlockStack>
                                    </Card>

                                    <Card>
                                        <BlockStack gap="300">
                                            <Text as="h3" variant="headingSm">
                                                {storeUi.customerAccountHeading}
                                            </Text>
                                            <Checkbox
                                                label={storeUi.redirectSignInLinksLabel}
                                                checked={customerApprovalSettings.redirectSignInLinksToFormPage}
                                                onChange={(checked) =>
                                                    setCustomerApprovalSettings((prev) => ({
                                                        ...prev,
                                                        redirectSignInLinksToFormPage: checked,
                                                    }))
                                                }
                                                helpText={storeUi.redirectSignInLinksHelp}
                                            />
                                            <Checkbox
                                                label={storeUi.showAuthTabsLabel}
                                                checked={customerApprovalSettings.showAuthTabsOnRegistration}
                                                onChange={(checked) =>
                                                    setCustomerApprovalSettings((prev) => ({
                                                        ...prev,
                                                        showAuthTabsOnRegistration: checked,
                                                    }))
                                                }
                                                helpText={storeUi.showAuthTabsHelp}
                                            />
                                            <TextField
                                                label={storeUi.redirectUrlLabel}
                                                value={customerApprovalSettings.guestCheckoutRedirectUrl}
                                                onChange={(val) =>
                                                    setCustomerApprovalSettings((prev) => ({
                                                        ...prev,
                                                        guestCheckoutRedirectUrl: val,
                                                    }))
                                                }
                                                placeholder={storeUi.redirectUrlPlaceholder}
                                                autoComplete="off"
                                                helpText={storeUi.redirectUrlHelp}
                                            />
                                        </BlockStack>
                                    </Card>
                                </BlockStack>
                            </SectionCard>
                        )}
                    </div>
                    </div>
                </div>
                </form>
            </Page>
            </div>
        </>
    );
}
