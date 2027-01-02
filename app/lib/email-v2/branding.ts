/**
 * Global email branding shared by every notification.
 * Stored on customerApprovalSettings.emailBranding — no schema migration.
 */
import { isAllowedLogoUrl, isSvgLogoUrl, isValidHexColor } from "../email-template-ui";
import {
  EMAIL_DEFAULT_PALETTE,
  getEmailLayout,
  isEmailLayoutId,
  isLegacyDesignId,
  resolveLayoutId,
  type EmailLayoutId,
} from "./layouts";
import { safeHex } from "./sanitize";

export type EmailBranding = {
  layoutId: EmailLayoutId;
  logoUrl: string;
  brandName: string;
  primaryColor: string;
  backgroundColor: string;
  textColor: string;
  buttonColor: string;
  buttonTextColor: string;
  footerText: string;
};

export type EmailBrandHints = {
  shopName?: string;
  logoUrl?: string;
  primaryColor?: string;
};

function readString(o: Record<string, unknown>, key: string): string {
  const v = o[key];
  return typeof v === "string" ? v.trim() : "";
}

export function brandingFromLayout(
  layoutId: EmailLayoutId,
  hints?: EmailBrandHints,
): EmailBranding {
  const layout = getEmailLayout(layoutId);
  return {
    layoutId,
    logoUrl: (hints?.logoUrl ?? "").trim(),
    brandName: (hints?.shopName ?? "").trim(),
    primaryColor: layout.primaryColor || EMAIL_DEFAULT_PALETTE.primary,
    backgroundColor: layout.emailBg || EMAIL_DEFAULT_PALETTE.emailBg,
    textColor: layout.textColor || EMAIL_DEFAULT_PALETTE.body,
    buttonColor: layout.buttonColor || EMAIL_DEFAULT_PALETTE.button,
    buttonTextColor: layout.buttonTextColor || EMAIL_DEFAULT_PALETTE.buttonText,
    footerText: "",
  };
}

export function parseEmailBranding(raw: unknown): EmailBranding | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const layoutRaw = typeof o.layoutId === "string" ? o.layoutId : "";
  if (!isEmailLayoutId(layoutRaw)) return null;
  const layout = getEmailLayout(layoutRaw);
  return {
    layoutId: layoutRaw,
    logoUrl: typeof o.logoUrl === "string" ? o.logoUrl.trim() : "",
    brandName: typeof o.brandName === "string" ? o.brandName.trim() : "",
    primaryColor: safeHex(typeof o.primaryColor === "string" ? o.primaryColor : "", layout.primaryColor),
    backgroundColor: safeHex(
      typeof o.backgroundColor === "string" ? o.backgroundColor : "",
      layout.emailBg,
    ),
    textColor: safeHex(typeof o.textColor === "string" ? o.textColor : "", layout.textColor),
    buttonColor: safeHex(typeof o.buttonColor === "string" ? o.buttonColor : "", layout.buttonColor),
    buttonTextColor: safeHex(
      typeof o.buttonTextColor === "string" ? o.buttonTextColor : "",
      layout.buttonTextColor,
    ),
    footerText: typeof o.footerText === "string" ? o.footerText : "",
  };
}

function legacyLayoutId(cas: Record<string, unknown>): EmailLayoutId | null {
  const explicit = readString(cas, "emailLayoutId");
  if (isEmailLayoutId(explicit)) return explicit;
  const candidates = [
    readString(cas, "approveEmailDesignId"),
    readString(cas, "rejectEmailDesignId"),
    readString(cas, "approvalEmailPresetId"),
    readString(cas, "rejectionEmailPresetId"),
  ];
  for (const id of candidates) {
    if (!id) continue;
    if (isEmailLayoutId(id) || isLegacyDesignId(id) || id) return resolveLayoutId(id);
  }
  return null;
}

function hasLegacyColor(cas: Record<string, unknown>): boolean {
  return ["approveEmailButtonColor", "approveEmailTextColor", "approveEmailBg", "approveEmailEmailBg", "rejectEmailButtonColor"]
    .some((key) => isValidHexColor(readString(cas, key)));
}

/** Saved branding, or a derived view that does not write anything. */
export function resolveEmailBranding(
  cas: Record<string, unknown>,
  hints?: EmailBrandHints,
): EmailBranding {
  const stored = parseEmailBranding(cas.emailBranding);
  if (stored) return stored;

  const layoutId = legacyLayoutId(cas) ?? "minimal";
  const base = brandingFromLayout(layoutId, hints);
  const logo =
    readString(cas, "approveEmailLogoUrl") ||
    readString(cas, "rejectEmailLogoUrl") ||
    base.logoUrl;
  const button = readString(cas, "approveEmailButtonColor") || readString(cas, "rejectEmailButtonColor");
  const buttonText =
    readString(cas, "approveEmailButtonTextColor") || readString(cas, "rejectEmailButtonTextColor");
  const background =
    readString(cas, "approveEmailBg") ||
    readString(cas, "approveEmailEmailBg") ||
    readString(cas, "rejectEmailBg");
  const text = readString(cas, "approveEmailTextColor") || readString(cas, "rejectEmailTextColor");
  const primary = button || base.primaryColor;

  return {
    ...base,
    layoutId,
    logoUrl: logo,
    brandName: base.brandName,
    primaryColor: safeHex(primary, base.primaryColor),
    backgroundColor: isValidHexColor(background) ? background : base.backgroundColor,
    textColor: isValidHexColor(text) ? text : base.textColor,
    buttonColor: isValidHexColor(button) ? button : safeHex(primary, base.buttonColor),
    buttonTextColor: isValidHexColor(buttonText) ? buttonText : base.buttonTextColor,
  };
}

