/**
 * Admin translation editor helpers (client + server safe).
 * Distinguishes merchant overrides from inherited catalog/source fallbacks.
 */

import { normalizeLangCode } from "./languages";
import {
  TRANSLATION_REVIEW_PACK,
  TRANSLATION_SOURCES_PACK,
  applyTranslationKeyAliases,
  formScopedCatalogIdentity,
  readPackValue,
  reviewSnapshotKey,
  translationKeyAliases,
} from "./translation-keys";
import { resolveLanguagePack, type TranslationPacks } from "./translation-resolver";
import {
  applyDiscoveredSourcePresentation,
  catalogTextForLang,
  isCustomizedFieldSource,
} from "./field-presentation";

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
  const review = formTranslations?.[TRANSLATION_REVIEW_PACK];
  if (review && typeof review === "object") {
    init[TRANSLATION_REVIEW_PACK] = { ...review };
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
  formId?: string | null;
}): string {
  const resolved = applyDiscoveredSourcePresentation(
    resolveLanguagePack({
      formTranslations: opts.formTranslations,
      lang: opts.lang,
      sourceLang: opts.sourceLang,
      catalogEn: opts.catalogEn,
      catalogByLang: opts.catalogByLang,
      formId: opts.formId,
    }),
    opts.key ? { [opts.key]: opts.sourceText || "" } : {},
    {
      lang: opts.lang,
      sourceLang: opts.sourceLang,
      formId: opts.formId,
      merchantPacks: opts.formTranslations,
      catalogEn: opts.catalogEn,
      catalogByLang: opts.catalogByLang,
    },
  );
  if (Object.prototype.hasOwnProperty.call(resolved, opts.key) && typeof resolved[opts.key] === "string") {
    return resolved[opts.key];
  }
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
  catalogEn?: Record<string, string>;
  catalogByLang?: Record<string, Record<string, string>>;
}): TranslationProgressStatus {
  const merchant =
    readPackValue(opts.merchantPack, opts.key) ||
    (formScopedCatalogIdentity(opts.key)
      ? readPackValue(opts.merchantPack, formScopedCatalogIdentity(opts.key) || "")
      : "");
  const hasBlankOverride =
    (Object.prototype.hasOwnProperty.call(opts.merchantPack, opts.key) &&
      !trimStr(opts.merchantPack[opts.key])) ||
    (formScopedCatalogIdentity(opts.key) &&
      Object.prototype.hasOwnProperty.call(
        opts.merchantPack,
        formScopedCatalogIdentity(opts.key) || "",
      ) &&
      !trimStr(opts.merchantPack[formScopedCatalogIdentity(opts.key) || ""]));
  if (opts.outdated) return "needs_review";
  const identity = formScopedCatalogIdentity(opts.key) || opts.key;
  const customized =
    Boolean(opts.catalogEn) &&
    isCustomizedFieldSource(
      identity,
      opts.sourceText,
      opts.catalogEn || {},
      opts.catalogByLang || {},
      opts.sourceLang,
    );
  const scopedMerchant = Object.prototype.hasOwnProperty.call(opts.merchantPack, opts.key)
    ? opts.merchantPack[opts.key]
    : null;
  if (customized && normalizeLangCode(opts.lang) === normalizeLangCode(opts.sourceLang)) {
    return trimStr(opts.sourceText) || trimStr(opts.inheritedValue) ? "inherited" : "intentionally_empty";
  }
  if (customized && normalizeLangCode(opts.lang) !== normalizeLangCode(opts.sourceLang)) {
    if (typeof scopedMerchant === "string" && !trimStr(scopedMerchant)) {
      return "intentionally_empty";
    }
    if (
      typeof scopedMerchant === "string" &&
      trimStr(scopedMerchant) &&
      opts.catalogEn &&
      trimStr(scopedMerchant) !==
        catalogTextForLang(
          identity,
          opts.lang,
          opts.catalogEn,
          opts.catalogByLang || {},
        )
    ) {
      return "translated";
    }
    return "missing";
  }
  if (hasBlankOverride) {
    return "intentionally_empty";
  }
  if (merchant) return "translated";
  if (!trimStr(opts.sourceText) && !trimStr(opts.inheritedValue)) {
    return "intentionally_empty";
  }
  if (
    normalizeLangCode(opts.lang) !== normalizeLangCode(opts.sourceLang) &&
    customized
  ) {
    return "missing";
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
  catalogEn?: Record<string, string>;
  catalogByLang?: Record<string, Record<string, string>>;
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
      inheritedValue:
        readPackValue(opts.inheritedPack, key) ||
        (formScopedCatalogIdentity(key)
          ? readPackValue(opts.inheritedPack, formScopedCatalogIdentity(key) || "")
          : ""),
      sourceText: opts.sourceByKey[key] || "",
      outdated: outdated.has(key),
      catalogEn: opts.catalogEn,
      catalogByLang: opts.catalogByLang,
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
  for (const key of Object.keys(draft)) {
    for (const alias of translationKeyAliases(key)) {
      delete next[alias];
    }
    delete next[key];
  }
  return next;
}

export function languageHasReviewSnapshots(
  formTranslations: TranslationPacks | null | undefined,
  lang: string,
): boolean {
  const review = formTranslations?.[TRANSLATION_REVIEW_PACK] || {};
  const prefix = `${normalizeLangCode(lang) || "en"}::`;
  return Object.keys(review).some((key) => key.startsWith(prefix));
}

export function readLanguageReviewSnapshots(
  formTranslations: TranslationPacks | null | undefined,
  lang: string,
): Record<string, string> {
  const review = formTranslations?.[TRANSLATION_REVIEW_PACK] || {};
  const legacy = formTranslations?.[TRANSLATION_SOURCES_PACK] || {};
  const code = normalizeLangCode(lang) || "en";
  const out: Record<string, string> = {};
  const prefix = `${code}::`;
  const hasLangReview = Object.keys(review).some((key) => key.startsWith(prefix));
  if (!hasLangReview) {
    for (const [k, v] of Object.entries(legacy)) {
      if (typeof v === "string" && v.trim() && !k.includes("::")) out[k] = v.trim();
    }
  }
  for (const [k, v] of Object.entries(review)) {
    if (typeof v !== "string" || !v.trim()) continue;
    if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v.trim();
  }
  return out;
}

/** Copy shared `_sources` into per-language `_review` before `_sources` is rewritten. */
export function migrateLegacyReviewSnapshots(
  formTranslations: TranslationPacks,
  langs: Iterable<string>,
): TranslationPacks {
  const legacy = formTranslations[TRANSLATION_SOURCES_PACK] || {};
  const review = { ...(formTranslations[TRANSLATION_REVIEW_PACK] || {}) };
  let changed = false;
  for (const lang of langs) {
    const code = normalizeLangCode(lang);
    if (!code || languageHasReviewSnapshots({ ...formTranslations, [TRANSLATION_REVIEW_PACK]: review }, code)) {
      continue;
    }
    for (const [key, value] of Object.entries(legacy)) {
      const text = trimStr(value);
      if (!key || key.includes("::") || !text) continue;
      review[reviewSnapshotKey(code, key)] = text;
      changed = true;
    }
  }
  if (!changed && formTranslations[TRANSLATION_REVIEW_PACK]) return formTranslations;
  return { ...formTranslations, [TRANSLATION_REVIEW_PACK]: review };
}

/**
 * Save-lifecycle review update: migrate legacy shared snapshots, write the
 * selected language, then refresh `_sources` for backward compatibility.
 */
export function applyTranslationReviewOnSave(opts: {
  formTranslations: TranslationPacks;
  langs: Iterable<string>;
  selectedLang: string;
  currentSources: Record<string, string>;
  skipKeys?: Iterable<string>;
}): TranslationPacks {
  const skip = new Set(opts.skipKeys || []);
  let next = migrateLegacyReviewSnapshots(opts.formTranslations, opts.langs);
  const selected = normalizeLangCode(opts.selectedLang) || "";
  if (selected) {
    const reviewSources: Record<string, string> = {};
    for (const [key, value] of Object.entries(opts.currentSources)) {
      if (skip.has(key)) continue;
      const text = trimStr(value);
      if (text) reviewSources[key] = text;
    }
    next = writeLanguageReviewSnapshots(next, selected, reviewSources);
  }
  const previousSources = { ...(next[TRANSLATION_SOURCES_PACK] || {}) };
  return {
    ...next,
    [TRANSLATION_SOURCES_PACK]: { ...previousSources, ...opts.currentSources },
  };
}

export function writeLanguageReviewSnapshots(
  formTranslations: TranslationPacks,
  lang: string,
  sources: Record<string, string>,
): TranslationPacks {
  const code = normalizeLangCode(lang) || "en";
  const previous = { ...(formTranslations[TRANSLATION_REVIEW_PACK] || {}) };
  for (const [key, value] of Object.entries(sources)) {
    const text = trimStr(value);
    if (!key || !text) continue;
    previous[reviewSnapshotKey(code, key)] = text;
  }
  return { ...formTranslations, [TRANSLATION_REVIEW_PACK]: previous };
}

export function isTranslationOutdated(opts: {
  key: string;
  lang: string;
  sourceText: string;
  formTranslations: TranslationPacks;
}): boolean {
  const source = trimStr(opts.sourceText);
  if (!source) return false;
  const snaps = readLanguageReviewSnapshots(opts.formTranslations, opts.lang);
  const snap = trimStr(snaps[opts.key]);
  return Boolean(snap && snap !== source);
}

export function mergeTranslationDocuments(
  latest: TranslationPacks,
  submitted: TranslationPacks,
): TranslationPacks {
  const out: TranslationPacks = { ...latest };
  for (const [lang, pack] of Object.entries(submitted || {})) {
    if (!pack || typeof pack !== "object") continue;
    if (lang === TRANSLATION_SOURCES_PACK || lang === TRANSLATION_REVIEW_PACK) {
      out[lang] = { ...(latest[lang] || {}), ...pack };
      continue;
    }
    out[lang] = { ...pack };
  }
  if (latest[TRANSLATION_SOURCES_PACK] && !submitted[TRANSLATION_SOURCES_PACK]) {
    out[TRANSLATION_SOURCES_PACK] = latest[TRANSLATION_SOURCES_PACK];
  }
  if (latest[TRANSLATION_REVIEW_PACK] && !submitted[TRANSLATION_REVIEW_PACK]) {
    out[TRANSLATION_REVIEW_PACK] = { ...latest[TRANSLATION_REVIEW_PACK] };
  }
  return out;
}

export function sanitizeMerchantTranslationPacks(
  input: unknown,
): TranslationPacks {
  const out: TranslationPacks = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [rawLang, pack] of Object.entries(input as Record<string, unknown>)) {
    if (
      rawLang === TRANSLATION_SOURCES_PACK ||
      rawLang === TRANSLATION_REVIEW_PACK ||
      normalizeLangCode(rawLang) === TRANSLATION_SOURCES_PACK
    ) {
      if (pack && typeof pack === "object" && !Array.isArray(pack)) {
        const sources: Record<string, string> = {};
        for (const [k, v] of Object.entries(pack as Record<string, unknown>)) {
          if (typeof v === "string" && v.trim()) sources[k] = v;
        }
        out[rawLang === TRANSLATION_REVIEW_PACK ? TRANSLATION_REVIEW_PACK : TRANSLATION_SOURCES_PACK] =
          sources;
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
