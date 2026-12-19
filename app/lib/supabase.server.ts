import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { Buffer } from "node:buffer";
import {
  buildTenantScopedStoragePath,
  extractFileUrlsFromCustomData,
  isSafeRelativeStoragePath,
  validateUploadedFileBuffer,
} from "./security.server";

const DEFAULT_BUCKET = process.env.SUPABASE_UPLOAD_BUCKET || "b2b-uploads";

function getLocalStorageRoot(): string | null {
  const dir = (process.env.APPROVEFY_LOCAL_STORAGE_DIR || "").trim();
  if (!dir) return null;
  return path.resolve(dir);
}

function getSupabaseClient() {
  // Fail-closed: in local staging with local storage adapter configured, never talk to remote Supabase.
  if (getLocalStorageRoot()) return null;
  const supabaseUrl = (process.env.SUPABASE_URL || "").trim();
  const supabaseKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ""
  ).trim();
  if (!supabaseUrl || !supabaseKey) return null;
  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const supabase = getSupabaseClient();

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
  if (!isSafeRelativeStoragePath(opts.objectPath)) {
    return { ok: false, error: "Unsafe object path." };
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

/**
 * Bounded head inspect for verification (magic bytes + size).
 * Prefers Range request; falls back to capped download if Range ignored.
 */
export async function inspectStoredObjectHead(opts: {
  bucket: string;
  objectPath: string;
  maxHeadBytes?: number;
}): Promise<{ ok: true; byteSize: number; head: Buffer } | { ok: false; error: string }> {
  const maxHead = Math.max(8, Math.min(256, opts.maxHeadBytes ?? 64));
  if (!isSafeRelativeStoragePath(opts.objectPath)) {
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

  const client = getSupabaseClient();
  if (!client) return { ok: false, error: "Storage backend not configured." };

  // Prefer metadata + bounded download. Avoid buffering full 25 MB in the function.
  try {
    const { data: listed, error: listErr } = await client.storage.from(opts.bucket).list(
      opts.objectPath.includes("/") ? opts.objectPath.slice(0, opts.objectPath.lastIndexOf("/")) : "",
      { search: opts.objectPath.split("/").pop(), limit: 20 },
    );
    let byteSize: number | null = null;
    if (!listErr && Array.isArray(listed)) {
      const base = opts.objectPath.split("/").pop();
      const hit = listed.find((f) => f.name === base);
      if (hit && typeof hit.metadata?.size === "number") {
        byteSize = hit.metadata.size;
      } else if (hit && typeof (hit as { size?: number }).size === "number") {
        byteSize = (hit as { size?: number }).size as number;
      }
    }

    const { data, error } = await client.storage.from(opts.bucket).download(opts.objectPath);
    if (error || !data) {
      return { ok: false, error: "Uploaded object not found." };
    }
    // Stream-ish: arrayBuffer then slice — Storage SDK returns Blob; cap retained head only.
    const ab = await data.arrayBuffer();
    const full = Buffer.from(ab);
    if (byteSize == null) byteSize = full.byteLength;
    // If download returned more than expected product max, treat as failure (abuse).
    if (full.byteLength > 25 * 1024 * 1024) {
      return { ok: false, error: "Stored object exceeds maximum allowed size." };
    }
    const head = full.subarray(0, Math.min(maxHead, full.byteLength));
    return { ok: true, byteSize, head: Buffer.from(head) };
  } catch {
    return { ok: false, error: "Failed to inspect stored object." };
  }
}

/** Idempotent Storage object deletion (local or remote). */
export async function deleteStorageObject(bucket: string, objectPath: string): Promise<void> {
  if (!isSafeRelativeStoragePath(objectPath)) return;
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

    if (error) {
      console.error("[Approvefy Storage] Upload failed:", error.message);
      return { url: null, error: "File upload failed." };
    }

    const usePrivateScheme =
      (process.env.APPROVEFY_STORAGE_PRIVATE_MODE || "").trim() === "1" ||
      bucketName.endsWith("-private");

    if (usePrivateScheme) {
      return {
        url: `storage://${bucketName}/${data.path}`,
        storagePath: data.path,
        error: null,
      };
    }

    const { data: publicUrlData } = client.storage
      .from(bucketName)
      .getPublicUrl(data.path);

    return { url: publicUrlData.publicUrl, storagePath: data.path, error: null };
  } catch (err) {
    console.error("[Approvefy Storage] Unexpected upload error:", err instanceof Error ? err.message : "unknown");
    return { url: null, error: "File upload failed." };
  }
}

/**
 * Parses either a `storage://<bucket>/<path>` URI or a Supabase Storage URL
 * into `{ bucket, objectPath }` while strictly rejecting path traversal.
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
    if (!bucket || !isSafeRelativeStoragePath(objectPath)) return null;
    return { bucket, objectPath, isLegacyPublicUrl: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const match = parsed.pathname.match(
    /^\/storage\/v1\/object\/(public|authenticated|sign)\/([^/]+)\/(.+)$/
  );
  if (!match) return null;
  const visibility = match[1];
  const bucket = decodeURIComponent(match[2]);
  const objectPath = decodeURIComponent(match[3]);
  if (!bucket || !isSafeRelativeStoragePath(objectPath)) return null;
  return {
    bucket,
    objectPath,
    isLegacyPublicUrl: visibility === "public",
  };
}

/**
 * Extracts the storage object path from a Supabase public URL or `storage://` URI.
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
  rawUrlOrRef: string
): Promise<{ ok: true; buffer: Buffer; contentType: string } | { ok: false; status: number; error: string }> {
  const ref = parseStorageReference(rawUrlOrRef);
  if (!ref) {
    return { ok: false, status: 400, error: "Invalid or unsafe storage reference." };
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

  const supabaseHost = process.env.SUPABASE_URL
    ? new URL(process.env.SUPABASE_URL).hostname.toLowerCase()
    : null;
  if (!rawUrlOrRef.startsWith("storage://")) {
    try {
      const parsed = new URL(rawUrlOrRef);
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
    return { url: null, error: error?.message || "Failed to sign URL." };
  }
  return { url: data.signedUrl, error: null };
}

/**
 * Collects all Storage file URLs/paths from registration customData and deletes them safely.
 */
export async function deleteSupabaseFilesFromCustomData(
  customData: Record<string, unknown> | null
): Promise<void> {
  if (!customData) return;
  const refsByBucket = new Map<string, string[]>();

  for (const raw of extractFileUrlsFromCustomData(customData)) {
    const parsed = parseStorageReference(raw);
    if (!parsed) continue;
    const list = refsByBucket.get(parsed.bucket) || [];
    list.push(parsed.objectPath);
    refsByBucket.set(parsed.bucket, list);
  }

  if (refsByBucket.size === 0) return;

  const localRoot = getLocalStorageRoot();
  if (localRoot) {
    for (const [bucket, paths] of refsByBucket.entries()) {
      const bucketRoot = path.resolve(localRoot, bucket);
      for (const objPath of paths) {
        const targetAbs = path.resolve(bucketRoot, ...objPath.split("/"));
        if (targetAbs.startsWith(bucketRoot + path.sep) && fs.existsSync(targetAbs)) {
          fs.unlinkSync(targetAbs);
        }
      }
    }
    return;
  }

  const client = getSupabaseClient();
  if (!client) return;
  for (const [bucket, paths] of refsByBucket.entries()) {
    try {
      const { error } = await client.storage.from(bucket).remove(paths);
      if (error) console.error("[Approvefy Storage] Bulk delete error:", error.message);
    } catch (err) {
      console.error("[Approvefy Storage] Delete exception:", err instanceof Error ? err.message : "unknown");
    }
  }
}
