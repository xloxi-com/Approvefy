/**
 * Shared server-side security primitives for Approvefy V2 Phase 03B remediation:
 * - File magic-byte & decoded byte-size validation
 * - Tenant-scoped Storage path generation & traversal prevention
 * - SSRF-safe public HTTP(S) URL validation (for email logos and remote fetches)
 * - Email HTML URL/attribute sanitization
 * - CSV formula injection neutralization
 * - Tenant ownership verification for registration file downloads
 * - Bounded in-memory sliding-window rate limiter
 * - Sensitive error and log sanitization
 * - Outbound email suppression check for staging/local environments
 */

import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_UPLOAD_MIMES = [
  "image/jpeg",
  "image/png",
  "application/pdf",
] as const;

export type AllowedUploadMime = (typeof ALLOWED_UPLOAD_MIMES)[number];

/**
 * Inspects file magic bytes to determine real file signature (never trusts client MIME alone).
 */
export function detectFileMagicMime(buffer: Buffer): AllowedUploadMime | null {
  if (!buffer || buffer.length < 4) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  // PDF: %PDF-
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return "application/pdf";
  }
  return null;
}

export function extensionForMime(mime: AllowedUploadMime): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "application/pdf":
      return "pdf";
  }
}

/**
 * Validates decoded file buffer size and magic bytes against declared MIME type.
 */
export function validateUploadedFileBuffer(
  buffer: Buffer,
  declaredMime: string | null | undefined,
  maxBytes: number = MAX_UPLOAD_BYTES
): { ok: true; mime: AllowedUploadMime; byteSize: number } | { ok: false; error: string } {
  if (!buffer || buffer.byteLength === 0) {
    return { ok: false, error: "Uploaded file is empty." };
  }
  if (buffer.byteLength > maxBytes) {
    return {
      ok: false,
      error: `Uploaded file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit.`,
    };
  }
  const detected = detectFileMagicMime(buffer);
  if (!detected) {
    return {
      ok: false,
      error: "Invalid file signature. Only valid JPG, PNG, and PDF files are allowed.",
    };
  }
  const normalizedDeclared = String(declaredMime || "").trim().toLowerCase();
  if (
    normalizedDeclared &&
    normalizedDeclared !== detected &&
    !(normalizedDeclared === "image/jpg" && detected === "image/jpeg")
  ) {
    return {
      ok: false,
      error: "Declared file type does not match actual file content.",
    };
  }
  return { ok: true, mime: detected, byteSize: buffer.byteLength };
}

/**
 * Computes the canonical 16-hex SHA-256 tenant hash for a normalized shop domain.
 */
export function computeTenantShopHash(shop: string): string {
  const normalizedShop = (shop || "").trim().toLowerCase();
  if (!normalizedShop) {
    throw new Error("Shop domain is required for tenant-scoped Storage paths.");
  }
  return createHash("sha256").update(normalizedShop, "utf8").digest("hex").slice(0, 16);
}

/**
 * Validates a Supabase/local Storage bucket identifier (blocks path traversal, slashes, and control chars).
 */
export function isSafeStorageBucketName(bucket: string): boolean {
  if (!bucket || typeof bucket !== "string") return false;
  if (bucket !== bucket.trim()) return false;
  if (bucket.includes("..") || bucket.includes("/") || bucket.includes("\\")) return false;
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(bucket);
}

/**
 * Builds a collision-proof, traversal-proof, tenant-scoped Storage object key.
 * Example: `tenants/<16-hex-shop-hash>/registrations/<ts>-<uuid>.pdf`
 */
export function buildTenantScopedStoragePath(
  shop: string,
  mime: AllowedUploadMime
): string {
  const shopHash = computeTenantShopHash(shop);
  const ext = extensionForMime(mime);
  return `tenants/${shopHash}/registrations/${Date.now()}-${randomUUID()}.${ext}`;
}

/**
 * Defense-in-depth check: when an object path lives under `tenants/<16-hex-shop-hash>/...`,
 * it MUST match the authenticated shop's hash. Legacy pre-tenant paths (`registrations/...`)
 * still require database ownership verification by the caller.
 */
