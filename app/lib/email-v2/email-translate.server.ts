/**
 * DeepL drafts for email template copy — never called during customer delivery.
 */

import { normalizeLangCode } from "../locale-normalize";
import {
  getTranslationProviderStatus,
  translateTextsWithOfficialProvider,
  TranslationProviderError,
} from "../translation-provider.server";
import {
  EMAIL_TRANSLATABLE_FIELDS,
  protectLiquidTokens,
  readEmailSourceStrings,
  readEmailTranslationPacks,
  type EmailLocalePack,
  type EmailTranslatableField,
} from "./email-translations";
import type { EmailKind } from "./types";

export { getTranslationProviderStatus, TranslationProviderError };

/**
 * Build an editable translation draft for one email kind + target language.
 * Skips fields that already have manual translations unless forceMissingOnly is false
 * and the current value still equals the source (untranslated mirror).
 */
export async function buildEmailAutoTranslateDraft(opts: {
  kind: EmailKind;
  cas: Record<string, unknown>;
  targetLang: string;
  sourceLang?: string;
}): Promise<{
  draft: EmailLocalePack;
  translatedCount: number;
  skippedCount: number;
  targetLang: string;
}> {
  const targetLang = normalizeLangCode(opts.targetLang) || "";
  const sourceLang = normalizeLangCode(opts.sourceLang || "en") || "en";
  if (!targetLang) {
    throw new TranslationProviderError("unsupported_language", "Pick a target language.");
  }
  if (targetLang === sourceLang) {
    throw new TranslationProviderError(
      "unsupported_language",
      "Source and target languages are the same. Pick another language.",
    );
  }

  const status = getTranslationProviderStatus();
  if (!status.configured) {
    throw new TranslationProviderError("not_configured", status.message);
  }

  const source = readEmailSourceStrings(opts.cas, opts.kind);
  const existing = readEmailTranslationPacks(opts.cas, opts.kind)[targetLang] || {};
  const toTranslate: Record<string, string> = {};
  const restorers: Record<string, (t: string) => string> = {};

  for (const field of EMAIL_TRANSLATABLE_FIELDS) {
    const src = (source[field] || "").trim();
    if (!src) continue;
    const current = (existing[field] || "").trim();
    if (current && current !== src) continue; // preserve manual
    const { protectedText, restore } = protectLiquidTokens(src);
    toTranslate[field] = protectedText;
    restorers[field] = restore;
  }

  if (Object.keys(toTranslate).length === 0) {
    return {
      draft: { ...existing },
      translatedCount: 0,
      skippedCount: EMAIL_TRANSLATABLE_FIELDS.length,
      targetLang,
    };
  }

  const translated = await translateTextsWithOfficialProvider(
    toTranslate,
    targetLang,
    sourceLang,
  );

  const draft: EmailLocalePack = { ...existing };
  let translatedCount = 0;
  for (const field of Object.keys(translated) as EmailTranslatableField[]) {
    const raw = translated[field];
    if (typeof raw !== "string" || !raw.trim()) continue;
    draft[field] = restorers[field] ? restorers[field](raw) : raw;
    translatedCount += 1;
  }

  return {
    draft,
    translatedCount,
    skippedCount: EMAIL_TRANSLATABLE_FIELDS.length - translatedCount,
    targetLang,
  };
}
