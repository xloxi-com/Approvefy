/**
 * Localize Form Builder field labels to the shop default language.
 * Built-in English labels (First Name, Company, …) become Prénom / Nom de l'entreprise, etc.
 */

import { normalizeLangCode } from "./languages";
import {
  DEFAULT_TRANSLATIONS_BY_LANG,
  DEFAULT_TRANSLATIONS_EN,
} from "./translations.server";
import {
  isBuiltinEnglishStorefrontDescription,
  isBuiltinEnglishStorefrontHeading,
} from "./storefront-form-copy.server";

/** Form field type → Form Translations / DEFAULT_TRANSLATIONS key. */
export const FORM_FIELD_TYPE_TO_TRANSLATION_KEY: Record<string, string> = {
  first_name: "first_name",
  last_name: "last_name",
  email: "email",
  password: "password",
  phone: "phone",
  company: "company",
  company_id: "company_id",
  tax_id: "tax_id",
  company_tax_information: "company_tax_information",
  address: "address",
  city: "city",
  state: "state",
  zip_code: "zip_code",
  country: "country",
  newsletter: "newsletter_label",
  heading: "heading",
};

/** English labels used in Form Builder seeds / type picker (including historical variants). */
const ENGLISH_LABEL_VARIANTS: Record<string, string[]> = {
  first_name: ["First Name"],
  last_name: ["Last Name"],
  email: ["Email", "E-mail"],
  password: ["Password"],
  phone: ["Phone", "Phone Number"],
  company: ["Company", "Company Name"],
  company_id: ["Company ID"],
  tax_id: ["Tax ID"],
  company_tax_information: ["Company Tax Information"],
  address: ["Address"],
  city: ["City"],
  state: ["State / Province"],
  zip_code: ["Zip / Postal Code"],
  country: ["Country"],
  newsletter: ["Subscribe to newsletter", "Newsletter subscription"],
  heading: ["Heading"],
  text: ["Text"],
  textarea: ["Text Area"],
  number: ["Number"],
  date: ["Date"],
  dropdown: ["Dropdown"],
  checkbox: ["Multiple Checkbox"],
  radio: ["Radio"],
  file_upload: ["File Upload"],
};

function normalizeType(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

export function isEnglishBuiltinFieldLabel(type: string, label: string): boolean {
  const t = String(label ?? "").trim();
  if (!t) return true;
  const variants = ENGLISH_LABEL_VARIANTS[normalizeType(type)] || [];
  if (variants.some((v) => v === t)) return true;
  const key = FORM_FIELD_TYPE_TO_TRANSLATION_KEY[normalizeType(type)];
  if (key && String(DEFAULT_TRANSLATIONS_EN[key] ?? "").trim() === t) return true;
  return false;
}

export function getBuiltinFieldLabelForLang(
  type: string,
  lang: string,
  overrides?: Record<string, string> | null,
): string {
  const normalized = normalizeType(type);
  const key = FORM_FIELD_TYPE_TO_TRANSLATION_KEY[normalized];
  const code = normalizeLangCode(lang) || "en";
  if (key) {
    const fromOverride = overrides?.[key];
    if (typeof fromOverride === "string" && fromOverride.trim()) return fromOverride.trim();
    const pack = DEFAULT_TRANSLATIONS_BY_LANG[code] || DEFAULT_TRANSLATIONS_EN;
    const localized = String(pack[key] ?? DEFAULT_TRANSLATIONS_EN[key] ?? "").trim();
    if (localized) return localized;
  }
  return ENGLISH_LABEL_VARIANTS[normalized]?.[0] || "New Field";
}

/** type → localized default label for the shop language (used when adding fields). */
export function buildBuiltinFieldLabelsMap(
  lang: string,
  overrides?: Record<string, string> | null,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const type of Object.keys(ENGLISH_LABEL_VARIANTS)) {
    out[type] = getBuiltinFieldLabelForLang(type, lang, overrides);
  }
  return out;
}

