/**
 * Phase 13B — Durable distributed fixed-window rate limiter (PostgreSQL).
 *
 * Authoritative when APPROVEFY_DURABLE_RATE_LIMIT=1 and pepper resolves.
 * Uses INSERT ON CONFLICT atomic increments with DB NOW() windowing.
 * Never holds transactions open across Shopify API calls.
 */

import { createHmac, randomBytes, createHash } from "node:crypto";
import prisma from "../db.server";
import { scheduleBackgroundTask } from "./background-task.server";
import {
  REGISTER_RATE_EMAIL_LIMIT,
  REGISTER_RATE_EMAIL_WINDOW_MS,
  REGISTER_RATE_SHOP_LIMIT,
  REGISTER_RATE_SHOP_WINDOW_MS,
  normalizeRegistrationEmailKey,
} from "./registration-abuse";
import { checkRateLimit } from "./security.server";

export const RATE_LIMIT_HMAC_VERSION = "v1";
export const RATE_LIMIT_KEY_HASH_MAX = 64;
export const RATE_LIMIT_COUNT_SATURATION = 2_147_483_000;
export const RATE_LIMIT_CLEANUP_BATCH = 200;
export const RATE_LIMIT_GRACE_SECONDS = 120;
export const RATE_LIMIT_STATEMENT_TIMEOUT_MS = 250;

/** Fixed allowlist — never accept client-supplied scopes. */
export const RATE_LIMIT_SCOPES = [
  "register_shop",
  "register_email",
  "config_shop",
  "check_phone_shop",
  "check_phone_hash",
  "admin_email_test",
  "analytics_shop",
  /** Phase 13H.2 — upload authorize / verify / local put (shop-scoped; low cardinality). */
  "upload_auth_shop",
  "upload_verify_shop",
  "upload_put_shop",
  /** Serializes Shopify appSubscriptionCreate per shop across Worker isolates. */
  "billing_create_shop",
  "address_autocomplete_shop",
  /** Global Géoplateforme outbound cap shared across Worker isolates. */
  "address_autocomplete_geopf",
] as const;

export type RateLimitScope = (typeof RATE_LIMIT_SCOPES)[number];

export type DurableRateResult =
  | {
      allowed: true;
      remaining: number;
      retryAfterSeconds: 0;
      mode: "durable" | "emergency_local";
      count: number;
    }
  | {
      allowed: false;
      remaining: 0;
      retryAfterSeconds: number;
      mode: "durable" | "emergency_local";
      count: number;
      reason: "limited";
    }
  | {
      allowed: false;
      remaining: 0;
      retryAfterSeconds: number;
      mode: "unavailable";
      count: 0;
      reason: "unavailable";
    };

type DbClient = {
  $queryRaw: typeof prisma.$queryRaw;
  $executeRaw: typeof prisma.$executeRaw;
  $transaction: typeof prisma.$transaction;
  rateLimitBucket?: {
    deleteMany: (args: { where: Record<string, unknown> }) => Promise<{ count: number }>;
  };
};

function envFlagTrue(raw: string | undefined): boolean {
  const v = (raw || "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

function isProductionLike(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    (env.NODE_ENV || "").trim().toLowerCase() === "production" ||
    (env.VERCEL_ENV || "").trim().toLowerCase() === "production"
  );
}

/**
 * Durable limiter is authoritative only when explicitly enabled.
 * Production must set APPROVEFY_DURABLE_RATE_LIMIT=1 after migrate + pepper.
 */
export function isDurableRateLimitEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return envFlagTrue(env.APPROVEFY_DURABLE_RATE_LIMIT);
}

export type PepperResolution =
  | { ok: true; pepper: Buffer; source: "dedicated" | "local_derived"; version: string }
  | { ok: false; error: "missing_pepper" | "pepper_too_short" };

