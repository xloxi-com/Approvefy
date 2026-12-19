/**
 * Email Template V2 translations — separate from formTranslations / registration UI.
 * Stored on CAS as approveEmailTranslations / rejectEmailTranslations.
 */

import { normalizeLangCode } from "../locale-normalize";
import { INTENTIONAL_EMPTY_EMAIL_COPY, isIntentionalEmptyEmailCopy } from "./empty-copy";
import type { EmailKind } from "./types";

export const EMAIL_TRANSLATABLE_FIELDS = [
  "subject",
  "preheader",
  "headerTitle",
  "bodyHtml",
  "buttonText",
  "footerText",
  "copyright",
] as const;

export type EmailTranslatableField = (typeof EMAIL_TRANSLATABLE_FIELDS)[number];

export type EmailLocalePack = Partial<Record<EmailTranslatableField, string>>;

/** lang → field → string */
export type EmailTranslationPacks = Record<string, EmailLocalePack>;

const CAS_FIELD_BY_KEY: Record<
  EmailTranslatableField,
  { approval: string; rejection: string }
> = {
  subject: { approval: "approveEmailSubject", rejection: "rejectEmailSubject" },
  preheader: { approval: "approveEmailPreheader", rejection: "rejectEmailPreheader" },
  headerTitle: { approval: "approveEmailHeaderTitle", rejection: "rejectEmailHeaderTitle" },
  bodyHtml: { approval: "approveEmailBody", rejection: "rejectEmailBody" },
  buttonText: { approval: "approveEmailButtonText", rejection: "rejectEmailButtonText" },
  footerText: { approval: "approveEmailFooterText", rejection: "rejectEmailFooterText" },
  copyright: { approval: "approveEmailCopyright", rejection: "rejectEmailCopyright" },
};

export function emailTranslationsKey(kind: EmailKind): string {
  return kind === "approval" ? "approveEmailTranslations" : "rejectEmailTranslations";
}

export function readEmailTranslationPacks(
  cas: Record<string, unknown>,
  kind: EmailKind,
): EmailTranslationPacks {
  const raw = cas[emailTranslationsKey(kind)];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: EmailTranslationPacks = {};
  for (const [langRaw, pack] of Object.entries(raw as Record<string, unknown>)) {
    const lang = normalizeLangCode(langRaw);
    if (!lang || !pack || typeof pack !== "object" || Array.isArray(pack)) continue;
    const next: EmailLocalePack = {};
    for (const field of EMAIL_TRANSLATABLE_FIELDS) {
      const v = (pack as Record<string, unknown>)[field];
      if (typeof v !== "string") continue;
      if (isIntentionalEmptyEmailCopy(v) || v.trim()) next[field] = v;
    }
    if (Object.keys(next).length) out[lang] = next;
  }
  return out;
}

/** Source (base) strings from CAS primary fields — used as DeepL source. */
export function readEmailSourceStrings(
  cas: Record<string, unknown>,
  kind: EmailKind,
): Record<EmailTranslatableField, string> {
  const side = kind === "approval" ? "approval" : "rejection";
  const out = {} as Record<EmailTranslatableField, string>;
  for (const field of EMAIL_TRANSLATABLE_FIELDS) {
    const key = CAS_FIELD_BY_KEY[field][side];
    const v = cas[key];
    out[field] = typeof v === "string" ? v : "";
  }
  return out;
}

/**
 * Overlay locale pack onto CAS primary fields for rendering/send.
 * Does not mutate branding or design ids. Empty pack fields keep base.
 */
export function applyEmailLocaleToCas(
  cas: Record<string, unknown>,
  kind: EmailKind,
  locale: string | null | undefined,
  defaultLanguage: string | null | undefined,
): Record<string, unknown> {
  const preferred = normalizeLangCode(locale || "") || "";
  const fallback = normalizeLangCode(defaultLanguage || "") || "en";
  const lang = preferred || fallback;
  if (!lang || lang === fallback) {
    // Still allow overlay when preferred equals fallback but a pack exists
    // (merchant may store default-lang edits only in base fields).
  }

  const packs = readEmailTranslationPacks(cas, kind);
  const pack = packs[lang] || (preferred && preferred !== fallback ? packs[fallback] : undefined);
  if (!pack || !Object.keys(pack).length) return cas;

  const side = kind === "approval" ? "approval" : "rejection";
  const next = { ...cas };
  for (const field of EMAIL_TRANSLATABLE_FIELDS) {
    const translated = pack[field];
    if (typeof translated !== "string") continue;
    if (isIntentionalEmptyEmailCopy(translated)) {
      next[CAS_FIELD_BY_KEY[field][side]] = INTENTIONAL_EMPTY_EMAIL_COPY;
      continue;
    }
    const trimmed = translated.trim();
    if (!trimmed) continue;
    next[CAS_FIELD_BY_KEY[field][side]] = trimmed;
  }
  return next;
}

export function writeEmailLocalePack(
  cas: Record<string, unknown>,
  kind: EmailKind,
  locale: string,
  pack: EmailLocalePack,
): Record<string, unknown> {
  const lang = normalizeLangCode(locale);
  if (!lang) return cas;
  const packs = { ...readEmailTranslationPacks(cas, kind) };
  const cleaned: EmailLocalePack = {};
  for (const field of EMAIL_TRANSLATABLE_FIELDS) {
    const v = pack[field];
    if (typeof v !== "string") continue;
    if (isIntentionalEmptyEmailCopy(v) || v.trim()) cleaned[field] = v;
  }
  if (Object.keys(cleaned).length) packs[lang] = cleaned;
  else delete packs[lang];
  return { ...cas, [emailTranslationsKey(kind)]: packs };
}

/** Prefer registration customData.language, then default language. */
export function resolveEmailLocale(opts: {
  registrationLanguage?: string | null;
  defaultLanguage?: string | null;
  activeLanguages?: readonly string[];
}): string {
  const active = new Set(
    (opts.activeLanguages || []).map((c) => normalizeLangCode(c)).filter(Boolean),
  );
  const preferred = normalizeLangCode(opts.registrationLanguage || "");
  if (preferred && (active.size === 0 || active.has(preferred))) return preferred;
  const fallback = normalizeLangCode(opts.defaultLanguage || "") || "en";
  if (active.size === 0 || active.has(fallback)) return fallback;
  return [...active][0] || "en";
}

/**
 * Protect Liquid-like tokens from DeepL mutation.
 * Supports {{ }}, (( )), [[ ]].
 */
export function protectLiquidTokens(text: string): {
  protectedText: string;
  restore: (translated: string) => string;
} {
  const tokens: string[] = [];
  const protectedText = text.replace(
    /(\{\{[\s\S]*?\}\}|\(\([\s\S]*?\)\)|\[\[[\S\s]*?\]\])/g,
    (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `__APPROVEFY_LIQUID_${idx}__`;
    },
  );
  return {
    protectedText,
    restore: (translated: string) => {
      let out = translated;
      for (let i = 0; i < tokens.length; i++) {
        out = out.replaceAll(`__APPROVEFY_LIQUID_${i}__`, tokens[i]);
        // DeepL sometimes alters underscores/spacing
        out = out.replace(
          new RegExp(`__\\s*APPROVEFY\\s*_\\s*LIQUID\\s*_\\s*${i}\\s*__`, "gi"),
          tokens[i],
        );
      }
      return out;
    },
  };
}
