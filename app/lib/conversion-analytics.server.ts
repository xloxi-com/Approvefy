/**
 * Phase 13F — Server-side conversion / lifecycle analytics aggregation.
 * Uses indexed Registration + ApprovalAuditLog queries. No event table (0 migrations).
 */
import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { FORM_ID_CUSTOM_DATA_KEY } from "./form-customer-tags";
import {
  accumulateStatus,
  averageOf,
  buildCsv,
  buildLifecycleMetrics,
  emptyStatusBreakdown,
  medianOf,
  resolveAnalyticsDateRange,
  type AnalyticsDateRange,
  type LifecycleReportMetrics,
  type StatusBreakdown,
} from "./conversion-analytics";
import { loadSessionFunnelMetrics } from "./registration-analytics-session.server";

export type DailySubmissionPoint = { dateUtc: string; submissions: number };

export type FormPerformanceRow = {
  formId: string | null;
  formName: string;
  formExists: boolean;
  submitted: number;
  pending: number;
  approved: number;
  denied: number;
};

export type CountryBreakdownRow = {
  countryCode: string;
  label: string;
  submitted: number;
};

export type ConversionAnalyticsReport = {
  metrics: LifecycleReportMetrics;
  daily: DailySubmissionPoint[];
  forms: FormPerformanceRow[];
  countries: CountryBreakdownRow[];
  allTime: StatusBreakdown;
  filterFormId: string | null;
  generatedAtIso: string;
  /** Aggregation timezone (storage + day buckets). */
  aggregationTimeZone: "UTC";
};

type StatusCountRow = { status: string; count: number | bigint };
type DayCountRow = { day: Date; count: number | bigint };
type FormStatusRow = { form_id: string | null; status: string; count: number | bigint };
type CountryRow = { country: string | null; count: number | bigint };
type ActorRow = { actor_type: string; count: number | bigint };
type DurationRow = { seconds: number | null };

function asInt(value: number | bigint | null | undefined): number {
  if (typeof value === "bigint") return Number(value);
  return Math.max(0, Math.floor(Number(value) || 0));
}

function formFilterSql(formId: string | null): Prisma.Sql {
  if (!formId) return Prisma.empty;
  return Prisma.sql`AND COALESCE("customData"->>${FORM_ID_CUSTOM_DATA_KEY}, '') = ${formId}`;
}