/**
 * Resolve HMAC pepper.
 * - Prefer dedicated APPROVEFY_RATE_LIMIT_PEPPER (≥32 chars).
 * - Production-like: dedicated required (no silent unrelated-secret derivation).
 * - Local/non-prod: may derive from APPROVEFY_ENCRYPTION_KEY with explicit domain separation
 *   only when durable RL is enabled for isolated testing — documented, not silent.
 */
export function resolveRateLimitPepper(env: NodeJS.ProcessEnv = process.env): PepperResolution {
  const dedicated = (env.APPROVEFY_RATE_LIMIT_PEPPER || "").trim();
  if (dedicated) {
    if (dedicated.length < 32) return { ok: false, error: "pepper_too_short" };
    return {
      ok: true,
      pepper: Buffer.from(dedicated, "utf8"),
      source: "dedicated",
      version: RATE_LIMIT_HMAC_VERSION,
    };
  }
  if (isProductionLike(env)) {
    return { ok: false, error: "missing_pepper" };
  }
  const enc = (env.APPROVEFY_ENCRYPTION_KEY || "").trim();
  if (enc.length < 32) return { ok: false, error: "missing_pepper" };
  // Explicit local-only domain-separated derivation (not used as encryption key itself).
  const derived = createHmac("sha256", enc)
    .update("approvefy:rate-limit-pepper:local-v1", "utf8")
    .digest();
  return {
    ok: true,
    pepper: derived,
    source: "local_derived",
    version: RATE_LIMIT_HMAC_VERSION,
  };
}

export function hmacRateLimitKey(opts: {
  pepper: Buffer;
  version?: string;
  shop: string;
  scope: RateLimitScope;
  material: string;
}): string {
  const version = opts.version || RATE_LIMIT_HMAC_VERSION;
  const shop = String(opts.shop || "")
    .trim()
    .toLowerCase()
    .slice(0, 255);
  const material = String(opts.material || "")
    .trim()
    .toLowerCase()
    .slice(0, 512);
  const mac = createHmac("sha256", opts.pepper)
    .update(`${version}|${shop}|${opts.scope}|${material}`, "utf8")
    .digest("hex")
    .slice(0, 32);
  const full = `${version}:${mac}`;
  return full.slice(0, RATE_LIMIT_KEY_HASH_MAX);
}

export function assertValidScope(scope: string): scope is RateLimitScope {
  return (RATE_LIMIT_SCOPES as readonly string[]).includes(scope);
}

type IncrementDim = {
  scope: RateLimitScope;
  keyHash: string;
  limit: number;
  windowSeconds: number;
};

function retryAfterFromWindow(windowStart: Date, windowSeconds: number, now = new Date()): number {
  const endMs = windowStart.getTime() + windowSeconds * 1000;
  return Math.max(1, Math.ceil((endMs - now.getTime()) / 1000));
}

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("rate_limit_deadline")), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Atomic multi-dimension increment: one autocommit statement (single round trip).
 * Dimensions are sorted by scope name for deterministic lock ordering.
 * Rejected attempts still increment (anti-retry-storm).
 *
 * Must stay a single statement: an interactive transaction holds the bucket row lock across
 * client round trips until COMMIT, so a burst on one hot key queues past the lock timeout
 * and fails closed while the database is healthy.
 */
export async function incrementDurableRateLimits(
  dims: IncrementDim[],
  opts: { shop: string; db?: DbClient; timeoutMs?: number } ,
): Promise<
  | { ok: true; results: Array<{ scope: RateLimitScope; count: number; windowStart: Date; expiresAt: Date; limit: number; windowSeconds: number }> }
  | { ok: false; error: "empty" | "invalid_scope" | "db" }