export function brandingUsesSavedColors(cas: Record<string, unknown>): boolean {
  return parseEmailBranding(cas.emailBranding) != null || hasLegacyColor(cas);
}

export function captureLegacyDesignSnapshot(
  cas: Record<string, unknown>,
): Record<string, string> | null {
  if (cas.emailLegacyDesignSnapshot && typeof cas.emailLegacyDesignSnapshot === "object") {
    return cas.emailLegacyDesignSnapshot as Record<string, string>;
  }
  const approval = readString(cas, "approveEmailDesignId");
  const rejection = readString(cas, "rejectEmailDesignId");
  const needs =
    (approval && !isEmailLayoutId(approval)) || (rejection && !isEmailLayoutId(rejection));
  if (!needs) return null;
  return {
    approveEmailDesignId: approval,
    rejectEmailDesignId: rejection,
    approvalEmailPresetId: readString(cas, "approvalEmailPresetId"),
    rejectionEmailPresetId: readString(cas, "rejectionEmailPresetId"),
  };
}

/** Apply a branding draft onto CAS without touching notification copy. */
export function applyEmailBranding(
  cas: Record<string, unknown>,
  branding: EmailBranding,
): Record<string, unknown> {
  const snapshot = captureLegacyDesignSnapshot(cas);
  return {
    ...cas,
    emailBranding: branding,
    emailLayoutId: branding.layoutId,
    approveEmailDesignId: branding.layoutId,
    rejectEmailDesignId: branding.layoutId,
    approveEmailLogoUrl: branding.logoUrl,
    rejectEmailLogoUrl: branding.logoUrl,
    ...(snapshot ? { emailLegacyDesignSnapshot: snapshot } : {}),
  };
}

export function validateEmailBranding(branding: EmailBranding): string | null {
  const colors: Array<[string, string]> = [
    ["Primary color", branding.primaryColor],
    ["Background color", branding.backgroundColor],
    ["Text color", branding.textColor],
    ["Button color", branding.buttonColor],
    ["Button text color", branding.buttonTextColor],
  ];
  for (const [label, value] of colors) {
    if (!isValidHexColor(value)) return `${label} must be a hex color like #1E293B.`;
  }
  const logo = branding.logoUrl.trim();
  if (!logo) return null;
  if (!/^https:\/\//i.test(logo)) return "Logo URL must start with https://.";
  if (isSvgLogoUrl(logo)) return "Logo must be a PNG, JPG, or WebP image. SVG is not allowed.";
  if (!isAllowedLogoUrl(logo)) return "Logo URL must be a PNG, JPG, or WebP image link.";
  return null;
}

export function readPersistedEmailExtensions(o: Record<string, unknown>) {
  const translations = (key: string) => {
    const value = o[key];
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  };
  return {
    emailLayoutId: typeof o.emailLayoutId === "string" ? o.emailLayoutId : "",
    emailBranding: parseEmailBranding(o.emailBranding),
    emailLegacyDesignSnapshot: translations("emailLegacyDesignSnapshot"),
    approveEmailDesignId: typeof o.approveEmailDesignId === "string" ? o.approveEmailDesignId : "",
    rejectEmailDesignId: typeof o.rejectEmailDesignId === "string" ? o.rejectEmailDesignId : "",
    approveEmailTranslations: translations("approveEmailTranslations"),
    rejectEmailTranslations: translations("rejectEmailTranslations"),
    approveEmailPreheader: typeof o.approveEmailPreheader === "string" ? o.approveEmailPreheader : "",
    rejectEmailPreheader: typeof o.rejectEmailPreheader === "string" ? o.rejectEmailPreheader : "",
    approveEmailLegacyBodyHtml:
      typeof o.approveEmailLegacyBodyHtml === "string" ? o.approveEmailLegacyBodyHtml : "",
    rejectEmailLegacyBodyHtml:
      typeof o.rejectEmailLegacyBodyHtml === "string" ? o.rejectEmailLegacyBodyHtml : "",
  };
}

/** Keep email keys the settings form does not explicitly edit. */
export function preserveEmailConfiguration<T extends Record<string, unknown>>(
  next: T,
  previous: Record<string, unknown> | null | undefined,
): T {
  if (!previous) return next;
  const out: Record<string, unknown> = { ...next };
  for (const [key, value] of Object.entries(previous)) {
    const keep =
      key.startsWith("approveEmail") ||
      key.startsWith("rejectEmail") ||
      key.startsWith("approvalEmail") ||
      key.startsWith("rejectionEmail") ||
      key === "emailBranding" ||
      key === "emailLayoutId" ||
      key === "emailLegacyDesignSnapshot";
    if (!keep) continue;
    if (out[key] !== undefined && out[key] !== null) continue;
    out[key] = value;
  }
  return out as T;
}

export function validateEmailUrl(url: string): string | null {
  const t = url.trim();
  if (!t) return null;
  if (/^(javascript|data|vbscript):/i.test(t)) return "Button link must use http, https, or mailto.";
  if (/\{\{|\(\(|\[\[/.test(t)) {
    const stripped = t
      .replace(/\{\{[^}]*\}\}/g, "")
      .replace(/\(\([^)]*\)\)/g, "")
      .replace(/\[\[[^\]]*\]\]/g, "")
      .trim();
    if (!stripped || (stripped.startsWith("/") && !stripped.startsWith("//"))) return null;
    if (/^https?:\/\//i.test(stripped) || stripped.startsWith("mailto:")) return null;
    return "Button link may only add a safe path after a variable.";
  }
  if (t.startsWith("/") && !t.startsWith("//")) return null;
  try {
    const parsed = new URL(t);
    if (parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:") {
      return null;
    }
  } catch {
    /* fall through */
  }
  return "Button link must be an http(s) or mailto address, a site path, or a supported variable.";
}
