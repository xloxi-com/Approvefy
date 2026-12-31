/**
 * Admin translation editor helpers (client + server safe).
 * Distinguishes merchant overrides from inherited catalog/source fallbacks.
 */

import { normalizeLangCode } from "./languages";
import {
  TRANSLATION_SOURCES_PACK,
  applyTranslationKeyAliases,
  readPackValue,
} from "./translation-keys";
import { resolveLanguagePack, type TranslationPacks } from "./translation-resolver";

export type TranslationProgressStatus =
  | "translated"
  | "missing"
  | "needs_review"
  | "inherited"
  | "intentionally_empty";

export type TranslationProgress = {
  translated: number;
  missing: number;
  needsReview: number;
  inherited: number;
  intentionallyEmpty: number;
  total: number;
};

function trimStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function merchantPackFromStored(
  formTranslations: TranslationPacks | null | undefined,
  lang: string,
): Record<string, string> {
  const code = normalizeLangCode(lang);
  if (!code || code === TRANSLATION_SOURCES_PACK) return {};
  const pack = formTranslations?.[code];
  if (!pack || typeof pack !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(pack)) {
    if (typeof v === "string") out[k] = v;
  }
  return applyTranslationKeyAliases(out);
}

export function hydrateMerchantTranslationState(
  formTranslations: TranslationPacks | null | undefined,
  langs: Iterable<string>,
): TranslationPacks {
  const init: TranslationPacks = {};
  const sources = formTranslations?.[TRANSLATION_SOURCES_PACK];
  if (sources && typeof sources === "object") {
    init[TRANSLATION_SOURCES_PACK] = { ...sources };
  }
  for (const lang of langs) {
    const code = normalizeLangCode(lang);
    if (!code || code === TRANSLATION_SOURCES_PACK) continue;
    init[code] = merchantPackFromStored(formTranslations, code);
  }
  return init;
}

export function inheritedTranslationValue(opts: {
  key: string;
  lang: string;
  sourceLang: string;
  formTranslations: TranslationPacks;
  catalogEn: Record<string, string>;
  catalogByLang: Record<string, Record<string, string>>;
  sourceText?: string;
}): string {
  const resolved = resolveLanguagePack({
    formTranslations: opts.formTranslations,
    lang: opts.lang,
    sourceLang: opts.sourceLang,
    catalogEn: opts.catalogEn,
    catalogByLang: opts.catalogByLang,
  });
  return (
    readPackValue(resolved, opts.key) ||
    trimStr(opts.sourceText) ||
    trimStr(opts.catalogEn[opts.key]) ||
    ""
  );
}

export function classifyTranslationKey(opts: {
  key: string;
  lang: string;
  sourceLang: string;
  merchantPack: Record<string, string>;
  inheritedValue: string;
  sourceText: string;
  outdated?: boolean;
}): TranslationProgressStatus {
  const merchant = readPackValue(opts.merchantPack, opts.key);
  if (opts.outdated) return "needs_review";
  if (merchant) {
    if (
      normalizeLangCode(opts.lang) !== normalizeLangCode(opts.sourceLang) &&
      merchant === trimStr(opts.sourceText)
    ) {
      return "missing";
    }
    return "translated";
  }
  if (!trimStr(opts.sourceText) && !trimStr(opts.inheritedValue)) {
    return "intentionally_empty";
  }
  if (trimStr(opts.inheritedValue)) return "inherited";
  return "missing";
}

export function calculateTranslationProgress(opts: {
  keys: readonly string[];
  lang: string;
  sourceLang: string;
  merchantPack: Record<string, string>;
  inheritedPack: Record<string, string>;
  sourceByKey: Record<string, string>;
  outdatedKeys?: ReadonlySet<string> | readonly string[];
}): TranslationProgress {
  const outdated = opts.outdatedKeys
    ? opts.outdatedKeys instanceof Set
      ? opts.outdatedKeys
      : new Set(opts.outdatedKeys)
    : new Set<string>();
  const progress: TranslationProgress = {
    translated: 0,
    missing: 0,
    needsReview: 0,
    inherited: 0,
    intentionallyEmpty: 0,
    total: opts.keys.length,
  };
  for (const key of opts.keys) {
    const status = classifyTranslationKey({
      key,
      lang: opts.lang,
      sourceLang: opts.sourceLang,
      merchantPack: opts.merchantPack,
      inheritedValue: readPackValue(opts.inheritedPack, key),
      sourceText: opts.sourceByKey[key] || "",
      outdated: outdated.has(key),
    });
    if (status === "translated") progress.translated += 1;
    else if (status === "needs_review") progress.needsReview += 1;
    else if (status === "inherited") progress.inherited += 1;
    else if (status === "intentionally_empty") progress.intentionallyEmpty += 1;
    else progress.missing += 1;
  }
  return progress;
}

export function mergeResetDraftIntoPack(
  currentPack: Record<string, string>,
  draft: Record<string, string>,
): Record<string, string> {
  const next = { ...currentPack };
  for (const [key, value] of Object.entries(draft)) {
    const trimmed = trimStr(value);
    if (trimmed) next[key] = trimmed;
    else delete next[key];
  }
  return next;
}

export function sanitizeMerchantTranslationPacks(
  input: unknown,
): TranslationPacks {
  const out: TranslationPacks = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [rawLang, pack] of Object.entries(input as Record<string, unknown>)) {
    if (rawLang === TRANSLATION_SOURCES_PACK || normalizeLangCode(rawLang) === TRANSLATION_SOURCES_PACK) {
      if (pack && typeof pack === "object" && !Array.isArray(pack)) {
        const sources: Record<string, string> = {};
        for (const [k, v] of Object.entries(pack as Record<string, unknown>)) {
          if (typeof v === "string" && v.trim()) sources[k] = v;
        }
        out[TRANSLATION_SOURCES_PACK] = sources;
      }
      continue;
    }
    const lang = normalizeLangCode(rawLang);
    if (!lang || !pack || typeof pack !== "object" || Array.isArray(pack)) continue;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(pack as Record<string, unknown>)) {
      if (typeof v !== "string") continue;
      next[k] = v;
    }
    out[lang] = next;
  }
  return out;
}

export function publicPackWithAliases(pack: Record<string, string>): Record<string, string> {
  return applyTranslationKeyAliases(pack);
}