> {
  const shop = String(opts.shop || "")
    .trim()
    .toLowerCase();
  if (!shop || dims.length === 0) return { ok: false, error: "empty" };
  for (const d of dims) {
    if (!assertValidScope(d.scope)) return { ok: false, error: "invalid_scope" };
    if (!d.keyHash || d.keyHash.length > RATE_LIMIT_KEY_HASH_MAX) return { ok: false, error: "invalid_scope" };
  }

  // Deterministic lock order: scope ASC, keyHash ASC
  const ordered = [...dims].sort((a, b) => {
    const s = a.scope.localeCompare(b.scope);
    return s !== 0 ? s : a.keyHash.localeCompare(b.keyHash);
  });
  const dimKey = (scope: string, keyHash: string) => `${scope}\u0000${keyHash}`;
  if (new Set(ordered.map((d) => dimKey(d.scope, d.keyHash))).size !== ordered.length) {
    return { ok: false, error: "invalid_scope" };
  }

  const db = opts.db ?? prisma;
  const timeoutMs = Math.max(50, Math.min(2000, opts.timeoutMs ?? RATE_LIMIT_STATEMENT_TIMEOUT_MS));

  try {
    // lock_timeout is read when a row-lock wait starts, so the CTE bounds this statement's waits.
    const rows = await withDeadline(
      db.$queryRaw<
        Array<{ scope: string; keyHash: string; count: number; windowStart: Date; expiresAt: Date }>
      >`
        WITH settings AS MATERIALIZED (
          SELECT set_config('lock_timeout', ${String(timeoutMs)}, true) AS lock_timeout
        ),
        dims AS (
          SELECT
            d.ord,
            d.id,
            d.scope,
            d."keyHash",
            d.window_seconds,
            to_timestamp(
              floor(extract(epoch from NOW()) / d.window_seconds::double precision)
                * d.window_seconds::double precision
            ) AS window_start
          FROM unnest(
            ${ordered.map(() => `rl_${randomBytes(12).toString("hex")}`)}::text[],
            ${ordered.map((d) => d.scope)}::text[],
            ${ordered.map((d) => d.keyHash)}::text[],
            ${ordered.map((d) => d.windowSeconds)}::int[]
          ) WITH ORDINALITY AS d(id, scope, "keyHash", window_seconds, ord)
          CROSS JOIN settings
        )
        INSERT INTO "RateLimitBucket" AS b
          ("id", "shop", "scope", "keyHash", "windowStart", "count", "expiresAt", "createdAt", "updatedAt")
        SELECT
          dims.id,
          ${shop},
          dims.scope,
          dims."keyHash",
          dims.window_start,
          1,
          dims.window_start
            + make_interval(secs => (dims.window_seconds + ${RATE_LIMIT_GRACE_SECONDS})::double precision),
          NOW(),
          NOW()
        FROM dims
        ORDER BY dims.ord
        ON CONFLICT ("shop", "scope", "keyHash", "windowStart")
        DO UPDATE SET
          "count" = LEAST(${RATE_LIMIT_COUNT_SATURATION}, b."count" + 1),
          "updatedAt" = NOW()
        RETURNING b."scope", b."keyHash", b."count", b."windowStart", b."expiresAt"
      `,
      timeoutMs + 800,
    );
    const byDim = new Map(rows.map((row) => [dimKey(row.scope, row.keyHash), row]));
    const results = ordered.map((d) => {
      const row = byDim.get(dimKey(d.scope, d.keyHash));
      if (!row) throw new Error("missing_upsert_row");
      return {
        scope: d.scope,
        count: Number(row.count) || 0,
        windowStart: new Date(row.windowStart),
        expiresAt: new Date(row.expiresAt),
        limit: d.limit,
        windowSeconds: d.windowSeconds,
      };
    });
    return { ok: true, results };
  } catch {
    return { ok: false, error: "db" };
  }
}

