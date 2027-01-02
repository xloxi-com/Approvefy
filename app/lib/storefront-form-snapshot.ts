/**
 * Public storefront form snapshot (Liquid-first rendering).
 * Explicit allowlist only — never serialize full AppSettings / secrets.
 */

import { sanitizeCompanyTaxInformationConfig } from "./company-tax-information";
import { sanitizeConditionalLogic, type ConditionalLogic } from "./conditional-logic";
import { publicValidationForSnapshot, type FieldValidationConfig } from "./field-validation";
import { isPasswordFieldVisible } from "./legacy-password-workflow";
import { resolveLanguagePack } from "./translation-resolver";
import {
  applyFormChromePresentationToPack,
  applyFormFieldPresentationToPack,
} from "./field-presentation";
import {
  applyTranslationKeyAliases,
  formScopedCatalogIdentity,
  formScopedTranslationKey,
  STOREFRONT_UI_KEY_ALIASES,
} from "./translation-keys";
import { readPersistedFormOptions } from "./translation-option-identity";
import {
  DEFAULT_STATUS_COPY_EN,
  isObsoleteStatusStockEn,
  OBSOLETE_STATUS_STOCK_EN,
} from "./customer-status-presentation";

export const STOREFRONT_FORM_SNAPSHOT_SCHEMA_VERSION = 1 as const;
/**
 * Shopify json metafields are limited to 128KB from API 2026-04.
 * The previous 60,000-character app cap dropped merchant CSS once all locale packs were included.
 */
export const STOREFRONT_FORM_SNAPSHOT_SHOPIFY_JSON_BYTES = 128 * 1024;
export const STOREFRONT_FORM_SNAPSHOT_MAX_CHARS = STOREFRONT_FORM_SNAPSHOT_SHOPIFY_JSON_BYTES;

/** UI / validation strings safe to expose on the public storefront. */
/** Builtin field-type translation keys used as Liquid pack lookups. */
export const PUBLIC_STOREFRONT_FIELD_TYPE_KEYS = [
  "first_name",
  "last_name",
  "email",
  "phone",
  "password",
  "company",
  "company_id",
  "tax_id",
  "address",
  "address2",
  "address_line_2",
  "city",
  "state",
  "country",
  "zip_code",
  "textarea",
  "text",
  "number",
  "url",
  "dropdown",
  "radio",
  "checkbox",
  "newsletter",
  "date",
  "file",
  "file_upload",
  "company_tax_information",
] as const;

