/**
 * Shared email provider routing and sender-identity helpers.
 * Safe for server and unit tests. Never reads API keys.
 */

export type EmailDeliveryProvider = "approvefy" | "smtp";

export type EmailDeliveryStatus = "accepted" | "failed" | "suppressed" | "limited";

export const DEFAULT_RESEND_FROM_EMAIL = "notifications@approvefy.xloxi.com";
export const DEFAULT_RESEND_FROM_NAME = "Approvefy";
export const RESEND_API_URL = "https://api.resend.com/emails";
export const RESEND_PLATFORM_SHOP = "__approvefy_resend__";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeShopDomain(shop: string): string {
  return String(shop || "")
    .trim()
    .toLowerCase();
}

export function isSmtpRowConfigured(row: { host?: string | null; fromEmail?: string | null } | null): boolean {
  return Boolean(row?.host?.trim() && row?.fromEmail?.trim());
}

/**
 * Explicit saved provider wins. Legacy shops with SMTP stay on Custom SMTP.
 * Shops without SMTP default to Approvefy Email.
 */
export function inferEmailDeliveryProvider(opts: {
  savedProvider?: string | null;
  smtpConfigured: boolean;
}): EmailDeliveryProvider {
  const saved = String(opts.savedProvider || "")
    .trim()
    .toLowerCase();
  if (saved === "approvefy" || saved === "smtp") return saved;
  return opts.smtpConfigured ? "smtp" : "approvefy";
}

export function parseEmailDeliveryProvider(raw: unknown): EmailDeliveryProvider | null {
  const value = String(raw || "")
    .trim()
    .toLowerCase();
  if (value === "approvefy" || value === "smtp") return value;
  return null;
}

export function isValidMailbox(email: string | null | undefined): boolean {
  const value = String(email || "").trim();
  return value.length > 3 && value.length <= 254 && EMAIL_RE.test(value);
}

export function sanitizeSenderDisplayName(name: string | null | undefined): string {
  return String(name || "")
    .replace(/[\r\n"<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 78);
}

export function formatMailbox(displayName: string | null | undefined, email: string): string {
  const addr = String(email || "").trim();
  const safeName = sanitizeSenderDisplayName(displayName);
  return safeName ? `"${safeName}" <${addr}>` : addr;
}

export function resolveResendFromIdentity(opts: {
  shopName?: string | null;
  fromEmail?: string | null;
  fallbackName?: string | null;
}): { fromEmail: string; fromName: string; fromHeader: string } {
  const fromEmail = isValidMailbox(opts.fromEmail)
    ? String(opts.fromEmail).trim().toLowerCase()
    : DEFAULT_RESEND_FROM_EMAIL;
  const fromName =
    sanitizeSenderDisplayName(opts.shopName) ||
    sanitizeSenderDisplayName(opts.fallbackName) ||
    DEFAULT_RESEND_FROM_NAME;
  return {
    fromEmail,
    fromName,
    fromHeader: formatMailbox(fromName, fromEmail),
  };
}

export function resolveReplyToAddress(
  merchantContact: string | null | undefined,
  fromEmail: string,
): string | undefined {
  const contact = String(merchantContact || "").trim();
  if (!isValidMailbox(contact)) return undefined;
  if (contact.toLowerCase() === fromEmail.trim().toLowerCase()) return undefined;
  return contact;
}

export function redactEmailAddress(email: string | null | undefined): string {
  const value = String(email || "").trim();
  const at = value.indexOf("@");
  if (at < 1) return "[redacted]";
  return `${value[0]}***${value.slice(at)}`;
}

export function redactEmailSecrets(text: string): string {
  return String(text || "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\bre_[A-Za-z0-9_-]+/g, "re_[REDACTED]")
    .replace(/(password|passwd|pwd|authorization)\s*[:=]\s*\S+/gi, "$1=[REDACTED]");
}

export function utcDayPeriod(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function utcMonthPeriod(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(String(raw || "").trim(), 10);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n;
}

export function isResendDefaultEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = String(env.APPROVEFY_RESEND_ENABLED || "")
    .trim()
    .toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

export function resendApiKeyConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(String(env.RESEND_API_KEY || "").trim());
}