function evaluateResults(
  results: Array<{
    scope: RateLimitScope;
    count: number;
    windowStart: Date;
    limit: number;
    windowSeconds: number;
  }>,
  mode: "durable" | "emergency_local",
): DurableRateResult {
  for (const r of results) {
    if (r.count > r.limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: retryAfterFromWindow(r.windowStart, r.windowSeconds),
        mode,
        count: r.count,
        reason: "limited",
      };
    }
  }
  const primary = results[0];
  return {
    allowed: true,
    remaining: Math.max(0, (primary?.limit ?? 0) - (primary?.count ?? 0)),
    retryAfterSeconds: 0,
    mode,
    count: primary?.count ?? 0,
  };
}

async function maybeCleanupOpportunistic(shop: string, db: DbClient): Promise<void> {
  // ~2% of calls — avoid cleanup on every request
  if (Math.random() > 0.02) return;
  try {
    await runRateLimitBucketCleanup({ shop, batchSize: 50, db });
  } catch {
    /* ignore */
  }
}

/**
 * Coarse shop registration limit (call before body parse / email buckets).
 */
export async function checkRegisterShopRateLimit(opts: {
  shop: string;
  db?: DbClient;
}): Promise<DurableRateResult> {
  const shop = opts.shop.trim().toLowerCase();
  if (!isDurableRateLimitEnabled()) {
    const local = checkRateLimit(`register:shop:${shop}`, REGISTER_RATE_SHOP_LIMIT, REGISTER_RATE_SHOP_WINDOW_MS);
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: REGISTER_RATE_SHOP_LIMIT - local.remaining }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: REGISTER_RATE_SHOP_LIMIT, reason: "limited" };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const keyHash = hmacRateLimitKey({
    pepper: pepper.pepper,
    shop,
    scope: "register_shop",
    material: "shop",
  });
  const inc = await incrementDurableRateLimits(
    [
      {
        scope: "register_shop",
        keyHash,
        limit: REGISTER_RATE_SHOP_LIMIT,
        windowSeconds: Math.floor(REGISTER_RATE_SHOP_WINDOW_MS / 1000),
      },
    ],
    { shop, db: opts.db },
  );
  if (!inc.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  scheduleBackgroundTask(maybeCleanupOpportunistic(shop, opts.db ?? prisma));
  return evaluateResults(inc.results, "durable");
}

/**
 * Email dimension — only after shop limit passed and email format validated.
 * Does not create buckets when shop already rejected.
 */
export async function checkRegisterEmailRateLimit(opts: {
  shop: string;
  email: string;
  db?: DbClient;
}): Promise<DurableRateResult> {
  const shop = opts.shop.trim().toLowerCase();
  const emailNorm = normalizeRegistrationEmailKey(opts.email);
  if (!emailNorm.includes("@")) {
    return { allowed: true, remaining: REGISTER_RATE_EMAIL_LIMIT, retryAfterSeconds: 0, mode: "durable", count: 0 };
  }
  if (!isDurableRateLimitEnabled()) {
    const local = checkRateLimit(
      `register:email:${shop}:${createHash("sha256").update(emailNorm).digest("hex").slice(0, 24)}`,
      REGISTER_RATE_EMAIL_LIMIT,
      REGISTER_RATE_EMAIL_WINDOW_MS,
    );
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: REGISTER_RATE_EMAIL_LIMIT, reason: "limited" };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const keyHash = hmacRateLimitKey({
    pepper: pepper.pepper,
    shop,
    scope: "register_email",
    material: emailNorm,
  });
  const inc = await incrementDurableRateLimits(
    [
      {
        scope: "register_email",
        keyHash,
        limit: REGISTER_RATE_EMAIL_LIMIT,
        windowSeconds: Math.floor(REGISTER_RATE_EMAIL_WINDOW_MS / 1000),
      },
    ],
    { shop, db: opts.db },
  );
  if (!inc.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  return evaluateResults(inc.results, "durable");
}

export async function checkAddressAutocompleteRateLimit(opts: {
  shop: string;
  db?: DbClient;
}): Promise<DurableRateResult> {
  const shop = opts.shop.trim().toLowerCase();
  const LIMIT = 120;
  const WINDOW_MS = 60_000;
  if (!isDurableRateLimitEnabled()) {
    const local = checkRateLimit(`address-autocomplete:shop:${shop}`, LIMIT, WINDOW_MS);
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: LIMIT, reason: "limited" };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    const local = checkRateLimit(`address-autocomplete:emergency:${shop}`, 20, WINDOW_MS);
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: 20, reason: "limited" };
  }
  const inc = await incrementDurableRateLimits(
    [
      {
        scope: "address_autocomplete_shop",
        keyHash: hmacRateLimitKey({
          pepper: pepper.pepper,
          shop,
          scope: "address_autocomplete_shop",
          material: "shop",
        }),
        limit: LIMIT,
        windowSeconds: 60,
      },
    ],
    { shop, db: opts.db },
  );
  if (!inc.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  return evaluateResults(inc.results, "durable");
}