export const PUBLIC_STOREFRONT_UI_KEYS = [
  "submit",
  "processing",
  "selectPlaceholder",
  "phonePlaceholder",
  "phone_placeholder",
  "enter_phone",
  "addressPlaceholder",
  "address_placeholder",
  "state_placeholder",
  "zip_placeholder",
  "select_placeholder",
  "selectCountry",
  "searchCountry",
  "noCountryFound",
  "no_country_found",
  "uploadClickOrDrag",
  "uploadHintMax",
  "openCalendar",
  "chooseDate",
  "logInTab",
  "registerTab",
  "log_in_tab",
  "sign_up_tab",
  "log_in_heading",
  "login_otp_description",
  "login_classic_description",
  "continue_to_sign_in",
  "email_address",
  "login_secure_note",
  "email",
  "create_your_account",
  "form_description",
  "b2b_company_heading",
  "b2b_company_description",
  "registration_pending_heading",
  "registration_pending_message",
  "continue_shopping",
  "check_application_status",
  "application_processing_heading",
  "application_processing_message",
  "application_rejected_heading",
  "email_registration_rejected",
  "status_refresh_checking",
  "status_refresh_error",
  "status_refresh_unchanged",
  "status_badge_pending",
  "status_badge_processing",
  "status_badge_approved",
  "status_badge_rejected",
  "status_badge_revoked",
  "status_badge_verifying",
  "status_step_signed_in",
  "status_step_submitted",
  "status_step_validation",
  "status_account_label",
  "status_signed_in",
  "status_b2b_label",
  "status_b2b_after_approval",
  "status_b2b_restricted",
  "status_b2b_authorized",
  "email_approval_removed_contact_support",
  "return_to_store",
  "refresh_status",
  "account_logout",
  "status_verification_heading",
  "status_verification_message",
  "your_account_heading",
  "account_signed_in_success",
  "account_application_label",
  "account_application_not_submitted",
  "account_unregistered_description",
  "complete_b2b_registration",
  "verification_unavailable_heading",
  "verification_unavailable_message",
  "price_login_to_see",
  "price_register_to_see",
  "price_pending_approval",
  "price_access_restricted",
  "price_account_not_approved",
  "price_b2b_access_required",
  "price_unavailable",
  "price_view_price",
  "price_summary_register",
  "price_summary_pending",
  "price_summary_rejected",
  "price_summary_b2b",
  "price_summary_unavailable",
  "my_account",
  "approved_account_heading",
  "approved_account_message",
  "loading_form",
  "error_occurred",
  "upload_retry",
  "pending_submitted_account_message",
  "newsletterOptionEmail",
  "newsletterOptionSms",
  "newsletterOptionWhatsapp",
  "newsletterOptionYes",
  "required",
  "invalidEmail",
  "invalidPhone",
  "invalidPostalCode",
  "invalid_postal_code",
  "phoneRequired",
  "phoneTooLong",
  ...PUBLIC_STOREFRONT_FIELD_TYPE_KEYS,
] as const;

const SECRET_KEY_RE =
  /password|secret|token|smtp|credential|apikey|api_key|authorization|private|encryption|supabase|database|access_token|refresh_token|bearer/i;

/** Public Classic password labels and policy markers. Form IDs may contain "password". */
function isPublicSnapshotKey(key: string): boolean {
  const keyLower = key.toLowerCase();
  if (keyLower === "password" || keyLower === "collectregistrationpassword") return true;
  const identity = (formScopedCatalogIdentity(key) || key).toLowerCase();
  if (
    identity === "password" ||
    identity === "password_help" ||
    identity === "password_placeholder"
  ) {
    return true;
  }
  return !SECRET_KEY_RE.test(identity);
}

export type PublicStorefrontField = {
  type: string;
  label: string;
  placeholder?: string;
  /** True when merchant explicitly cleared placeholder — Liquid must not fall back to label. */
  placeholderEmpty?: boolean;
  required?: boolean;
  enabled?: boolean;
  width?: string;
  step?: number;
  sortKey?: string;
  translationKey?: string;
  helpText?: string;
  textFormat?: string;
  dateFormat?: string;
  phoneCountryCode?: string;
  showAllCountries?: boolean;
  addressAutocomplete?: boolean;
  options?: string[];
  /** Parallel persisted option IDs for Liquid first-paint option translations. */
  optionIds?: string[];
  maxFileCount?: number;
  maxFileSizeMb?: number;
  minRequired?: number;
  newsletterChannels?: Record<string, boolean>;
  newsletterChannelOrder?: string[];
  companyTaxInformation?: Record<string, unknown>;
  /** Public AND/OR show-when rules (no secrets). */
  conditionalLogic?: ConditionalLogic;
  /** Public advanced validation rules (no executable expressions). */
  validation?: FieldValidationConfig;
};

