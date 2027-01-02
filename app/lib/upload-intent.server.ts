/**
 * Phase 13H.2 — Secure direct document upload lifecycle.
 *
 * - Registration-attempt ownership via high-entropy HMAC tokens (no raw customer PII).
 * - Authorization → verification → atomic claim.
 * - Cleanup respects signed-token validity (Supabase ~2h) + grace.
 * - Local private Storage (APPROVEFY_LOCAL_STORAGE_DIR) or Supabase signed upload.
 *
 * Never logs signed URLs/tokens or file bytes.
 */

import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import prisma from "../db.server";
import { isCloudflareWorkersRuntime } from "./runtime.server";
import {
  PRODUCTION_APP_PROXY_BASE,
  appProxyLeafPath,
  normalizeAppProxyBase,
} from "./app-proxy-path.server";
import {
  ALLOWED_UPLOAD_MIMES,
  MAX_UPLOAD_BYTES,
  type AllowedUploadMime,
  detectFileMagicMime,
  extensionForMime,
  isSafeRelativeStoragePath,
  isSafeStorageBucketName,
  isTenantStoragePathAllowedForShop,
  validateUploadedFileBuffer,
} from "./security.server";
import {
  hmacRateLimitKey,
  incrementDurableRateLimits,
  isDurableRateLimitEnabled,
  resolveRateLimitPepper,
  type DurableRateResult,
} from "./rate-limit-durable.server";
import { planAllowsFileUpload } from "./plan-limits";
import type { MerchantPlanId } from "./merchant-plan";

export const SIGNED_UPLOAD_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // Supabase fixed ~2h
export const UPLOAD_CLEANUP_GRACE_MS = 15 * 60 * 1000; // in-flight grace after token expiry
export const UPLOAD_ATTEMPT_TTL_MS = SIGNED_UPLOAD_TOKEN_TTL_MS;
export const MAX_OUTSTANDING_INTENTS_PER_SHOP = 40;
export const MAX_OUTSTANDING_TEMP_BYTES_PER_SHOP = 200 * 1024 * 1024; // 200 MB
export const MAX_CONCURRENT_UPLOADS_PER_ATTEMPT = 4;
export const UPLOAD_AUTH_SHOP_LIMIT = 60;
export const UPLOAD_AUTH_SHOP_WINDOW_S = 60;
export const UPLOAD_VERIFY_SHOP_LIMIT = 90;
export const UPLOAD_VERIFY_SHOP_WINDOW_S = 60;
export const UPLOAD_PUT_SHOP_LIMIT = 120;
export const UPLOAD_PUT_SHOP_WINDOW_S = 60;
export const MAGIC_BYTE_READ_LIMIT = 64;
export const LOCAL_SIGNED_UPLOAD_MODE = "local_app_proxy";
export const REMOTE_SIGNED_UPLOAD_MODE = "supabase_signed";

export const UPLOAD_INTENT_STATES = [
  "authorized",
  "verified",
  "claimed",
  "rejected",
  "expired",
  "cleanup_pending",
  "cleaned",
] as const;

export type UploadIntentState = (typeof UPLOAD_INTENT_STATES)[number];

export type UploadTransportMode = typeof LOCAL_SIGNED_UPLOAD_MODE | typeof REMOTE_SIGNED_UPLOAD_MODE;

type DbClient = typeof prisma;

function envFlagTrue(raw: string | undefined): boolean {
  const v = (raw || "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/** Server-side only. Never trust client. Disabled by default; not auto-enabled in production. */
export function isDirectUploadEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return envFlagTrue(env.APPROVEFY_DIRECT_UPLOAD);
}

export function getUploadBucket(): string {
  const raw = (process.env.SUPABASE_UPLOAD_BUCKET || "b2b-uploads").trim() || "b2b-uploads";
  return isSafeStorageBucketName(raw) ? raw : "b2b-uploads";
}

export function getLocalStorageRoot(): string | null {
  // Workers have no durable local disk. Keep private Supabase Storage.
  if (isCloudflareWorkersRuntime()) return null;
  const dir = (process.env.APPROVEFY_LOCAL_STORAGE_DIR || "").trim();
  return dir ? path.resolve(dir) : null;
}

export function resolveUploadTransportMode(env: NodeJS.ProcessEnv = process.env): UploadTransportMode {
  if (isCloudflareWorkersRuntime(env)) return REMOTE_SIGNED_UPLOAD_MODE;
  const dir = (env.APPROVEFY_LOCAL_STORAGE_DIR || "").trim();
  if (dir) return LOCAL_SIGNED_UPLOAD_MODE;
  return REMOTE_SIGNED_UPLOAD_MODE;
}

function attemptPepper(env: NodeJS.ProcessEnv = process.env): Buffer {
  const dedicated = (env.APPROVEFY_UPLOAD_ATTEMPT_PEPPER || "").trim();
  if (dedicated.length >= 32) return Buffer.from(dedicated, "utf8");
  // Prefer dedicated rate-limit pepper material when present (domain-separated).
  const rlPepper = (env.APPROVEFY_RATE_LIMIT_PEPPER || "").trim();
  if (rlPepper.length >= 32) {
    return createHmac("sha256", rlPepper).update("approvefy:upload-attempt:v1", "utf8").digest();
  }
  const enc = (env.APPROVEFY_ENCRYPTION_KEY || "").trim();
  if (enc.length >= 32) {
    return createHmac("sha256", enc).update("approvefy:upload-attempt:v1", "utf8").digest();
  }
  // Fail-closed callers check pepper separately; this is a last-resort local test path.
  return createHash("sha256").update("approvefy-local-upload-attempt-dev-only").digest();
}

export function hashAttemptSecret(opts: {
  shop: string;
  formId: string;
  attemptId: string;
  secret: string;
  env?: NodeJS.ProcessEnv;
}): string {
  const pepper = attemptPepper(opts.env);
  const shop = opts.shop.trim().toLowerCase();
  const mac = createHmac("sha256", pepper)
    .update(`v1|${shop}|${opts.formId}|${opts.attemptId}|${opts.secret}`, "utf8")
    .digest("hex")
    .slice(0, 32);
  return `v1:${mac}`.slice(0, 64);
}

export type AttemptTokenPayload = {
  v: 1;
  shop: string;
  formId: string;
  attemptId: string;
  exp: number;
  secret: string;
};

function b64url(buf: Buffer | string): string {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, "utf8");
  return b.toString("base64url");
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s, "base64url");
}