/**
 * Cross-isolate Géoplateforme outbound limit: 8 requests per second.
 * Isolate-local counters are not a global guarantee.
 */
export async function checkGeopfOutboundRateLimit(opts?: {
  db?: DbClient;
}): Promise<DurableRateResult> {
  const LIMIT = 8;
  const shop = "geopf-outbound";
  if (!isDurableRateLimitEnabled()) {
    const local = checkRateLimit("address-autocomplete:geopf-outbound", LIMIT, 1000);
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: LIMIT, reason: "limited" };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 1, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const inc = await incrementDurableRateLimits(
    [
      {
        scope: "address_autocomplete_geopf",
        keyHash: hmacRateLimitKey({
          pepper: pepper.pepper,
          shop,
          scope: "address_autocomplete_geopf",
          material: "global",
        }),
        limit: LIMIT,
        windowSeconds: 1,
      },
    ],
    { shop, db: opts?.db },
  );
  if (!inc.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 1, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  return evaluateResults(inc.results, "durable");
}

export async function checkConfigShopRateLimit(opts: {
  shop: string;
  db?: DbClient;
}): Promise<DurableRateResult> {
  const shop = opts.shop.trim().toLowerCase();
  const LIMIT = 120;
  const WINDOW_MS = 60_000;
  if (!isDurableRateLimitEnabled()) {
    const local = checkRateLimit(`config:shop:${shop}`, LIMIT, WINDOW_MS);
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: LIMIT, reason: "limited" };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    // Config: bounded emergency local only — never claim durable.
    const local = checkRateLimit(`config:emergency:${shop}`, 30, WINDOW_MS);
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: 30, reason: "limited" };
  }
  const keyHash = hmacRateLimitKey({
    pepper: pepper.pepper,
    shop,
    scope: "config_shop",
    material: "shop",
  });
  const inc = await incrementDurableRateLimits(
    [{ scope: "config_shop", keyHash, limit: LIMIT, windowSeconds: 60 }],
    { shop, db: opts.db },
  );
  if (!inc.ok) {
    const local = checkRateLimit(`config:emergency:${shop}`, 30, WINDOW_MS);
    return local.allowed
      ? { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 }
      : { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: 30, reason: "limited" };
  }
  scheduleBackgroundTask(maybeCleanupOpportunistic(shop, opts.db ?? prisma));
  return evaluateResults(inc.results, "durable");
}