export type PublicStorefrontFormSnapshot = {
  schemaVersion: typeof STOREFRONT_FORM_SNAPSHOT_SCHEMA_VERSION;
  revision: string;
  formId: string;
  formType: string;
  heading: string;
  description: string;
  submitButtonText: string;
  /** When set, Liquid resolves heading from translations[locale][headingKey]. */
  headingKey?: string | null;
  /** When set, Liquid resolves description from translations[locale][descriptionKey]. */
  descriptionKey?: string | null;
  /** True when submit button uses the builtin/translated submit label. */
  submitBuiltin?: boolean;
  fields: PublicStorefrontField[];
  appearanceMode: "custom" | "theme_inherit";
  /** Card chrome mode — Liquid applies borderless class before JS for first-paint parity. */
  cardLayout?: "card" | "borderless";
  appearanceCss: string;
  defaultLanguage: string;
  languages: string[];
  translations: Record<string, Record<string, string>>;
  messages: {
    pendingTitle: string;
    pendingMessage: string;
    successMessage: string;
  };
  showAuthTabs: boolean;
  shopCountryCode?: string;
  /**
   * Public Classic vs New Customer Accounts password policy.
   * Liquid/JS use this so Classic shops keep a configured password field
   * after storefront hydration. Never includes password values.
   */
  customerAuth?: {
    accountVersion: "classic" | "new" | "disabled" | "unknown";
    collectRegistrationPassword: boolean;
  };
};

export type BuildSnapshotInput = {
  revision: string;
  formId: string;
  formType: string;
  heading: string;
  description: string;
  submitButtonText: string;
  fields: unknown;
  appearanceMode: "custom" | "theme_inherit";
  cardLayout?: "card" | "borderless";
  appearanceCss: string;
  defaultLanguage: string;
  languages: string[];
  formTranslations: Record<string, Record<string, string>> | null | undefined;
  catalogByLang?: Record<string, Record<string, string>>;
  catalogEn?: Record<string, string>;
  messages: PublicStorefrontFormSnapshot["messages"];
  showAuthTabs: boolean;
  shopCountryCode?: string;
  headingKey?: string | null;
  descriptionKey?: string | null;
  submitBuiltin?: boolean;
  /**
   * When false (New Customer Accounts / disabled / unknown), omit password fields from the
   * Liquid-first snapshot so the storefront never collects passwords under OTP auth.
   * Defaults to false unless Classic collection is explicitly enabled.
   */
  collectRegistrationPassword?: boolean;
  /** Confirmed Shopify customer account version for the public snapshot. */
  accountVersion?: "classic" | "new" | "disabled" | "unknown";
};

function detectBuiltinSubmit(text: string, packs: Record<string, Record<string, string>>): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.toLowerCase() === "submit") return true;
  for (const pack of Object.values(packs)) {
    if (normPackValue(pack.submit) === trimmed) return true;
  }
  return false;
}

function normPackValue(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function str(v: unknown, max = 500): string {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, max);
}

function bool(v: unknown): boolean | undefined {
  if (typeof v === "boolean") return v;
  return undefined;
}