export function mintRegistrationAttemptToken(opts: {
  shop: string;
  formId: string;
  ttlMs?: number;
  env?: NodeJS.ProcessEnv;
}): { token: string; attemptId: string; attemptKeyHash: string; expiresAt: Date } {
  const attemptId = `ua_${randomBytes(16).toString("hex")}`;
  const secret = randomBytes(32).toString("hex");
  const exp = Date.now() + (opts.ttlMs ?? UPLOAD_ATTEMPT_TTL_MS);
  const payload: AttemptTokenPayload = {
    v: 1,
    shop: opts.shop.trim().toLowerCase(),
    formId: opts.formId,
    attemptId,
    exp,
    secret,
  };
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", attemptPepper(opts.env)).update(body, "utf8").digest();
  const token = `${body}.${b64url(sig)}`;
  const attemptKeyHash = hashAttemptSecret({
    shop: payload.shop,
    formId: payload.formId,
    attemptId,
    secret,
    env: opts.env,
  });
  return { token, attemptId, attemptKeyHash, expiresAt: new Date(exp) };
}

export function parseRegistrationAttemptToken(
  raw: string | null | undefined,
  opts: { shop: string; formId?: string; env?: NodeJS.ProcessEnv },
):
  | { ok: true; payload: AttemptTokenPayload; attemptKeyHash: string }
  | { ok: false; error: string } {
  const token = String(raw || "").trim();
  if (!token || token.length > 2048) return { ok: false, error: "Missing registration attempt credential." };
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, error: "Invalid registration attempt credential." };
  const [body, sigB64] = parts;
  let sig: Buffer;
  try {
    sig = fromB64url(sigB64);
  } catch {
    return { ok: false, error: "Invalid registration attempt credential." };
  }
  const expected = createHmac("sha256", attemptPepper(opts.env)).update(body, "utf8").digest();
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) {
    return { ok: false, error: "Invalid registration attempt credential." };
  }
  let payload: AttemptTokenPayload;
  try {
    payload = JSON.parse(fromB64url(body).toString("utf8")) as AttemptTokenPayload;
  } catch {
    return { ok: false, error: "Invalid registration attempt credential." };
  }
  if (payload.v !== 1 || !payload.attemptId || !payload.secret || !payload.shop || !payload.formId) {
    return { ok: false, error: "Invalid registration attempt credential." };
  }
  if (payload.shop !== opts.shop.trim().toLowerCase()) {
    return { ok: false, error: "Registration attempt does not match this shop." };
  }
  if (opts.formId && payload.formId !== opts.formId) {
    return { ok: false, error: "Registration attempt does not match this form." };
  }
  if (!Number.isFinite(payload.exp) || payload.exp < Date.now()) {
    return { ok: false, error: "Registration attempt has expired." };
  }
  const attemptKeyHash = hashAttemptSecret({
    shop: payload.shop,
    formId: payload.formId,
    attemptId: payload.attemptId,
    secret: payload.secret,
    env: opts.env,
  });
  return { ok: true, payload, attemptKeyHash };
}

export function buildTempUploadObjectPath(opts: {
  shop: string;
  intentId: string;
  mime: AllowedUploadMime;
}): string {
  const shopHash = createHash("sha256")
    .update(opts.shop.trim().toLowerCase(), "utf8")
    .digest("hex")
    .slice(0, 16);
  const ext = extensionForMime(opts.mime);
  // Synthetic test / production temp path under tenants/<hash>/uploads/tmp/
  return `tenants/${shopHash}/uploads/tmp/${opts.intentId}.${ext}`;
}

