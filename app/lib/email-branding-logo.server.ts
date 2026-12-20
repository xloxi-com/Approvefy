/**
 * Email branding logo storage for isolated local / staging.
 *
 * Shopify Files (fileCreate / stagedUploadsCreate) requires `write_files` /
 * `read_files`, which are not in the current app scopes and must not be
 * requested silently. The private registration bucket must stay private.
 *
 * This module stores branding logos under a dedicated local path and serves them
 * via an opaque public HTTPS URL on the app host — suitable for outgoing email.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isCloudflareWorkersRuntime } from "./runtime.server";
function isSafeBrandingObjectPath(objectPath: string): boolean {
  if (!objectPath || objectPath.includes("\\") || objectPath.startsWith("/") || objectPath.includes("..")) {
    return false;
  }
  return /^tenants\/[a-f0-9]{16}\/logos\/[a-f0-9]{32}\.(png|jpg)$/.test(objectPath);
}

function detectPngOrJpegMime(buffer: Buffer): "image/png" | "image/jpeg" | null {
  if (!buffer || buffer.length < 4) return null;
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
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

export const EMAIL_BRANDING_LOGO_MAX_BYTES = 1_000_000;
export const EMAIL_BRANDING_LOGO_BUCKET = "email-branding";
export const EMAIL_BRANDING_LOGO_MIN_PX = 1;
export const EMAIL_BRANDING_LOGO_MAX_PX = 4000;

const UPLOAD_WINDOW_MS = 60_000;
const UPLOAD_LIMIT = 8;
const uploadBuckets = new Map<string, { count: number; resetAt: number }>();

export function shopHashForEmailBranding(shop: string): string {
  return createHash("sha256").update(String(shop || "").trim().toLowerCase(), "utf8").digest("hex").slice(0, 16);
}

export function assertEmailBrandingUploadRate(shop: string): { ok: true } | { ok: false; retryAfterSeconds: number } {
  const key = shopHashForEmailBranding(shop);
  const now = Date.now();
  const row = uploadBuckets.get(key);
  if (!row || now >= row.resetAt) {
    uploadBuckets.set(key, { count: 1, resetAt: now + UPLOAD_WINDOW_MS });
    return { ok: true };
  }
  if (row.count >= UPLOAD_LIMIT) {
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((row.resetAt - now) / 1000)) };
  }
  row.count += 1;
  return { ok: true };
}

function getLocalRoot(): string | null {
  // Workers have no durable local disk for branding files.
  if (isCloudflareWorkersRuntime()) return null;
  const dir = (process.env.APPROVEFY_LOCAL_STORAGE_DIR || "").trim();
  if (!dir) return null;
  return path.resolve(dir);
}

export function resolveAppPublicOrigin(requestUrl?: string): string {
  const fromEnv = (process.env.SHOPIFY_APP_URL || process.env.HOST || "").trim().replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  if (requestUrl) {
    try {
      const u = new URL(requestUrl);
      return `${u.protocol}//${u.host}`;
    } catch {
      /* ignore */
    }
  }
  return "";
}

export type ValidatedEmailLogo = {
  mime: "image/png" | "image/jpeg";
  ext: "png" | "jpg";
  width: number;
  height: number;
  byteSize: number;
};

function readPngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null;
  // IHDR starts at byte 8; width/height are big-endian u32 at 16/20.
  if (buffer.toString("ascii", 12, 16) !== "IHDR") return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height) return null;
  return { width, height };
}

function readJpegDimensions(buffer: Buffer): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    if (marker === 0xd9 || marker === 0xda) return null;
    const size = buffer.readUInt16BE(offset + 2);
    if (size < 2) return null;
    // SOF0 / SOF1 / SOF2
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      if (!width || !height) return null;
      return { width, height };
    }
    offset += 2 + size;
  }
  return null;
}

export async function validateEmailBrandingLogoBuffer(
  buffer: Buffer,
  declaredMime?: string | null,
): Promise<{ ok: true; value: ValidatedEmailLogo } | { ok: false; error: string }> {
  if (!buffer?.byteLength) return { ok: false, error: "Uploaded file is empty." };
  if (buffer.byteLength > EMAIL_BRANDING_LOGO_MAX_BYTES) {
    return { ok: false, error: "Logo must be 1 MB or smaller." };
  }
  const detected = detectPngOrJpegMime(buffer);
  if (!detected) {
    return { ok: false, error: "Logo must be a valid PNG or JPEG image." };
  }
  const declared = String(declaredMime || "").trim().toLowerCase();
  if (
    declared &&
    declared !== detected &&
    !(declared === "image/jpg" && detected === "image/jpeg")
  ) {
    return { ok: false, error: "Declared file type does not match actual file content." };
  }

  const dims =
    detected === "image/png" ? readPngDimensions(buffer) : readJpegDimensions(buffer);
  if (!dims) {
    return { ok: false, error: "Logo image could not be read. The file may be corrupted." };
  }
  if (dims.width < EMAIL_BRANDING_LOGO_MIN_PX || dims.height < EMAIL_BRANDING_LOGO_MIN_PX) {
    return { ok: false, error: "Logo image is too small." };
  }
  if (dims.width > EMAIL_BRANDING_LOGO_MAX_PX || dims.height > EMAIL_BRANDING_LOGO_MAX_PX) {
    return { ok: false, error: "Logo image dimensions are too large." };
  }
  return {
    ok: true,
    value: {
      mime: detected,
      ext: detected === "image/png" ? "png" : "jpg",
      width: dims.width,
      height: dims.height,
      byteSize: buffer.byteLength,
    },
  };
}

