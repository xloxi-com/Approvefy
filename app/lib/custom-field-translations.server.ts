/**
 * Server: sync Form Builder labels + form details into AppSettings.formTranslations
 * under the shop default language (and English source for auto-translate).
 */

import prisma from "../db.server";
import { invalidateCache, shopKey } from "./cache.server";
import {
  BUILTIN_TRANSLATION_FIELD_TYPES,
  collectCustomFieldTranslationEntries,
  customFieldEntriesToEnglishDefaults,
  type CustomFieldTranslationEntry,
} from "./custom-field-translations";
import { normalizeLangCode } from "./languages";
import {
  defaultStorefrontDescriptionForFormType,
  defaultStorefrontHeadingForFormType,
  STOREFRONT_FORM_DEFAULTS_EN,
} from "./storefront-form-defaults";
import { translateBatch } from "./translate.server";
import {
  DEFAULT_TRANSLATIONS_BY_LANG,
  DEFAULT_TRANSLATIONS_EN,
} from "./translations.server";

export {
  BUILTIN_TRANSLATION_FIELD_TYPES,
  collectCustomFieldTranslationEntries,
  customFieldEntriesToEnglishDefaults,
  ensureFieldTranslationKey,
  isCustomFieldTranslationKey,
  isCustomTranslatableFieldType,
  newCustomFieldTranslationKey,
} from "./custom-field-translations";
export type { CustomFieldTranslationEntry } from "./custom-field-translations";

/** Built-in form field type → Form Translations key for the label. */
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
  city: "city",
  state: "state",
  zip_code: "zip_code",
  country: "country",
  newsletter: "newsletter_label",
};

function sanitizeFormTranslations(input: unknown): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const code = normalizeLangCode(k);
    if (!code || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const block: Record<string, string> = {};
    for (const [tk, tv] of Object.entries(v as Record<string, unknown>)) {
      if (typeof tv === "string") block[tk] = tv;
    }
    out[code] = block;
  }
  return out;
}

function enabledLanguageCodes(languageOptions: unknown): string[] {
  if (!Array.isArray(languageOptions)) return ["en"];
  const codes: string[] = [];
  for (const row of languageOptions) {
    if (!row || typeof row !== "object") continue;
    const code = normalizeLangCode((row as { code?: string }).code);
    if (code && !codes.includes(code)) codes.push(code);
  }
  if (!codes.includes("en")) codes.unshift("en");
  return codes.length ? codes : ["en"];
}

function normalizeFieldType(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

/**
 * Collect built-in field labels / help / placeholders from form fields JSON.
 */
export function collectBuiltinFieldTranslationDefaults(
  fields: unknown[],
): Record<string, string> {
  const defaults: Record<string, string> = {};
  if (!Array.isArray(fields)) return defaults;

  for (const raw of fields) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    const type = normalizeFieldType(f.type);
    if (!type || !BUILTIN_TRANSLATION_FIELD_TYPES.has(type)) continue;
    const labelKey = BUILTIN_TYPE_TO_LABEL_KEY[type] || type;
    const label = typeof f.label === "string" ? f.label.trim() : "";
    if (label) defaults[labelKey] = label;

    const helpText = typeof f.helpText === "string" ? f.helpText.trim() : "";
    if (helpText) defaults[`${labelKey}_help`] = helpText;

    const placeholder = typeof f.placeholder === "string" ? f.placeholder.trim() : "";
    if (placeholder) defaults[`${labelKey}_placeholder`] = placeholder;
  }
  return defaults;
}

/**
 * Load custom-field translation entries from all forms for a shop.
 */