function num(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

function sanitizeOptions(raw: unknown): { options: string[]; optionIds: string[] } | undefined {
  if (!Array.isArray(raw)) return undefined;
  const persisted = readPersistedFormOptions(raw);
  const options: string[] = [];
  const optionIds: string[] = [];
  if (persisted.length) {
    for (const opt of persisted.slice(0, 100)) {
      const text = String(opt.text || "").trim().slice(0, 200);
      if (!text) continue;
      options.push(text);
      optionIds.push(String(opt.id || "").trim().slice(0, 32));
    }
  } else {
    for (const o of raw.slice(0, 100)) {
      const text =
        typeof o === "string"
          ? o
          : o && typeof o === "object"
            ? String(
                (o as { label?: unknown; text?: unknown; value?: unknown }).label ??
                  (o as { text?: unknown }).text ??
                  (o as { value?: unknown }).value ??
                  "",
              )
            : o != null
              ? String(o)
              : "";
      const trimmed = text.trim().slice(0, 200);
      if (!trimmed) continue;
      options.push(trimmed);
      optionIds.push("");
    }
  }
  return options.length ? { options, optionIds } : undefined;
}

function sanitizePublicField(raw: unknown): PublicStorefrontField | null {
  const o = asRecord(raw);
  if (!o) return null;
  const rawType = str(o.type, 64).toLowerCase().replace(/[\s-]+/g, "_");
  const type =
    rawType === "address1" || rawType === "address_1" || rawType === "address_line_1" || rawType === "address_line1"
      ? "address"
      : rawType;
  /* Allow field type "password" as a Classic-only marker; still block other secret-like types. */
  if (!type || (SECRET_KEY_RE.test(type) && type !== "password")) return null;
  // Never publish password field values; markup may still indicate type for enhancement.
  const field: PublicStorefrontField = {
    type,
    label: typeof o.label === "string" ? str(o.label, 200) : type,
  };
  if (Object.prototype.hasOwnProperty.call(o, "placeholder") && typeof o.placeholder === "string") {
    const placeholder = str(o.placeholder, 200);
    if (placeholder) {
      field.placeholder = placeholder;
    } else {
      // Merchant explicitly cleared placeholder — do not fall back to label in Liquid.
      field.placeholderEmpty = true;
    }
  } else if (o.placeholderEmpty === true) {
    field.placeholderEmpty = true;
  }
  const required = bool(o.required);
  if (required != null) field.required = required;
  const enabled = bool(o.enabled);
  if (enabled != null) field.enabled = enabled;
  const width = str(o.width, 8);
  if (width) field.width = width;
  const step = num(o.step);
  if (step != null) field.step = Math.max(1, Math.min(20, Math.floor(step)));
  const sortKey = str(o.sortKey, 80);
  if (sortKey) field.sortKey = sortKey;
  const translationKey = str(o.translationKey, 120);
  if (translationKey && !SECRET_KEY_RE.test(translationKey)) field.translationKey = translationKey;
  const helpText = str(o.helpText ?? o.help, 500);
  if (helpText) field.helpText = helpText;
  const textFormat = str(o.textFormat, 32);
  if (textFormat) field.textFormat = textFormat;
  const dateFormat = str(o.dateFormat, 64);
  if (dateFormat) field.dateFormat = dateFormat;
  const phoneCountryCode = str(o.phoneCountryCode, 8).toUpperCase();
  if (phoneCountryCode) field.phoneCountryCode = phoneCountryCode;
  const showAllCountries = bool(o.showAllCountries);
  if (showAllCountries != null) field.showAllCountries = showAllCountries;
  if (type === "address" && bool(o.addressAutocomplete) === true) {
    field.addressAutocomplete = true;
  }
  const options = sanitizeOptions(o.options);
  if (options) {
    field.options = options.options;
    if (options.optionIds.some(Boolean)) field.optionIds = options.optionIds;
  }
  const maxFileCount = num(o.maxFileCount);
  if (maxFileCount != null) field.maxFileCount = Math.max(1, Math.min(20, Math.floor(maxFileCount)));
  const maxFileSizeMb = num(o.maxFileSizeMb ?? o.max_file_size_mb);
  if (maxFileSizeMb != null) field.maxFileSizeMb = Math.max(1, Math.min(100, Math.floor(maxFileSizeMb)));
  const minRequired = num(o.minRequired);
  if (minRequired != null) field.minRequired = Math.max(0, Math.min(50, Math.floor(minRequired)));
  if (o.newsletterChannels && typeof o.newsletterChannels === "object" && !Array.isArray(o.newsletterChannels)) {
    const channels: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(o.newsletterChannels as Record<string, unknown>)) {
      if (!/^(email|sms|whatsapp)$/.test(k)) continue;
      channels[k] = v !== false && v !== 0 && v !== "false" && v !== "0";
    }
    if (Object.keys(channels).length) field.newsletterChannels = channels;
  }
  if (Array.isArray(o.newsletterChannelOrder)) {
    field.newsletterChannelOrder = o.newsletterChannelOrder
      .map((x) => str(x, 16).toLowerCase())
      .filter((x) => /^(email|sms|whatsapp)$/.test(x))
      .slice(0, 3);
  }
  if (type === "company_tax_information") {
    const ctiRaw = asRecord(o.companyTaxInformation) || asRecord(o);
    if (ctiRaw) {
      const sanitizedCti = sanitizeCompanyTaxInformationConfig(ctiRaw);
      field.companyTaxInformation = {
        showCompany: sanitizedCti.showCompany,
        showCountry: true,
        address: {
          enabled: sanitizedCti.address.enabled,
          countrySource: "internal",
          ...(sanitizedCti.address.showAllCountries === true ? { showAllCountries: true } : {}),
        },
        countries: sanitizedCti.countries.map((cc) => ({
          countryCode: cc.countryCode,
          fields: cc.fields.map((cf) => ({
            id: cf.id,
            key: cf.key,
            label: cf.label,
            type: cf.type,
            required: cf.required,
            ...(typeof cf.placeholder === "string"
              ? cf.placeholder
                ? { placeholder: cf.placeholder }
                : { placeholderEmpty: true }
              : {}),
            ...(typeof cf.helpText === "string" ? { helpText: cf.helpText } : {}),
            ...(cf.textFormat ? { textFormat: cf.textFormat } : {}),
            ...(cf.translationKey && !SECRET_KEY_RE.test(cf.translationKey)
              ? { translationKey: cf.translationKey }
              : {}),
          })),
        })),
      };
    }
  }
  const conditionalLogic = sanitizeConditionalLogic(o.conditionalLogic);
  if (conditionalLogic?.enabled && conditionalLogic.rules.length > 0) {
    field.conditionalLogic = conditionalLogic;
  }
  const validation = publicValidationForSnapshot(o.validation);
  if (validation) field.validation = validation;
  return field;
}