function normalizeDeclaredMime(raw: string): AllowedUploadMime | null {
  const m = String(raw || "")
    .trim()
    .toLowerCase();
  if (m === "image/jpg") return "image/jpeg";
  if ((ALLOWED_UPLOAD_MIMES as readonly string[]).includes(m)) return m as AllowedUploadMime;
  return null;
}

function sanitizeOriginalFilename(raw: string): string {
  return String(raw || "upload")
    .replace(/[\r\n\t\0]/g, "")
    .replace(/[/\\]+/g, "_")
    .replace(/["<>:|?*]/g, "_")
    .trim()
    .slice(0, 160) || "upload";
}

export async function checkUploadAuthRateLimit(shop: string, db?: DbClient): Promise<DurableRateResult> {
  if (!isDurableRateLimitEnabled()) {
    return { allowed: true, remaining: UPLOAD_AUTH_SHOP_LIMIT, retryAfterSeconds: 0, mode: "emergency_local", count: 0 };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 60, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const keyHash = hmacRateLimitKey({
    pepper: pepper.pepper,
    shop,
    scope: "upload_auth_shop",
    material: "shop",
  });
  const inc = await incrementDurableRateLimits(
    [{ scope: "upload_auth_shop", keyHash, limit: UPLOAD_AUTH_SHOP_LIMIT, windowSeconds: UPLOAD_AUTH_SHOP_WINDOW_S }],
    { shop, db },
  );
  if (!inc.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const r = inc.results[0];
  if (r.count > r.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((r.windowStart.getTime() + r.windowSeconds * 1000 - Date.now()) / 1000)),
      mode: "durable",
      count: r.count,
      reason: "limited",
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, r.limit - r.count),
    retryAfterSeconds: 0,
    mode: "durable",
    count: r.count,
  };
}

export async function checkUploadVerifyRateLimit(shop: string, db?: DbClient): Promise<DurableRateResult> {
  if (!isDurableRateLimitEnabled()) {
    return { allowed: true, remaining: UPLOAD_VERIFY_SHOP_LIMIT, retryAfterSeconds: 0, mode: "emergency_local", count: 0 };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 60, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const keyHash = hmacRateLimitKey({
    pepper: pepper.pepper,
    shop,
    scope: "upload_verify_shop",
    material: "shop",
  });
  const inc = await incrementDurableRateLimits(
    [{ scope: "upload_verify_shop", keyHash, limit: UPLOAD_VERIFY_SHOP_LIMIT, windowSeconds: UPLOAD_VERIFY_SHOP_WINDOW_S }],
    { shop, db },
  );
  if (!inc.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const r = inc.results[0];
  if (r.count > r.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((r.windowStart.getTime() + r.windowSeconds * 1000 - Date.now()) / 1000)),
      mode: "durable",
      count: r.count,
      reason: "limited",
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, r.limit - r.count),
    retryAfterSeconds: 0,
    mode: "durable",
    count: r.count,
  };
}

async function assertOutstandingQuota(
  shop: string,
  declaredByteSize: number,
  db: DbClient,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const outstanding = await db.registrationUploadIntent.findMany({
    where: {
      shop,
      state: { in: ["authorized", "verified"] },
      expiresAt: { gt: new Date() },
    },
    select: { declaredByteSize: true },
  });
  if (outstanding.length >= MAX_OUTSTANDING_INTENTS_PER_SHOP) {
    return { ok: false, error: "Too many outstanding uploads for this shop. Try again later.", status: 429 };
  }
  const used = outstanding.reduce((sum, r) => sum + (r.declaredByteSize || 0), 0);
  if (used + declaredByteSize > MAX_OUTSTANDING_TEMP_BYTES_PER_SHOP) {
    return { ok: false, error: "Outstanding temporary upload capacity exceeded. Try again later.", status: 429 };
  }
  return { ok: true };
}

export type AuthorizeUploadInput = {
  shop: string;
  formId: string;
  fieldKey: string;
  declaredMimeType: string;
  declaredByteSize: number;
  originalFilename: string;
  attemptToken: string;
  merchantPlan: MerchantPlanId;
  fieldMaxBytes?: number;
  /** Soft check: field currently enabled/visible (claim revalidates). */
  fieldEnabled?: boolean;
  /** Authenticated Shopify App Proxy path_prefix, when present. */
  appProxyBase?: string;
};

export type AuthorizeUploadResult =
  | {
      ok: true;
      intentId: string;
      transport: UploadTransportMode;
      /** Present for local app-proxy PUT (path relative to shop origin). */
      uploadPath?: string;
      /** Present for Supabase signed upload — never log. */
      signedUrl?: string;
      token?: string;
      path?: string;
      expiresAt: string;
      tokenValidUntil: string;
      declaredByteSize: number;
    }
  | { ok: false; error: string; status: number };

/**
 * Creates intent then mints signed upload. On signing failure, marks intent rejected
 * so reserved capacity is not held indefinitely.
 */
export async function authorizeDirectUpload(
  input: AuthorizeUploadInput,
  deps?: {
    db?: DbClient;
    createSignedUpload?: (args: {
      bucket: string;
      objectPath: string;
    }) => Promise<{ ok: true; signedUrl: string; token: string; path: string } | { ok: false; error: string }>;
  },
): Promise<AuthorizeUploadResult> {
  const db = deps?.db ?? prisma;
  const shop = input.shop.trim().toLowerCase();
  if (!isDirectUploadEnabled()) {
    return { ok: false, error: "Direct upload is not enabled.", status: 403 };
  }
  if (!planAllowsFileUpload(input.merchantPlan)) {
    return { ok: false, error: "File uploads require the Premium plan.", status: 403 };
  }
  if (input.fieldEnabled === false) {
    return { ok: false, error: "File field is not available.", status: 400 };
  }
  const mime = normalizeDeclaredMime(input.declaredMimeType);
  if (!mime) {
    return { ok: false, error: "Unsupported file type. Only JPG, PNG, and PDF are allowed.", status: 400 };
  }
  const fieldMax = Math.min(
    MAX_UPLOAD_BYTES,
    Math.max(1, Math.floor(input.fieldMaxBytes ?? MAX_UPLOAD_BYTES)),
  );
  const declared = Math.floor(Number(input.declaredByteSize) || 0);
  if (!Number.isFinite(declared) || declared <= 0) {
    return { ok: false, error: "Declared file size is required.", status: 400 };
  }
  if (declared > fieldMax || declared > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `File exceeds the ${Math.round(fieldMax / (1024 * 1024))} MB size limit.`,
      status: 400,
    };
  }

  const attempt = parseRegistrationAttemptToken(input.attemptToken, {
    shop,
    formId: input.formId,
  });
  if (!attempt.ok) return { ok: false, error: attempt.error, status: 401 };

  const rl = await checkUploadAuthRateLimit(shop, db);
  if (!rl.allowed) {
    return {
      ok: false,
      error: rl.reason === "unavailable" ? "Upload authorization temporarily unavailable." : "Too many upload authorizations. Try again later.",
      status: rl.reason === "unavailable" ? 503 : 429,
    };
  }

  const quota = await assertOutstandingQuota(shop, declared, db);
  if (!quota.ok) return quota;

  const activeForAttempt = await db.registrationUploadIntent.count({
    where: {
      shop,
      attemptId: attempt.payload.attemptId,
      state: { in: ["authorized", "verified"] },
    },
  });
  if (activeForAttempt >= MAX_CONCURRENT_UPLOADS_PER_ATTEMPT) {
    return { ok: false, error: "Too many concurrent uploads for this registration attempt.", status: 429 };
  }

  const now = Date.now();
  const tokenValidUntil = new Date(now + SIGNED_UPLOAD_TOKEN_TTL_MS);
  const expiresAt = tokenValidUntil;
  const cleanupEligibleAt = new Date(tokenValidUntil.getTime() + UPLOAD_CLEANUP_GRACE_MS);
  const intentId = `ui_${randomBytes(16).toString("hex")}`;
  const objectPath = buildTempUploadObjectPath({ shop, intentId, mime });
  const bucket = getUploadBucket();
  if (
    !isSafeStorageBucketName(bucket) ||
    !isSafeRelativeStoragePath(objectPath) ||
    !isTenantStoragePathAllowedForShop(objectPath, shop)
  ) {
    return { ok: false, error: "Generated storage path failed safety validation.", status: 500 };
  }
  const originalFilename = sanitizeOriginalFilename(input.originalFilename);

  try {
    await db.registrationUploadIntent.create({
      data: {
        id: intentId,
        shop,
        formId: input.formId,
        fieldKey: input.fieldKey,
        attemptId: attempt.payload.attemptId,
        attemptKeyHash: attempt.attemptKeyHash,
        bucket,
        objectPath,
        originalFilename,
        declaredMimeType: mime,
        declaredByteSize: declared,
        state: "authorized",
        expiresAt,
        tokenValidUntil,
        cleanupEligibleAt,
      },
    });
  } catch {
    return { ok: false, error: "Failed to create upload authorization.", status: 500 };
  }

  const transport = resolveUploadTransportMode();
  if (transport === LOCAL_SIGNED_UPLOAD_MODE) {
    return {
      ok: true,
      intentId,
      transport,
      uploadPath: appProxyLeafPath(
        normalizeAppProxyBase(input.appProxyBase || PRODUCTION_APP_PROXY_BASE),
        "upload-put",
      ),
      path: objectPath,
      expiresAt: expiresAt.toISOString(),
      tokenValidUntil: tokenValidUntil.toISOString(),
      declaredByteSize: declared,
    };
  }

  const createSigned =
    deps?.createSignedUpload ??
    (async (args) => {
      const { createSignedUploadUrl } = await import("./supabase.server");
      return createSignedUploadUrl(args);
    });

  const signed = await createSigned({ bucket, objectPath });
  if (!signed.ok) {
    await db.registrationUploadIntent
      .updateMany({
        where: { id: intentId, shop, state: "authorized" },
        data: { state: "rejected", rejectReason: "sign_failed", updatedAt: new Date() },
      })
      .catch(() => {});
    return { ok: false, error: "Failed to authorize storage upload.", status: 503 };
  }

  return {
    ok: true,
    intentId,
    transport,
    signedUrl: signed.signedUrl,
    token: signed.token,
    path: signed.path,
    expiresAt: expiresAt.toISOString(),
    tokenValidUntil: tokenValidUntil.toISOString(),
    declaredByteSize: declared,
  };
}

async function readLocalObjectHead(
  bucket: string,
  objectPath: string,
  maxBytes: number,
): Promise<{ ok: true; byteSize: number; head: Buffer } | { ok: false; error: string }> {
  const root = getLocalStorageRoot();
  if (!root) return { ok: false, error: "Local storage unavailable." };
  const bucketRoot = path.resolve(root, bucket);
  const abs = path.resolve(bucketRoot, ...objectPath.split("/"));
  if (!abs.startsWith(bucketRoot + path.sep) || !fs.existsSync(abs)) {
    return { ok: false, error: "Uploaded object not found." };
  }
  const st = fs.statSync(abs);
  if (!st.isFile()) return { ok: false, error: "Uploaded object not found." };
  const fd = fs.openSync(abs, "r");
  try {
    const headLen = Math.min(maxBytes, st.size, MAGIC_BYTE_READ_LIMIT);
    const head = Buffer.alloc(headLen);
    fs.readSync(fd, head, 0, headLen, 0);
    return { ok: true, byteSize: st.size, head };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Accepts raw bytes for local signed-upload transport (app-proxy PUT).
 * Enforces declared size, no-overwrite (wx), and rejects post-verify mutation.
 */
export async function putLocalAuthorizedUpload(opts: {
  shop: string;
  intentId: string;
  attemptToken: string;
  body: Buffer;
  db?: DbClient;
}): Promise<{ ok: true; byteSize: number } | { ok: false; error: string; status: number }> {
  const db = opts.db ?? prisma;
  const shop = opts.shop.trim().toLowerCase();
  if (!getLocalStorageRoot()) {
    return { ok: false, error: "Local upload transport unavailable.", status: 503 };
  }
  const intent = await db.registrationUploadIntent.findFirst({
    where: { id: opts.intentId, shop },
  });
  if (!intent) return { ok: false, error: "Upload authorization not found.", status: 404 };
  if (intent.state !== "authorized") {
    return { ok: false, error: "Upload authorization is no longer writable.", status: 409 };
  }
  if (intent.expiresAt.getTime() < Date.now() || intent.tokenValidUntil.getTime() < Date.now()) {
    return { ok: false, error: "Upload authorization has expired.", status: 410 };
  }
  const attempt = parseRegistrationAttemptToken(opts.attemptToken, {
    shop,
    formId: intent.formId,
  });
  if (!attempt.ok) return { ok: false, error: attempt.error, status: 401 };
  if (
    attempt.payload.attemptId !== intent.attemptId ||
    attempt.attemptKeyHash !== intent.attemptKeyHash
  ) {
    return { ok: false, error: "Registration attempt does not own this upload.", status: 403 };
  }
  if (opts.body.byteLength <= 0) {
    return { ok: false, error: "Empty upload body.", status: 400 };
  }
  if (opts.body.byteLength > intent.declaredByteSize || opts.body.byteLength > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "Uploaded file exceeds authorized size.", status: 413 };
  }

  const root = getLocalStorageRoot()!;
  const bucketRoot = path.resolve(root, intent.bucket);
  const abs = path.resolve(bucketRoot, ...intent.objectPath.split("/"));
  if (!abs.startsWith(bucketRoot + path.sep)) {
    return { ok: false, error: "Storage path traversal rejected.", status: 400 };
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(abs, opts.body, { flag: "wx", mode: 0o600 });
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? String((err as { code: string }).code) : "";
    if (code === "EEXIST") {
      return { ok: false, error: "Object already exists; overwrite is not allowed.", status: 409 };
    }
    return { ok: false, error: "Failed to store upload.", status: 500 };
  }
  return { ok: true, byteSize: opts.body.byteLength };
}

export type VerifyUploadResult =
  | {
      ok: true;
      intentId: string;
      verifiedMimeType: string;
      verifiedByteSize: number;
    }
  | { ok: false; error: string; status: number };

export async function verifyDirectUpload(opts: {
  shop: string;
  intentId: string;
  attemptToken: string;
  db?: DbClient;
  /** Injected for tests — returns actual stored metadata. */
  inspectObject?: (args: {
    bucket: string;
    objectPath: string;
  }) => Promise<{ ok: true; byteSize: number; head: Buffer } | { ok: false; error: string }>;
}): Promise<VerifyUploadResult> {
  const db = opts.db ?? prisma;
  const shop = opts.shop.trim().toLowerCase();
  if (!isDirectUploadEnabled()) {
    return { ok: false, error: "Direct upload is not enabled.", status: 403 };
  }

  const rl = await checkUploadVerifyRateLimit(shop, db);
  if (!rl.allowed) {
    return {
      ok: false,
      error: rl.reason === "unavailable" ? "Upload verification temporarily unavailable." : "Too many verification requests. Try again later.",
      status: rl.reason === "unavailable" ? 503 : 429,
    };
  }

  const intent = await db.registrationUploadIntent.findFirst({
    where: { id: opts.intentId, shop },
  });
  if (!intent) return { ok: false, error: "Upload authorization not found.", status: 404 };
  if (intent.state === "verified") {
    return {
      ok: true,
      intentId: intent.id,
      verifiedMimeType: intent.verifiedMimeType || intent.declaredMimeType,
      verifiedByteSize: intent.verifiedByteSize || intent.declaredByteSize,
    };
  }
  if (intent.state !== "authorized") {
    return { ok: false, error: "Upload is not awaiting verification.", status: 409 };
  }
  if (intent.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "Upload authorization has expired.", status: 410 };
  }

  const attempt = parseRegistrationAttemptToken(opts.attemptToken, {
    shop,
    formId: intent.formId,
  });
  if (!attempt.ok) return { ok: false, error: attempt.error, status: 401 };
  if (
    attempt.payload.attemptId !== intent.attemptId ||
    attempt.attemptKeyHash !== intent.attemptKeyHash
  ) {
    return { ok: false, error: "Registration attempt does not own this upload.", status: 403 };
  }

  const inspect =
    opts.inspectObject ??
    (async (args) => {
      if (getLocalStorageRoot()) {
        return readLocalObjectHead(args.bucket, args.objectPath, MAGIC_BYTE_READ_LIMIT);
      }
      const { inspectStoredObjectHead } = await import("./supabase.server");
      return inspectStoredObjectHead(args);
    });

  const meta = await inspect({ bucket: intent.bucket, objectPath: intent.objectPath });
  if (!meta.ok) {
    await db.registrationUploadIntent.updateMany({
      where: { id: intent.id, shop, state: "authorized" },
      data: {
        state: "rejected",
        rejectReason: "object_missing",
        cleanupEligibleAt: new Date(Math.max(Date.now(), intent.tokenValidUntil.getTime()) + UPLOAD_CLEANUP_GRACE_MS),
        updatedAt: new Date(),
      },
    });
    return { ok: false, error: meta.error, status: 400 };
  }

  if (meta.byteSize <= 0 || meta.byteSize > intent.declaredByteSize || meta.byteSize > MAX_UPLOAD_BYTES) {
    await db.registrationUploadIntent.updateMany({
      where: { id: intent.id, shop, state: "authorized" },
      data: {
        state: "rejected",
        rejectReason: "size_mismatch",
        cleanupEligibleAt: new Date(Math.max(Date.now(), intent.tokenValidUntil.getTime()) + UPLOAD_CLEANUP_GRACE_MS),
        updatedAt: new Date(),
      },
    });
    return { ok: false, error: "Stored file size is invalid or exceeds authorization.", status: 400 };
  }

  const detected = detectFileMagicMime(meta.head);
  if (!detected) {
    await db.registrationUploadIntent.updateMany({
      where: { id: intent.id, shop, state: "authorized" },
      data: {
        state: "rejected",
        rejectReason: "magic_mismatch",
        cleanupEligibleAt: new Date(Math.max(Date.now(), intent.tokenValidUntil.getTime()) + UPLOAD_CLEANUP_GRACE_MS),
        updatedAt: new Date(),
      },
    });
    return {
      ok: false,
      error: "Invalid file signature. Only valid JPG, PNG, and PDF files are allowed.",
      status: 400,
    };
  }
  if (detected !== intent.declaredMimeType) {
    await db.registrationUploadIntent.updateMany({
      where: { id: intent.id, shop, state: "authorized" },
      data: {
        state: "rejected",
        rejectReason: "mime_mismatch",
        cleanupEligibleAt: new Date(Math.max(Date.now(), intent.tokenValidUntil.getTime()) + UPLOAD_CLEANUP_GRACE_MS),
        updatedAt: new Date(),
      },
    });
    return { ok: false, error: "Declared file type does not match actual file content.", status: 400 };
  }

  // Bound integrity fingerprint from head + size (full-file hash optional; avoid buffering 25MB).
  const sha256 = createHash("sha256")
    .update(meta.head)
    .update(`|${meta.byteSize}|${intent.objectPath}`)
    .digest("hex");

  const updated = await db.registrationUploadIntent.updateMany({
    where: { id: intent.id, shop, state: "authorized", expiresAt: { gt: new Date() } },
    data: {
      state: "verified",
      verifiedAt: new Date(),
      verifiedMimeType: detected,
      verifiedByteSize: meta.byteSize,
      sha256,
      updatedAt: new Date(),
    },
  });
  if (updated.count !== 1) {
    return { ok: false, error: "Upload verification race; retry.", status: 409 };
  }

  return {
    ok: true,
    intentId: intent.id,
    verifiedMimeType: detected,
    verifiedByteSize: meta.byteSize,
  };
}

export async function cancelDirectUpload(opts: {
  shop: string;
  intentId: string;
  attemptToken: string;
  db?: DbClient;
}): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const db = opts.db ?? prisma;
  const shop = opts.shop.trim().toLowerCase();
  const intent = await db.registrationUploadIntent.findFirst({
    where: { id: opts.intentId, shop },
  });
  if (!intent) return { ok: false, error: "Upload authorization not found.", status: 404 };
  if (intent.state === "claimed" || intent.state === "cleaned") {
    return { ok: false, error: "Upload cannot be cancelled.", status: 409 };
  }
  const attempt = parseRegistrationAttemptToken(opts.attemptToken, {
    shop,
    formId: intent.formId,
  });
  if (!attempt.ok) return { ok: false, error: attempt.error, status: 401 };
  if (
    attempt.payload.attemptId !== intent.attemptId ||
    attempt.attemptKeyHash !== intent.attemptKeyHash
  ) {
    return { ok: false, error: "Registration attempt does not own this upload.", status: 403 };
  }
  // Keep cleanupEligibleAt at least tokenValidUntil+grace — token may still recreate object.
  const cleanupEligibleAt = new Date(
    Math.max(intent.cleanupEligibleAt.getTime(), intent.tokenValidUntil.getTime() + UPLOAD_CLEANUP_GRACE_MS),
  );
  await db.registrationUploadIntent.updateMany({
    where: {
      id: intent.id,
      shop,
      state: { in: ["authorized", "verified", "rejected"] },
      claimRegistrationId: null,
    },
    data: {
      state: "rejected",
      rejectReason: "cancelled",
      cleanupEligibleAt,
      updatedAt: new Date(),
    },
  });
  return { ok: true };
}

