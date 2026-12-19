/**
 * Full-document custom HTML email mode helpers.
 * CAS keys (JSON, no migration): approveEmailBodyMode / rejectEmailBodyMode = "visual" | "customHtml"
 */
import type { EmailKind } from "./types";

export type EmailBodyMode = "visual" | "customHtml";

export function bodyModeKey(kind: EmailKind): "approveEmailBodyMode" | "rejectEmailBodyMode" {
  return kind === "approval" ? "approveEmailBodyMode" : "rejectEmailBodyMode";
}

export function bodyFieldKey(kind: EmailKind): "approveEmailBody" | "rejectEmailBody" {
  return kind === "approval" ? "approveEmailBody" : "rejectEmailBody";
}

/** Detect a complete HTML email document (not TipTap rich-text fragments). */
export function isFullDocumentEmailHtml(html: string | null | undefined): boolean {
  const t = (html ?? "").trim();
  if (!t) return false;
  if (/<!DOCTYPE\s+html/i.test(t)) return true;
  if (/<\s*html[\s>]/i.test(t)) return true;
  if (/<\s*head[\s>]/i.test(t) && /<\s*body[\s>]/i.test(t)) return true;
  // Typical full email: embedded stylesheet + presentation tables.
  if (/<\s*style[\s>]/i.test(t) && /<\s*table[\s>]/i.test(t) && t.length >= 1200) return true;
  return false;
}

export function parseEmailBodyMode(raw: unknown): EmailBodyMode | null {
  if (raw === "visual" || raw === "customHtml") return raw;
  return null;
}

/**
 * Resolve editing/rendering mode from CAS.
 * Existing full-document bodies without an explicit mode auto-select customHtml.
 */
export function resolveEmailBodyMode(kind: EmailKind, cas: unknown): EmailBodyMode {
  const o =
    cas && typeof cas === "object" && !Array.isArray(cas)
      ? (cas as Record<string, unknown>)
      : {};
  const explicit = parseEmailBodyMode(o[bodyModeKey(kind)]);
  if (explicit) return explicit;
  const body = typeof o[bodyFieldKey(kind)] === "string" ? String(o[bodyFieldKey(kind)]) : "";
  return isFullDocumentEmailHtml(body) ? "customHtml" : "visual";
}

export function withEmailBodyMode(
  kind: EmailKind,
  cas: Record<string, unknown>,
  mode: EmailBodyMode,
): Record<string, unknown> {
  return { ...cas, [bodyModeKey(kind)]: mode };
}