function pickPublicTranslations(
  locale: string,
  packs: Record<string, Record<string, string>>,
  catalogEn: Record<string, string>,
  catalogByLang: Record<string, Record<string, string>>,
  defaultLanguage: string,
  fieldKeys: string[],
  formId?: string,
  formType?: string,
): Record<string, string> {
  const resolved = applyTranslationKeyAliases(
    resolveLanguagePack({
      formTranslations: packs,
      lang: locale,
      sourceLang: defaultLanguage || "en",
      catalogEn,
      catalogByLang,
      formId,
    }),
  );
  const out: Record<string, string> = {};
  const keys = new Set<string>([...PUBLIC_STOREFRONT_UI_KEYS, ...fieldKeys]);
  for (const key of keys) {
    // The Password label is public copy; every other secret-like key stays out.
    if (!isPublicSnapshotKey(key)) continue;
    if (Object.prototype.hasOwnProperty.call(resolved, key)) {
      out[key] = str(resolved[key], 500);
      continue;
    }
    const v = str(catalogEn[key], 500);
    if (v) out[key] = v;
  }
  const merchant = packs[locale] || {};
  const company = String(formType || "").trim().toLowerCase() === "company";
  const chrome: Array<[string, string]> = [
    [company ? "b2b_company_heading" : "create_your_account", "storefront_heading"],
    [company ? "b2b_company_description" : "form_description", "storefront_description"],
    ["submit", "storefront_submit"],
  ];
  if (formId) {
    for (const [identity, publicKey] of chrome) {
      const scoped = formScopedTranslationKey(formId, identity);
      if (Object.prototype.hasOwnProperty.call(out, publicKey)) continue;
      if (Object.prototype.hasOwnProperty.call(merchant, scoped) && typeof merchant[scoped] === "string") {
        out[publicKey] = str(merchant[scoped], 500);
      } else if (Object.prototype.hasOwnProperty.call(merchant, identity) && typeof merchant[identity] === "string") {
        out[publicKey] = str(merchant[identity], 500);
      }
    }
  }
  return applyTranslationKeyAliases(sanitizeSnapshotStatusPack(out, locale));
}

/** Drop duplicate pending-submitted copy when it matches the canonical pending message. */
function omitRedundantPendingCopy(pack: Record<string, string>): Record<string, string> {
  const pending = String(pack.registration_pending_message || "").trim();
  if (!pending) return pack;
  const out = { ...pack };
  if (String(out.pending_submitted_account_message || "").trim() === pending) {
    delete out.pending_submitted_account_message;
    delete out.pendingSubmittedAccountMessage;
  }
  return out;
}