export type ClaimableIntent = {
  id: string;
  fieldKey: string;
  bucket: string;
  objectPath: string;
  originalFilename: string;
  verifiedMimeType: string;
  verifiedByteSize: number;
  sha256: string | null;
};

/**
 * Loads verified intents for claim; does not mutate. Caller runs CAS claim in transaction.
 */
export async function loadVerifiedIntentsForClaim(opts: {
  shop: string;
  formId: string;
  attemptToken: string;
  intentIds: string[];
  db?: DbClient;
}): Promise<
  | { ok: true; intents: ClaimableIntent[]; attemptId: string }
  | { ok: false; error: string; status: number }
> {
  const db = opts.db ?? prisma;
  const shop = opts.shop.trim().toLowerCase();
  const ids = [...new Set(opts.intentIds.map((x) => String(x || "").trim()).filter(Boolean))];
  if (ids.length === 0) return { ok: true, intents: [], attemptId: "" };

  const attempt = parseRegistrationAttemptToken(opts.attemptToken, {
    shop,
    formId: opts.formId,
  });
  if (!attempt.ok) return { ok: false, error: attempt.error, status: 401 };

  const rows = await db.registrationUploadIntent.findMany({
    where: {
      shop,
      formId: opts.formId,
      id: { in: ids },
      attemptId: attempt.payload.attemptId,
      attemptKeyHash: attempt.attemptKeyHash,
      state: "verified",
      claimRegistrationId: null,
      expiresAt: { gt: new Date() },
    },
  });
  if (rows.length !== ids.length) {
    return {
      ok: false,
      error: "One or more upload references are invalid, expired, unverified, or already claimed.",
      status: 400,
    };
  }
  return {
    ok: true,
    attemptId: attempt.payload.attemptId,
    intents: rows.map((r) => ({
      id: r.id,
      fieldKey: r.fieldKey,
      bucket: r.bucket,
      objectPath: r.objectPath,
      originalFilename: r.originalFilename,
      verifiedMimeType: r.verifiedMimeType || r.declaredMimeType,
      verifiedByteSize: r.verifiedByteSize || r.declaredByteSize,
      sha256: r.sha256,
    })),
  };
}

