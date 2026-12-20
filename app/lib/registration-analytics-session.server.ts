/**
 * Phase 13F.2 — Server-side form session analytics (ingest, attribution, cleanup, funnel).
 * Never stores email/phone/IP/UA/form values. Optional; failures never break registration.
 */
import { createHmac, randomBytes } from "node:crypto";
import prisma from "../db.server";
import { scheduleBackgroundTask } from "./background-task.server";
import {
  ANALYTICS_CLIENT_TS_SKEW_MS,
  ANALYTICS_COLLECTION_ENV,
  ANALYTICS_RETENTION_DAYS,
  ANALYTICS_SESSION_FORM_FIELD,
  ANALYTICS_SESSION_HASH_MAX,
  ANALYTICS_SESSION_HMAC_VERSION,
  ANALYTICS_SESSION_KEY_HEX_LEN,
  ANALYTICS_SESSION_REPLAY_MAX_MS,
  addRetentionDays,
  emptySessionFunnelCounts,
  isAnalyticsEventType,
  isValidAnalyticsSessionKey,
  normalizeAnalyticsFormId,
  type AnalyticsEventType,
  type SessionFunnelCounts,
} from "./registration-analytics-session";
import {
  hmacRateLimitKey,
  incrementDurableRateLimits,
  isDurableRateLimitEnabled,
  resolveRateLimitPepper,
  runRateLimitBucketCleanup,
  type DurableRateResult,
} from "./rate-limit-durable.server";
import { checkRateLimit } from "./security.server";
import { computeRate, type RateValue } from "./conversion-analytics";

export {
  ANALYTICS_COLLECTION_ENV,
  ANALYTICS_EVENT_TYPES,
  ANALYTICS_INGEST_MAX_BODY_BYTES,
  ANALYTICS_RETENTION_DAYS,
  ANALYTICS_SESSION_FORM_FIELD,
  isAnalyticsEventType,
  isValidAnalyticsSessionKey,
  normalizeAnalyticsFormId,
} from "./registration-analytics-session";

export const ANALYTICS_CLEANUP_BATCH = 200;

/** Loose DB surface so PrismaClient and test doubles both type-check. */
type DbClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  $queryRaw: (...args: any[]) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  $executeRaw: (...args: any[]) => any;
  formConfig?: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    findFirst: (...args: any[]) => Promise<{ id: string } | null>;
  };
  registrationAnalyticsSession?: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    deleteMany: (...args: any[]) => Promise<{ count: number }>;
  };
};