const SNAPSHOT_STATUS_COPY_KEYS: Array<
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

function sanitizeSnapshotStatusPack(
  pack: Record<string, string>,
  locale: string,
): Record<string, string> {
  const lang = String(locale || "en").split("-")[0] || "en";
  const out = { ...pack };
  for (const [copyKey, obsoleteKey] of SNAPSHOT_STATUS_COPY_KEYS) {
    const current = (out[copyKey] || "").trim();
    if (
      isObsoleteStatusStockEn(obsoleteKey, current) ||
      /you will receive an email/i.test(current) ||
      (!current && lang === "en")
    ) {
      const next = String(DEFAULT_STATUS_COPY_EN[copyKey] || "").trim();
      if (next) out[copyKey] = next;
    }
  }
  return out;
}

function sanitizeSnapshotStatusMessage(
  value: string,
  locale: string,
  copyKey: "registration_pending_heading" | "registration_pending_message" | "success_message",
): string {
  const current = value.trim();
  if (!current) return "";
  if (
    isObsoleteStatusStockEn(copyKey, current) ||
    /you will receive an email/i.test(current)
  ) {
    return String(DEFAULT_STATUS_COPY_EN[copyKey] || "").trim();
  }
  void locale;
  return current;
}

function snapshotByteLength(snapshot: PublicStorefrontFormSnapshot): number {
  return JSON.stringify(snapshot).length;
}

function snapshotUtf8Bytes(snapshot: PublicStorefrontFormSnapshot): number {
  return new TextEncoder().encode(JSON.stringify(snapshot)).length;
}

function snapshotExceedsBudget(snapshot: PublicStorefrontFormSnapshot): boolean {
  return (
    snapshotByteLength(snapshot) > STOREFRONT_FORM_SNAPSHOT_MAX_CHARS ||
    snapshotUtf8Bytes(snapshot) > STOREFRONT_FORM_SNAPSHOT_SHOPIFY_JSON_BYTES
  );
}

