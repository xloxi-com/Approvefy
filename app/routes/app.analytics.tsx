import { useMemo, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData, useNavigation, useSearchParams } from "react-router";
import { authenticate } from "../shopify.server";
import {
  buildConversionAnalyticsCsv,
  loadConversionAnalyticsReport,
} from "../lib/conversion-analytics.server";
import {
  formatDurationSeconds,
  formatRatePercent,
  METRIC_DEFINITIONS,
} from "../lib/conversion-analytics";
import { getConversionAnalyticsUiStrings, type ConversionAnalyticsUiStrings } from "../lib/conversion-analytics-ui-i18n";
import { useAdminUiLanguage } from "../lib/use-admin-ui";
import prisma from "../db.server";
import { isCoreLanguageCode } from "../lib/languages";
import { readPolarisFieldValue } from "../lib/polaris-field-events";
import { groupDailySubmissions } from "../lib/analytics-trend";
import type { ConversionAnalyticsReport } from "../lib/conversion-analytics.server";

const ALL_FORMS_VALUE = "all";
const KPI_GRID =
  "@container (inline-size > 380px) 1fr 1fr, (inline-size > 720px) 1fr 1fr 1fr 1fr, 1fr";
const FILTER_GRID = "@container (inline-size > 640px) 1fr 1fr auto, 1fr";
const TWO_COL_GRID = "@container (inline-size > 480px) 1fr 1fr, 1fr";
const THREE_COL_GRID = "@container (inline-size > 640px) 1fr 1fr 1fr, 1fr";

function resolveAnalyticsFormFilter(
  raw: string | null | undefined,
  forms: Array<{ id: string }>,
): string {
  const id = String(raw || "").trim();
  if (!id || id === ALL_FORMS_VALUE) return ALL_FORMS_VALUE;
  return forms.some((form) => form.id === id) ? id : ALL_FORMS_VALUE;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  if (!shop) {
    throw new Response("Unauthorized", { status: 401 });
  }

  const url = new URL(request.url);
  const preset = url.searchParams.get("preset") || "30d";
  const startDate = url.searchParams.get("startDate");
  const endDate = url.searchParams.get("endDate");
  const requestedFormId = url.searchParams.get("formId");

  const forms = await prisma.formConfig.findMany({
    where: { shop },
    select: { id: true, name: true, enabled: true },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    take: 200,
  });

  const selectedFormId = resolveAnalyticsFormFilter(requestedFormId, forms);
  const result = await loadConversionAnalyticsReport({
    shop,
    preset,
    startDate,
    endDate,
    formId: selectedFormId === ALL_FORMS_VALUE ? null : selectedFormId,
  });

  if (url.searchParams.get("export") === "csv") {
    if (!result.ok) {
      return new Response(result.error, { status: 400 });
    }
    const csv = buildConversionAnalyticsCsv(result.report);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="approvefy-analytics-${result.report.metrics.range.startDateUtc}_${result.report.metrics.range.endDateUtcInclusive}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  return {
    forms,
    report: result.ok ? result.report : null,
    error: result.ok ? null : result.error,
    query: {
      preset,
      startDate: startDate || (result.ok ? result.report.metrics.range.startDateUtc : ""),
      endDate: endDate || (result.ok ? result.report.metrics.range.endDateUtcInclusive : ""),
      formId: selectedFormId,
    },
  };
};

type Ui = ConversionAnalyticsUiStrings;
type AnalyticsData = Awaited<ReturnType<typeof loader>>;
type Filters = NonNullable<Exclude<AnalyticsData, Response>>["query"];

function MetricCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "caution" | "success" | "critical";
}) {
  return (
    <s-box border="base" borderRadius="base" padding="base">
      <s-stack gap="small-200">
        {tone ? (
          <s-badge tone={tone}>{label}</s-badge>
        ) : (
          <s-text color="subdued">{label}</s-text>
        )}
        <s-heading fontSize="large-200">{value}</s-heading>
      </s-stack>
    </s-box>
  );
}