/**
 * Compare-and-set claim inside an existing transaction client.
 */
export async function claimVerifiedIntentsInTx(
  tx: {
    registrationUploadIntent: {
      updateMany: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<{ count: number }>;
    };
  },
  opts: {
    shop: string;
    registrationId: string;
    intentIds: string[];
    attemptId: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (opts.intentIds.length === 0) return { ok: true };
  const shop = opts.shop.trim().toLowerCase();
  let claimed = 0;
  for (const id of opts.intentIds) {
    const res = await tx.registrationUploadIntent.updateMany({
      where: {
        id,
        shop,
        attemptId: opts.attemptId,
        state: "verified",
        claimRegistrationId: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        state: "claimed",
        claimRegistrationId: opts.registrationId,
        claimedAt: new Date(),
        updatedAt: new Date(),
      },
    });
    claimed += res.count;
  }
  if (claimed !== opts.intentIds.length) {
    return { ok: false, error: "Concurrent claim conflict." };
  }
  return { ok: true };
}

/**
 * Bounded temporary cleanup. Never deletes claimed objects.
 * Waits until cleanupEligibleAt (tokenValidUntil + grace).
 */
export async function cleanupExpiredUploadIntents(opts?: {
  shop?: string;
  limit?: number;
  db?: DbClient;
  deleteObject?: (bucket: string, objectPath: string) => Promise<void>;
  now?: Date;
}): Promise<{ scanned: number; cleaned: number; deferred: number }> {
  const db = opts?.db ?? prisma;
  const limit = Math.max(1, Math.min(50, opts?.limit ?? 20));
  const now = opts?.now ?? new Date();
  const where: Record<string, unknown> = {
    claimRegistrationId: null,
    state: { in: ["authorized", "verified", "rejected", "expired", "cleanup_pending"] },
    cleanupEligibleAt: { lte: now },
  };
  if (opts?.shop) where.shop = opts.shop.trim().toLowerCase();

  const rows = await db.registrationUploadIntent.findMany({
    where,
    take: limit,
    orderBy: { cleanupEligibleAt: "asc" },
  });

  const deleteObject =
    opts?.deleteObject ??
    (async (bucket: string, objectPath: string) => {
      const root = getLocalStorageRoot();
      if (root) {
        const bucketRoot = path.resolve(root, bucket);
        const abs = path.resolve(bucketRoot, ...objectPath.split("/"));
        if (abs.startsWith(bucketRoot + path.sep) && fs.existsSync(abs)) {
          fs.unlinkSync(abs);
        }
        return;
      }
      const { deleteStorageObject } = await import("./supabase.server");
      await deleteStorageObject(bucket, objectPath);
    });

  let cleaned = 0;
  let deferred = 0;
  for (const row of rows) {
    // Re-check token window — never conclude while token still valid.
    if (row.tokenValidUntil.getTime() > now.getTime()) {
      deferred += 1;
      continue;
    }
    if (row.state === "claimed" || row.claimRegistrationId) continue;

    const cas = await db.registrationUploadIntent.updateMany({
      where: {
        id: row.id,
        shop: row.shop,
        claimRegistrationId: null,
        state: { in: ["authorized", "verified", "rejected", "expired", "cleanup_pending"] },
        cleanupEligibleAt: { lte: now },
      },
      data: {
        state: "cleanup_pending",
        cleanupAttempts: { increment: 1 },
        updatedAt: new Date(),
      },
    });
    if (cas.count !== 1) continue;

    try {
      await deleteObject(row.bucket, row.objectPath);
    } catch {
      // Leave cleanup_pending for retry; do not erase only durable reference.
      continue;
    }

    // Confirm absence for local; remote delete is idempotent.
    const finalize = await db.registrationUploadIntent.updateMany({
      where: {
        id: row.id,
        shop: row.shop,
        state: "cleanup_pending",
        claimRegistrationId: null,
      },
      data: {
        state: "cleaned",
        cleanedAt: new Date(),
        updatedAt: new Date(),
      },
    });
    if (finalize.count === 1) cleaned += 1;
  }
  return { scanned: rows.length, cleaned, deferred };
}

/** Lazy cleanup hook — safe to call from authorize (bounded). */
export async function maybeLazyCleanupUploads(shop: string, db?: DbClient): Promise<void> {
  // ~10% of authorize requests
  if (randomBytes(1)[0] > 25) return;
  await cleanupExpiredUploadIntents({ shop, limit: 10, db }).catch(() => {});
}

export function parseUploadIntentIdsFromFormData(
  formData: FormData,
): { fieldKey: string; intentId: string }[] {
  const out: { fieldKey: string; intentId: string }[] = [];
  for (const [key, value] of formData.entries()) {
    if (typeof key !== "string" || typeof value !== "string") continue;
    if (!key.startsWith("custom_") && !key.startsWith("cti_")) continue;
    const trimmed = value.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        // Direct-upload reference shape — never accept storage URLs/paths from client.
        if (typeof rec.intentId === "string" && rec.intentId.startsWith("ui_") && !rec.data) {
          out.push({ fieldKey: key, intentId: rec.intentId });
        }
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

export { validateUploadedFileBuffer, MAX_UPLOAD_BYTES, ALLOWED_UPLOAD_MIMES };
