import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { Buffer } from "node:buffer";
import type { PrismaClient } from "@prisma/client";
import prisma from "../db.server";
import {
  MAX_UPLOAD_BYTES,
  buildTenantScopedStoragePath,
  extractFileUrlsFromCustomData,
  isSafeRelativeStoragePath,
  isSafeStorageBucketName,
  isServerMintedTenantRegistrationPathForShop,
  isTenantStoragePathAllowedForShop,
  sanitizeErrorForLog,
  validateUploadedFileBuffer,
} from "./security.server";
import { isCloudflareWorkersRuntime } from "./runtime.server";

const DEFAULT_BUCKET = (process.env.SUPABASE_UPLOAD_BUCKET || "b2b-uploads").trim() || "b2b-uploads";

function getLocalStorageRoot(): string | null {
  // Workers have no durable local disk. Keep private Supabase Storage.
  if (isCloudflareWorkersRuntime()) return null;
  const dir = (process.env.APPROVEFY_LOCAL_STORAGE_DIR || "").trim();
  if (!dir) return null;
  return path.resolve(dir);
}

/**
 * Rejects public/anon/publishable Supabase keys even if accidentally placed in a server env var.
 */
function isRejectedPublicSupabaseKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return true;
  if (/^sb_publishable_/i.test(trimmed)) return true;
  const parts = trimmed.split(".");
  if (parts.length === 3 && parts[0].startsWith("eyJ")) {
    try {
      const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
      const parsed = JSON.parse(payloadJson) as { role?: unknown };
      const role = String(parsed.role || "").trim().toLowerCase();
      if (role === "anon" || role === "authenticated") {
        return true;
      }
    } catch {
      return true;
    }
  }
  return false;
}

/**
 * Resolves privileged server-side Supabase Storage credentials.
 * Security invariant (Phase 08A / Phase 2):
 * - NEVER falls back to `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEY`.
 * - Requires server-side `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`.
 * - Rejects publishable or `anon` JWT role keys fail-closed.
 */
