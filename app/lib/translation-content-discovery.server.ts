/**
 * Single source of truth for Settings → Language editor fields.
 * Shows only enabled Form Builder fields (ordered) + feature-relevant message sections.
 * Never dumps the entire DEFAULT_TRANSLATIONS dictionary into the UI.
 */

import prisma from "../db.server";
import {
  BUILTIN_TRANSLATION_FIELD_TYPES,
  ctiNestedFieldTranslationKey,
  isCustomFieldTranslationKey,
  isCustomTranslatableFieldType,
  planCustomFieldIdentityRepairs,
  type CustomFieldIdentityIssue,
} from "./custom-field-translations";
import { normalizeLangCode } from "./locale-normalize";
import { formScopedTranslationKey } from "./translation-keys";
import {
  legacyOptionTranslationKey,
  readPersistedFormOptions,
  optionTranslationKey,
  readSourceSnapshots,
  type NormalizedOption,
} from "./translation-option-identity";
import {
  DEFAULT_TRANSLATIONS_BY_LANG,
  DEFAULT_TRANSLATIONS_EN,
} from "./translations.server";

export type TranslationSectionId =
  | "form_fields"
  | "form_chrome"
  | "validation"
  | "approval"
  | "auth"
  | "checkout_popup"
  | "price_visibility";

export type DiscoveredTranslationEntry = {
  key: string;
  sourceText: string;
  kind: "label" | "help" | "placeholder" | "option" | "message";
  section: TranslationSectionId;
  /** UI-facing label */
  label: string;
  outdated: boolean;
  order: number;
};

export type TranslationFormSummary = {
  id: string;
  name: string;
  enabled: boolean;
  isDefault: boolean;
};

export type DiscoverTranslationFeatures = {
  showAuthTabs?: boolean;
  showCheckoutApprovalPopup?: boolean;
  showPriceVisibility?: boolean;
  /** Classic Customer Accounts only — password fields */
  passwordCollectionAllowed?: boolean;
};

const BUILTIN_TYPE_TO_LABEL_KEY: Record<string, string> = {
  first_name: "first_name",
  last_name: "last_name",
  email: "email",
  password: "password",
  phone: "phone",
  company: "company",
  company_id: "company_id",
  tax_id: "tax_id",
  address: "address",
  address2: "address_line_2",
  city: "city",
  state: "state",
  zip_code: "zip_code",
  country: "country",
  newsletter: "newsletter_label",
};

/** Always-relevant form chrome (heading/description/submit handled separately). */
const FORM_CHROME_ALWAYS = ["create_account_btn", "processing", "loading_form"] as const;

/** Multi-step only — storefront uses step_label + step_of. */
const FORM_CHROME_MULTISTEP = [
  "step_previous",
  "step_next",
  "step_label",
  "step_of",
  "progress_complete",
] as const;

const VALIDATION_CORE = [
  "field_required",
  "invalid_email_format",
  "invalid_response",
  "error_message",
  "error_occurred",
  "registration_save_failed",
  "email_already_registered",
  "email_pending_approval",
  "email_already_pending_registration",
  "email_registration_rejected",
  "email_registration_rejected_lead",
  "email_approval_removed_contact_support",
  "email_approval_removed_lead",
  "contact_us",
  "contact_support",
] as const;

const VALIDATION_DATE = ["invalid_date_format"] as const;
const VALIDATION_FILE = [
  "file_required",
  "file_type_error",
  "file_size_error",
  "file_count_error",
] as const;
const VALIDATION_CHECKBOX = ["checkbox_min_required"] as const;
const VALIDATION_PHONE = ["phone_already_registered"] as const;

/** Runtime approval UX (catalog-only unused notice key omitted from editor). */
const APPROVAL_KEYS = [
  "success_message",
  "registration_success",
  "registration_pending_heading",
  "registration_pending_message",
  "pending_notice_line1",
  "pending_notice_line2",
  "pending_submitted_account_message",
  "approved_account_heading",
  "approved_account_message",
  "my_account",
  "return_to_store",
  "refresh_status",
  "account_logout",
  "status_badge_pending",
  "status_badge_processing",
  "status_badge_approved",
  "status_badge_rejected",
  "status_badge_revoked",
  "status_badge_verifying",
  "status_step_signed_in",
  "status_step_submitted",
  "status_step_validation",
  "status_step_complete",
  "status_step_current",
  "status_step_upcoming",
  "status_account_label",
  "status_signed_in",
  "status_b2b_label",
  "status_b2b_after_approval",
  "status_b2b_restricted",
  "status_b2b_authorized",
] as const;