export function isTenantStoragePathAllowedForShop(objectPath: string, shop: string): boolean {
  if (!isSafeRelativeStoragePath(objectPath)) return false;
  const normalizedShop = (shop || "").trim().toLowerCase();
  if (!normalizedShop) return false;
  const tenantMatch = objectPath.match(/^tenants\/([0-9a-f]{16})\//);
  if (!tenantMatch) return true;
  return tenantMatch[1] === computeTenantShopHash(normalizedShop);
}

/**
 * True only when `objectPath` matches Approvefy's server-minted tenant registration path layout
 * (`tenants/<16-hex-shop-hash>/registrations/<file>.(jpg|jpeg|png|pdf)`) for `shop`.
 * Excludes direct-upload temp keys (`tenants/<hash>/uploads/tmp/...`) and pre-tenant legacy paths.
 */
export function isServerMintedTenantRegistrationPathForShop(objectPath: string, shop: string): boolean {
  if (!isSafeRelativeStoragePath(objectPath)) return false;
  const normalizedShop = (shop || "").trim().toLowerCase();
  if (!normalizedShop) return false;
  const match = objectPath.match(
    /^tenants\/([0-9a-f]{16})\/registrations\/[a-zA-Z0-9._-]+\.(?:jpg|jpeg|png|pdf)$/i,
  );
  if (!match) return false;
  return match[1] === computeTenantShopHash(normalizedShop);
}

/**
 * Rejects path traversal, backslashes, control characters, absolute paths, and Windows reserved names.
 */
export function isSafeRelativeStoragePath(objectPath: string): boolean {
  if (!objectPath || typeof objectPath !== "string") return false;
  if (objectPath.includes("\\") || objectPath.startsWith("/") || /^[a-zA-Z]:/.test(objectPath)) {
    return false;
  }
  for (let i = 0; i < objectPath.length; i++) {
    const c = objectPath.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return false;
  }
  const segments = objectPath.split("/");
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || reserved.test(seg)) return false;
  }
  return true;
}

/**
 * Sanitizes a filename for Content-Disposition attachment headers (no CRLF/quotes/path separators).
 */
export function sanitizeDownloadFilename(rawName: string | null | undefined): string {
  const base = String(rawName || "download")
    .replace(/[\r\n\t\0]/g, "")
    .replace(/[/\\]+/g, "_")
    .replace(/["<>:|?*]/g, "_")
    .trim();
  return base.slice(0, 160) || "download";
}

/**
 * Extracts all file URLs / storage paths referenced inside a registration's `customData` JSON.
 */
export function extractFileUrlsFromCustomData(customData: unknown): string[] {
  const urls: string[] = [];
  if (!customData || typeof customData !== "object" || Array.isArray(customData)) {
    return urls;
  }
  const visit = (val: unknown): void => {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("storage://")) {
        urls.push(trimmed);
      } else if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          visit(JSON.parse(trimmed));
        } catch {
          // not JSON
        }
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) visit(item);
      return;
    }
    if (val && typeof val === "object") {
      const rec = val as Record<string, unknown>;
      if (typeof rec.url === "string" && rec.url.trim()) {
        urls.push(rec.url.trim());
      }
      if (typeof rec.storagePath === "string" && rec.storagePath.trim()) {
        urls.push(rec.storagePath.trim());
      }
      for (const v of Object.values(rec)) {
        if (v && typeof v === "object") visit(v);
      }
    }
  };
  for (const v of Object.values(customData as Record<string, unknown>)) {
    visit(v);
  }
  return urls;
}

const CLIENT_STORAGE_URI_PATTERN = /storage:\/\//i;
const CLIENT_STORAGE_LOCATOR_KEYS = new Set(["storagePath", "objectPath"]);