function minifySnapshotAppearanceCss(css: string): string {
  return String(css || "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,])\s*/g, "$1")
    .trim();
}

/**
 * Build an allowlisted public snapshot for Liquid + progressive JS.
 * Returns null if the payload cannot be bounded under the metafield budget.
 */
export function buildPublicStorefrontFormSnapshot(
  input: BuildSnapshotInput,
): { snapshot: PublicStorefrontFormSnapshot; bytes: number } | { error: string } {
  const collectPassword =
    input.collectRegistrationPassword === true &&
    (input.accountVersion === "classic" || input.accountVersion == null);
  const rawFields = Array.isArray(input.fields) ? input.fields : [];
  const fields: PublicStorefrontField[] = [];
  for (const raw of rawFields) {
    const f = sanitizePublicField(raw);
    if (!f) continue;
    if (f.type === "password") {
      if (!collectPassword || !isPasswordFieldVisible(asRecord(raw)?.enabled)) continue;
      fields.push({ ...f, enabled: true });
      continue;
    }
    if (f.enabled === false) continue;
    fields.push(f);
  }

  const fieldKeys = [
    ...fields.map((f) => f.translationKey).filter((k): k is string => !!k),
    ...fields.map((f) => f.type).filter(Boolean),
    ...fields.flatMap((f) => {
      const keys: string[] = [];
      if (f.translationKey) {
        keys.push(`${f.translationKey}_placeholder`);
        keys.push(`${f.translationKey}_help`);
        (f.optionIds || []).forEach((id, index) => {
          if (id) keys.push(`${f.translationKey}_opt_${id}`);
          keys.push(`${f.translationKey}_option_${index}`);
        });
      }
      if (f.type) {
        keys.push(`${f.type}_placeholder`);
        keys.push(`${f.type}_help`);
      }
      if (f.type === "address2") {
        keys.push("address_line_2", "address_line_2_help", "address_line_2_placeholder");
      }
      return keys;
    }),
  ];

  const languages = (input.languages || [])
    .map((c) => str(c, 16).toLowerCase())
    .filter(Boolean);
  const uniqLangs = [...new Set(languages.length ? languages : [input.defaultLanguage || "en"])];
  if (!uniqLangs.includes("en")) uniqLangs.unshift("en");

  const formTranslations = input.formTranslations || {};
  const catalogEn = input.catalogEn || {};
  const catalogByLang = input.catalogByLang || {};
  const defaultLanguage = str(input.defaultLanguage, 16).toLowerCase() || "en";

  let translations: Record<string, Record<string, string>> = {};
  for (const lang of uniqLangs) {
    translations[lang] = applyFormFieldPresentationToPack(
      pickPublicTranslations(
        lang,
        formTranslations,
        catalogEn,
        catalogByLang,
        defaultLanguage,
        fieldKeys,
        input.formId,
        input.formType,
      ),
      fields,
      {
        lang,
        sourceLang: defaultLanguage,
        formId: input.formId,
        merchantPacks: formTranslations,
        catalogEn,
        catalogByLang,
      },
    );
  }

  const heading = str(input.heading, 200);
  const description = str(input.description, 2000);
  const submitButtonText = str(input.submitButtonText, 100) || "Submit";
  const formType = str(input.formType, 40) || "wholesale";
  // Only set keys when caller detected builtins (or explicit). null = custom merchant copy.
  const headingKey =
    input.headingKey === undefined
      ? undefined
      : input.headingKey === null
        ? null
        : str(input.headingKey, 64) || null;
  const descriptionKey =
    input.descriptionKey === undefined
      ? undefined
      : input.descriptionKey === null
        ? null
        : str(input.descriptionKey, 64) || null;
  const submitBuiltin =
    typeof input.submitBuiltin === "boolean"
      ? input.submitBuiltin
      : detectBuiltinSubmit(submitButtonText, { ...catalogByLang, en: catalogEn, ...formTranslations });

  for (const lang of uniqLangs) {
    translations[lang] = applyFormChromePresentationToPack(translations[lang] || {}, {
      lang,
      sourceLang: defaultLanguage,
      formId: input.formId,
      formType,
      heading,
      description,
      submitButtonText,
      headingKey,
      descriptionKey,
      merchantPacks: formTranslations,
      catalogEn,
      catalogByLang,
    });
    translations[lang] = omitRedundantPendingCopy(translations[lang] || {});
  }

  let snapshot: PublicStorefrontFormSnapshot = {
    schemaVersion: STOREFRONT_FORM_SNAPSHOT_SCHEMA_VERSION,
    revision: str(input.revision, 40) || String(Date.now()),
    formId: str(input.formId, 80),
    formType,
    heading,
    description,
    submitButtonText,
    headingKey,
    descriptionKey,
    submitBuiltin,
    fields,
    appearanceMode: input.appearanceMode === "theme_inherit" ? "theme_inherit" : "custom",
    cardLayout: input.cardLayout === "borderless" ? "borderless" : "card",
    appearanceCss: minifySnapshotAppearanceCss(String(input.appearanceCss || "")),
    defaultLanguage: str(input.defaultLanguage, 16) || "en",
    languages: uniqLangs,
    translations,
    messages: {
      pendingTitle: sanitizeSnapshotStatusMessage(
        str(input.messages?.pendingTitle, 300),
        str(input.defaultLanguage, 16) || "en",
        "registration_pending_heading",
      ),
      pendingMessage: sanitizeSnapshotStatusMessage(
        str(input.messages?.pendingMessage, 2000),
        str(input.defaultLanguage, 16) || "en",
        "registration_pending_message",
      ),
      successMessage: sanitizeSnapshotStatusMessage(
        str(input.messages?.successMessage, 2000),
        str(input.defaultLanguage, 16) || "en",
        "success_message",
      ),
    },
    showAuthTabs: input.showAuthTabs === true,
    customerAuth: {
      accountVersion:
        input.accountVersion === "classic" ||
        input.accountVersion === "new" ||
        input.accountVersion === "disabled" ||
        input.accountVersion === "unknown"
          ? input.accountVersion
          : collectPassword
            ? "classic"
            : "new",
      collectRegistrationPassword: collectPassword,
    },
  };
  if (input.shopCountryCode) {
    snapshot.shopCountryCode = str(input.shopCountryCode, 8).toUpperCase();
  }

  // Bound size without dropping merchant CSS or enabled locale packs.
  let bytes = snapshotByteLength(snapshot);
  if (snapshotExceedsBudget(snapshot)) {
    snapshot = {
      ...snapshot,
      fields: snapshot.fields.map(({ helpText: _h, ...rest }) => rest),
    };
    bytes = snapshotByteLength(snapshot);
  }
  if (snapshotExceedsBudget(snapshot)) {
    const camelKeys = new Set(Object.keys(STOREFRONT_UI_KEY_ALIASES));
    translations = Object.fromEntries(
      Object.entries(snapshot.translations).map(([lang, pack]) => [
        lang,
        Object.fromEntries(
          Object.entries(pack).filter(([key]) => {
            if (!camelKeys.has(key)) return true;
            const snake = STOREFRONT_UI_KEY_ALIASES[key];
            return !(snake && typeof pack[snake] === "string" && pack[snake]);
          }),
        ),
      ]),
    );
    snapshot = { ...snapshot, translations };
    bytes = snapshotByteLength(snapshot);
  }
  if (snapshotExceedsBudget(snapshot)) {
    return {
      error: `Public snapshot exceeds Shopify json metafield limit (${bytes} chars, ${snapshotUtf8Bytes(snapshot)} bytes)`,
    };
  }

  return { snapshot, bytes };
}

export function snapshotHasEnabledLocalePacks(raw: unknown): boolean {
  if (!isValidPublicStorefrontFormSnapshot(raw)) return false;
  const translations = raw.translations || {};
  for (const lang of raw.languages || []) {
    const pack = translations[String(lang || "").toLowerCase()];
    if (!pack || typeof pack !== "object" || Object.keys(pack).length === 0) return false;
  }
  return (raw.languages || []).length > 0;
}

export function isValidPublicStorefrontFormSnapshot(raw: unknown): raw is PublicStorefrontFormSnapshot {
  const o = asRecord(raw);
  if (!o) return false;
  if (o.schemaVersion !== STOREFRONT_FORM_SNAPSHOT_SCHEMA_VERSION) return false;
  if (typeof o.revision !== "string" || !o.revision) return false;
  if (typeof o.formId !== "string") return false;
  if (!Array.isArray(o.fields) || o.fields.length === 0) return false;
  if (o.appearanceMode !== "custom" && o.appearanceMode !== "theme_inherit") return false;
  if (typeof o.appearanceCss !== "string") return false;
  if (!Array.isArray(o.languages)) return false;
  if (!o.translations || typeof o.translations !== "object") return false;
  return true;
}

/** Test helper: ensure serialized snapshot never embeds secret-like keys/values. */
export function assertSnapshotHasNoSecrets(snapshot: PublicStorefrontFormSnapshot): string[] {
  const json = JSON.stringify(snapshot);
  const hits: string[] = [];
  if (/sk_live|shpat_|BEGIN PRIVATE KEY|smtp:\/\//i.test(json)) {
    hits.push("credential_pattern");
  }
  const walk = (node: unknown, path: string) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, `${path}[${i}]`));
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (!isPublicSnapshotKey(k)) {
        // Password field type and collectRegistrationPassword stay public policy markers.
        hits.push(`${path}.${k}`);
      }
      walk(v, `${path}.${k}`);
    }
  };
  walk(snapshot, "snapshot");
  return hits;
}
