/**
 * Phase 13F — Conversion / registration lifecycle analytics (pure helpers).
 *
 * Authoritative sources for this phase:
 * - Registration rows (successful persistence) + reviewedAt / status
 * - ApprovalAuditLog transitions (actor type for manual vs auto)
 *
 * Form views / form starts are NOT available without a dedicated event table
 * (see migration proposal). Do not fabricate those stages.
 */

export const CONVERSION_ANALYTICS_MAX_RANGE_DAYS = 366;
export const CONVERSION_ANALYTICS_DEFAULT_RANGE_DAYS = 30;

export type AnalyticsPresetRange = "7d" | "30d" | "90d" | "custom";

export type AnalyticsDateRange = {
  /** Inclusive UTC start (Date). */
  start: Date;
  /** Exclusive UTC end (Date). */
  end: Date;
  preset: AnalyticsPresetRange;
  /** ISO date (YYYY-MM-DD) for UI — UTC calendar day of start. */
  startDateUtc: string;
  /** ISO date (YYYY-MM-DD) for UI — last included UTC calendar day. */
  endDateUtcInclusive: string;
};

export type RateValue =
  | { available: true; rate: number; numerator: number; denominator: number }
  | { available: false; reason: "zero_denominator" | "not_applicable"; numerator: number; denominator: number };

export type FunnelStageAvailability = "available" | "not_tracked" | "derived";

export const METRIC_DEFINITIONS = {
  formViews: {
    id: "form_views",
    availability: "available" as FunnelStageAvailability,
    summary:
      "Tracked form sessions with viewedAt in the UTC range (consented ephemeral sessions). Not unique people. Reload creates a new session.",
  },
  formStarts: {
    id: "form_starts",
    availability: "available" as FunnelStageAvailability,
    summary:
      "Tracked sessions with startedAt in the UTC range (first meaningful field interaction after analytics consent).",
  },
  trackedSubmissions: {
    id: "tracked_submissions",
    availability: "available" as FunnelStageAvailability,
    summary:
      "Tracked sessions with server-attributed submittedAt in the UTC range after durable Registration persist. Separate from operational registration totals.",
  },
  successfulSubmissions: {
    id: "successful_submissions",
    availability: "derived" as FunnelStageAvailability,
    summary:
      "Registration rows successfully persisted with createdAt in the selected range (durable server evidence). Failed client submits and Test Registration Mode are excluded. Re-applications that update an existing row without a new createdAt are not double-counted as new submissions.",
  },
  pending: {
    id: "pending",
    availability: "derived" as FunnelStageAvailability,
    summary: "Applications submitted in the range whose current status is pending.",
  },
  approved: {
    id: "approved",
    availability: "derived" as FunnelStageAvailability,
    summary: "Applications submitted in the range whose current status is approved.",
  },
  rejected: {
    id: "rejected",
    availability: "derived" as FunnelStageAvailability,
    summary: "Applications submitted in the range whose current status is denied (rejected).",
  },
  viewToStart: {
    id: "view_to_start",
    availability: "available" as FunnelStageAvailability,
    summary: "Started-among-viewed ÷ viewed sessions in range. Start-only rows do not invent views.",
  },
  viewToSubmit: {
    id: "view_to_submit",
    availability: "available" as FunnelStageAvailability,
    summary: "Submitted-among-viewed ÷ viewed sessions in range (tracked session conversion).",
  },
  startToSubmit: {
    id: "start_to_submit",
    availability: "available" as FunnelStageAvailability,
    summary: "Submitted-among-started ÷ started sessions in range.",
  },
  submissionConversion: {
    id: "submission_conversion",
    availability: "available" as FunnelStageAvailability,
    summary:
      "Alias of view-to-submit for tracked sessions. Do not divide all registrations by consented session counts.",
  },
  abandonment: {
    id: "abandonment",
    availability: "available" as FunnelStageAvailability,
    summary:
      "Non-completion among started tracked sessions in range (started − submitted_among_started) ÷ started. Not permanent abandonment.",
  },
  approvalRateOfSubmitted: {
    id: "approval_rate_of_submitted",
    availability: "derived" as FunnelStageAvailability,
    summary: "Approved ÷ successful submissions in the cohort (includes still-pending applications in the denominator).",
  },
  approvalRateOfReviewed: {
    id: "approval_rate_of_reviewed",
    availability: "derived" as FunnelStageAvailability,
    summary: "Approved ÷ (approved + rejected) for the submission cohort. Pending applications are excluded from the denominator.",
  },
} as const;