function envFlagTrue(raw: string | undefined): boolean {
  const v = (raw || "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/** Server-side collection gate — defaults OFF (fail-closed for production safety). */
export function isAnalyticsCollectionEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return envFlagTrue(env[ANALYTICS_COLLECTION_ENV]);
}

function resolveAnalyticsPepper(
  env: NodeJS.ProcessEnv = process.env,
): { ok: true; pepper: Buffer } | { ok: false } {
  const dedicated = (env.APPROVEFY_ANALYTICS_PEPPER || "").trim();
  if (dedicated.length >= 32) {
    return { ok: true, pepper: Buffer.from(dedicated, "utf8") };
  }
  const rl = resolveRateLimitPepper(env);
  if (rl.ok) return { ok: true, pepper: rl.pepper };
  const enc = (env.APPROVEFY_ENCRYPTION_KEY || "").trim();
  if (enc.length >= 32) {
    const derived = createHmac("sha256", enc)
      .update("approvefy:analytics-session-pepper:local-v1", "utf8")
      .digest();
    return { ok: true, pepper: derived };
  }
  return { ok: false };
}

export function hashAnalyticsSessionKey(opts: {
  pepper: Buffer;
  shop: string;
  formId: string;
  sessionKey: string;
}): string {
  const shop = opts.shop.trim().toLowerCase();
  const material = `${shop}|${opts.formId}|${opts.sessionKey.trim().toLowerCase()}`;
  const full = createHmac("sha256", opts.pepper).update(material, "utf8").digest("hex");
  const body = full.slice(0, 48);
  const out = `${ANALYTICS_SESSION_HMAC_VERSION}:${body}`;
  return out.slice(0, ANALYTICS_SESSION_HASH_MAX);
}

export function generateAnalyticsSessionKey(): string {
  return randomBytes(16).toString("hex");
}

export async function assertFormOwnedByShop(opts: {
  shop: string;
  formId: string;
  db?: DbClient;
}): Promise<boolean> {
  const shop = opts.shop.trim();
  const formId = normalizeAnalyticsFormId(opts.formId);
  if (!shop || !formId) return false;
  const db = opts.db ?? prisma;
  try {
    if (db.formConfig?.findFirst) {
      const row = await db.formConfig.findFirst({
        where: { shop, id: formId },
        select: { id: true },
      });
      return !!row;
    }
    const rows = await db.$queryRaw`
      SELECT id FROM "FormConfig" WHERE shop = ${shop} AND id = ${formId} LIMIT 1
    `;
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** Coarse shop-level analytics ingest limit — separate from registration capacity. */
export async function checkAnalyticsShopRateLimit(opts: {
  shop: string;
  db?: DbClient;
}): Promise<DurableRateResult> {
  const shop = opts.shop.trim().toLowerCase();
  const LIMIT = 180;
  const WINDOW_MS = 60_000;
  if (!isDurableRateLimitEnabled()) {
    const local = checkRateLimit(`analytics:shop:${shop}`, LIMIT, WINDOW_MS);
    return local.allowed
      ? {
          allowed: true,
          remaining: local.remaining,
          retryAfterSeconds: 0,
          mode: "emergency_local",
          count: 0,
        }
      : {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: local.retryAfterSeconds,
          mode: "emergency_local",
          count: LIMIT,
          reason: "limited",
        };
  }
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    const local = checkRateLimit(`analytics:emergency:${shop}`, 60, WINDOW_MS);
    return local.allowed
      ? {
          allowed: true,
          remaining: local.remaining,
          retryAfterSeconds: 0,
          mode: "emergency_local",
          count: 0,
        }
      : {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: local.retryAfterSeconds,
          mode: "emergency_local",
          count: 60,
          reason: "limited",
        };
  }
  const keyHash = hmacRateLimitKey({
    pepper: pepper.pepper,
    shop,
    scope: "analytics_shop",
    material: "shop",
  });
  const inc = await incrementDurableRateLimits(
    [{ scope: "analytics_shop", keyHash, limit: LIMIT, windowSeconds: 60 }],
    { shop, db: opts.db as never },
  );
  if (!inc.ok) {
    const local = checkRateLimit(`analytics:emergency:${shop}`, 60, WINDOW_MS);
    return local.allowed
      ? {
          allowed: true,
          remaining: local.remaining,
          retryAfterSeconds: 0,
          mode: "emergency_local",
          count: 0,
        }
      : {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: local.retryAfterSeconds,
          mode: "emergency_local",
          count: 60,
          reason: "limited",
        };
  }
  const r = inc.results[0];
  const count = r?.count ?? 0;
  if (count > LIMIT) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 60,
      mode: "durable",
      count,
      reason: "limited",
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, LIMIT - count),
    retryAfterSeconds: 0,
    mode: "durable",
    count,
  };
}

export type IngestAnalyticsEventInput = {
  shop: string;
  formId: string;
  event: AnalyticsEventType;
  sessionKey: string;
  clientTs?: number | null;
  now?: Date;
  db?: DbClient;
};

export type IngestAnalyticsEventResult =
  | { ok: true; deduped: boolean }
  | {
      ok: false;
      status: number;
      error:
        | "collection_disabled"
        | "invalid_payload"
        | "form_not_found"
        | "rate_limited"
        | "unavailable"
        | "expired";
    };

/**
 * Atomic upsert for view/start. Dedupes via LEAST/COALESCE — at most one viewedAt / startedAt.
 * Does not invent viewedAt when only form_start is received.
 */