function CompactMetric({ label, value }: { label: string; value: string }) {
  return (
    <s-stack gap="small-200">
      <s-text color="subdued">{label}</s-text>
      <s-heading fontSize="large">{value}</s-heading>
    </s-stack>
  );
}

function AnalyticsFilters({
  query, forms, ui, loading,
}: {
  query: Filters;
  forms: NonNullable<Exclude<AnalyticsData, Response>>["forms"];
  ui: Ui;
  loading: boolean;
}) {
  const [preset, setPreset] = useState(query.preset);
  const [startDate, setStartDate] = useState(query.startDate);
  const [endDate, setEndDate] = useState(query.endDate);
  const [formId, setFormId] = useState(query.formId || ALL_FORMS_VALUE);
  const custom = preset === "custom";

  return (
    <s-box padding="base" background="subdued" borderRadius="base">
      <Form method="get">
        <s-stack gap="small">
          <s-grid gap="small" alignItems="end" gridTemplateColumns={FILTER_GRID}>
            <s-select label={ui.rangeLabel} name="preset" value={preset}
              onChange={(e) => setPreset(readPolarisFieldValue(e))}>
              <s-option value="7d">{ui.range7d}</s-option>
              <s-option value="30d">{ui.range30d}</s-option>
              <s-option value="90d">{ui.range90d}</s-option>
              <s-option value="custom">{ui.rangeCustom}</s-option>
            </s-select>
            <s-select label={ui.formFilter} name="formId" value={formId}
              onChange={(e) => setFormId(readPolarisFieldValue(e) || ALL_FORMS_VALUE)}>
              <s-option value={ALL_FORMS_VALUE}>{ui.allForms}</s-option>
              {forms.map((f) => (
                <s-option key={f.id} value={f.id}>
                  {f.enabled ? f.name : `${f.name} (${ui.formDisabled})`}
                </s-option>
              ))}
            </s-select>
            <s-button type="submit" variant="primary" loading={loading} disabled={loading || (custom && (!startDate || !endDate))}>
              {ui.applyRange}
            </s-button>
          </s-grid>
          {custom ? (
            <s-grid gap="small" alignItems="end" gridTemplateColumns={TWO_COL_GRID}>
              <s-date-field label={ui.startDate} name="startDate" value={startDate}
                onChange={(e) => setStartDate(readPolarisFieldValue(e))} required />
              <s-date-field label={ui.endDate} name="endDate" value={endDate}
                onChange={(e) => setEndDate(readPolarisFieldValue(e))} required />
            </s-grid>
          ) : null}
        </s-stack>
      </Form>
    </s-box>
  );
}

function MetricTable({ rows, ui }: { rows: Array<[string, string]>; ui: Ui }) {
  return (
    <s-table>
      <s-table-header-row>
        <s-table-header listSlot="primary">{ui.colMetric}</s-table-header>
        <s-table-header format="numeric">{ui.colValue}</s-table-header>
      </s-table-header-row>
      <s-table-body>
        {rows.map(([label, value]) => (
          <s-table-row key={label}>
            <s-table-cell>{label}</s-table-cell>
            <s-table-cell>{value}</s-table-cell>
          </s-table-row>
        ))}
      </s-table-body>
    </s-table>
  );
}