export async function loadShopCustomFieldTranslationEntries(
  shop: string,
): Promise<CustomFieldTranslationEntry[]> {
  const forms = await prisma.formConfig.findMany({
    where: { shop },
    select: { fields: true },
  });
  const byKey = new Map<string, CustomFieldTranslationEntry>();
  for (const form of forms) {
    const entries = collectCustomFieldTranslationEntries(
      Array.isArray(form.fields) ? (form.fields as unknown[]) : [],
    );
    for (const e of entries) {
      if (!byKey.has(e.key)) byKey.set(e.key, e);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => a.label.localeCompare(b.label));
}

function applySourceDefaultsToLang(
  formTranslations: Record<string, Record<string, string>>,
  lang: string,
  sourceDefaults: Record<string, string>,
): { changed: boolean; keysChanged: Set<string> } {
  if (!formTranslations[lang]) formTranslations[lang] = {};
  let changed = false;
  const keysChanged = new Set<string>();
  const locPack = lang === "en" ? DEFAULT_TRANSLATIONS_EN : DEFAULT_TRANSLATIONS_BY_LANG[lang] || {};
  for (const [key, val] of Object.entries(sourceDefaults)) {
    const existing = String(formTranslations[lang][key] ?? "").trim();
    // Never overwrite merchant manual Form Translations — only seed empty keys.
    if (existing) continue;

    let next = val;
    // Do not pollute non-English packs with English built-in defaults from Form Builder.
    if (lang !== "en") {
      const enDefault = String(DEFAULT_TRANSLATIONS_EN[key] ?? "").trim();
      if (enDefault && String(val).trim() === enDefault) {
        const locDefault = String(locPack[key] ?? "").trim();
        if (locDefault) next = locDefault;
      }
      if (
        key === "submit" &&
        String(val).trim() === STOREFRONT_FORM_DEFAULTS_EN.submit_button_text.trim()
      ) {
        const locSubmit = String(locPack.submit ?? "").trim();
        if (locSubmit) next = locSubmit;
      }
    }
    const trimmedNext = String(next ?? "").trim();
    if (!trimmedNext) continue;
    formTranslations[lang][key] = trimmedNext;
    changed = true;
    keysChanged.add(key);
  }
  return { changed, keysChanged };
}

async function autoFillOtherLanguages(
  formTranslations: Record<string, Record<string, string>>,
  sourceDefaults: Record<string, string>,
  sourceLang: string,
  otherLangs: string[],
): Promise<boolean> {
  let changed = false;
  for (const lang of otherLangs) {
    if (!formTranslations[lang]) formTranslations[lang] = {};
    const missing: Record<string, string> = {};
    for (const [key, srcVal] of Object.entries(sourceDefaults)) {
      const current = formTranslations[lang][key];
      const empty = current == null || String(current).trim() === "";
      // Only fill missing — do not overwrite manual translations in other languages.
      if (empty) {
        missing[key] = srcVal;
      }
    }
    if (Object.keys(missing).length === 0) continue;

    try {
      const translated = await translateBatch(missing, lang, sourceLang);
      for (const [key, val] of Object.entries(translated)) {
        const text = String(val ?? "").trim();
        formTranslations[lang][key] = text || missing[key];
      }
      changed = true;
    } catch (err) {
      console.warn(
        `[Approvefy] Auto-translate form builder copy to ${lang} failed; seeding source:`,
        err instanceof Error ? err.message : err,
      );
      for (const [key, srcVal] of Object.entries(missing)) {
        formTranslations[lang][key] = srcVal;
      }
      changed = true;
    }
  }
  return changed;
}

/**
 * When Form Builder source language is not English, keep `formTranslations.en` as real English:
 * - never copy non-English labels into `.en`
 * - restore builtins polluted with source-language text
 * - translate custom / changed source labels into English when EN is missing or polluted
 */
async function syncEnglishFromNonEnglishSource(
  formTranslations: Record<string, Record<string, string>>,
  sourceDefaults: Record<string, string>,
  sourceLang: string,
): Promise<{ changed: boolean; keysChanged: Set<string> }> {
  if (!formTranslations.en) formTranslations.en = {};
  const enBlock = formTranslations.en;
  const sourcePack = DEFAULT_TRANSLATIONS_BY_LANG[sourceLang] || {};
  let changed = false;
  const keysChanged = new Set<string>();
  const toTranslate: Record<string, string> = {};

  for (const [key, srcVal] of Object.entries(sourceDefaults)) {
    const currentEn = String(enBlock[key] ?? "").trim();
    const builtinEn = String(DEFAULT_TRANSLATIONS_EN[key] ?? "").trim();
    const builtinSrc = String(sourcePack[key] ?? "").trim();
    const polluted =
      !!currentEn &&
      (currentEn === srcVal ||
        (!!builtinSrc && currentEn === builtinSrc && !!builtinEn && currentEn !== builtinEn));

    if (currentEn && !polluted) continue;

    // Source matches that language's built-in → use English built-in.
    if (builtinEn && (!builtinSrc || srcVal === builtinSrc)) {
      if (enBlock[key] !== builtinEn) {
        enBlock[key] = builtinEn;
        changed = true;
        keysChanged.add(key);
      }
      continue;
    }

    // Source already English (unlikely but safe).
    if (builtinEn && srcVal === builtinEn) {
      if (enBlock[key] !== builtinEn) {
        enBlock[key] = builtinEn;
        changed = true;
        keysChanged.add(key);
      }
      continue;
    }

    // Custom / renamed label in source language → translate into English.
    toTranslate[key] = srcVal;
  }

  if (Object.keys(toTranslate).length === 0) {
    return { changed, keysChanged };
  }

  try {
    const translated = await translateBatch(toTranslate, "en", sourceLang);
    for (const [key, val] of Object.entries(translated)) {
      const text = String(val ?? "").trim() || toTranslate[key];
      if (enBlock[key] !== text) {
        enBlock[key] = text;
        changed = true;
        keysChanged.add(key);
      }
    }
  } catch (err) {
    console.warn(
      "[Approvefy] Auto-translate form builder copy to en failed; seeding English builtins:",
      err instanceof Error ? err.message : err,
    );
    for (const [key, srcVal] of Object.entries(toTranslate)) {
      const fallback = String(DEFAULT_TRANSLATIONS_EN[key] ?? "").trim() || srcVal;
      if (enBlock[key] !== fallback) {
        enBlock[key] = fallback;
        changed = true;
        keysChanged.add(key);
      }
    }
  }

  return { changed, keysChanged };
}

/**
 * After form save: write Form Builder labels + form details into
 * formTranslations[defaultLanguage], keep English as English, then fill other langs if empty.
 */
export async function syncFormBuilderTranslationsAfterFormSave(
  shop: string,
  opts: {
    fields: unknown[];
    formType?: string | null;
    /** Normalized DB values: null = default, "" = hide, else custom. */
    storefrontHeading?: string | null;
    storefrontDescription?: string | null;
    storefrontSubmitButtonText?: string | null;
  },
): Promise<void> {
  const settings = await prisma.appSettings.findUnique({
    where: { shop },
    select: { formTranslations: true, languageOptions: true, defaultLanguage: true },
  });

  const defaultLang = normalizeLangCode(settings?.defaultLanguage) || "en";
  const formTranslations = sanitizeFormTranslations(settings?.formTranslations);

  const sourceDefaults: Record<string, string> = {
    ...collectBuiltinFieldTranslationDefaults(opts.fields),
    ...customFieldEntriesToEnglishDefaults(collectCustomFieldTranslationEntries(opts.fields)),
  };

  const formType = (opts.formType || "").trim().toLowerCase();
  const isCompany = formType === "company";

  if (opts.storefrontHeading !== "") {
    const heading =
      typeof opts.storefrontHeading === "string" && opts.storefrontHeading.trim()
        ? opts.storefrontHeading.trim()
        : defaultStorefrontHeadingForFormType(opts.formType);
    sourceDefaults[isCompany ? "b2b_company_heading" : "create_your_account"] = heading;
  }
  if (opts.storefrontDescription !== "") {
    const description =
      typeof opts.storefrontDescription === "string" && opts.storefrontDescription.trim()
        ? opts.storefrontDescription.trim()
        : defaultStorefrontDescriptionForFormType(opts.formType);
    sourceDefaults[isCompany ? "b2b_company_description" : "form_description"] = description;
  }
  // Only seed submit when the form actually sent a value (or explicit empty → skip).
  // Avoid load-time sync forcing "Submit" over merchant Form Translations.
  if (typeof opts.storefrontSubmitButtonText === "string") {
    const submit = opts.storefrontSubmitButtonText.trim();
    if (submit) sourceDefaults.submit = submit;
  }

  if (Object.keys(sourceDefaults).length === 0) return;

  // Primary: shop default language (Form Builder working language).
  const { changed: defChanged } = applySourceDefaultsToLang(
    formTranslations,
    defaultLang,
    sourceDefaults,
  );
  let changed = defChanged;

  if (defaultLang === "en") {
    // English is the source — already applied above.
  } else {
    // Do NOT copy French/etc. labels into `.en` — keep / repair real English.
    const enResult = await syncEnglishFromNonEnglishSource(
      formTranslations,
      sourceDefaults,
      defaultLang,
    );
    changed = changed || enResult.changed;
  }

  const fillLangs = enabledLanguageCodes(settings?.languageOptions).filter(
    (c) => c !== defaultLang && c !== "en",
  );

  // Prefer English as auto-translate source when available; fall back to default language.
  const englishSource: Record<string, string> = {};
  const enBlock = formTranslations.en || {};
  for (const key of Object.keys(sourceDefaults)) {
    const enVal = String(enBlock[key] ?? "").trim();
    englishSource[key] = enVal || sourceDefaults[key];
  }

  const filled = await autoFillOtherLanguages(
    formTranslations,
    englishSource,
    "en",
    fillLangs,
  );
  changed = changed || filled;

  if (!changed) return;

  await prisma.appSettings.upsert({
    where: { shop },
    create: {
      shop,
      defaultLanguage: defaultLang,
      formTranslations: formTranslations as never,
      languageOptions: (settings?.languageOptions as never) ?? undefined,
    },
    update: {
      formTranslations: formTranslations as never,
      updatedAt: new Date(),
    },
  });
  invalidateCache(shopKey(shop, "appSettings"));
}

/**
 * @deprecated Prefer syncFormBuilderTranslationsAfterFormSave (includes form details + builtins).
 */
export async function syncCustomFieldTranslationsAfterFormSave(
  shop: string,
  fields: unknown[],
): Promise<void> {
  await syncFormBuilderTranslationsAfterFormSave(shop, { fields });
}
