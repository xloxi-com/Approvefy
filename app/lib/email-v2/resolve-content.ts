/**
 * Builds one render model from saved notification copy, locale, and global branding.
 * Visual mode wraps message fragments; customHtml mode returns a full document.
 */
import type { EmailTemplateRecord } from "../../models/email-template.server";
import { APP_DISPLAY_NAME, APP_URL } from "../app-constants";
import { resolveEmailBranding } from "./branding";
import { builtinEmailStatusLabel } from "./default-copy";
import { resolveEffectiveCopyField } from "./effective-content";
import { isIntentionalEmptyEmailCopy } from "./empty-copy";
import { resolveEmailBodyMode } from "./full-html";
import { EMAIL_DEFAULT_PALETTE, isDefaultEmailBodyColor, resolveLayoutId } from "./layouts";
import { escapeHtml, sanitizeMerchantHtml } from "./sanitize";
import { sanitizeFullEmailHtml } from "./sanitize-full-email";
import type { EmailKind, EmailRenderModel, StoreBrandSnapshot } from "./types";

export type ResolveEmailOptions = {
  locale?: string | null;
  classicActivation?: boolean;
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

function readRawString(o: Record<string, unknown>, key: string): string {
  const v = o[key];
  return typeof v === "string" ? v : "";
}

function prefixFor(kind: EmailKind): "approveEmail" | "rejectEmail" {
  return kind === "approval" ? "approveEmail" : "rejectEmail";
}

function formatPlainMessage(raw: string): string {
  const marked = escapeHtml(raw).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return marked
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px;line-height:1.6;">${paragraph.replace(/\n/g, "<br/>")}</p>`,
    )
    .join("");
}

function normalizeBody(raw: string): string {
  if (isIntentionalEmptyEmailCopy(raw)) return "";
  const t = raw.trim();
  if (!t) return "";
  if (/<\s*[a-z]/i.test(t)) return sanitizeMerchantHtml(t);
  return formatPlainMessage(t);
}

export function resolveEmailRenderModel(
  kind: EmailKind,
  cas: unknown,
  template: EmailTemplateRecord | null,
  brand: StoreBrandSnapshot | null,
  options?: ResolveEmailOptions,
): EmailRenderModel {
  const o = casRecord(cas);
  const p = prefixFor(kind);
  const locale = options?.locale ?? null;
  const branding = resolveEmailBranding(o, {
    shopName: brand?.shopName,
    logoUrl: brand?.logoUrl,
    primaryColor: brand?.primaryColor,
  });
  const layoutId = resolveLayoutId(
    branding.layoutId || readString(o, "emailLayoutId") || readString(o, `${p}DesignId`),
  );

  const subject = resolveEffectiveCopyField(
    kind,
    "subject",
    readString(o, `${p}Subject`),
    locale,
    template?.subject?.trim() ?? "",
  ).value;

  const bodyMode = resolveEmailBodyMode(kind, o);
  const rawBody = readRawString(o, `${p}Body`);
  const templateBody = template?.bodyHtml?.trim() || template?.bodyText?.trim() || "";

  if (bodyMode === "customHtml") {
    const source = isIntentionalEmptyEmailCopy(rawBody.trim())
      ? ""
      : rawBody.trim() || templateBody;
    const fullHtmlDocument = source ? sanitizeFullEmailHtml(source) : "";
    return {
      kind,
      layoutId,
      subject,
      preheader: readString(o, `${p}Preheader`),
      bodyHtml: "",
      fullHtmlDocument,
      bodyMode: "customHtml",
      footerText: "",
      logoUrl: "",
      brandName: branding.brandName || brand?.shopName || "",
      headerTitle: "",
      buttonText: "",
      buttonUrl: "",
      buttonColor: branding.buttonColor,
      buttonTextColor: branding.buttonTextColor,
      showCta: false,
      showPoweredBy: false,
      emailBg: branding.backgroundColor,
      contentBg: EMAIL_DEFAULT_PALETTE.contentBg,
      textColor: branding.textColor,
      headingColor: isDefaultEmailBodyColor(branding.textColor)
        ? EMAIL_DEFAULT_PALETTE.heading
        : branding.textColor,
      accentColor: branding.primaryColor,
      poweredByAppName: APP_DISPLAY_NAME,
      poweredByAppUrl: APP_URL,
      statusLabel: "",
      statusTone: "",
    };
  }

  const classicActivation = options?.classicActivation === true;
  const heading = resolveEffectiveCopyField(kind, "heading", readString(o, `${p}HeaderTitle`), locale).value;
  const message = resolveEffectiveCopyField(
    kind,
    "message",
    readString(o, `${p}Body`),
    locale,
    templateBody,
    classicActivation,
  ).value;
  const buttonText = resolveEffectiveCopyField(
    kind,
    "buttonText",
    readString(o, `${p}ButtonText`),
    locale,
    "",
    classicActivation,
  ).value;
  const buttonUrl = resolveEffectiveCopyField(kind, "buttonUrl", readString(o, `${p}ButtonUrl`), locale).value;
  const notificationFooter = readString(o, `${p}FooterText`);
  const footerText = notificationFooter
    ? resolveEffectiveCopyField(kind, "footer", notificationFooter, locale).value
    : branding.footerText || resolveEffectiveCopyField(kind, "footer", "", locale).value;

  const showCta = o[`${p}ShowCta`] !== false;
  const showPoweredBy = o[`${p}ShowPoweredBy`] !== false;
  const preheader = readString(o, `${p}Preheader`);

  return {
    kind,
    layoutId,
    subject,
    preheader,
    bodyHtml: normalizeBody(message),
    bodyMode: "visual",
    fullHtmlDocument: "",
    footerText,
    logoUrl: branding.logoUrl,
    brandName: branding.brandName || brand?.shopName || "",
    headerTitle: heading,
    buttonText,
    buttonUrl,
    buttonColor: branding.buttonColor,
    buttonTextColor: branding.buttonTextColor,
    showCta,
    showPoweredBy,
    emailBg: branding.backgroundColor,
    contentBg: EMAIL_DEFAULT_PALETTE.contentBg,
    textColor: branding.textColor,
    headingColor: isDefaultEmailBodyColor(branding.textColor)
      ? EMAIL_DEFAULT_PALETTE.heading
      : branding.textColor,
    accentColor: branding.primaryColor,
    poweredByAppName: APP_DISPLAY_NAME,
    poweredByAppUrl: APP_URL,
    statusLabel: builtinEmailStatusLabel(kind, locale),
    statusTone: kind === "approval" ? "approved" : "rejected",
  };
}

/**
 * Selects a layout without replacing saved subjects, messages, or translations.
 * Legacy design ids are copied into emailLegacyDesignSnapshot the first time.
 */
export function applyDesignDefaultsToCas(
  _kind: EmailKind,
  designId: string,
  current: unknown,
): Record<string, unknown> {
  const o = casRecord(current);
  const branding = resolveEmailBranding(o);
  const layoutId = resolveLayoutId(designId);
  return {
    emailLayoutId: layoutId,
    emailBranding: { ...branding, layoutId },
    approveEmailDesignId: layoutId,
    rejectEmailDesignId: layoutId,
  };
}
