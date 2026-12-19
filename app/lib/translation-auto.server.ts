/**
 * Auto-translate orchestration: pick missing/outdated keys, call DeepL, return draft only.
 */

import { normalizeLangCode } from "./locale-normalize";
import {
  builtInDefaultsForLanguage,
  resolveLanguagePack,
  type TranslationPacks,
} from "./translation-resolver";
import {
  getTranslationProviderStatus,
  translateTextsWithOfficialProvider,
  TranslationProviderError,
} from "./translation-provider.server";
import {
  DEFAULT_TRANSLATIONS_BY_LANG,
  DEFAULT_TRANSLATIONS_EN,
} from "./translations.server";

export { getTranslationProviderStatus, TranslationProviderError };

function trimStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/**
 * Keys that need translation for targetLang without overwriting manual merchant copy.
 * - Empty / missing → include
 * - Equals source text (never translated) → include
 * - Custom field still equal to English source → include
 * - Otherwise leave alone (manual)
 */
export function selectKeysForAutoTranslate(opts: {
  keys: readonly string[];
  targetLang: string;
  sourceLang: string;
  formTranslations: TranslationPacks;
  sourceStrings: Record<string, string>;
  /** Previous English/source snapshots — when source changed, mark outdated */
  sourceSnapshots?: Record<string, string>;
  outdatedKeys?: ReadonlySet<string> | readonly string[];
}): Record<string, string> {
  const targetLang = normalizeLangCode(opts.targetLang) || "en";
  const sourceLang = normalizeLangCode(opts.sourceLang) || "en";
  const targetBlock = opts.formTranslations[targetLang] || {};
  const snapshots = opts.sourceSnapshots || {};
  const outdatedSet = opts.outdatedKeys
    ? opts.outdatedKeys instanceof Set
      ? opts.outdatedKeys
      : new Set(opts.outdatedKeys)
    : null;
  const missing: Record<string, string> = {};

  for (const key of opts.keys) {
    const src = trimStr(opts.sourceStrings[key]);
    if (!src) continue;
    const current = trimStr(targetBlock[key]);
    const isCustom = key.startsWith("custom_field_");
    const snap = trimStr(snapshots[key]);
    const outdated = outdatedSet?.has(key) || Boolean(snap && snap !== src);
    const pollutedEn =
      targetLang === "en" &&
      !!current &&
      current === src &&
      trimStr(DEFAULT_TRANSLATIONS_EN[key]) !== current &&
      sourceLang !== "en";

    if (!current || pollutedEn || (isCustom && current === src && targetLang !== sourceLang)) {
      missing[key] = src;
      continue;
    }
    // Outdated rename: only refresh if value still equals old source (not a fresh manual edit).
    if (outdated) {
      if (!current || current === snap || current === src) {
        missing[key] = src;
      }
      continue;
    }
    // Still mirrors source language string exactly.
    if (targetLang !== sourceLang && current === src) {
      missing[key] = src;
    }
  }
  return missing;
}

export async function buildAutoTranslateDraft(opts: {
  keys: readonly string[];
  targetLang: string;
  sourceLang: string;
  formTranslations: TranslationPacks;
  sourceStrings: Record<string, string>;
  sourceSnapshots?: Record<string, string>;
  outdatedKeys?: ReadonlySet<string> | readonly string[];
}): Promise<{
  draft: Record<string, string>;
  translatedCount: number;
  skippedCount: number;
  targetLang: string;
}> {
  const targetLang = normalizeLangCode(opts.targetLang) || "en";
  const sourceLang = normalizeLangCode(opts.sourceLang) || "en";
  if (targetLang === sourceLang) {
    throw new TranslationProviderError(
      "unsupported_language",
      "Source and target languages are the same. Pick another language tab.",
    );
  }

  const missing = selectKeysForAutoTranslate(opts);
  if (Object.keys(missing).length === 0) {
    return {
      draft: {},
      translatedCount: 0,
      skippedCount: opts.keys.length,
      targetLang,
    };
  }

  const translated = await translateTextsWithOfficialProvider(missing, targetLang, sourceLang);
  return {
    draft: translated,
    translatedCount: Object.keys(translated).length,
    skippedCount: opts.keys.length - Object.keys(missing).length,
    targetLang,
  };
}

/** Reset draft for a language: catalog defaults + keep active custom source keys on English. */
export function buildResetLanguageDraft(opts: {
  targetLang: string;
  keys: readonly string[];
  sourceDefaultsEn: Record<string, string>;
}): Record<string, string> {
  const targetLang = normalizeLangCode(opts.targetLang) || "en";
  const catalog = builtInDefaultsForLanguage(
    targetLang,
    DEFAULT_TRANSLATIONS_BY_LANG,
    DEFAULT_TRANSLATIONS_EN,
  );
  const draft: Record<string, string> = {};
  for (const key of opts.keys) {
    if (key in catalog && trimStr(catalog[key])) {
      draft[key] = catalog[key].trim();
      continue;
    }
    if (targetLang === "en" && trimStr(opts.sourceDefaultsEn[key])) {
      draft[key] = opts.sourceDefaultsEn[key].trim();
    }
  }
  return draft;
}

/** Preview resolved pack (merchant draft overlay). */
export function previewResolvedPack(
  formTranslations: TranslationPacks,
  lang: string,
  sourceLang: string,
): Record<string, string> {
  return resolveLanguagePack({
    formTranslations,
    lang,
    sourceLang,
    catalogEn: DEFAULT_TRANSLATIONS_EN,
    catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
  });
}