const AUTH_KEYS = [
  "sign_up_tab",
  "log_in_tab",
  "log_in_heading",
  "log_in_description",
  "log_in_btn",
  "forgot_password",
  "account_menu_register",
  "registerNow",
] as const;

const AUTH_PASSWORD_KEYS = new Set(["forgot_password", "password", "enter_password"]);

/** Reachable checkout popup keys only. */
const PRICE_VISIBILITY_KEYS = [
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
] as const;

const CHECKOUT_POPUP_KEYS = [
  "checkout_approval_popup_title",
  "checkout_approval_popup_message",
  "checkout_approval_popup_pending_message",
  "checkout_approval_popup_register_label",
  "checkout_approval_popup_sign_in_label",
  "checkout_modal_registration_title",
  "checkout_modal_registration_message",
  "checkout_modal_pending_title",
  "checkout_modal_pending_message",
  "checkout_modal_rejected_title",
  "checkout_modal_rejected_message",
  "checkout_modal_unknown_title",
  "checkout_modal_unknown_message",
  "checkout_modal_view_application",
  "checkout_modal_view_status",
  "checkout_modal_check_status",
  "logged_in_checkout_close_label",
  "logged_in_checkout_blocked_message",
] as const;

type FormEditorCapabilities = {
  hasPhone: boolean;
  hasDate: boolean;
  hasFile: boolean;
  hasCheckboxOptions: boolean;
  multiStep: boolean;
};

const SECTION_HEADINGS: Record<TranslationSectionId, string> = {
  form_fields: "Active form fields",
  form_chrome: "Form headings and buttons",
  validation: "Form validation messages",
  approval: "Customer approval messages",
  auth: "Login / Sign up interface",
  checkout_popup: "Checkout approval popup",
  price_visibility: "Price visibility",
};