function stringTargetsApprovefyStorage(raw: string): boolean {
  if (CLIENT_STORAGE_URI_PATTERN.test(raw)) return true;
  if (!/\/storage\/v1\/object\//i.test(raw)) return false;

  const configuredBucket = (process.env.SUPABASE_UPLOAD_BUCKET || "b2b-uploads").trim() || "b2b-uploads";
  const allowedBuckets = new Set(["b2b-uploads", configuredBucket]);

  let configuredOrigin = "";
  const configuredSupaUrl = (process.env.SUPABASE_URL || "").trim();
  if (configuredSupaUrl) {
    try {
      configuredOrigin = new URL(configuredSupaUrl).origin.toLowerCase();
    } catch {
      configuredOrigin = "";
    }
  }

  const urlMatches = raw.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  for (const candidate of urlMatches) {
    try {
      const u = new URL(candidate);
      if (configuredOrigin && u.origin.toLowerCase() === configuredOrigin && /\/storage\/v1\/object\//i.test(u.pathname)) {
        return true;
      }
      const pathMatch = u.pathname.match(/^\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\//i);
      if (pathMatch) {
        const bucket = decodeURIComponent(pathMatch[1]);
        if (allowedBuckets.has(bucket)) return true;
      }
    } catch {
      /* ignore malformed URL fragment */
    }
  }
  return false;
}

/**
 * True when an untrusted (storefront-submitted) value carries an Approvefy Storage reference or
 * file-object locator (`storage://`, Approvefy Storage object URL, or `storagePath`/`objectPath`).
 * Normal non-file custom field values (text, URLs, external links, multi-select arrays, ordinary JSON)
 * return false.
 */
export function containsClientStorageReference(value: unknown, depth = 0): boolean {
  if (depth > 16) return false;
  if (typeof value === "string") {
    if (stringTargetsApprovefyStorage(value)) return true;
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return containsClientStorageReference(JSON.parse(trimmed), depth + 1);
      } catch {
        return false;
      }
    }
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsClientStorageReference(item, depth + 1));
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (CLIENT_STORAGE_LOCATOR_KEYS.has(key) && typeof item === "string" && item.trim()) return true;
      if (containsClientStorageReference(item, depth + 1)) return true;
    }
  }
  return false;
}

/**
 * Checks if a candidate file URL or storage path is owned by any of the tenant's registrations.
 */
export function registrationRowsOwnFileRef(
  rows: Array<{ customData: unknown }>,
  requestedUrlOrPath: string
): boolean {
  const needle = requestedUrlOrPath.trim();
  if (!needle) return false;
  const needleNoQuery = needle.split("?")[0];
  for (const row of rows) {
    const refs = extractFileUrlsFromCustomData(row.customData);
    for (const ref of refs) {
      if (ref === needle || ref.split("?")[0] === needleNoQuery) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Neutralizes spreadsheet formula injection (CSV / Excel / Sheets) and quotes special chars.
 */
export function escapeCsvCellSafe(value: string | null | undefined): string {
  if (value == null) return "";
  let s = String(value).trim();
  if (!s) return "";
  // Neutralize leading formula triggers (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Checks whether an IPv4 or IPv6 literal belongs to a loopback, private, link-local, or reserved range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const v = isIP(normalized);
  if (v === 4) {
    const parts = normalized.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (v === 6) {
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) {
      return true;
    }
    // IPv4-mapped IPv6 ::ffff:127.0.0.1
    const v4Mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4Mapped) return isPrivateOrReservedIp(v4Mapped[1]);
    return false;
  }
  return true;
}

async function assertSafePublicHostname(
  rawHost: string,
  opts?: { skipDns?: boolean },
): Promise<{ ok: true; host: string } | { ok: false; error: string }> {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return { ok: false, error: "Local/internal hostnames are blocked." };
  }
  if (isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: "Private or reserved IP addresses are blocked." };
    }
    return { ok: true, host };
  }
  if (!opts?.skipDns) {
    try {
      const addresses = await lookup(host, { all: true });
      if (!addresses || addresses.length === 0) {
        return { ok: false, error: "Hostname did not resolve." };
      }
      for (const entry of addresses) {
        if (isPrivateOrReservedIp(entry.address)) {
          return { ok: false, error: "Hostname resolves to a private or reserved IP address." };
        }
      }
    } catch {
      return { ok: false, error: "Hostname DNS resolution failed." };
    }
  }
  return { ok: true, host };
}

/**
 * Validates that a URL is safe for server-side outbound HTTP(S) fetching (blocks SSRF).
 */
export async function assertSafePublicHttpUrl(
  rawUrl: string,
  opts?: { skipDns?: boolean }
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Invalid URL syntax." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only http(s) URLs are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials in URL are not allowed." };
  }
  const hostCheck = await assertSafePublicHostname(parsed.hostname, opts);
  if (!hostCheck.ok) return hostCheck;
  return { ok: true, url: parsed };
}