export async function ingestAnalyticsEvent(
  input: IngestAnalyticsEventInput,
): Promise<IngestAnalyticsEventResult> {
  if (!isAnalyticsCollectionEnabled()) {
    return { ok: false, status: 204, error: "collection_disabled" };
  }
  const shop = String(input.shop || "").trim();
  const formId = normalizeAnalyticsFormId(input.formId);
  const sessionKey = String(input.sessionKey || "").trim();
  if (!shop || !formId || !isAnalyticsEventType(input.event) || !isValidAnalyticsSessionKey(sessionKey)) {
    return { ok: false, status: 400, error: "invalid_payload" };
  }

  const now = input.now ?? new Date();
  if (input.clientTs != null && Number.isFinite(input.clientTs)) {
    const skew = Math.abs(now.getTime() - Number(input.clientTs));
    if (skew > ANALYTICS_CLIENT_TS_SKEW_MS) {
      return { ok: false, status: 400, error: "expired" };
    }
  }

  const pepper = resolveAnalyticsPepper();
  if (!pepper.ok) {
    return { ok: false, status: 503, error: "unavailable" };
  }

  const db: DbClient = (input.db ?? prisma) as DbClient;

  const owned = await assertFormOwnedByShop({ shop, formId, db });
  if (!owned) {
    return { ok: false, status: 404, error: "form_not_found" };
  }

  const rate = await checkAnalyticsShopRateLimit({ shop, db });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.reason === "unavailable" ? 503 : 429,
      error: rate.reason === "unavailable" ? "unavailable" : "rate_limited",
    };
  }

  const sessionKeyHash = hashAnalyticsSessionKey({
    pepper: pepper.pepper,
    shop,
    formId,
    sessionKey,
  });
  const expiresAt = addRetentionDays(now, ANALYTICS_RETENTION_DAYS);
  const id = `ras_${randomBytes(12).toString("hex")}`;

  try {
    if (input.event === "form_view") {
      const before = await db.$queryRaw`
        SELECT "viewedAt" FROM "RegistrationAnalyticsSession"
        WHERE shop = ${shop} AND "formId" = ${formId} AND "sessionKeyHash" = ${sessionKeyHash}
        LIMIT 1
      `;
      await db.$executeRaw`
        INSERT INTO "RegistrationAnalyticsSession"
          ("id", "shop", "formId", "sessionKeyHash", "viewedAt", "startedAt", "submittedAt", "registrationId", "expiresAt", "createdAt", "updatedAt")
        VALUES
          (${id}, ${shop}, ${formId}, ${sessionKeyHash}, ${now}, NULL, NULL, NULL, ${expiresAt}, ${now}, ${now})
        ON CONFLICT ("shop", "formId", "sessionKeyHash") DO UPDATE SET
          "viewedAt" = COALESCE("RegistrationAnalyticsSession"."viewedAt", EXCLUDED."viewedAt"),
          "updatedAt" = EXCLUDED."updatedAt"
      `;
      const deduped = before.length > 0 && before[0]!.viewedAt != null;
      scheduleBackgroundTask(maybeCleanupAnalyticsOpportunistic(shop, db));
      return { ok: true, deduped };
    }

    // form_start — do not fabricate viewedAt
    const before = await db.$queryRaw`
      SELECT "startedAt" FROM "RegistrationAnalyticsSession"
      WHERE shop = ${shop} AND "formId" = ${formId} AND "sessionKeyHash" = ${sessionKeyHash}
      LIMIT 1
    `;
    await db.$executeRaw`
      INSERT INTO "RegistrationAnalyticsSession"
        ("id", "shop", "formId", "sessionKeyHash", "viewedAt", "startedAt", "submittedAt", "registrationId", "expiresAt", "createdAt", "updatedAt")
      VALUES
        (${id}, ${shop}, ${formId}, ${sessionKeyHash}, NULL, ${now}, NULL, NULL, ${expiresAt}, ${now}, ${now})
      ON CONFLICT ("shop", "formId", "sessionKeyHash") DO UPDATE SET
        "startedAt" = COALESCE("RegistrationAnalyticsSession"."startedAt", EXCLUDED."startedAt"),
        "updatedAt" = EXCLUDED."updatedAt"
    `;
    const deduped = before.length > 0 && before[0]!.startedAt != null;
    scheduleBackgroundTask(maybeCleanupAnalyticsOpportunistic(shop, db));
    return { ok: true, deduped };
  } catch (err) {
    console.warn("[analytics-session] ingest failed:", err instanceof Error ? err.message : "error");
    return { ok: false, status: 503, error: "unavailable" };
  }
}