function sanitizeLangOverrides(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

export function resolveFormBuilderLabelOverrides(
  formTranslations: unknown,
  defaultLanguage: string,
): Record<string, string> {
  const code = normalizeLangCode(defaultLanguage) || "en";
  if (!formTranslations || typeof formTranslations !== "object" || Array.isArray(formTranslations)) {
    return {};
  }
  const block = (formTranslations as Record<string, unknown>)[code];
  return sanitizeLangOverrides(block);
}

/**
 * Replace English built-in labels with the shop default-language labels.
 * Leaves merchant-customized labels (e.g. "Names") unchanged.
 */
export function localizeFormFieldsForDefaultLanguage<
  T extends { type?: string; label?: string; helpText?: string; placeholder?: string },
>(
  fields: T[],
  lang: string,
  overrides?: Record<string, string> | null,
): { fields: T[]; changed: boolean } {
  const code = normalizeLangCode(lang) || "en";
  if (code === "en" || !Array.isArray(fields) || fields.length === 0) {
    return { fields, changed: false };
  }

  let changed = false;
  const next = fields.map((field) => {
    const type = normalizeType(field.type);
    const localizedLabel = getBuiltinFieldLabelForLang(type, code, overrides);
    let label = field.label;
    if (isEnglishBuiltinFieldLabel(type, String(field.label ?? ""))) {
      if (String(label ?? "").trim() !== localizedLabel) {
        label = localizedLabel;
        changed = true;
      }
    }

    const key = FORM_FIELD_TYPE_TO_TRANSLATION_KEY[type];
    let helpText = field.helpText;
    let placeholder = field.placeholder;
    if (key && overrides) {
      const helpKey = `${key}_help`;
      const phKey = `${key}_placeholder`;
      const helpOverride = overrides[helpKey];
      const phOverride = overrides[phKey];
      if (
        helpOverride &&
        (!String(helpText ?? "").trim() || isEnglishBuiltinFieldLabel(type, String(helpText)))
      ) {
        // help is free text — only fill when empty
        if (!String(helpText ?? "").trim()) {
          helpText = helpOverride;
          changed = true;
        }
      }
      if (phOverride && !String(placeholder ?? "").trim()) {
        placeholder = phOverride;
        changed = true;
      }
    }

    if (label === field.label && helpText === field.helpText && placeholder === field.placeholder) {
      return field;
    }
    return { ...field, label, helpText, placeholder };
  });

  return { fields: next, changed };
}

export function localizeStorefrontCopyForDefaultLanguage(
  opts: {
    formType: string | null | undefined;
    heading: string;
    description: string;
    submitButtonText: string;
  },
  lang: string,
  overrides?: Record<string, string> | null,
): { heading: string; description: string; submitButtonText: string; changed: boolean } {
  const code = normalizeLangCode(lang) || "en";
  if (code === "en") {
    return {
      heading: opts.heading,
      description: opts.description,
      submitButtonText: opts.submitButtonText,
      changed: false,
    };
  }

  const pack = DEFAULT_TRANSLATIONS_BY_LANG[code] || DEFAULT_TRANSLATIONS_EN;
  const isCompany = String(opts.formType || "").trim().toLowerCase() === "company";
  const headingKey = isCompany ? "b2b_company_heading" : "create_your_account";
  const descKey = isCompany ? "b2b_company_description" : "form_description";

  let heading = opts.heading;
  let description = opts.description;
  let submitButtonText = opts.submitButtonText;
  let changed = false;

  if (isBuiltinEnglishStorefrontHeading(heading, opts.formType) || !String(heading || "").trim()) {
    const next = (overrides?.[headingKey] || pack[headingKey] || heading || "").trim();
    if (next && next !== heading) {
      heading = next;
      changed = true;
    }
  }
  if (
    isBuiltinEnglishStorefrontDescription(description, opts.formType) ||
    !String(description || "").trim()
  ) {
    const next = (overrides?.[descKey] || pack[descKey] || description || "").trim();
    if (next && next !== description) {
      description = next;
      changed = true;
    }
  }
  if (!String(submitButtonText || "").trim()) {
    const next = (overrides?.submit || pack.submit || "").trim();
    if (next) {
      submitButtonText = next;
      changed = true;
    }
  }

  return { heading, description, submitButtonText, changed };
}