export function toUtcDateString(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseUtcDateOnly(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d, 0, 0, 0, 0));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function utcDayStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Resolve reporting window.
 * Semantics: [start, end) in UTC. `endDateUtcInclusive` is the last full UTC day included.
 */
export function resolveAnalyticsDateRange(input: {
  preset?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  now?: Date;
}): { ok: true; range: AnalyticsDateRange } | { ok: false; error: string } {
  const now = input.now ?? new Date();
  const todayStart = utcDayStart(now);
  const tomorrow = addUtcDays(todayStart, 1);
  const presetRaw = String(input.preset || "30d").trim().toLowerCase();

  if (presetRaw === "custom") {
    const start = parseUtcDateOnly(String(input.startDate || ""));
    const endInclusive = parseUtcDateOnly(String(input.endDate || ""));
    if (!start || !endInclusive) {
      return { ok: false, error: "Custom range requires valid startDate and endDate (YYYY-MM-DD, UTC)." };
    }
    if (endInclusive.getTime() < start.getTime()) {
      return { ok: false, error: "endDate must be on or after startDate." };
    }
    const exclusiveEnd = addUtcDays(endInclusive, 1);
    const dayCount = Math.round((exclusiveEnd.getTime() - start.getTime()) / 86_400_000);
    if (dayCount > CONVERSION_ANALYTICS_MAX_RANGE_DAYS) {
      return {
        ok: false,
        error: `Date range cannot exceed ${CONVERSION_ANALYTICS_MAX_RANGE_DAYS} days.`,
      };
    }
    if (exclusiveEnd.getTime() > addUtcDays(tomorrow, 1).getTime()) {
      return { ok: false, error: "endDate cannot be in the future." };
    }
    return {
      ok: true,
      range: {
        start,
        end: exclusiveEnd,
        preset: "custom",
        startDateUtc: toUtcDateString(start),
        endDateUtcInclusive: toUtcDateString(endInclusive),
      },
    };
  }

  const days =
    presetRaw === "7d" ? 7 : presetRaw === "90d" ? 90 : CONVERSION_ANALYTICS_DEFAULT_RANGE_DAYS;
  const preset: AnalyticsPresetRange = presetRaw === "7d" ? "7d" : presetRaw === "90d" ? "90d" : "30d";
  const start = addUtcDays(tomorrow, -days);
  return {
    ok: true,
    range: {
      start,
      end: tomorrow,
      preset,
      startDateUtc: toUtcDateString(start),
      endDateUtcInclusive: toUtcDateString(todayStart),
    },
  };
}

export function computeRate(numerator: number, denominator: number): RateValue {
  const n = Math.max(0, Math.floor(Number(numerator) || 0));
  const d = Math.max(0, Math.floor(Number(denominator) || 0));
  if (d <= 0) {
    return { available: false, reason: "zero_denominator", numerator: n, denominator: d };
  }
  return { available: true, rate: n / d, numerator: n, denominator: d };
}

export function formatRatePercent(rate: RateValue, digits = 1): string {
  if (!rate.available) return "—";
  return `${(rate.rate * 100).toFixed(digits)}%`;
}