/**
 * Authoritative submission attribution after durable Registration persist.
 * Best-effort: never throws to callers; safe when collection disabled / session missing.
 */
export async function attributeAnalyticsSubmission(opts: {
  shop: string;
  formId: string | null | undefined;
  sessionKeyRaw: unknown;
  registrationId: string;
  now?: Date;
  db?: DbClient;
}): Promise<{ attributed: boolean; reason?: string }> {
  try {
    if (!isAnalyticsCollectionEnabled()) {
      return { attributed: false, reason: "collection_disabled" };
    }
    const shop = String(opts.shop || "").trim();
    const formId = normalizeAnalyticsFormId(opts.formId);
    const sessionKey = String(opts.sessionKeyRaw ?? "").trim();
    const registrationId = String(opts.registrationId || "").trim();
    if (!shop || !formId || !registrationId || !isValidAnalyticsSessionKey(sessionKey)) {
      return { attributed: false, reason: "invalid" };
    }
    const pepper = resolveAnalyticsPepper();
    if (!pepper.ok) return { attributed: false, reason: "unavailable" };

    const sessionKeyHash = hashAnalyticsSessionKey({
      pepper: pepper.pepper,
      shop,
      formId,
      sessionKey,
    });
    const now = opts.now ?? new Date();
    const db: DbClient = (opts.db ?? prisma) as DbClient;

    // Only attribute existing sessions that are not expired and not already submitted.
    const updated = await db.$executeRaw`
      UPDATE "RegistrationAnalyticsSession"
      SET
        "submittedAt" = COALESCE("submittedAt", ${now}),
        "registrationId" = COALESCE("registrationId", ${registrationId}),
        "updatedAt" = ${now}
      WHERE shop = ${shop}
        AND "formId" = ${formId}
        AND "sessionKeyHash" = ${sessionKeyHash}
        AND "expiresAt" > ${now}
        AND "createdAt" > ${new Date(now.getTime() - ANALYTICS_SESSION_REPLAY_MAX_MS)}
    `;
    return { attributed: Number(updated) > 0 };
  } catch (err) {
    console.warn(
      "[analytics-session] attribution skipped:",
      err instanceof Error ? err.message : "error",
    );
    return { attributed: false, reason: "error" };
  }
}

export function readAnalyticsSessionKeyFromFormData(formData: FormData): string | null {
  const raw = formData.get(ANALYTICS_SESSION_FORM_FIELD);
  if (!isValidAnalyticsSessionKey(raw)) return null;
  return String(raw).trim();
}

async function maybeCleanupAnalyticsOpportunistic(shop: string, db: DbClient): Promise<void> {
  if (Math.random() > 0.03) return;
  try {
    await runAnalyticsSessionCleanup({ shop, batchSize: 40, db });
    await runRateLimitBucketCleanup({ shop, batchSize: 40, db: db as never });
  } catch {
    /* ignore */
  }
}

