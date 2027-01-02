/**
 * Phase 13A/13B — Registration abuse helpers.
 * Honeypot + bounded body reading + rate-limit key material helpers.
 * Do not treat client signals as proof of humanity.
 */

import { createHash } from "node:crypto";

/** Hidden trap field — never a real merchant field name; autofill-hostile. */
export const REGISTRATION_HONEYPOT_FIELD = "afy_hp_extra";

/** Optional render timestamp field (ms). Soft signal only — never sole reject reason. */
export const REGISTRATION_RENDERED_AT_FIELD = "afy_form_rendered_at";

/**
 * Actual max request body bytes for registration.
 * Must cover Premium single-file uploads (25 MB) + multipart overhead for other fields.
 * Declared Content-Length alone is never the sole control — see readRequestBodyWithLimit.
 *
 * Platform note: Vercel serverless request body limits (~4.5 MB on many plans) may be
 * stricter than this app limit; that is a hosting constraint, not a silent reduction here.
 */
export const REGISTRATION_MAX_BODY_BYTES = 27 * 1024 * 1024; // 25 MB file + 2 MB overhead

export const REGISTRATION_MAX_TEXT_FIELD_CHARS = 4_000;
export const REGISTRATION_MAX_CUSTOM_FIELDS = 80;

/** Shop-scoped burst (all clients for one shop). */
export const REGISTER_RATE_SHOP_LIMIT = 60;
export const REGISTER_RATE_SHOP_WINDOW_MS = 60_000;

/**
 * @deprecated Network dimension is NOT enforced on forgeable XFF / X-Real-Ip.
 * Kept for Phase 13A constant compatibility / docs only.
 */
export const REGISTER_RATE_NETWORK_LIMIT = 20;
export const REGISTER_RATE_NETWORK_WINDOW_MS = 60_000;

/** Shop + normalized email hash (stops email flooding across shared IPs). */
export const REGISTER_RATE_EMAIL_LIMIT = 5;
export const REGISTER_RATE_EMAIL_WINDOW_MS = 15 * 60_000;

export type HoneypotVerdict =
  | { ok: true }
  | { ok: false; code: "HONEYPOT"; reason: "filled" };

/**
 * Server-side honeypot: reject only when the trap field is non-empty.
 * Empty / missing is allowed (legitimate clients never see/fill it).
 */
export function evaluateRegistrationHoneypot(value: unknown): HoneypotVerdict {
  if (value == null) return { ok: true };
  if (typeof value === "string") {
    return value.trim() === "" ? { ok: true } : { ok: false, code: "HONEYPOT", reason: "filled" };
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return { ok: false, code: "HONEYPOT", reason: "filled" };
  }
  return { ok: false, code: "HONEYPOT", reason: "filled" };
}

/**
 * Soft timing signal. Never used alone to reject.
 * Returns true when submission is suspiciously instantaneous (< 400ms) AND honeypot was filled.
 */
export function isSuspiciousBotCombo(opts: {
  honeypotFilled: boolean;
  renderedAtMs: number | null;
  nowMs?: number;
}): boolean {
  if (!opts.honeypotFilled) return false;
  if (opts.renderedAtMs == null || !Number.isFinite(opts.renderedAtMs)) return false;
  const now = opts.nowMs ?? Date.now();
  const delta = now - opts.renderedAtMs;
  return delta >= 0 && delta < 400;
}

export function parseRenderedAtField(raw: unknown): number | null {
  if (raw == null) return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n) || n < 1_700_000_000_000 || n > Date.now() + 60_000) return null;
  return Math.floor(n);
}

/** Normalize email for duplicate/rate keys without merging distinct local-parts incorrectly. */
export function normalizeRegistrationEmailKey(email: string): string {
  return String(email || "")
    .trim()
    .toLowerCase()
    .slice(0, 320);
}

/** Legacy unkeyed short hash (Phase 13A). Prefer HMAC via rate-limit-durable for durable keys. */
export function privacyHash(value: string, saltDomain: string): string {
  const input = `${saltDomain}|${String(value || "").trim().toLowerCase()}`;
  return createHash("sha256").update(input, "utf8").digest("hex").slice(0, 24);
}

