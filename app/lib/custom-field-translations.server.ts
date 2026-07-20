/**
 * Server: sync custom field labels into AppSettings.formTranslations + auto-translate.
 */

import prisma from "../db.server";
import { invalidateCache, shopKey } from "./cache.server";
import {
  collectCustomFieldTranslationEntries,
  customFieldEntriesToEnglishDefaults,
  type CustomFieldTranslationEntry,
} from "./custom-field-translations";
import { normalizeLangCode } from "./languages";
import { translateBatch } from "./translate.server";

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

/**
 * After form save: write English labels into formTranslations and auto-fill
 * empty translations for other enabled languages.
 */
export async function syncCustomFieldTranslationsAfterFormSave(
  shop: string,
  fields: unknown[],
): Promise<void> {
  const entries = collectCustomFieldTranslationEntries(fields);
  if (entries.length === 0) return;

  const englishDefaults = customFieldEntriesToEnglishDefaults(entries);
  const settings = await prisma.appSettings.findUnique({
    where: { shop },
    select: { formTranslations: true, languageOptions: true },
  });

  const formTranslations = sanitizeFormTranslations(settings?.formTranslations);
  if (!formTranslations.en) formTranslations.en = {};

  let changed = false;
  for (const [key, enVal] of Object.entries(englishDefaults)) {
    if (formTranslations.en[key] !== enVal) {
      formTranslations.en[key] = enVal;
      changed = true;
    }
  }

  const langs = enabledLanguageCodes(settings?.languageOptions).filter((c) => c !== "en");
  for (const lang of langs) {
    if (!formTranslations[lang]) formTranslations[lang] = {};
    const missing: Record<string, string> = {};
    for (const [key, enVal] of Object.entries(englishDefaults)) {
      const current = formTranslations[lang][key];
      if (current == null || String(current).trim() === "") {
        missing[key] = enVal;
      }
    }
    if (Object.keys(missing).length === 0) continue;

    try {
      const translated = await translateBatch(missing, lang, "en");
      for (const [key, val] of Object.entries(translated)) {
        const text = String(val ?? "").trim();
        formTranslations[lang][key] = text || missing[key];
      }
      changed = true;
    } catch (err) {
      console.warn(
        `[Approvefy] Auto-translate custom fields to ${lang} failed; seeding English:`,
        err instanceof Error ? err.message : err,
      );
      for (const [key, enVal] of Object.entries(missing)) {
        formTranslations[lang][key] = enVal;
      }
      changed = true;
    }
  }

  if (!changed) return;

  await prisma.appSettings.upsert({
    where: { shop },
    create: {
      shop,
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