export async function storeEmailBrandingLogo(opts: {
  shop: string;
  buffer: Buffer;
  declaredMime?: string | null;
  requestUrl?: string;
}): Promise<{ ok: true; publicUrl: string; objectPath: string } | { ok: false; error: string; status?: number }> {
  const shop = String(opts.shop || "").trim().toLowerCase();
  if (!shop) return { ok: false, error: "Shop is required.", status: 400 };

  const rate = assertEmailBrandingUploadRate(shop);
  if (!rate.ok) {
    return { ok: false, error: "Too many logo uploads. Try again shortly.", status: 429 };
  }

  const validated = await validateEmailBrandingLogoBuffer(opts.buffer, opts.declaredMime);
  if (!validated.ok) return { ok: false, error: validated.error, status: 400 };

  const localRoot = getLocalRoot();
  if (!localRoot) {
    return {
      ok: false,
      error:
        "Logo upload storage is not configured for this environment. Use an HTTPS image URL, or enable local branding storage for isolated development. Shopify Files requires write_files (not currently granted).",
      status: 503,
    };
  }

  const shopHash = shopHashForEmailBranding(shop);
  const fileId = `${randomBytes(16).toString("hex")}.${validated.value.ext}`;
  const objectPath = `tenants/${shopHash}/logos/${fileId}`;
  if (!isSafeBrandingObjectPath(objectPath)) {
    return { ok: false, error: "Generated logo path failed safety validation.", status: 500 };
  }

  const bucketRoot = path.resolve(localRoot, EMAIL_BRANDING_LOGO_BUCKET);
  const destAbs = path.resolve(bucketRoot, ...objectPath.split("/"));
  if (!destAbs.startsWith(bucketRoot + path.sep)) {
    return { ok: false, error: "Storage path traversal rejected.", status: 400 };
  }
  fs.mkdirSync(path.dirname(destAbs), { recursive: true, mode: 0o700 });
  fs.writeFileSync(destAbs, opts.buffer, { flag: "wx", mode: 0o600 });

  const origin = resolveAppPublicOrigin(opts.requestUrl);
  if (!origin) {
    return { ok: false, error: "App public URL is not configured for logo hosting.", status: 503 };
  }
  const publicUrl = `${origin}/api/email-branding-logo/${shopHash}/${fileId}`;
  return { ok: true, publicUrl, objectPath };
}

export function readEmailBrandingLogoFile(shopHash: string, fileId: string): {
  ok: true;
  buffer: Buffer;
  mime: string;
} | { ok: false; error: string } {
  const hash = String(shopHash || "").trim().toLowerCase();
  const id = String(fileId || "").trim().toLowerCase();
  if (!/^[a-f0-9]{16}$/.test(hash)) return { ok: false, error: "invalid" };
  if (!/^[a-f0-9]{32}\.(png|jpg)$/.test(id)) return { ok: false, error: "invalid" };

  const localRoot = getLocalRoot();
  if (!localRoot) return { ok: false, error: "missing" };

  const objectPath = `tenants/${hash}/logos/${id}`;
  if (!isSafeBrandingObjectPath(objectPath)) return { ok: false, error: "invalid" };

  const bucketRoot = path.resolve(localRoot, EMAIL_BRANDING_LOGO_BUCKET);
  const abs = path.resolve(bucketRoot, ...objectPath.split("/"));
  if (!abs.startsWith(bucketRoot + path.sep)) return { ok: false, error: "invalid" };
  if (!fs.existsSync(abs)) return { ok: false, error: "missing" };

  const buffer = fs.readFileSync(abs);
  if (buffer.byteLength === 0 || buffer.byteLength > EMAIL_BRANDING_LOGO_MAX_BYTES) {
    return { ok: false, error: "invalid" };
  }
  const mime = id.endsWith(".png") ? "image/png" : "image/jpeg";
  const detected = detectPngOrJpegMime(buffer);
  if (detected !== mime) return { ok: false, error: "invalid" };
  return { ok: true, buffer, mime };
}