export function registrationRateKeys(opts: {
  shop: string;
  email?: string | null;
  networkLabel?: string | null;
}): { shopKey: string; networkKey: string | null; emailKey: string | null } {
  const shop = String(opts.shop || "")
    .trim()
    .toLowerCase();
  const shopKey = `register:shop:${shop}`;
  // Network keys from forgeable headers are intentionally not used for enforcement.
  void opts.networkLabel;
  const emailNorm = opts.email ? normalizeRegistrationEmailKey(opts.email) : "";
  const emailKey = emailNorm.includes("@")
    ? `register:email:${shop}:${privacyHash(emailNorm, `em:${shop}`)}`
    : null;
  return {
    shopKey,
    networkKey: null,
    emailKey,
  };
}

/**
 * Early Content-Length advisory gate.
 * Missing / malformed CL does NOT pass by itself — callers must still stream-limit the body.
 */
export function assertContentLengthAllowed(
  contentLengthHeader: string | null,
  maxBytes = REGISTRATION_MAX_BODY_BYTES,
): { ok: true } | { ok: false; status: 413; error: string } {
  if (!contentLengthHeader) return { ok: true };
  const n = Number(contentLengthHeader);
  if (!Number.isFinite(n) || n < 0) return { ok: true };
  if (n > maxBytes) {
    return { ok: false, status: 413, error: "Request too large." };
  }
  return { ok: true };
}

export class RequestBodyTooLargeError extends Error {
  readonly status = 413;
  constructor(message = "Request too large.") {
    super(message);
    this.name = "RequestBodyTooLargeError";
  }
}

/**
 * Read the request body with a hard byte budget.
 * Stops reading when maxBytes is exceeded (does not call unbounded formData on unchecked body).
 * Reconstruct FormData via a new Request with the bounded buffer + original content-type.
 */
export async function readRequestBodyWithLimit(
  request: Request,
  maxBytes = REGISTRATION_MAX_BODY_BYTES,
): Promise<Uint8Array> {
  const cl = request.headers.get("content-length");
  const early = assertContentLengthAllowed(cl, maxBytes);
  if (!early.ok) throw new RequestBodyTooLargeError(early.error);

  if (!request.body) {
    return new Uint8Array(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      throw new RequestBodyTooLargeError();
    }
    chunks.push(value);
  }

  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export class RegistrationContentTypeError extends Error {
  readonly status = 415;
  constructor(contentType: string | null) {
    super(
      contentType
        ? "Registration requires multipart/form-data or application/x-www-form-urlencoded."
        : "Registration request is missing a Content-Type header.",
    );
    this.name = "RegistrationContentTypeError";
  }
}

export function isSupportedRegistrationContentType(
  contentType: string | null | undefined,
): boolean {
  const value = String(contentType || "")
    .split(";")[0]
    ?.trim()
    .toLowerCase();
  return (
    value === "multipart/form-data" ||
    value === "application/x-www-form-urlencoded"
  );
}

/**
 * Parse multipart/urlencoded registration body with a hard size limit.
 */
export async function parseRegistrationFormData(
  request: Request,
  maxBytes = REGISTRATION_MAX_BODY_BYTES,
): Promise<FormData> {
  const body = await readRequestBodyWithLimit(request, maxBytes);
  const headers = new Headers();
  const ct = request.headers.get("content-type");
  if (!isSupportedRegistrationContentType(ct)) {
    throw new RegistrationContentTypeError(ct);
  }
  if (ct) headers.set("content-type", ct);
  // Copy into a fresh ArrayBuffer-backed Uint8Array for Request BodyInit typing.
  const ab = new ArrayBuffer(body.byteLength);
  new Uint8Array(ab).set(body);
  const rebuilt = new Request(request.url, {
    method: "POST",
    headers,
    body: ab,
  });
  try {
    return await rebuilt.formData();
  } catch {
    throw new RegistrationContentTypeError(ct);
  }
}

/** Generic storefront-safe rejection (no internal rule disclosure). */
export const REGISTRATION_ABUSE_GENERIC_ERROR =
  "Unable to complete registration. Please try again later.";
