/**
 * Single effective-content contract for editor, preview, and outbound render.
 *
 * Storage meanings on CAS / translation packs:
 * - missing / ""  → uninitialized → built-in default (Reset clears to this)
 * - INTENTIONAL_EMPTY_EMAIL_COPY → merchant cleared the field → render empty
 * - any other string → merchant override
 */
import {
  builtinEmailCopy,
  classicApprovalEmailCopy,
  isUncustomizedEmailField,
  type EmailCopyField,
} from "./default-copy";
import { applyEmailLocaleToCas, readEmailTranslationPacks } from "./email-translations";
import { resolveEmailBranding } from "./branding";
import { INTENTIONAL_EMPTY_EMAIL_COPY, isIntentionalEmptyEmailCopy } from "./empty-copy";
import { htmlToPlainText, isSimpleEmailRichHtml } from "./sanitize";
import type { EmailKind } from "./types";

export { INTENTIONAL_EMPTY_EMAIL_COPY, isIntentionalEmptyEmailCopy } from "./empty-copy";

export type EffectiveFieldSource = "override" | "builtin" | "empty";

export type EffectiveEmailField = {
  /** Value the merchant sees and that preview/send will use (before liquid). */
  value: string;
  /** True when a merchant-authored override is stored (including intentional empty). */
  isOverride: boolean;
  source: EffectiveFieldSource;
};

export type EffectiveEmailContent = {
  subject: EffectiveEmailField;
  heading: EffectiveEmailField;
  message: EffectiveEmailField;
  buttonText: EffectiveEmailField;
  buttonUrl: EffectiveEmailField;
  footer: EffectiveEmailField;
  /** Notification-specific footer stored on CAS (may still equal builtin). */
  hasNotificationFooter: boolean;
  /** Custom CTA URL distinct from the built-in destination. */
  hasCustomButtonUrl: boolean;
};

function casRecord(cas: unknown): Record<string, unknown> {
  return cas && typeof cas === "object" && !Array.isArray(cas)
    ? (cas as Record<string, unknown>)
    : {};
}

function readString(o: Record<string, unknown>, key: string): string {
  const v = o[key];
  return typeof v === "string" ? v.trim() : "";
}

function prefixFor(kind: EmailKind): "approveEmail" | "rejectEmail" {
  return kind === "approval" ? "approveEmail" : "rejectEmail";
}

const FIELD_TO_CAS: Record<
  Exclude<EmailCopyField, "footer">,
  "Subject" | "HeaderTitle" | "Body" | "ButtonText" | "ButtonUrl"
> = {
  subject: "Subject",
  heading: "HeaderTitle",
  message: "Body",
  buttonText: "ButtonText",
  buttonUrl: "ButtonUrl",
};

const FIELD_TO_PACK: Record<Exclude<EmailCopyField, "footer" | "buttonUrl">, string> = {
  subject: "subject",
  heading: "headerTitle",
  message: "bodyHtml",
  buttonText: "buttonText",
};

/**
 * True when editor HTML/text has no meaningful message content
 * (empty, whitespace, empty paragraphs/br/nbsp only).
 * Images with src and non-empty tables are preserved as meaningful.
 */
export function isSemanticallyEmptyRichContent(input: string | null | undefined): boolean {
  const raw = input ?? "";
  if (isIntentionalEmptyEmailCopy(raw)) return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;

  if (/<\s*img\b/i.test(trimmed) && /\bsrc\s*=\s*["'][^"']+["']/i.test(trimmed)) {
    return false;
  }

  const plain = htmlToPlainText(trimmed)
    .replace(/\u00a0/g, " ")
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain) return false;

  // Empty table / empty tags only.
  return true;
}

/** Normalize Tiptap / textarea output before storage mapping. */
export function normalizeEditorContentOutput(input: string | null | undefined): string {
  if (isSemanticallyEmptyRichContent(input)) return "";
  const trimmed = (input ?? "").trim();
  if (trimmed === "<p></p>" || trimmed === "<p><br></p>" || trimmed === "<p><br/></p>") return "";
  return input ?? "";
}

/**
 * Resolve one copy field the same way preview and outbound email do.
 * Does not use truthiness alone: intentional empty is distinct from missing.
 */
export function resolveEffectiveCopyField(
  kind: EmailKind,
  field: EmailCopyField,
  stored: string,
  locale: string | null | undefined,
  templateValue = "",
  classicActivation = false,
): EffectiveEmailField {
  const builtin =
    classicActivation &&
    kind === "approval" &&
    (field === "message" || field === "buttonText")
      ? classicApprovalEmailCopy(locale)[field]
      : builtinEmailCopy(kind, locale)[field];
  const storedRaw = stored ?? "";
  const storedTrim = storedRaw.trim();
  const templateTrim = (templateValue ?? "").trim();

  if (isIntentionalEmptyEmailCopy(storedTrim)) {
    return { value: "", isOverride: true, source: "empty" };
  }

  if (storedTrim && !isUncustomizedEmailField(kind, field, storedTrim)) {
    return { value: storedTrim, isOverride: true, source: "override" };
  }

  if (isIntentionalEmptyEmailCopy(templateTrim)) {
    return { value: "", isOverride: true, source: "empty" };
  }

  if (templateTrim && !isUncustomizedEmailField(kind, field, templateTrim)) {
    return { value: templateTrim, isOverride: true, source: "override" };
  }

  return { value: builtin, isOverride: false, source: "builtin" };
}