export function resolvePrivilegedSupabaseConfig(
  env: NodeJS.ProcessEnv = process.env
): { supabaseUrl: string; supabaseKey: string } | null {
  // Fail-closed: in local staging with local storage adapter configured, never talk to remote Supabase.
  if (getLocalStorageRoot()) return null;
  const supabaseUrl = (env.SUPABASE_URL || "").trim();
  const supabaseKey = (
    env.SUPABASE_SECRET_KEY ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  if (!supabaseUrl || !supabaseKey) return null;
  if (isRejectedPublicSupabaseKey(supabaseKey)) return null;
  try {
    const u = new URL(supabaseUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  } catch {
    return null;
  }
  return { supabaseUrl, supabaseKey };
}

function getSupabaseClient(env: NodeJS.ProcessEnv = process.env) {
  const cfg = resolvePrivilegedSupabaseConfig(env);
  if (!cfg) return null;
  return createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Phase 13H.2 — Mint a Supabase signed upload URL (valid ~2 hours; upsert disabled).
 * Service-role only. Never call from browser / Liquid.
 * Returns opaque token + URL; callers must not log them.
 */
export async function createSignedUploadUrl(opts: {
  bucket: string;
  objectPath: string;
}): Promise<
  | { ok: true; signedUrl: string; token: string; path: string }
  | { ok: false; error: string }
> {
  if (getLocalStorageRoot()) {
    return { ok: false, error: "Remote signed upload unavailable in local storage mode." };
  }
  if (!isSafeStorageBucketName(opts.bucket) || !isSafeRelativeStoragePath(opts.objectPath)) {
    return { ok: false, error: "Unsafe storage bucket or object path." };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: "Storage credentials are not configured." };
  try {
    const { data, error } = await client.storage
      .from(opts.bucket)
      .createSignedUploadUrl(opts.objectPath, { upsert: false });
    if (error || !data?.signedUrl || !data?.token) {
      return { ok: false, error: "Failed to create signed upload URL." };
    }
    return {
      ok: true,
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path || opts.objectPath,
    };
  } catch {
    return { ok: false, error: "Failed to create signed upload URL." };
  }
}

function parseTotalSizeFromContentRange(header: string | null): number | null {
  if (!header) return null;
  const match = header.match(/bytes\s+(?:\d+-\d+|\*)\/(\d+)/i);
  if (!match) return null;
  const total = Number(match[1]);
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

async function readCappedHeadFromResponse(res: Response, maxHead: number): Promise<Buffer> {
  if (!res.body) {
    const ab = await res.arrayBuffer();
    return Buffer.from(ab).subarray(0, maxHead);
  }
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let totalRead = 0;
  try {
    while (totalRead < maxHead) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const needed = maxHead - totalRead;
      const slice = value.byteLength > needed ? value.subarray(0, needed) : value;
      chunks.push(Buffer.from(slice));
      totalRead += slice.byteLength;
      if (totalRead >= maxHead) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, totalRead);
}

/**
 * Bounded head inspect for verification (magic bytes + size).
 * Uses authenticated HTTP `Range: bytes=0-<maxHead-1>` against Supabase Storage so
 * 25 MB objects are never buffered into server/Worker memory just to verify magic bytes.
 */
export async function inspectStoredObjectHead(opts: {
  bucket: string;
  objectPath: string;
  maxHeadBytes?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; byteSize: number; head: Buffer } | { ok: false; error: string }> {
  const maxHead = Math.max(8, Math.min(256, opts.maxHeadBytes ?? 64));
  if (!isSafeStorageBucketName(opts.bucket) || !isSafeRelativeStoragePath(opts.objectPath)) {
    return { ok: false, error: "Unsafe object path." };
  }

  const localRoot = getLocalStorageRoot();
  if (localRoot) {
    const bucketRoot = path.resolve(localRoot, opts.bucket);
    const abs = path.resolve(bucketRoot, ...opts.objectPath.split("/"));
    if (!abs.startsWith(bucketRoot + path.sep) || !fs.existsSync(abs)) {
      return { ok: false, error: "Uploaded object not found." };
    }
    const st = fs.statSync(abs);
    if (st.size > MAX_UPLOAD_BYTES) {
      return { ok: false, error: "Stored object exceeds maximum allowed size." };
    }
    const fd = fs.openSync(abs, "r");
    try {
      const len = Math.min(maxHead, st.size);
      const head = Buffer.alloc(len);
      fs.readSync(fd, head, 0, len, 0);
      return { ok: true, byteSize: st.size, head };
    } finally {
      fs.closeSync(fd);
    }
  }

  const cfg = resolvePrivilegedSupabaseConfig();
  if (!cfg) return { ok: false, error: "Storage backend not configured." };

  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  try {
    const baseUrl = cfg.supabaseUrl.replace(/\/+$/, "");
    const encodedObjectPath = opts.objectPath
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    const objectUrl = `${baseUrl}/storage/v1/object/${encodeURIComponent(opts.bucket)}/${encodedObjectPath}`;

    const res = await fetchFn(objectUrl, {
      method: "GET",
      headers: {
        apikey: cfg.supabaseKey,
        Authorization: `Bearer ${cfg.supabaseKey}`,
        Range: `bytes=0-${maxHead - 1}`,
      },
    });

    if (res.status === 416) {
      // Range Not Satisfiable on bytes=0-N implies a 0-byte object.
      await res.body?.cancel().catch(() => {});
      return { ok: true, byteSize: 0, head: Buffer.alloc(0) };
    }

    if (!res.ok && res.status !== 206) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, error: "Uploaded object not found." };
    }

    let byteSize = parseTotalSizeFromContentRange(res.headers.get("content-range"));
    if (byteSize == null && res.status === 200) {
      const cl = res.headers.get("content-length");
      if (cl && /^\d+$/.test(cl.trim())) {
        byteSize = Number(cl.trim());
      }
    }

    const head = await readCappedHeadFromResponse(res, maxHead);

    if (byteSize == null) {
      const client = getSupabaseClient();
      if (client) {
        const { data: infoData, error: infoErr } = await client.storage
          .from(opts.bucket)
          .info(opts.objectPath);
        if (!infoErr && infoData && typeof infoData.size === "number") {
          byteSize = infoData.size;
        }
      }
    }

    if (byteSize == null) {
      return { ok: false, error: "Unable to verify stored object size." };
    }
    if (byteSize > MAX_UPLOAD_BYTES) {
      return { ok: false, error: "Stored object exceeds maximum allowed size." };
    }

    return { ok: true, byteSize, head };
  } catch {
    return { ok: false, error: "Failed to inspect stored object." };
  }
}

/** Idempotent Storage object deletion (local or remote). */
export async function deleteStorageObject(bucket: string, objectPath: string): Promise<void> {
  if (!isSafeStorageBucketName(bucket) || !isSafeRelativeStoragePath(objectPath)) return;
  const localRoot = getLocalStorageRoot();
  if (localRoot) {
    const bucketRoot = path.resolve(localRoot, bucket);
    const abs = path.resolve(bucketRoot, ...objectPath.split("/"));
    if (abs.startsWith(bucketRoot + path.sep) && fs.existsSync(abs)) {
      fs.unlinkSync(abs);
    }
    return;
  }
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.storage.from(bucket).remove([objectPath]);
  } catch {
    /* idempotent best-effort */
  }
}

/**
 * Uploads a validated file buffer to private/local or Supabase Storage.
 * - Enforces decoded byte-size and magic-byte validation.
 * - Uses tenant-scoped object paths (`tenants/<shopHash>/registrations/<ts>-<uuid>.<ext>`) when `shop` is provided.
 * - In local staging mode (`APPROVEFY_LOCAL_STORAGE_DIR`), writes to an isolated local private directory
 *   and returns a `storage://<bucket>/<objectPath>` reference (zero external network calls).
 */
export async function uploadFileToSupabase(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  opts?: { shop?: string; bucket?: string }
): Promise<{ url: string | null; storagePath?: string; error: string | null }> {
  const validated = validateUploadedFileBuffer(buffer, mimeType);
  if (!validated.ok) {
    return { url: null, error: validated.error };
  }

  const bucketName = (opts?.bucket || process.env.SUPABASE_UPLOAD_BUCKET || DEFAULT_BUCKET).trim();
  if (!isSafeStorageBucketName(bucketName)) {
    return { url: null, error: "Storage bucket name failed safety validation." };
  }
  const objectPath = opts?.shop
    ? buildTenantScopedStoragePath(opts.shop, validated.mime)
    : `registrations/${Date.now()}-${fileName.replace(/[^a-zA-Z0-9.\-_]/g, "_")}`;

  if (!isSafeRelativeStoragePath(objectPath)) {
    return { url: null, error: "Generated storage object path failed safety validation." };
  }

  const localRoot = getLocalStorageRoot();
  if (localRoot) {
    const bucketRoot = path.resolve(localRoot, bucketName);
    const destAbs = path.resolve(bucketRoot, ...objectPath.split("/"));
    if (!destAbs.startsWith(bucketRoot + path.sep)) {
      return { url: null, error: "Storage path traversal rejected." };
    }
    fs.mkdirSync(path.dirname(destAbs), { recursive: true, mode: 0o700 });
    fs.writeFileSync(destAbs, buffer, { flag: "wx", mode: 0o600 });
    return {
      url: `storage://${bucketName}/${objectPath}`,
      storagePath: objectPath,
      error: null,
    };
  }

  const client = getSupabaseClient();
  if (!client) {
    return {
      url: null,
      error: "Storage credentials are not configured.",
    };
  }

  try {
    const { data, error } = await client.storage
      .from(bucketName)
      .upload(objectPath, buffer, {
        contentType: validated.mime,
        upsert: false,
      });

    if (error || !data?.path) {
      console.error("[Approvefy Storage] Upload failed:", sanitizeErrorForLog(error?.message || "upload_error"));
      return { url: null, error: "File upload failed." };
    }

    if (!isSafeRelativeStoragePath(data.path)) {
      return { url: null, error: "Storage backend returned an unsafe path." };
    }

    // Security invariant (Phase 08A / Phase 2): ALWAYS emit private `storage://` references.
    // Never generate public URLs and never allow an environment flag to re-enable public customer document storage.
    return {
      url: `storage://${bucketName}/${data.path}`,
      storagePath: data.path,
      error: null,
    };
  } catch (err) {
    console.error("[Approvefy Storage] Unexpected upload error:", sanitizeErrorForLog(err));
    return { url: null, error: "File upload failed." };
  }
}

/**
 * Parses either a `storage://<bucket>/<path>` URI or a Supabase Storage URL
 * into `{ bucket, objectPath }` while strictly rejecting bucket/path traversal.
 */
export function parseStorageReference(
  rawUrlOrRef: string
): { bucket: string; objectPath: string; isLegacyPublicUrl: boolean } | null {
  if (!rawUrlOrRef || typeof rawUrlOrRef !== "string") return null;
  const trimmed = rawUrlOrRef.trim();

  if (trimmed.startsWith("storage://")) {
    const rest = trimmed.slice("storage://".length);
    const slash = rest.indexOf("/");
    if (slash <= 0) return null;
    const bucket = rest.slice(0, slash).trim();
    const objectPath = rest.slice(slash + 1).split("?")[0].trim();
    if (!isSafeStorageBucketName(bucket) || !isSafeRelativeStoragePath(objectPath)) return null;
    return { bucket, objectPath, isLegacyPublicUrl: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const configuredSupaUrl = (process.env.SUPABASE_URL || "").trim();
  const isLocalDiskMode = Boolean(getLocalStorageRoot());
  if (configuredSupaUrl && !isLocalDiskMode) {
    try {
      const trustedOrigin = new URL(configuredSupaUrl).origin.toLowerCase();
      if (parsed.origin.toLowerCase() !== trustedOrigin) {
        return null;
      }
    } catch {
      return null;
    }
  } else {
    // In local-storage mode or without SUPABASE_URL configured, accept only *.supabase.co
    // (or explicitly configured SUPABASE_URL origin) — never arbitrary external hosts or metadata IPs.
    const hostLower = parsed.hostname.toLowerCase();
    let matchesConfigured = false;
    if (configuredSupaUrl) {
      try {
        matchesConfigured = parsed.origin.toLowerCase() === new URL(configuredSupaUrl).origin.toLowerCase();
      } catch {
        matchesConfigured = false;
      }
    }
    if (!matchesConfigured && !hostLower.endsWith(".supabase.co")) {
      return null;
    }
  }
  const match = parsed.pathname.match(
    /^\/storage\/v1\/object\/(public|authenticated|sign)\/([^/]+)\/(.+)$/
  );
  if (!match) return null;
  const visibility = match[1];
  let bucket: string;
  let objectPath: string;
  try {
    bucket = decodeURIComponent(match[2]);
    objectPath = decodeURIComponent(match[3]);
  } catch {
    return null;
  }
  if (!isSafeStorageBucketName(bucket) || !isSafeRelativeStoragePath(objectPath)) return null;
  return {
    bucket,
    objectPath,
    isLegacyPublicUrl: visibility === "public",
  };
}

/**
 * Extracts the storage object path from a Supabase legacy URL or `storage://` URI.
 */
export function getStoragePathFromPublicUrl(url: string): string | null {
  const ref = parseStorageReference(url);
  return ref ? ref.objectPath : null;
}

/**
 * Server-side authenticated file download supporting:
 * - Isolated local private Storage (`APPROVEFY_LOCAL_STORAGE_DIR`)
 * - Private Supabase Storage buckets (`client.storage.from(bucket).download()`)
 * - Legacy public Supabase Storage URLs (downloaded via authenticated server-side client)
 */
export async function downloadFileFromStorage(
  rawUrlOrRef: string,
  opts?: { expectedShop?: string }
): Promise<{ ok: true; buffer: Buffer; contentType: string } | { ok: false; status: number; error: string }> {
  const ref = parseStorageReference(rawUrlOrRef);
  if (!ref) {
    return { ok: false, status: 400, error: "Invalid or unsafe storage reference." };
  }

  if (opts?.expectedShop && !isTenantStoragePathAllowedForShop(ref.objectPath, opts.expectedShop)) {
    return { ok: false, status: 403, error: "Cross-tenant storage path access denied." };
  }

  const localRoot = getLocalStorageRoot();
  if (localRoot) {
    const bucketRoot = path.resolve(localRoot, ref.bucket);
    const fileAbs = path.resolve(bucketRoot, ...ref.objectPath.split("/"));
    if (!fileAbs.startsWith(bucketRoot + path.sep) || !fs.existsSync(fileAbs)) {
      return { ok: false, status: 404, error: "File not found." };
    }
    const buf = fs.readFileSync(fileAbs);
    const validated = validateUploadedFileBuffer(buf, null);
    return {
      ok: true,
      buffer: buf,
      contentType: validated.ok ? validated.mime : "application/octet-stream",
    };
  }

  let supabaseHost: string | null = null;
  if (process.env.SUPABASE_URL) {
    try {
      supabaseHost = new URL(process.env.SUPABASE_URL).hostname.toLowerCase();
    } catch {
      supabaseHost = null;
    }
  }
  if (!rawUrlOrRef.trim().startsWith("storage://")) {
    try {
      const parsed = new URL(rawUrlOrRef.trim());
      if (!supabaseHost || parsed.hostname.toLowerCase() !== supabaseHost) {
        return { ok: false, status: 403, error: "URL host not allowed." };
      }
    } catch {
      return { ok: false, status: 400, error: "Invalid URL." };
    }
  }

  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, status: 503, error: "Storage backend not configured." };
  }

  const { data, error } = await client.storage.from(ref.bucket).download(ref.objectPath);
  if (error || !data) {
    return { ok: false, status: 404, error: "File not found in storage." };
  }
  const buf = Buffer.from(await data.arrayBuffer());
  const validated = validateUploadedFileBuffer(buf, null);
  return {
    ok: true,
    buffer: buf,
    contentType: validated.ok ? validated.mime : "application/octet-stream",
  };
}

/**
 * Generates a short-lived signed URL (default 60s) for authenticated private Storage downloads.
 * Callers MUST NOT log the returned signed URL.
 */
export async function createSignedStorageUrl(
  rawUrlOrRef: string,
  expiresInSeconds: number = 60
): Promise<{ url: string | null; error: string | null }> {
  const ref = parseStorageReference(rawUrlOrRef);
  if (!ref) return { url: null, error: "Invalid storage reference." };
  const clampedTtl = Math.max(15, Math.min(300, Math.floor(expiresInSeconds)));
  const client = getSupabaseClient();
  if (!client) return { url: null, error: "Remote Supabase client unavailable in local storage mode." };
  const { data, error } = await client.storage
    .from(ref.bucket)
    .createSignedUrl(ref.objectPath, clampedTtl);
  if (error || !data?.signedUrl) {
    return { url: null, error: "Failed to sign URL." };
  }
  return { url: data.signedUrl, error: null };
}

/** Buckets Approvefy writes registration uploads to; references to any other bucket are never trusted. */
export function getAllowedStorageBuckets(): ReadonlySet<string> {
  const allowed = new Set<string>(["b2b-uploads"]);
  if (isSafeStorageBucketName(DEFAULT_BUCKET)) allowed.add(DEFAULT_BUCKET);
  return allowed;
}

/** `RegistrationFile.migrationStatus` values accepted as verified ownership evidence. */
export const TRUSTED_REGISTRATION_FILE_STATUSES: ReadonlySet<string> = new Set([
  "active",
  "verified_legacy",
]);

export type StorageOwnershipDb = {
  registrationFile?: Pick<PrismaClient["registrationFile"], "findFirst">;
};

export type StorageRefOwnershipDenial =
  | "invalid_ref"
  | "unauthorized_bucket"
  | "cross_tenant_path"
  | "owned_by_other_tenant"
  | "owned_by_other_registration"
  | "deleted_registration_file"
  | "unclaimed_upload_object"
  | "unverified_legacy_file"
  | "ownership_check_failed";

export type StorageRefOwnershipResult =
  | {
      ok: true;
      ref: { bucket: string; objectPath: string; isLegacyPublicUrl: boolean };
      via: "tenant_path" | "registration_file";
      registrationFileId?: string;
    }
  | {
      ok: false;
      reason: StorageRefOwnershipDenial;
      ref?: { bucket: string; objectPath: string; isLegacyPublicUrl: boolean };
      isUnresolvedLegacy?: boolean;
    };

export interface DeleteCustomDataFilesReport {
  deletedCount: number;
  skippedCount: number;
  unresolvedLegacyRefs: Array<{
    bucket: string;
    objectPath: string;
    reason: StorageRefOwnershipDenial;
  }>;
}

/**
 * Verifies whether a Storage reference may be downloaded or deleted on behalf of `shop`.
 *
 * Security invariants:
 * - `Registration.customData` NEVER establishes Storage ownership on its own.
 * - Absence of another shop's reference NEVER establishes ownership (orphaned files fail closed).
 * - Uses indexed `RegistrationFile` (`@@unique([bucket, objectPath])`) lookups only — zero cross-shop
 *   or full-table `Registration.customData` scans.
 * - Verified legacy documents (`registrations/...` with an active or `verified_legacy` `RegistrationFile`
 *   row owned by `shop` and matching `registrationId` when supplied) are preserved.
 * - Unresolved legacy files without `RegistrationFile` evidence fail closed (`unverified_legacy_file`).
 */
export async function verifyStorageRefOwnershipForShop(
  rawUrlOrRef: string,
  shop: string,
  opts?: { db?: StorageOwnershipDb; registrationId?: string | null },
): Promise<StorageRefOwnershipResult> {
  const normalizedShop = (shop || "").trim().toLowerCase();
  const ref = typeof rawUrlOrRef === "string" ? parseStorageReference(rawUrlOrRef) : null;
  if (!ref || !normalizedShop) return { ok: false, reason: "invalid_ref" };
  if (!getAllowedStorageBuckets().has(ref.bucket)) {
    return { ok: false, reason: "unauthorized_bucket", ref, isUnresolvedLegacy: false };
  }
  if (!isTenantStoragePathAllowedForShop(ref.objectPath, normalizedShop)) {
    return { ok: false, reason: "cross_tenant_path", ref, isUnresolvedLegacy: false };
  }

  const expectedRegId = (opts?.registrationId || "").trim();
  const db = opts?.db ?? (prisma as unknown as StorageOwnershipDb);
  const canQueryFileTable = typeof db?.registrationFile?.findFirst === "function";
  const isLegacyPreTenantPath = !ref.objectPath.startsWith("tenants/");

  if (canQueryFileTable) {
    try {
      const ownedActive = await db.registrationFile!.findFirst({
        where: {
          shop: normalizedShop,
          bucket: ref.bucket,
          objectPath: ref.objectPath,
          deletedAt: null,
        },
        select: {
          id: true,
          shop: true,
          registrationId: true,
          migrationStatus: true,
          deletedAt: true,
        },
      });

      if (ownedActive) {
        const status = String(ownedActive.migrationStatus || "active").trim();
        if (!TRUSTED_REGISTRATION_FILE_STATUSES.has(status)) {
          return {
            ok: false,
            reason: "unverified_legacy_file",
            ref,
            isUnresolvedLegacy: true,
          };
        }
        if (
          expectedRegId &&
          ownedActive.registrationId &&
          ownedActive.registrationId !== expectedRegId
        ) {
          return {
            ok: false,
            reason: "owned_by_other_registration",
            ref,
            isUnresolvedLegacy: false,
          };
        }
        return {
          ok: true,
          ref,
          via: "registration_file",
          registrationFileId: ownedActive.id,
        };
      }

      const anyRow = await db.registrationFile!.findFirst({
        where: {
          bucket: ref.bucket,
          objectPath: ref.objectPath,
        },
        select: {
          shop: true,
          deletedAt: true,
        },
      });

      if (anyRow) {
        if (String(anyRow.shop || "").trim().toLowerCase() !== normalizedShop) {
          return {
            ok: false,
            reason: "owned_by_other_tenant",
            ref,
            isUnresolvedLegacy: false,
          };
        }
        if (anyRow.deletedAt != null) {
          return {
            ok: false,
            reason: "deleted_registration_file",
            ref,
            isUnresolvedLegacy: false,
          };
        }
      }
    } catch (err) {
      console.error("[Approvefy Storage] Ownership check failed:", sanitizeErrorForLog(err));
      return {
        ok: false,
        reason: "ownership_check_failed",
        ref,
        isUnresolvedLegacy: isLegacyPreTenantPath,
      };
    }
  }

  if (isServerMintedTenantRegistrationPathForShop(ref.objectPath, normalizedShop)) {
    return { ok: true, ref, via: "tenant_path" };
  }

  if (ref.objectPath.startsWith("tenants/")) {
    return {
      ok: false,
      reason: "unclaimed_upload_object",
      ref,
      isUnresolvedLegacy: false,
    };
  }

  // Legacy pre-tenant path without trusted RegistrationFile evidence: fail closed.
  return {
    ok: false,
    reason: "unverified_legacy_file",
    ref,
    isUnresolvedLegacy: true,
  };
}

/**
 * Deletes Storage objects referenced by a registration's customData (or by trusted
 * `RegistrationFile` rows passed as `{ _file: "storage://..." }`) that `shop` verifiably owns.
 * Forged, cross-tenant, unauthorized-bucket, orphaned, or unresolved legacy references are never
 * deleted and are reported without modifying existing data.
 */
export async function deleteSupabaseFilesFromCustomData(
  customData: Record<string, unknown> | null,
  opts: { shop: string; registrationId?: string | null; db?: StorageOwnershipDb },
): Promise<DeleteCustomDataFilesReport> {
  const report: DeleteCustomDataFilesReport = {
    deletedCount: 0,
    skippedCount: 0,
    unresolvedLegacyRefs: [],
  };
  if (!customData) return report;

  const refsByBucket = new Map<string, Set<string>>();

  for (const raw of extractFileUrlsFromCustomData(customData)) {
    if (!parseStorageReference(raw)) continue;
    const verdict = await verifyStorageRefOwnershipForShop(raw, opts.shop, {
      db: opts.db,
      registrationId: opts.registrationId,
    });
    if (!verdict.ok) {
      report.skippedCount += 1;
      if (verdict.isUnresolvedLegacy && verdict.ref) {
        report.unresolvedLegacyRefs.push({
          bucket: verdict.ref.bucket,
          objectPath: verdict.ref.objectPath,
          reason: verdict.reason,
        });
      }
      continue;
    }
    const parsed = verdict.ref;
    const set = refsByBucket.get(parsed.bucket) || new Set<string>();
    set.add(parsed.objectPath);
    refsByBucket.set(parsed.bucket, set);
  }

  if (report.skippedCount > 0) {
    console.warn(
      `[Approvefy Storage] Preserved ${report.skippedCount} non-deletable Storage reference(s) (unresolvedLegacy=${report.unresolvedLegacyRefs.length}).`,
    );
  }
  if (refsByBucket.size === 0) return report;

  const localRoot = getLocalStorageRoot();
  if (localRoot) {
    for (const [bucket, pathSet] of refsByBucket.entries()) {
      const bucketRoot = path.resolve(localRoot, bucket);
      for (const objPath of pathSet) {
        const targetAbs = path.resolve(bucketRoot, ...objPath.split("/"));
        if (targetAbs.startsWith(bucketRoot + path.sep) && fs.existsSync(targetAbs)) {
          fs.unlinkSync(targetAbs);
          report.deletedCount += 1;
        }
      }
    }
    return report;
  }

  const client = getSupabaseClient();
  if (!client) return report;
  for (const [bucket, pathSet] of refsByBucket.entries()) {
    const paths = [...pathSet];
    try {
      const { error } = await client.storage.from(bucket).remove(paths);
      if (error) {
        console.error("[Approvefy Storage] Bulk delete error:", sanitizeErrorForLog(error.message));
      } else {
        report.deletedCount += paths.length;
      }
    } catch (err) {
      console.error("[Approvefy Storage] Delete exception:", sanitizeErrorForLog(err));
    }
  }
  return report;
}
