/**
 * Centralized translation pack resolver (client + server safe).
 * Fallback: merchant override → locale catalog default → source language → English.
 * Catalogs are passed in — do not import `.server` modules here.
 */

import { normalizeLangCode } from "./locale-normalize";
import {
  FORM_SCOPED_CATALOG_KEYS,
  applyTranslationKeyAliases,
  canonicalTranslationKey,
  formScopedTranslationKey,
  readPackValue,
} from "./translation-keys";

export type TranslationPacks = Record<string, Record<string, string>>;

function trimStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/**
 * Resolve one language pack for storefront / Settings preview.
 * Stored blank merchant overrides stay empty and do not fall back.
 */
export function resolveLanguagePack(opts: {
  formTranslations: TranslationPacks;
  lang: string;
  sourceLang?: string;
  catalogByLang?: Record<string, Record<string, string>>;
  catalogEn: Record<string, string>;
  formId?: string | null;
}): Record<string, string> {
  const lang = normalizeLangCode(opts.lang) || "en";
  const sourceLang = normalizeLangCode(opts.sourceLang) || "en";
  const catalogEn = opts.catalogEn;
  const catalogByLang = opts.catalogByLang || {};

  const localeDefaults =
    lang === "en"
      ? catalogEn
      : { ...catalogEn, ...(catalogByLang[lang] || {}) };

  const sourceDefaults =
    sourceLang === "en"
      ? catalogEn
      : { ...catalogEn, ...(catalogByLang[sourceLang] || {}) };

  const out: Record<string, string> = { ...localeDefaults };
  for (const [k, v] of Object.entries(sourceDefaults)) {
    if (!trimStr(out[k]) && trimStr(v)) out[k] = v;
  }

  const overlayMerchant = (
    pack: Record<string, string> | undefined,
    fillOnly: boolean,
  ) => {
    if (!pack) return;
    const canonicalMerchant: Record<string, { key: string; value: string }> = {};
    for (const [rawKey, val] of Object.entries(pack)) {
      if (typeof val !== "string") continue;
      const trimmed = val.trim();
      const canonical = canonicalTranslationKey(rawKey) || rawKey;
      const existing = canonicalMerchant[canonical];
      if (existing && existing.key === canonical && rawKey !== canonical) continue;
      canonicalMerchant[canonical] = { key: rawKey, value: trimmed };
    }
    for (const [canonical, entry] of Object.entries(canonicalMerchant)) {
      if (fillOnly && (trimStr(out[canonical]) || trimStr(readPackValue(out, canonical)))) {
        continue;
      }
      // Explicit merchant values always win, including intentional matches with English or source copy.
      // A stored blank is an intentional empty override and must not fall back.
      out[canonical] = entry.value;
      if (entry.key !== canonical) out[entry.key] = entry.value;
    }
  };

  overlayMerchant(opts.formTranslations[lang], false);

  if (sourceLang !== lang) {
    const sourceMerchant = opts.formTranslations[sourceLang];
    overlayMerchant(sourceMerchant, true);
  }

  applyFormScopedMerchantOverlay(out, opts.formTranslations[lang], opts.formId);

  return applyTranslationKeyAliases(out);
}

function applyFormScopedMerchantOverlay(
  out: Record<string, string>,
  pack: Record<string, string> | undefined,
  formId?: string | null,
) {
  if (!pack || !formId) return;
  const identities = new Set<string>(FORM_SCOPED_CATALOG_KEYS);
  for (const key of FORM_SCOPED_CATALOG_KEYS) {
    identities.add(`${key}_help`);
    identities.add(`${key}_placeholder`);
  }
  for (const identity of identities) {
    const scoped = formScopedTranslationKey(formId, identity);
    if (!Object.prototype.hasOwnProperty.call(pack, scoped) && pack[scoped] == null) {
      const aliased = readPackValue(pack, scoped);
      if (!aliased) continue;
      out[identity] = aliased;
      const canonical = canonicalTranslationKey(identity) || identity;
      out[canonical] = aliased;
      continue;
    }
    if (typeof pack[scoped] !== "string") continue;
    const value = pack[scoped].trim();
    out[identity] = value;
    const canonical = canonicalTranslationKey(identity) || identity;
    out[canonical] = value;
  }
}

/**
 * In-memory cleanup of empty English values only.
 * Legitimate merchant overrides are never replaced by catalog copy.
 */
export function repairEnglishPackInMemory(
  formTranslations: TranslationPacks,
  opts: {
    defaultLanguage: string;
    catalogEn: Record<string, string>;
  },
): { formTranslations: TranslationPacks; changed: boolean } {
  void opts;
  const enBlock = { ...(formTranslations.en || {}) };

  let changed = false;
  for (const [k, v] of Object.entries(enBlock)) {
    const val = trimStr(v);
    if (!val) {
      delete enBlock[k];
      changed = true;
    }
  }

  if (!changed) return { formTranslations, changed: false };
  return {
    formTranslations: { ...formTranslations, en: enBlock },
    changed: true,
  };
}

/** Built-in defaults for reset of a language tab (catalog only). */
export function builtInDefaultsForLanguage(
  lang: string,
  catalogByLang: Record<string, Record<string, string>>,
  catalogEn: Record<string, string>,
): Record<string, string> {
  const code = normalizeLangCode(lang) || "en";
  if (code === "en") return { ...catalogEn };
  return { ...catalogEn, ...(catalogByLang[code] || {}) };
}