function SubmissionTrend({ report, ui, number }: {
  report: Pick<ConversionAnalyticsReport, "daily"> & {
    metrics: { range: Pick<ConversionAnalyticsReport["metrics"]["range"], "startDateUtc" | "endDateUtcInclusive"> };
  }; ui: Ui; number: (value: number) => string;
}) {
  const { startDateUtc, endDateUtcInclusive } = report.metrics.range;
  const buckets = groupDailySubmissions(startDateUtc, endDateUtcInclusive, report.daily);
  if (!buckets.length) return null;
  const maximum = Math.max(1, ...buckets.map((bucket) => bucket.submissions));
  return (
    <s-section heading={ui.trendHeading} padding="base">
      <s-stack gap="small">
        {buckets.some((bucket) => bucket.startDate !== bucket.endDate) ? (
          <s-text color="subdued">{ui.trendGrouped}</s-text>
        ) : null}
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">{ui.colDay}</s-table-header>
            <s-table-header format="numeric">{ui.colSubmissions}</s-table-header>
            <s-table-header listSlot="labeled">{ui.colShare}</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {buckets.map((bucket) => (
              <s-table-row key={bucket.startDate}>
                <s-table-cell>
                  {bucket.startDate === bucket.endDate ? bucket.startDate : `${bucket.startDate} – ${bucket.endDate}`}
                </s-table-cell>
                <s-table-cell>{number(bucket.submissions)}</s-table-cell>
                <s-table-cell>
                  <s-progress
                    accessibilityLabel={`${ui.trendHeading}: ${bucket.startDate}`}
                    value={bucket.submissions}
                    max={maximum}
                    tone="info"
                  />
                </s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      </s-stack>
    </s-section>
  );
}

function StatusBreakdown({ report, ui, number }: {
  report: ConversionAnalyticsReport; ui: Ui; number: (value: number) => string;
}) {
  const submitted = report.metrics.cohort.submitted;
  if (submitted <= 0) return null;
  const rows: Array<[string, number, "caution" | "success" | "critical"]> = [
    [ui.metricPending, report.metrics.cohort.pending, "caution"],
    [ui.metricApproved, report.metrics.cohort.approved, "success"],
    [ui.metricRejected, report.metrics.cohort.denied, "critical"],
  ];
  return (
    <s-section heading={ui.statusHeading} padding="base">
      <s-stack gap="small">
        {rows.map(([label, count, tone]) => (
          <s-stack key={label} gap="small-200">
            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
              <s-text>{label}</s-text>
              <s-text type="strong" tone={tone}>{number(count)}</s-text>
            </s-stack>
            <s-progress
              accessibilityLabel={`${label}: ${number(count)}`}
              value={count}
              max={submitted}
              tone={tone}
            />
          </s-stack>
        ))}
      </s-stack>
    </s-section>
  );
}

function SessionConversion({ metrics: m, ui, number }: {
  metrics: Omit<ConversionAnalyticsReport["metrics"], "range">; ui: Ui; number: (value: number) => string;
}) {
  const tracked = Boolean(m.sessionFunnel?.collectionStartedAtIso);
  if (!m.sessionFunnel?.collectionEnabled || !tracked) return null;
  const count = (value: number | null) => (value == null ? "—" : number(value));
  return (
    <s-section heading={ui.sessionFunnelHeading} padding="base">
      <s-grid gap="small" gridTemplateColumns={THREE_COL_GRID}>
        <CompactMetric label={ui.metricFormViews} value={count(m.formViews)} />
        <CompactMetric label={ui.metricTrackedSubmissions} value={count(m.trackedSubmissions)} />
        <CompactMetric label={ui.metricSubmissionConversion} value={formatRatePercent(m.submissionConversion)} />
      </s-grid>
    </s-section>
  );
}

function AboutMetrics({ report, ui, number }: {
  report: ConversionAnalyticsReport; ui: Ui; number: (value: number) => string;
}) {
  const funnel = report.metrics.sessionFunnel;
  const trackingEnabled = Boolean(funnel?.collectionEnabled);
  const tracked = Boolean(funnel?.collectionStartedAtIso);
  const count = (value: number | null) => (value == null ? "—" : number(value));
  return (
    <s-section accessibilityLabel={ui.aboutMetrics} padding="base">
      <details>
        <summary>{ui.aboutMetrics}</summary>
        <s-box paddingBlockStart="small">
          <s-stack gap="small">
            <s-paragraph color="subdued">{ui.timezoneNote}</s-paragraph>
            <s-paragraph color="subdued">{ui.overviewNote}</s-paragraph>
            <s-heading>{ui.reviewsInRange}</s-heading>
            <MetricTable ui={ui} rows={[
              [ui.metricApproved, number(report.metrics.approvalsCompletedInRange)],
              [ui.metricRejected, number(report.metrics.rejectionsCompletedInRange)],
              [ui.autoApprovals, number(report.metrics.autoApprovalsCompletedInRange)],
              [ui.manualApprovals, number(report.metrics.manualApprovalsCompletedInRange)],
              [ui.metricApprovalRateSubmitted, formatRatePercent(report.metrics.approvalRateOfSubmitted)],
              [ui.metricAvgApprovalTime, formatDurationSeconds(report.metrics.avgApprovalTimeSeconds)],
            ]} />
            <s-heading>{ui.sessionFunnelHeading}</s-heading>
            {!trackingEnabled ? <s-text color="subdued">{ui.collectionDisabled}</s-text> : null}
            {trackingEnabled && !tracked ? <s-text color="subdued">{ui.collectionNone}</s-text> : null}
            {trackingEnabled && tracked ? (
              <s-stack gap="small">
                <s-text color="subdued">{ui.collectionStart} {funnel?.collectionStartedAtIso?.slice(0, 10)}</s-text>
                <MetricTable ui={ui} rows={[
                  [ui.metricFormStarts, count(report.metrics.formStarts)],
                  [ui.metricViewToStart, formatRatePercent(report.metrics.viewToStart)],
                  [ui.metricStartToSubmit, formatRatePercent(report.metrics.startToSubmit)],
                ]} />
              </s-stack>
            ) : null}
            <s-paragraph color="subdued">{METRIC_DEFINITIONS.formViews.summary}</s-paragraph>
            <s-paragraph color="subdued">{METRIC_DEFINITIONS.formStarts.summary}</s-paragraph>
            <s-paragraph color="subdued">{METRIC_DEFINITIONS.trackedSubmissions.summary}</s-paragraph>
            <s-paragraph color="subdued">{ui.sessionFunnelNote}</s-paragraph>
            <s-paragraph color="subdued">{ui.trackingCoverage}</s-paragraph>
            <s-heading>{ui.definitionsHeading}</s-heading>
            {Object.values(METRIC_DEFINITIONS).map((def) => (
              <s-paragraph key={def.id}>
                <s-text type="strong">{def.summary}</s-text>
              </s-paragraph>
            ))}
          </s-stack>
        </s-box>
      </details>
    </s-section>
  );
}

export default function AnalyticsPage() {
  const { forms, report, error, query } = useLoaderData<typeof loader>();
  const adminLang = useAdminUiLanguage();
  const ui = useMemo(() => getConversionAnalyticsUiStrings(adminLang), [adminLang]);
  const formatter = useMemo(() => new Intl.NumberFormat(isCoreLanguageCode(adminLang) ? adminLang : "en"), [adminLang]);
  const number = (value: number) => formatter.format(value);
  const [searchParams] = useSearchParams();
  const navigation = useNavigation();
  const loading = navigation.state === "loading";

  const exportHref = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.set("export", "csv");
    return `?${params.toString()}`;
  }, [searchParams]);

  const shopEmpty = Boolean(report && report.allTime.submitted === 0);
  const rangeEmpty = Boolean(report && report.metrics.cohort.submitted === 0);

  return (
    <s-page heading={ui.pageHeading} inlineSize="large">
      {report && !error ? (
        <s-button slot="secondary-actions" variant="secondary" href={exportHref}>
          {ui.exportCsv}
        </s-button>
      ) : null}
      <s-query-container>
        <s-stack gap="base">
          <AnalyticsFilters key={JSON.stringify(query)} query={query} forms={forms} ui={ui} loading={loading} />
          {error ? <s-banner tone="critical" heading={ui.loadFailed}>{error}</s-banner> : null}
          {loading && !report ? <s-spinner accessibilityLabel={ui.loading} /> : null}

          {report ? (
            <>
              <s-grid
                gap="small"
                gridTemplateColumns={KPI_GRID}
              >
                <MetricCard label={ui.metricSubmissions} value={number(report.metrics.cohort.submitted)} />
                <MetricCard label={ui.metricPending} value={number(report.metrics.cohort.pending)} tone="caution" />
                <MetricCard label={ui.metricApproved} value={number(report.metrics.cohort.approved)} tone="success" />
                <MetricCard label={ui.metricRejected} value={number(report.metrics.cohort.denied)} tone="critical" />
              </s-grid>
              <s-grid gap="small" gridTemplateColumns={TWO_COL_GRID}>
                <CompactMetric label={ui.metricApprovalRateReviewed} value={formatRatePercent(report.metrics.approvalRateOfReviewed)} />
                <CompactMetric label={ui.metricMedianApprovalTime} value={formatDurationSeconds(report.metrics.medianApprovalTimeSeconds)} />
              </s-grid>

              {rangeEmpty ? (
                <s-empty-state heading={shopEmpty ? ui.emptyTitle : ui.emptyFilterTitle}>
                  <s-text slot="subheading">{shopEmpty ? ui.emptyBody : ui.emptyFilterBody}</s-text>
                </s-empty-state>
              ) : (
                <>
                  {report.daily.some((row) => row.submissions > 0) ? (
                    <SubmissionTrend report={report} ui={ui} number={number} />
                  ) : null}
                  <StatusBreakdown report={report} ui={ui} number={number} />
                  {report.forms.length > 0 ? (
                    <s-section heading={ui.formsHeading} padding="base">
                      <s-table>
                        <s-table-header-row>
                          <s-table-header listSlot="primary">{ui.colForm}</s-table-header>
                          <s-table-header format="numeric">{ui.colSubmissions}</s-table-header>
                          <s-table-header format="numeric">{ui.colPending}</s-table-header>
                          <s-table-header format="numeric">{ui.colApproved}</s-table-header>
                          <s-table-header format="numeric">{ui.colRejected}</s-table-header>
                        </s-table-header-row>
                        <s-table-body>
                          {report.forms.map((row) => (
                            <s-table-row key={row.formId ?? ""}>
                              <s-table-cell>{row.formName}</s-table-cell>
                              <s-table-cell>{number(row.submitted)}</s-table-cell>
                              <s-table-cell>{number(row.pending)}</s-table-cell>
                              <s-table-cell>{number(row.approved)}</s-table-cell>
                              <s-table-cell>{number(row.denied)}</s-table-cell>
                            </s-table-row>
                          ))}
                        </s-table-body>
                      </s-table>
                    </s-section>
                  ) : null}
                  {report.countries.length > 0 ? (
                    <s-section heading={ui.countriesHeading} padding="base">
                      <s-table>
                        <s-table-header-row>
                          <s-table-header listSlot="primary">{ui.colCountry}</s-table-header>
                          <s-table-header format="numeric">{ui.colSubmissions}</s-table-header>
                        </s-table-header-row>
                        <s-table-body>
                          {report.countries.map((row) => (
                            <s-table-row key={row.countryCode}>
                              <s-table-cell>{row.label}</s-table-cell>
                              <s-table-cell>{number(row.submitted)}</s-table-cell>
                            </s-table-row>
                          ))}
                        </s-table-body>
                      </s-table>
                    </s-section>
                  ) : null}
                  <SessionConversion metrics={report.metrics} ui={ui} number={number} />
                </>
              )}

              <AboutMetrics report={report} ui={ui} number={number} />
            </>
          ) : null}
        </s-stack>
      </s-query-container>
    </s-page>
  );
}