function normalizeFieldType(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

function isFieldEnabled(field: Record<string, unknown>): boolean {
  return field.enabled !== false;
}

function catalogText(key: string, sourceLang = "en"): string {
  const lang = normalizeLangCode(sourceLang) || "en";
  if (lang !== "en") {
    const localized = String(DEFAULT_TRANSLATIONS_BY_LANG[lang]?.[key] ?? "").trim();
    if (localized) return localized;
  }
  return String(DEFAULT_TRANSLATIONS_EN[key] ?? "").trim() || key.replace(/_/g, " ");
}

function detectFormEditorCapabilities(fields: unknown[]): FormEditorCapabilities {
  const enabled = fields.filter(
    (raw): raw is Record<string, unknown> =>
      !!raw && typeof raw === "object" && !Array.isArray(raw) && isFieldEnabled(raw as Record<string, unknown>),
  );
  const types = enabled.map((f) => normalizeFieldType(f.type));
  const stepNums = new Set<number>();
  for (const f of enabled) {
    const step = Number(f.step ?? f.stepIndex ?? 1);
    if (Number.isFinite(step) && step > 0) stepNums.add(step);
  }
  return {
    hasPhone: types.includes("phone"),
    hasDate: types.some((t) => t === "date" || t === "date_picker"),
    hasFile: types.some((t) => t === "file_upload" || t === "file"),
    hasCheckboxOptions: types.some((t) =>
      ["checkbox", "dropdown", "radio", "select"].includes(t),
    ),
    multiStep: stepNums.size > 1,
  };
}

/**
 * Discover translation editor content for one shop (optionally one form).
 */
export async function discoverShopTranslationContent(
  shop: string,
  opts?: {
    formId?: string | null;
    features?: DiscoverTranslationFeatures;
    formTranslations?: Record<string, Record<string, string>>;
  },
): Promise<{
  forms: TranslationFormSummary[];
  selectedFormId: string | null;
  keys: string[];
  sourceDefaultsEn: Record<string, string>;
  entries: DiscoveredTranslationEntry[];
  sections: Array<{ id: TranslationSectionId; heading: string; entryKeys: string[] }>;
  legacyOptionMigrations: Array<{ legacyKey: string; newKey: string }>;
  /** Full catalog size (for before/after reporting only). */
  catalogKeyCount: number;
  /** Read-only identity issues — never auto-persisted on Settings load. */
  identityIssues: CustomFieldIdentityIssue[];
}> {
  const settings = await prisma.appSettings.findUnique({
    where: { shop },
    select: { defaultLanguage: true },
  });
  const sourceLang = normalizeLangCode(settings?.defaultLanguage) || "en";
  const catalogForSource = (key: string) => catalogText(key, sourceLang);

  const formsDb = await prisma.formConfig.findMany({
    where: { shop },
    select: {
      id: true,
      name: true,
      fields: true,
      enabled: true,
      isDefault: true,
      storefrontHeading: true,
      storefrontDescription: true,
      storefrontSubmitButtonText: true,
      formType: true,
    },
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
  });

  const forms: TranslationFormSummary[] = formsDb.map((f) => ({
    id: f.id,
    name: f.name || "Untitled form",
    enabled: f.enabled !== false,
    isDefault: Boolean(f.isDefault),
  }));

  const requested = (opts?.formId || "").trim();
  const selected =
    formsDb.find((f) => f.id === requested) ||
    formsDb.find((f) => f.isDefault && f.enabled !== false) ||
    formsDb.find((f) => f.enabled !== false) ||
    formsDb[0] ||
    null;

  const features: DiscoverTranslationFeatures = {
    showAuthTabs: opts?.features?.showAuthTabs !== false,
    showCheckoutApprovalPopup: opts?.features?.showCheckoutApprovalPopup !== false,
    showPriceVisibility: opts?.features?.showPriceVisibility === true,
    passwordCollectionAllowed: opts?.features?.passwordCollectionAllowed === true,
  };

  const snapshots = readSourceSnapshots(opts?.formTranslations || {});
  const sourceDefaultsEn: Record<string, string> = {};
  const entries: DiscoveredTranslationEntry[] = [];
  const seen = new Set<string>();
  const legacyOptionMigrations: Array<{ legacyKey: string; newKey: string }> = [];
  let identityIssues: CustomFieldIdentityIssue[] = [];
  let order = 0;

  const push = (
    key: string,
    sourceText: string,
    kind: DiscoveredTranslationEntry["kind"],
    section: TranslationSectionId,
    label: string,
  ) => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    const text = String(sourceText || "").trim();
    if (text) sourceDefaultsEn[key] = text;
    const snap = snapshots[key];
    const outdated = Boolean(snap && text && snap !== text);
    entries.push({
      key,
      sourceText: text || label || key,
      kind,
      section,
      label: label || text || key,
      outdated,
      order: order++,
    });
  };

  const pushMessageKeys = (
    keys: readonly string[],
    section: TranslationSectionId,
    filter?: (key: string) => boolean,
  ) => {
    for (const key of keys) {
      if (filter && !filter(key)) continue;
      push(key, catalogForSource(key), "message", section, catalogForSource(key));
    }
  };

  if (selected) {
    const rawFields = Array.isArray(selected.fields) ? (selected.fields as unknown[]) : [];
    // Read-only: never mint ephemeral translationKeys here (would drift every Settings load).
    // Form Builder Save / explicit repair action persists unique keys.
    const fields = rawFields.filter(
      (raw): raw is Record<string, unknown> =>
        !!raw && typeof raw === "object" && !Array.isArray(raw),
    );
    identityIssues = planCustomFieldIdentityRepairs(fields, { formId: selected.id }).issues;
    const formType = String(selected.formType || "").toLowerCase();
    const isCompany = formType === "company";
    const caps = detectFormEditorCapabilities(fields);

    for (const f of fields) {
      if (!isFieldEnabled(f)) continue;
      const type = normalizeFieldType(f.type);
      if (!type) continue;

      if (type === "heading") {
        const headingText =
          typeof f.label === "string" && f.label.trim()
            ? f.label.trim()
            : typeof f.content === "string" && f.content.trim()
              ? f.content.trim()
              : "";
        const headingKey =
          typeof f.translationKey === "string" ? f.translationKey.trim() : "";
        // Headings use a persisted custom_field_* key. Skip until Form Builder save/repair.
        if (!headingKey || !isCustomFieldTranslationKey(headingKey)) continue;
        const label = headingText || "Heading";
        push(headingKey, label, "label", "form_fields", label);
        const helpText = typeof f.helpText === "string" ? f.helpText.trim() : "";
        if (helpText) {
          push(`${headingKey}_help`, helpText, "help", "form_fields", `${label} · Help text`);
        }
        continue;
      }

      if (type === "password" && !features.passwordCollectionAllowed) {
        continue;
      }

      // Built-in fields
      if (BUILTIN_TRANSLATION_FIELD_TYPES.has(type)) {
        const labelKey = BUILTIN_TYPE_TO_LABEL_KEY[type] || type;
        const scopedLabelKey = formScopedTranslationKey(selected.id, labelKey);
        if (type === "password" && !features.passwordCollectionAllowed) continue;
        const label =
          typeof f.label === "string" && f.label.trim()
            ? f.label.trim()
            : catalogForSource(labelKey);
        push(scopedLabelKey, label, "label", "form_fields", label);
        const helpText = typeof f.helpText === "string" ? f.helpText.trim() : "";
        if (helpText) {
          push(
            formScopedTranslationKey(selected.id, `${labelKey}_help`),
            helpText,
            "help",
            "form_fields",
            `${label} · Help text`,
          );
        }
        const placeholder = typeof f.placeholder === "string" ? f.placeholder.trim() : "";
        if (placeholder) {
          push(
            formScopedTranslationKey(selected.id, `${labelKey}_placeholder`),
            placeholder,
            "placeholder",
            "form_fields",
            `${label} · Placeholder`,
          );
        }
        if (type === "newsletter") {
          push(
            formScopedTranslationKey(selected.id, "newsletter_option_email"),
            catalogForSource("newsletter_option_email"),
            "option",
            "form_fields",
            "Newsletter · Email",
          );
          push(
            formScopedTranslationKey(selected.id, "newsletter_option_sms"),
            catalogForSource("newsletter_option_sms"),
            "option",
            "form_fields",
            "Newsletter · SMS",
          );
          push(
            formScopedTranslationKey(selected.id, "newsletter_option_whatsapp"),
            catalogForSource("newsletter_option_whatsapp"),
            "option",
            "form_fields",
            "Newsletter · WhatsApp",
          );
        }
        continue;
      }

      // Custom + nested CTI
      if (type === "company_tax_information") {
        const cfgRaw =
          f.companyTaxInformation &&
          typeof f.companyTaxInformation === "object" &&
          !Array.isArray(f.companyTaxInformation)
            ? (f.companyTaxInformation as Record<string, unknown>)
            : f;
        const countries = Array.isArray(cfgRaw.countries) ? cfgRaw.countries : [];
        for (const cr of countries) {
          if (!cr || typeof cr !== "object" || Array.isArray(cr)) continue;
          const country = cr as Record<string, unknown>;
          const nestedFields = Array.isArray(country.fields) ? country.fields : [];
          for (const nf of nestedFields) {
            if (!nf || typeof nf !== "object" || Array.isArray(nf)) continue;
            const nested = nf as Record<string, unknown>;
            if (nested.enabled === false) continue;
            const tk = ctiNestedFieldTranslationKey(nested);
            if (!tk || !isCustomFieldTranslationKey(tk)) continue;
            const label =
              typeof nested.label === "string" && nested.label.trim()
                ? nested.label.trim()
                : "Custom field";
            push(tk, label, "label", "form_fields", label);
            const helpText =
              typeof nested.helpText === "string" && nested.helpText.trim()
                ? nested.helpText.trim()
                : "";
            if (helpText) {
              push(`${tk}_help`, helpText, "help", "form_fields", `${label} · Help text`);
            }
            const placeholder =
              typeof nested.placeholder === "string" && nested.placeholder.trim()
                ? nested.placeholder.trim()
                : "";
            if (placeholder) {
              push(
                `${tk}_placeholder`,
                placeholder,
                "placeholder",
                "form_fields",
                `${label} · Placeholder`,
              );
            }
          }
        }
        continue;
      }

      if (!isCustomTranslatableFieldType(f.type)) continue;
      const tk =
        typeof f.translationKey === "string" ? f.translationKey.trim() : "";
      // Skip until Form Builder persists a stable key — do not invent one on read.
      if (!tk || !isCustomFieldTranslationKey(tk)) continue;
      const label =
        typeof f.label === "string" && f.label.trim() ? f.label.trim() : "Custom field";
      push(tk, label, "label", "form_fields", label);
      const helpText = typeof f.helpText === "string" ? f.helpText.trim() : "";
      if (helpText) {
        push(`${tk}_help`, helpText, "help", "form_fields", `${label} · Help text`);
      }
      const placeholder = typeof f.placeholder === "string" ? f.placeholder.trim() : "";
      if (placeholder) {
        push(
          `${tk}_placeholder`,
          placeholder,
          "placeholder",
          "form_fields",
          `${label} · Placeholder`,
        );
      }

      if (type === "select" || type === "radio" || type === "checkbox" || type === "dropdown") {
        // Only persisted option ids — never mint random ids during Settings load.
        const options: NormalizedOption[] = readPersistedFormOptions(f.options);
        options.forEach((opt, index) => {
          const stableKey = optionTranslationKey(tk, opt.id);
          const legacyKey = legacyOptionTranslationKey(tk, index);
          legacyOptionMigrations.push({ legacyKey, newKey: stableKey });
          push(stableKey, opt.text, "option", "form_fields", `${label} · Option`);
        });
      }
    }

    // Form chrome from storefront copy + defaults for this form type
    const headingKey = isCompany ? "b2b_company_heading" : "create_your_account";
    const descKey = isCompany ? "b2b_company_description" : "form_description";
    const heading =
      typeof selected.storefrontHeading === "string" && selected.storefrontHeading.trim()
        ? selected.storefrontHeading.trim()
        : catalogForSource(headingKey);
    const description =
      typeof selected.storefrontDescription === "string" &&
      selected.storefrontDescription.trim()
        ? selected.storefrontDescription.trim()
        : catalogForSource(descKey);
    push(formScopedTranslationKey(selected.id, headingKey), heading, "message", "form_chrome", heading);
    push(
      formScopedTranslationKey(selected.id, descKey),
      description,
      "message",
      "form_chrome",
      "Form description",
    );
    const submit =
      typeof selected.storefrontSubmitButtonText === "string" &&
      selected.storefrontSubmitButtonText.trim()
        ? selected.storefrontSubmitButtonText.trim()
        : catalogForSource("submit");
    push(formScopedTranslationKey(selected.id, "submit"), submit, "message", "form_chrome", "Submit button");
    for (const key of FORM_CHROME_ALWAYS) {
      push(key, catalogForSource(key), "message", "form_chrome", catalogForSource(key));
    }
    if (caps.multiStep) {
      for (const key of FORM_CHROME_MULTISTEP) {
        push(key, catalogForSource(key), "message", "form_chrome", catalogForSource(key));
      }
    }
  }

  pushMessageKeys(VALIDATION_CORE, "validation");
  if (selected) {
    const caps = detectFormEditorCapabilities(
      Array.isArray(selected.fields) ? (selected.fields as unknown[]) : [],
    );
    if (caps.hasDate) pushMessageKeys(VALIDATION_DATE, "validation");
    if (caps.hasFile) pushMessageKeys(VALIDATION_FILE, "validation");
    if (caps.hasCheckboxOptions) pushMessageKeys(VALIDATION_CHECKBOX, "validation");
    if (caps.hasPhone) pushMessageKeys(VALIDATION_PHONE, "validation");
  }
  pushMessageKeys(APPROVAL_KEYS, "approval");

  if (features.showAuthTabs) {
    pushMessageKeys(AUTH_KEYS, "auth", (key) => {
      if (AUTH_PASSWORD_KEYS.has(key) && !features.passwordCollectionAllowed) return false;
      return true;
    });
    if (features.passwordCollectionAllowed) {
      push("password", catalogForSource("password"), "label", "auth", catalogForSource("password"));
      push(
        "enter_password",
        catalogForSource("enter_password"),
        "placeholder",
        "auth",
        catalogForSource("enter_password"),
      );
    }
  }

  if (features.showCheckoutApprovalPopup) {
    pushMessageKeys(CHECKOUT_POPUP_KEYS, "checkout_popup");
  }

  if (features.showPriceVisibility) {
    pushMessageKeys(PRICE_VISIBILITY_KEYS, "price_visibility");
  }

  const sectionOrder: TranslationSectionId[] = [
    "form_fields",
    "form_chrome",
    "validation",
    "approval",
    "auth",
    "checkout_popup",
    "price_visibility",
  ];
  const sections = sectionOrder
    .map((id) => {
      const entryKeys = entries.filter((e) => e.section === id).map((e) => e.key);
      return { id, heading: SECTION_HEADINGS[id], entryKeys };
    })
    .filter((s) => s.entryKeys.length > 0);

  return {
    forms,
    selectedFormId: selected?.id ?? null,
    keys: entries.map((e) => e.key),
    sourceDefaultsEn,
    entries,
    sections,
    legacyOptionMigrations,
    catalogKeyCount: Object.keys(DEFAULT_TRANSLATIONS_EN).length,
    identityIssues,
  };
}

export function catalogDefaultsForLang(lang: string): Record<string, string> {
  const code = normalizeLangCode(lang) || "en";
  if (code === "en") return { ...DEFAULT_TRANSLATIONS_EN };
  return { ...DEFAULT_TRANSLATIONS_EN, ...(DEFAULT_TRANSLATIONS_BY_LANG[code] || {}) };
}

export { SECTION_HEADINGS };