/** SMTP submission ports Workers and the app will open. Port 25 is blocked. */
export const ALLOWED_SMTP_PORTS = [465, 587, 2465, 2525, 2587] as const;

/**
 * Validates a merchant-controlled SMTP host/port before save or send (blocks SSRF).
 */
export async function assertSafePublicSmtpHost(
  rawHost: string,
  port: number,
  opts?: { skipDns?: boolean },
): Promise<{ ok: true; host: string; port: number } | { ok: false; error: string }> {
  const host = String(rawHost || "").trim();
  if (!host || /[\s/\\]/.test(host) || host.includes("://") || host.includes("@")) {
    return { ok: false, error: "Invalid SMTP host." };
  }
  if (!Number.isInteger(port) || !(ALLOWED_SMTP_PORTS as readonly number[]).includes(port)) {
    return {
      ok: false,
      error: "SMTP port must be 465, 587, 2465, 2525, or 2587.",
    };
  }
  const hostCheck = await assertSafePublicHostname(host, opts);
  if (!hostCheck.ok) return hostCheck;
  return { ok: true, host: hostCheck.host, port };
}

/**
 * Sanitizes URLs placed into HTML email `src` / `href` attributes.
 * Blocks `javascript:`, `vbscript:`, control chars, and quote breakout.
 */
export function sanitizeEmailAttributeUrl(
  rawUrl: string | null | undefined,
  opts?: { allowPngDataUrl?: boolean }
): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\r\n\t\0"'<>]/.test(trimmed)) return null;
  if (opts?.allowPngDataUrl && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Redacts potential secrets, tokens, connection strings, signed Storage URLs, and encrypted values from server error logs.
 */
export function sanitizeErrorForLog(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "unknown error");
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "postgresql://[REDACTED]")
    .replace(/https?:\/\/[^\s'"]*\/storage\/v1\/object\/(?:sign|upload\/sign)\/[^\s'"]+/gi, "[SIGNED_STORAGE_URL_REDACTED]")
    .replace(/([?&](?:token|X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token)=)[^&\s'"]+/gi, "$1[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\bre_[A-Za-z0-9_-]+/g, "re_[REDACTED]")
    .replace(/shp(?:at|ca|ss|ua)_[A-Za-z0-9_-]+/g, "shp_[REDACTED]")
    .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, "sb_[REDACTED]")
    .replace(/sbp_[A-Za-z0-9_-]+/g, "sbp_[REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[JWT_REDACTED]")
    .replace(/enc:(?:v[12]:)?[A-Za-z0-9+/=_:-]+/gi, "enc:[REDACTED]")
    .slice(0, 300);
}

/**
 * Best-effort network label for secondary rate limiting.
 *
 * IMPORTANT: `X-Forwarded-For` / `X-Real-IP` are client-controllable unless the
 * platform strips/overwrites them at the edge. After Shopify app-proxy auth, shop
 * identity comes from the verified session — never from these headers.
 * Do not treat this value as a verified client identity or sole abuse key.
 */
export function extractClientIp(request: Request): string {
  return extractUntrustedNetworkLabel(request);
}

/**
 * Explicit alias: network label is untrusted without platform-trusted proxy config.
 */
export function extractUntrustedNetworkLabel(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp ? realIp.slice(0, 64) : "unknown";
}

type RateBucket = { timestamps: number[] };
const rateLimitStore = new Map<string, RateBucket>();
const MAX_RATE_KEYS = 5000;

/**
 * Simple sliding-window in-memory rate limiter for storefront / proxy endpoints.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now()
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const cutoff = nowMs - windowMs;
  let bucket = rateLimitStore.get(key);
  if (!bucket) {
    if (rateLimitStore.size >= MAX_RATE_KEYS) {
      const oldestKey = rateLimitStore.keys().next().value;
      if (oldestKey !== undefined) rateLimitStore.delete(oldestKey);
    }
    bucket = { timestamps: [] };
    rateLimitStore.set(key, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }
  bucket.timestamps.push(nowMs);
  return {
    allowed: true,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function clearRateLimitStoreForTesting(): void {
  rateLimitStore.clear();
}

/**
 * Returns true when outbound emails MUST be suppressed (local/staging safety switch).
 */
export function isOutboundEmailDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = (env.APPROVEFY_DISABLE_OUTBOUND_EMAIL || "").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}