export async function loadConversionAnalyticsReport(input: {
  shop: string;
  preset?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  formId?: string | null;
  now?: Date;
}): Promise<{ ok: true; report: ConversionAnalyticsReport } | { ok: false; error: string }> {
  const shop = String(input.shop || "").trim();
  if (!shop) return { ok: false, error: "Unauthorized shop." };

  const resolved = resolveAnalyticsDateRange({
    preset: input.preset,
    startDate: input.startDate,
    endDate: input.endDate,
    now: input.now,
  });
  if (!resolved.ok) return resolved;

  const range = resolved.range;
  const filterFormId = String(input.formId || "").trim() || null;

  // Bounded parallel query set (fixed count — no unbounded fan-out).
  const [
    cohortRows,
    dailyRows,
    formRows,
    countryRows,
    reviewCompleted,
    actorRows,
    durationRows,
    allTimeGroups,
    formConfigs,
    sessionFunnel,
  ] = await Promise.all([
    prisma.$queryRaw<StatusCountRow[]>`
      SELECT status, COUNT(*)::bigint AS count
      FROM "Registration"
      WHERE shop = ${shop}
        AND "createdAt" >= ${range.start}
        AND "createdAt" < ${range.end}
        ${formFilterSql(filterFormId)}
      GROUP BY status
    `,
    prisma.$queryRaw<DayCountRow[]>`
      SELECT date_trunc('day', "createdAt" AT TIME ZONE 'UTC') AS day,
             COUNT(*)::bigint AS count
      FROM "Registration"
      WHERE shop = ${shop}
        AND "createdAt" >= ${range.start}
        AND "createdAt" < ${range.end}
        ${formFilterSql(filterFormId)}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<FormStatusRow[]>`
      SELECT NULLIF(TRIM(COALESCE("customData"->>${FORM_ID_CUSTOM_DATA_KEY}, '')), '') AS form_id,
             status,
             COUNT(*)::bigint AS count
      FROM "Registration"
      WHERE shop = ${shop}
        AND "createdAt" >= ${range.start}
        AND "createdAt" < ${range.end}
        ${formFilterSql(filterFormId)}
      GROUP BY 1, status
    `,
    prisma.$queryRaw<CountryRow[]>`
      SELECT NULLIF(UPPER(TRIM(COALESCE("customData"->>'country', ''))), '') AS country,
             COUNT(*)::bigint AS count
      FROM "Registration"
      WHERE shop = ${shop}
        AND "createdAt" >= ${range.start}
        AND "createdAt" < ${range.end}
        ${formFilterSql(filterFormId)}
      GROUP BY 1
      ORDER BY count DESC
      LIMIT 50
    `,
    prisma.$queryRaw<StatusCountRow[]>`
      SELECT status, COUNT(*)::bigint AS count
      FROM "Registration"
      WHERE shop = ${shop}
        AND "reviewedAt" IS NOT NULL
        AND "reviewedAt" >= ${range.start}
        AND "reviewedAt" < ${range.end}
        AND status IN ('approved', 'denied')
        ${formFilterSql(filterFormId)}
      GROUP BY status
    `,
    prisma.$queryRaw<ActorRow[]>`
      SELECT COALESCE(a."actorType", 'unknown') AS actor_type,
             COUNT(*)::bigint AS count
      FROM "ApprovalAuditLog" a
      INNER JOIN "Registration" r
        ON r.id = a."registrationId" AND r.shop = a.shop
      WHERE a.shop = ${shop}
        AND a."eventType" = 'approval.completed'
        AND a."createdAt" >= ${range.start}
        AND a."createdAt" < ${range.end}
        AND a."outcome" = 'succeeded'
        ${
          filterFormId
            ? Prisma.sql`AND COALESCE(r."customData"->>${FORM_ID_CUSTOM_DATA_KEY}, '') = ${filterFormId}`
            : Prisma.empty
        }
      GROUP BY 1
    `,
    // Cap duration sample to protect memory on large shops (still enough for median/avg).
    prisma.$queryRaw<DurationRow[]>`
      SELECT EXTRACT(EPOCH FROM ("reviewedAt" - "createdAt"))::float8 AS seconds
      FROM "Registration"
      WHERE shop = ${shop}
        AND status = 'approved'
        AND "reviewedAt" IS NOT NULL
        AND "reviewedAt" >= ${range.start}
        AND "reviewedAt" < ${range.end}
        AND "reviewedAt" >= "createdAt"
        ${formFilterSql(filterFormId)}
      ORDER BY "reviewedAt" DESC
      LIMIT 5000
    `,
    prisma.registration.groupBy({
      by: ["status"],
      where: { shop },
      _count: { status: true },
    }),
    prisma.formConfig.findMany({
      where: { shop },
      select: { id: true, name: true, enabled: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      take: 200,
    }),
    loadSessionFunnelMetrics({
      shop,
      rangeStart: range.start,
      rangeEnd: range.end,
      formId: filterFormId,
    }),
  ]);

  const cohort = emptyStatusBreakdown();
  for (const row of cohortRows) {
    accumulateStatus(cohort, row.status, asInt(row.count));
  }

  let approvalsCompletedInRange = 0;
  let rejectionsCompletedInRange = 0;
  for (const row of reviewCompleted) {
    const n = asInt(row.count);
    const st = String(row.status || "").toLowerCase();
    if (st === "approved") approvalsCompletedInRange += n;
    else if (st === "denied") rejectionsCompletedInRange += n;
  }

  let autoApprovalsCompletedInRange = 0;
  let manualApprovalsCompletedInRange = 0;
  for (const row of actorRows) {
    const n = asInt(row.count);
    const actor = String(row.actor_type || "").toLowerCase();
    if (actor === "auto_approval") autoApprovalsCompletedInRange += n;
    else if (actor === "merchant_admin") manualApprovalsCompletedInRange += n;
  }

  const durationSeconds = durationRows
    .map((r) => (r.seconds == null ? NaN : Number(r.seconds)))
    .filter((v) => Number.isFinite(v) && v >= 0);

  const metrics = buildLifecycleMetrics({
    range,
    cohort,
    approvalsCompletedInRange,
    rejectionsCompletedInRange,
    autoApprovalsCompletedInRange,
    manualApprovalsCompletedInRange,
    avgApprovalTimeSeconds: averageOf(durationSeconds),
    medianApprovalTimeSeconds: medianOf(durationSeconds),
    sessionFunnel: {
      viewed: sessionFunnel.counts.viewed,
      started: sessionFunnel.counts.started,
      submitted: sessionFunnel.counts.submitted,
      viewToStart: sessionFunnel.viewToStart,
      viewToSubmit: sessionFunnel.viewToSubmit,
      startToSubmit: sessionFunnel.startToSubmit,
      nonCompletionAmongStarted: sessionFunnel.nonCompletionAmongStarted,
      collectionEnabled: sessionFunnel.collectionEnabled,
      collectionStartedAtIso: sessionFunnel.collectionStartedAtIso,
      trackingCoverageNote: sessionFunnel.trackingCoverageNote,
    },
  });

  const daily: DailySubmissionPoint[] = dailyRows.map((row) => {
    const day = row.day instanceof Date ? row.day : new Date(row.day);
    const y = day.getUTCFullYear();
    const m = String(day.getUTCMonth() + 1).padStart(2, "0");
    const d = String(day.getUTCDate()).padStart(2, "0");
    return { dateUtc: `${y}-${m}-${d}`, submissions: asInt(row.count) };
  });

  const formMap = new Map<string, FormPerformanceRow>();
  const nameById = new Map(formConfigs.map((f) => [f.id, f.name] as const));
  for (const row of formRows) {
    const id = row.form_id ? String(row.form_id) : null;
    const key = id || "";
    let entry = formMap.get(key);
    if (!entry) {
      entry = {
        formId: id,
        formName: id ? nameById.get(id) || "Deleted or unknown form" : "Unknown form (legacy)",
        formExists: id ? nameById.has(id) : false,
        submitted: 0,
        pending: 0,
        approved: 0,
        denied: 0,
      };
      formMap.set(key, entry);
    }
    const n = asInt(row.count);
    entry.submitted += n;
    const st = String(row.status || "").toLowerCase();
    if (st === "pending") entry.pending += n;
    else if (st === "approved") entry.approved += n;
    else if (st === "denied") entry.denied += n;
  }
  const forms = Array.from(formMap.values()).sort((a, b) => b.submitted - a.submitted);

  const countries: CountryBreakdownRow[] = countryRows.map((row) => {
    const code = row.country ? String(row.country).toUpperCase() : "";
    return {
      countryCode: code || "UNKNOWN",
      label: code || "Unknown",
      submitted: asInt(row.count),
    };
  });

  const allTime = emptyStatusBreakdown();
  for (const g of allTimeGroups) {
    accumulateStatus(allTime, g.status, g._count.status);
  }

  return {
    ok: true,
    report: {
      metrics,
      daily,
      forms,
      countries,
      allTime,
      filterFormId,
      generatedAtIso: new Date().toISOString(),
      aggregationTimeZone: "UTC",
    },
  };
}

export function buildConversionAnalyticsCsv(report: ConversionAnalyticsReport): string {
  const m = report.metrics;
  const rows: Array<Array<unknown>> = [
    ["metric", "value", "notes"],
    ["range_start_utc", m.range.startDateUtc, "Inclusive UTC day"],
    ["range_end_utc_inclusive", m.range.endDateUtcInclusive, "Inclusive UTC day"],
    ["aggregation_timezone", report.aggregationTimeZone, ""],
    ["form_filter_id", report.filterFormId || "", "Empty = all forms"],
    ["successful_submissions", m.cohort.submitted, METRIC_NOTE_SUBMISSIONS],
    ["pending", m.cohort.pending, "Current status within submission cohort"],
    ["approved", m.cohort.approved, "Current status within submission cohort"],
    ["rejected", m.cohort.denied, "Current status within submission cohort"],
    [
      "approval_rate_of_submitted",
      m.approvalRateOfSubmitted.available ? m.approvalRateOfSubmitted.rate.toFixed(6) : "",
      m.approvalRateOfSubmitted.available ? "approved / submitted" : "unavailable",
    ],
    [
      "approval_rate_of_reviewed",
      m.approvalRateOfReviewed.available ? m.approvalRateOfReviewed.rate.toFixed(6) : "",
      m.approvalRateOfReviewed.available ? "approved / (approved + rejected)" : "unavailable",
    ],
    ["approvals_completed_in_range", m.approvalsCompletedInRange, "reviewedAt in range"],
    ["rejections_completed_in_range", m.rejectionsCompletedInRange, "reviewedAt in range"],
    ["auto_approvals_completed_in_range", m.autoApprovalsCompletedInRange, "audit approval.completed actor=auto_approval"],
    ["manual_approvals_completed_in_range", m.manualApprovalsCompletedInRange, "audit approval.completed actor=merchant_admin"],
    ["avg_approval_time_seconds", m.avgApprovalTimeSeconds ?? "", ""],
    ["median_approval_time_seconds", m.medianApprovalTimeSeconds ?? "", ""],
    [
      "tracked_form_views",
      m.formViews ?? "",
      m.sessionFunnel?.collectionStartedAtIso
        ? `collection_start=${m.sessionFunnel.collectionStartedAtIso}`
        : "no_tracked_sessions_yet",
    ],
    ["tracked_form_starts", m.formStarts ?? "", "startedAt in range"],
    ["tracked_session_submissions", m.trackedSubmissions ?? "", "server-attributed submittedAt in range"],
    [
      "view_to_start_rate",
      m.viewToStart.available ? m.viewToStart.rate.toFixed(6) : "",
      m.viewToStart.available ? "started_among_viewed / viewed" : "unavailable",
    ],
    [
      "view_to_submit_rate",
      m.submissionConversion.available ? m.submissionConversion.rate.toFixed(6) : "",
      m.submissionConversion.available ? "submitted_among_viewed / viewed" : "unavailable",
    ],
    [
      "start_to_submit_rate",
      m.startToSubmit.available ? m.startToSubmit.rate.toFixed(6) : "",
      m.startToSubmit.available ? "submitted_among_started / started" : "unavailable",
    ],
    [
      "non_completion_among_started",
      m.abandonment.available ? m.abandonment.rate.toFixed(6) : "",
      "not permanent abandonment",
    ],
    [
      "tracking_coverage_note",
      m.sessionFunnel?.trackingCoverageNote || "",
      "lifecycle registration totals remain separate",
    ],
    [],
    ["form_id", "form_name", "submitted", "pending", "approved", "rejected"],
    ...report.forms.map((f) => [
      f.formId || "",
      f.formName,
      f.submitted,
      f.pending,
      f.approved,
      f.denied,
    ]),
    [],
    ["country_code", "submitted"],
    ...report.countries.map((c) => [c.countryCode, c.submitted]),
    [],
    ["day_utc", "submissions"],
    ...report.daily.map((d) => [d.dateUtc, d.submissions]),
  ];
  return buildCsv(rows);
}

const METRIC_NOTE_SUBMISSIONS =
  "Registration.createdAt in range; durable server persistence only";

export function listAnalyticsFormOptions(shopForms: Array<{ id: string; name: string; enabled: boolean }>) {
  return shopForms.map((f) => ({
    id: f.id,
    label: f.enabled ? f.name : `${f.name} (disabled)`,
  }));
}

export type { AnalyticsDateRange };