export async function runAnalyticsSessionCleanup(args?: {
  shop?: string | null;
  batchSize?: number;
  db?: DbClient;
}): Promise<{ deleted: number }> {
  const db: DbClient = (args?.db ?? prisma) as DbClient;
  const batch = Math.max(1, Math.min(500, args?.batchSize ?? ANALYTICS_CLEANUP_BATCH));
  const shop = args?.shop ? String(args.shop).trim() : null;
  try {
    const deleted = shop
      ? await db.$executeRaw`
          DELETE FROM "RegistrationAnalyticsSession"
          WHERE id IN (
            SELECT id FROM "RegistrationAnalyticsSession"
            WHERE shop = ${shop}
              AND "expiresAt" < NOW()
            ORDER BY "expiresAt" ASC
            LIMIT ${batch}
          )
        `
      : await db.$executeRaw`
          DELETE FROM "RegistrationAnalyticsSession"
          WHERE id IN (
            SELECT id FROM "RegistrationAnalyticsSession"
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

export async function deleteAnalyticsSessionsForShop(
  shop: string,
  db: DbClient = prisma as DbClient,
): Promise<number> {
  const s = String(shop || "").trim();
  if (!s) return 0;
  try {
    if (db.registrationAnalyticsSession?.deleteMany) {
      const r = await db.registrationAnalyticsSession.deleteMany({ where: { shop: s } });
      return r.count;
    }
    const n = await db.$executeRaw`DELETE FROM "RegistrationAnalyticsSession" WHERE shop = ${s}`;
    return Number(n) || 0;
  } catch {
    return 0;
  }
}

export async function deleteAnalyticsSessionsForForm(opts: {
  shop: string;
  formId: string;
  db?: DbClient;
}): Promise<number> {
  const shop = String(opts.shop || "").trim();
  const formId = normalizeAnalyticsFormId(opts.formId);
  if (!shop || !formId) return 0;
  const db: DbClient = (opts.db ?? prisma) as DbClient;
  try {
    const n = await db.$executeRaw`
      DELETE FROM "RegistrationAnalyticsSession"
      WHERE shop = ${shop} AND "formId" = ${formId}
    `;
    return Number(n) || 0;
  } catch {
    return 0;
  }
}

function asInt(value: number | bigint | null | undefined): number {
  if (typeof value === "bigint") return Number(value);
  return Math.max(0, Math.floor(Number(value) || 0));
}

export type SessionFunnelReport = {
  counts: SessionFunnelCounts;
  viewToStart: RateValue;
  viewToSubmit: RateValue;
  startToSubmit: RateValue;
  /** Non-completion among started sessions in range (not permanent abandonment). */
  nonCompletionAmongStarted: RateValue;
  collectionEnabled: boolean;
  collectionStartedAtIso: string | null;
  trackingCoverageNote: string;
};

export async function loadSessionFunnelMetrics(input: {
  shop: string;
  rangeStart: Date;
  rangeEnd: Date;
  formId?: string | null;
  db?: DbClient;
}): Promise<SessionFunnelReport> {
  const shop = String(input.shop || "").trim();
  const formId = input.formId ? normalizeAnalyticsFormId(input.formId) : null;
  const collectionEnabled = isAnalyticsCollectionEnabled();
  const empty: SessionFunnelReport = {
    counts: emptySessionFunnelCounts(),
    viewToStart: computeRate(0, 0),
    viewToSubmit: computeRate(0, 0),
    startToSubmit: computeRate(0, 0),
    nonCompletionAmongStarted: computeRate(0, 0),
    collectionEnabled,
    collectionStartedAtIso: null,
    trackingCoverageNote:
      "Tracked sessions are ephemeral consented form visits, not unique people. Lifecycle registration totals are separate.",
  };
  if (!shop) return empty;

  const db: DbClient = (input.db ?? prisma) as DbClient;

  try {
    const [aggRows, startRows] = formId
      ? await Promise.all([
          db.$queryRaw`
            SELECT
              COUNT(*) FILTER (WHERE "viewedAt" IS NOT NULL
                AND "viewedAt" >= ${input.rangeStart}
                AND "viewedAt" < ${input.rangeEnd})::bigint AS viewed,
              COUNT(*) FILTER (WHERE "startedAt" IS NOT NULL
                AND "startedAt" >= ${input.rangeStart}
                AND "startedAt" < ${input.rangeEnd})::bigint AS started,
              COUNT(*) FILTER (WHERE "submittedAt" IS NOT NULL
                AND "submittedAt" >= ${input.rangeStart}
                AND "submittedAt" < ${input.rangeEnd})::bigint AS submitted,
              COUNT(*) FILTER (WHERE "viewedAt" IS NOT NULL
                AND "viewedAt" >= ${input.rangeStart}
                AND "viewedAt" < ${input.rangeEnd}
                AND "startedAt" IS NOT NULL)::bigint AS started_among_viewed,
              COUNT(*) FILTER (WHERE "viewedAt" IS NOT NULL
                AND "viewedAt" >= ${input.rangeStart}
                AND "viewedAt" < ${input.rangeEnd}
                AND "submittedAt" IS NOT NULL)::bigint AS submitted_among_viewed,
              COUNT(*) FILTER (WHERE "startedAt" IS NOT NULL
                AND "startedAt" >= ${input.rangeStart}
                AND "startedAt" < ${input.rangeEnd}
                AND "submittedAt" IS NOT NULL)::bigint AS submitted_among_started
            FROM "RegistrationAnalyticsSession"
            WHERE shop = ${shop}
              AND "formId" = ${formId}
          `,
          db.$queryRaw`
            SELECT MIN("createdAt") AS first_at
            FROM "RegistrationAnalyticsSession"
            WHERE shop = ${shop}
              AND "formId" = ${formId}
          `,
        ])
      : await Promise.all([
          db.$queryRaw`
            SELECT
              COUNT(*) FILTER (WHERE "viewedAt" IS NOT NULL
                AND "viewedAt" >= ${input.rangeStart}
                AND "viewedAt" < ${input.rangeEnd})::bigint AS viewed,
              COUNT(*) FILTER (WHERE "startedAt" IS NOT NULL
                AND "startedAt" >= ${input.rangeStart}
                AND "startedAt" < ${input.rangeEnd})::bigint AS started,
              COUNT(*) FILTER (WHERE "submittedAt" IS NOT NULL
                AND "submittedAt" >= ${input.rangeStart}
                AND "submittedAt" < ${input.rangeEnd})::bigint AS submitted,
              COUNT(*) FILTER (WHERE "viewedAt" IS NOT NULL
                AND "viewedAt" >= ${input.rangeStart}
                AND "viewedAt" < ${input.rangeEnd}
                AND "startedAt" IS NOT NULL)::bigint AS started_among_viewed,
              COUNT(*) FILTER (WHERE "viewedAt" IS NOT NULL
                AND "viewedAt" >= ${input.rangeStart}
                AND "viewedAt" < ${input.rangeEnd}
                AND "submittedAt" IS NOT NULL)::bigint AS submitted_among_viewed,
              COUNT(*) FILTER (WHERE "startedAt" IS NOT NULL
                AND "startedAt" >= ${input.rangeStart}
                AND "startedAt" < ${input.rangeEnd}
                AND "submittedAt" IS NOT NULL)::bigint AS submitted_among_started
            FROM "RegistrationAnalyticsSession"
            WHERE shop = ${shop}
          `,
          db.$queryRaw`
            SELECT MIN("createdAt") AS first_at
            FROM "RegistrationAnalyticsSession"
            WHERE shop = ${shop}
          `,
        ]);

    const row = aggRows[0];
    const counts: SessionFunnelCounts = {
      viewed: asInt(row?.viewed),
      started: asInt(row?.started),
      submitted: asInt(row?.submitted),
      startedAmongViewed: asInt(row?.started_among_viewed),
      submittedAmongViewed: asInt(row?.submitted_among_viewed),
      submittedAmongStarted: asInt(row?.submitted_among_started),
    };
    const firstAt = startRows[0]?.first_at ?? null;
    return {
      counts,
      viewToStart: computeRate(counts.startedAmongViewed, counts.viewed),
      viewToSubmit: computeRate(counts.submittedAmongViewed, counts.viewed),
      startToSubmit: computeRate(counts.submittedAmongStarted, counts.started),
      nonCompletionAmongStarted: computeRate(
        Math.max(0, counts.started - counts.submittedAmongStarted),
        counts.started,
      ),
      collectionEnabled,
      collectionStartedAtIso: firstAt ? new Date(firstAt).toISOString() : null,
      trackingCoverageNote: empty.trackingCoverageNote,
    };
  } catch (err) {
    console.warn(
      "[analytics-session] funnel query failed:",
      err instanceof Error ? err.message : "error",
    );
    return empty;
  }
}

export function validateSessionKeyLengthConstant(): number {
  return ANALYTICS_SESSION_KEY_HEX_LEN;
}