/** Median of a non-empty number array; null if empty. */
export function medianOf(values: number[]): number | null {
  const sorted = values.filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function averageOf(values: number[]): number | null {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return null;
  return finite.reduce((a, b) => a + b, 0) / finite.length;
}

/** Prevent CSV formula injection for Excel/Sheets. */
export function sanitizeCsvCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsv(rows: Array<Array<unknown>>): string {
  return rows.map((row) => row.map(sanitizeCsvCell).join(",")).join("\r\n") + "\r\n";
}

export type StatusBreakdown = {
  submitted: number;
  pending: number;
  approved: number;
  denied: number;
  other: number;
};

export function emptyStatusBreakdown(): StatusBreakdown {
  return { submitted: 0, pending: 0, approved: 0, denied: 0, other: 0 };
}

export function accumulateStatus(target: StatusBreakdown, status: string, count: number): void {
  const n = Math.max(0, Math.floor(count) || 0);
  target.submitted += n;
  const st = String(status || "").toLowerCase();
  if (st === "pending") target.pending += n;
  else if (st === "approved") target.approved += n;
  else if (st === "denied") target.denied += n;
  else target.other += n;
}

export type SessionFunnelMetricsSlice = {
  viewed: number;
  started: number;
  submitted: number;
  viewToStart: RateValue;
  viewToSubmit: RateValue;
  startToSubmit: RateValue;
  nonCompletionAmongStarted: RateValue;
  collectionEnabled: boolean;
  collectionStartedAtIso: string | null;
  trackingCoverageNote: string;
};

export type LifecycleReportMetrics = {
  range: AnalyticsDateRange;
  cohort: StatusBreakdown;
  /** Approvals whose reviewedAt falls in range (may include older submissions). */
  approvalsCompletedInRange: number;
  rejectionsCompletedInRange: number;
  autoApprovalsCompletedInRange: number;
  manualApprovalsCompletedInRange: number;
  approvalRateOfSubmitted: RateValue;
  approvalRateOfReviewed: RateValue;
  avgApprovalTimeSeconds: number | null;
  medianApprovalTimeSeconds: number | null;
  formViews: number | null;
  formStarts: number | null;
  trackedSubmissions: number | null;
  submissionConversion: RateValue;
  abandonment: RateValue;
  viewToStart: RateValue;
  startToSubmit: RateValue;
  sessionFunnel: SessionFunnelMetricsSlice | null;
};

export function buildLifecycleMetrics(input: {
  range: AnalyticsDateRange;
  cohort: StatusBreakdown;
  approvalsCompletedInRange: number;
  rejectionsCompletedInRange: number;
  autoApprovalsCompletedInRange: number;
  manualApprovalsCompletedInRange: number;
  avgApprovalTimeSeconds: number | null;
  medianApprovalTimeSeconds: number | null;
  sessionFunnel?: SessionFunnelMetricsSlice | null;
}): LifecycleReportMetrics {
  const reviewed = input.cohort.approved + input.cohort.denied;
  const funnel = input.sessionFunnel ?? null;
  return {
    range: input.range,
    cohort: input.cohort,
    approvalsCompletedInRange: input.approvalsCompletedInRange,
    rejectionsCompletedInRange: input.rejectionsCompletedInRange,
    autoApprovalsCompletedInRange: input.autoApprovalsCompletedInRange,
    manualApprovalsCompletedInRange: input.manualApprovalsCompletedInRange,
    approvalRateOfSubmitted: computeRate(input.cohort.approved, input.cohort.submitted),
    approvalRateOfReviewed: computeRate(input.cohort.approved, reviewed),
    avgApprovalTimeSeconds: input.avgApprovalTimeSeconds,
    medianApprovalTimeSeconds: input.medianApprovalTimeSeconds,
    formViews: funnel ? funnel.viewed : null,
    formStarts: funnel ? funnel.started : null,
    trackedSubmissions: funnel ? funnel.submitted : null,
    submissionConversion: funnel
      ? funnel.viewToSubmit
      : {
          available: false,
          reason: "not_applicable",
          numerator: input.cohort.submitted,
          denominator: 0,
        },
    abandonment: funnel
      ? funnel.nonCompletionAmongStarted
      : {
          available: false,
          reason: "not_applicable",
          numerator: 0,
          denominator: 0,
        },
    viewToStart: funnel
      ? funnel.viewToStart
      : { available: false, reason: "not_applicable", numerator: 0, denominator: 0 },
    startToSubmit: funnel
      ? funnel.startToSubmit
      : { available: false, reason: "not_applicable", numerator: 0, denominator: 0 },
    sessionFunnel: funnel,
  };
}

export function formatDurationSeconds(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`;
  return `${(seconds / 86400).toFixed(1)}d`;
}
