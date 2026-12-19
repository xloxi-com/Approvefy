/**
 * Phase 13F.2 — Pure helpers for privacy-preserving form session analytics.
 * No Prisma / DB imports (safe for storefront-adjacent unit tests).
 */

export const ANALYTICS_SESSION_KEY_BYTES = 16;
export const ANALYTICS_SESSION_KEY_HEX_LEN = ANALYTICS_SESSION_KEY_BYTES * 2;
export const ANALYTICS_SESSION_HMAC_VERSION = "v1";
export const ANALYTICS_SESSION_HASH_MAX = 64;
export const ANALYTICS_RETENTION_DAYS = 90;
export const ANALYTICS_EVENT_TYPES = ["form_view", "form_start"] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];

/** Hidden FormData field — ephemeral session key only; never stored in customData. */
export const ANALYTICS_SESSION_FORM_FIELD = "analyticsSessionKey";

/** Max JSON body for public analytics ingest (bytes). */
export const ANALYTICS_INGEST_MAX_BODY_BYTES = 2048;

/** Accept clientTs skew within ±15 minutes of server clock. */
export const ANALYTICS_CLIENT_TS_SKEW_MS = 15 * 60 * 1000;

/** Session key lifetime for replay acceptance (must be ≤ retention). */
export const ANALYTICS_SESSION_REPLAY_MAX_MS = 24 * 60 * 60 * 1000;

export const ANALYTICS_COLLECTION_ENV = "APPROVEFY_ANALYTICS_COLLECTION";

export function isAnalyticsEventType(value: unknown): value is AnalyticsEventType {
  return value === "form_view" || value === "form_start";
}

export function isValidAnalyticsSessionKey(raw: unknown): boolean {
  const s = String(raw ?? "").trim();
  if (s.length !== ANALYTICS_SESSION_KEY_HEX_LEN) return false;
  return /^[a-f0-9]+$/i.test(s);
}

export function normalizeAnalyticsFormId(raw: unknown): string | null {
  const id = String(raw ?? "").trim();
  if (!id || id.length > 128) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) return null;
  return id;
}

export function addRetentionDays(from: Date, days = ANALYTICS_RETENTION_DAYS): Date {
  return new Date(from.getTime() + Math.max(1, days) * 86_400_000);
}

/**
 * Metric contract — session funnel definitions (compatible populations).
 *
 * Tracked form session: one ephemeral in-memory key scoped to shop+form; reload = new session.
 * Form viewed: session with viewedAt set (first consented view beacon).
 * Form started: session with startedAt set (first meaningful field interaction).
 * Successfully submitted tracked session: server-attributed submittedAt after durable Registration persist.
 *
 * Cohort for view-to-* rates: sessions whose viewedAt ∈ [rangeStart, rangeEnd).
 * Starts metric: sessions whose startedAt ∈ range (may exceed viewed cohort if start-only rows exist —
 * start-only rows do NOT invent a view; they are excluded from view denominators).
 * Tracked submissions metric: sessions whose submittedAt ∈ range.
 *
 * Operational Registration totals remain separate from tracked-session totals.
 * Tracked sessions are NOT unique people.
 */
export type SessionFunnelCounts = {
  viewed: number;
  started: number;
  submitted: number;
  startedAmongViewed: number;
  submittedAmongViewed: number;
  submittedAmongStarted: number;
};

export function emptySessionFunnelCounts(): SessionFunnelCounts {
  return {
    viewed: 0,
    started: 0,
    submitted: 0,
    startedAmongViewed: 0,
    submittedAmongViewed: 0,
    submittedAmongStarted: 0,
  };
}