export async function checkPhoneRateLimits(opts: {
  shop: string;
  phoneNormalized: string;
  db?: DbClient;
}): Promise<DurableRateResult> {
  const shop = opts.shop.trim().toLowerCase();
  const phone = String(opts.phoneNormalized || "").trim();
  if (!isDurableRateLimitEnabled()) {
    const local = checkRateLimit(`check-phone:shop:${shop}`, 60, 60_000);
    if (!local.allowed) {
      return { allowed: false, remaining: 0, retryAfterSeconds: local.retryAfterSeconds, mode: "emergency_local", count: 60, reason: "limited" };
    }
    if (phone) {
      const p = checkRateLimit(`check-phone:hash:${shop}:${createHash("sha256").update(phone).digest("hex").slice(0, 24)}`, 10, 60_000);
      if (!p.allowed) {
        return { allowed: false, remaining: 0, retryAfterSeconds: p.retryAfterSeconds, mode: "emergency_local", count: 10, reason: "limited" };
      }
    }
    return { allowed: true, remaining: local.remaining, retryAfterSeconds: 0, mode: "emergency_local", count: 0 };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  const dims: IncrementDim[] = [
    {
      scope: "check_phone_shop",
      keyHash: hmacRateLimitKey({ pepper: pepper.pepper, shop, scope: "check_phone_shop", material: "shop" }),
      limit: 60,
      windowSeconds: 60,
    },
  ];
  if (phone) {
    dims.push({
      scope: "check_phone_hash",
      keyHash: hmacRateLimitKey({ pepper: pepper.pepper, shop, scope: "check_phone_hash", material: phone }),
      limit: 10,
      windowSeconds: 60,
    });
  }
  const inc = await incrementDurableRateLimits(dims, { shop, db: opts.db });
  if (!inc.ok) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30, mode: "unavailable", count: 0, reason: "unavailable" };
  }
  return evaluateResults(inc.results, "durable");
}

/**
 * Bounded expired-bucket cleanup. Never deletes active windows (expiresAt >= NOW()).
 * Independent of Flow Cron — safe to call from tests, opportunistic register, or drain.
 */
export async function runRateLimitBucketCleanup(args?: {
  shop?: string | null;
  batchSize?: number;
  db?: DbClient;
}): Promise<{ deleted: number }> {
  const db = args?.db ?? prisma;
  const batch = Math.max(1, Math.min(500, args?.batchSize ?? RATE_LIMIT_CLEANUP_BATCH));
  const shop = args?.shop ? String(args.shop).trim().toLowerCase() : null;

  try {
    const deleted = shop
      ? await db.$executeRaw`
          DELETE FROM "RateLimitBucket"
          WHERE id IN (
            SELECT id FROM "RateLimitBucket"
            WHERE shop = ${shop}
              AND "expiresAt" < NOW()
            ORDER BY "expiresAt" ASC
            LIMIT ${batch}
          )
        `
      : await db.$executeRaw`
          DELETE FROM "RateLimitBucket"
          WHERE id IN (
            SELECT id FROM "RateLimitBucket"
            WHERE "expiresAt" < NOW()
            ORDER BY "expiresAt" ASC
            LIMIT ${batch}
          )
        `;
    return { deleted: Number(deleted) || 0 };
  } catch {
    return { deleted: 0 };
  }
}

export async function deleteRateLimitBucketsForShop(
  shop: string,
  db: DbClient = prisma,
): Promise<number> {
  const s = String(shop || "")
    .trim()
    .toLowerCase();
  if (!s) return 0;
  try {
    if (db.rateLimitBucket?.deleteMany) {
      const r = await db.rateLimitBucket.deleteMany({ where: { shop: s } });
      return r.count;
    }
    const n = await db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE shop = ${s}`;
    return Number(n) || 0;
  } catch {
    return 0;
  }
}

/** Merchant Settings status — no thresholds or secrets. */
export function durableRateLimitStatusForAdmin(env: NodeJS.ProcessEnv = process.env): {
  enabled: boolean;
  modeLabel: string;
  pepperConfigured: boolean;
  pepperSource: "dedicated" | "local_derived" | "missing";
} {
  const enabled = isDurableRateLimitEnabled(env);
  const pepper = resolveRateLimitPepper(env);
  return {
    enabled,
    modeLabel: enabled
      ? pepper.ok
        ? "Distributed (database-backed)"
        : "Enabled but unavailable (pepper missing)"
      : "Process-local fallback (not multi-instance safe)",
    pepperConfigured: pepper.ok,
    pepperSource: pepper.ok ? pepper.source : "missing",
  };
}