/**
 * Map an editor input back to a CAS/pack storage value.
 * - semantically empty → intentional-empty sentinel (not missing)
 * - built-in / legacy-stock → "" so defaults are not persisted as overrides
 * - otherwise → merchant text/HTML
 */
export function storageValueForEditorInput(
  kind: EmailKind,
  field: EmailCopyField,
  input: string,
  locale: string | null | undefined,
): string {
  const normalized = normalizeEditorContentOutput(input);
  if (!normalized.trim() || isSemanticallyEmptyRichContent(normalized)) {
    // Message/subject/heading/button support intentional empty.
    // Footer / buttonUrl empty means "use branding or built-in destination".
    if (field === "footer" || field === "buttonUrl") return "";
    return INTENTIONAL_EMPTY_EMAIL_COPY;
  }

  const looksHtml = /<\s*[a-z]/i.test(normalized);
  const comparable = looksHtml ? htmlToPlainText(normalized) : normalized;
  if (isUncustomizedEmailField(kind, field, comparable)) return "";
  const builtin = builtinEmailCopy(kind, locale)[field];
  const sameAsBuiltin =
    comparable.replace(/\s+/g, " ").toLowerCase() === builtin.replace(/\s+/g, " ").toLowerCase();
  if (sameAsBuiltin) {
    // Persist rich formatting even when the plain text still matches a builtin.
    if (
      looksHtml &&
      isSimpleEmailRichHtml(normalized) &&
      /<\s*(strong|em|b|i|u|s|strike|del|ul|ol|li|a|h[1-3]|img|table)\b/i.test(normalized)
    ) {
      return normalized;
    }
    return "";
  }
  return normalized;
}

export type ResolveEffectiveContentOptions = {
  locale?: string | null;
  defaultLanguage?: string | null;
  classicActivation?: boolean;
};

/**
 * Authoritative effective content for the selected notification + language.
 */
export function resolveEffectiveEmailContent(
  kind: EmailKind,
  cas: unknown,
  options?: ResolveEffectiveContentOptions,
): EffectiveEmailContent {
  const locale = options?.locale ?? options?.defaultLanguage ?? "en";
  const defaultLanguage = options?.defaultLanguage ?? "en";
  const raw = casRecord(cas);
  const localized = applyEmailLocaleToCas(raw, kind, locale, defaultLanguage);
  const o = casRecord(localized);
  const p = prefixFor(kind);
  const branding = resolveEmailBranding(o);

  const subject = resolveEffectiveCopyField(kind, "subject", readString(o, `${p}Subject`), locale);
  const heading = resolveEffectiveCopyField(kind, "heading", readString(o, `${p}HeaderTitle`), locale);
  const classicActivation = options?.classicActivation === true;
  const message = resolveEffectiveCopyField(
    kind,
    "message",
    readString(o, `${p}Body`),
    locale,
    "",
    classicActivation,
  );
  const buttonText = resolveEffectiveCopyField(
    kind,
    "buttonText",
    readString(o, `${p}ButtonText`),
    locale,
    "",
    classicActivation,
  );
  const buttonUrl = resolveEffectiveCopyField(kind, "buttonUrl", readString(o, `${p}ButtonUrl`), locale);

  const notificationFooterRaw =
    typeof o[`${p}FooterText`] === "string" ? String(o[`${p}FooterText`]).trim() : "";
  const hasNotificationFooter =
    Boolean(notificationFooterRaw) || isIntentionalEmptyEmailCopy(notificationFooterRaw);
  const footer = hasNotificationFooter
    ? resolveEffectiveCopyField(kind, "footer", notificationFooterRaw, locale)
    : {
        value: branding.footerText || builtinEmailCopy(kind, locale).footer,
        isOverride: Boolean(branding.footerText.trim()),
        source: (branding.footerText.trim() ? "override" : "builtin") as EffectiveFieldSource,
      };

  return {
    subject,
    heading,
    message,
    buttonText,
    buttonUrl,
    footer,
    hasNotificationFooter,
    hasCustomButtonUrl: buttonUrl.isOverride,
  };
}

/** Clear notification copy overrides for one language (draft-only helper). */
export function resetNotificationContentDraft(
  kind: EmailKind,
  cas: Record<string, unknown>,
  locale: string,
  defaultLanguage: string,
): Record<string, unknown> {
  const p = prefixFor(kind);
  const isBase = (locale || "en") === (defaultLanguage || "en");
  if (isBase) {
    return {
      ...cas,
      [`${p}Subject`]: "",
      [`${p}HeaderTitle`]: "",
      [`${p}Body`]: "",
      [`${p}ButtonText`]: "",
      [`${p}ButtonUrl`]: "",
      [`${p}FooterText`]: "",
      [`${p}Preheader`]: "",
      [`${p}ReplaceLegacyHtml`]: false,
      [`${p}BodyMode`]: "visual",
    };
  }
  const packs = { ...readEmailTranslationPacks(cas, kind) };
  delete packs[locale];
  const key = kind === "approval" ? "approveEmailTranslations" : "rejectEmailTranslations";
  return { ...cas, [key]: packs };
}

export function casSuffixForCopyField(field: Exclude<EmailCopyField, "footer">): string {
  return FIELD_TO_CAS[field];
}

export function packKeyForCopyField(
  field: Exclude<EmailCopyField, "footer" | "buttonUrl">,
): string {
  return FIELD_TO_PACK[field];
}
