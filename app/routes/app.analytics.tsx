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
} from "../lib/conversion-analytics";
import { getConversionAnalyticsUiStrings, type ConversionAnalyticsUiStrings } from "../lib/conversion-analytics-ui-i18n";
import { useAdminUiLanguage } from "../lib/use-admin-ui";
import prisma from "../db.server";
import { isCoreLanguageCode } from "../lib/languages";
import { readPolarisFieldValue } from "../lib/polaris-field-events";
import { groupDailySubmissions } from "../lib/analytics-trend";
import type { ConversionAnalyticsReport } from "../lib/conversion-analytics.server";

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
  const formId = url.searchParams.get("formId");

  const forms = await prisma.formConfig.findMany({
    where: { shop },
    select: { id: true, name: true, enabled: true },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    take: 200,
  });

  const result = await loadConversionAnalyticsReport({
    shop,
    preset,
    startDate,
    endDate,
    formId,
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
      formId: formId || "",
    },
  };
};

type Ui = ConversionAnalyticsUiStrings;
type AnalyticsData = Awaited<ReturnType<typeof loader>>;
type Filters = NonNullable<Exclude<AnalyticsData, Response>>["query"];

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <s-box border="base" borderRadius="base" padding="base">
      <s-stack gap="small-200">
        <s-text color="subdued">{label}</s-text>
        <s-heading>{value}</s-heading>
      </s-stack>
    </s-box>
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
  const [formId, setFormId] = useState(query.formId);
  const custom = preset === "custom";

  return (
    <s-section>
      <Form method="get">
        <s-stack gap="small">
          <s-grid
            gap="small"
            alignItems="end"
            gridTemplateColumns={custom
              ? "@container (inline-size > 640px) 'repeat(2, minmax(0, 1fr))', 1fr"
              : "@container (inline-size > 640px) 'minmax(0, 1fr) minmax(0, 1fr) auto', 1fr"}
          >
            <s-select label={ui.rangeLabel} name="preset" value={preset}
              onChange={(e) => setPreset(readPolarisFieldValue(e))}>
              <s-option value="7d">{ui.range7d}</s-option>
              <s-option value="30d">{ui.range30d}</s-option>
              <s-option value="90d">{ui.range90d}</s-option>
              <s-option value="custom">{ui.rangeCustom}</s-option>
            </s-select>
            <s-select label={ui.formFilter} name="formId" value={formId}
              onChange={(e) => setFormId(readPolarisFieldValue(e))}>
              <s-option value="">{ui.allForms}</s-option>
              {forms.map((f) => (
                <s-option key={f.id} value={f.id}>
                  {f.enabled ? f.name : `${f.name} (${ui.formDisabled})`}
                </s-option>
              ))}
              {formId && !forms.some((f) => f.id === formId) ? (
                <s-option value={formId}>{ui.unavailable}</s-option>
              ) : null}
            </s-select>
            {!custom ? (
              <s-button type="submit" variant="primary" loading={loading} disabled={loading}>{ui.applyRange}</s-button>
            ) : null}
          </s-grid>
          {custom ? (
            <s-grid gap="small" alignItems="end" gridTemplateColumns="@container (inline-size > 640px) 'minmax(0, 1fr) minmax(0, 1fr) auto', 1fr">
              <s-date-field label={ui.startDate} name="startDate" value={startDate}
                onChange={(e) => setStartDate(readPolarisFieldValue(e))} required />
              <s-date-field label={ui.endDate} name="endDate" value={endDate}
                onChange={(e) => setEndDate(readPolarisFieldValue(e))} required />
              <s-button type="submit" variant="primary" loading={loading} disabled={loading || !startDate || !endDate}>{ui.applyRange}</s-button>
            </s-grid>
          ) : null}
        </s-stack>
      </Form>
    </s-section>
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
    <s-section heading={ui.trendHeading}>
      <s-stack gap="small">
        <s-text color="subdued">{startDateUtc} – {endDateUtcInclusive}</s-text>
        {buckets.some((bucket) => bucket.startDate !== bucket.endDate) ? (
          <s-text color="subdued">{ui.trendGrouped}</s-text>
        ) : null}
        {/* Polaris has no chart component; the visual has a keyboard-accessible data table below. */}
        <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: 8 }}>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", fontVariantNumeric: "tabular-nums" }}>
            <s-text color="subdued">{number(maximum)}</s-text>
            <s-text color="subdued">0</s-text>
          </div>
          <div style={{
            display: "grid",
            gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))`,
            gap: 3, alignItems: "end", height: 104,
            borderBottom: "1px solid currentColor",
          }}>
            {buckets.map((bucket) => (
              <div key={bucket.startDate} title={`${bucket.startDate} – ${bucket.endDate}: ${number(bucket.submissions)}`}
                style={{ height: `${bucket.submissions / maximum * 100}%`, background: "currentColor", borderRadius: "3px 3px 0 0", opacity: 0.75 }} />
            ))}
          </div>
        </div>
        <details>
          <summary>{ui.trendDetails}</summary>
          <s-box paddingBlockStart="small">
            <s-table>
              <s-table-header-row>
                <s-table-header listSlot="primary">{ui.rangeLabel} (UTC)</s-table-header>
                <s-table-header format="numeric">{ui.colSubmissions}</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {buckets.map((bucket) => (
                  <s-table-row key={bucket.startDate}>
                    <s-table-cell>{bucket.startDate === bucket.endDate ? bucket.startDate : `${bucket.startDate} – ${bucket.endDate}`}</s-table-cell>
                    <s-table-cell>{number(bucket.submissions)}</s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          </s-box>
        </details>
      </s-stack>
    </s-section>
  );
}

function SessionConversion({ metrics: m, ui, number }: {
  metrics: Omit<ConversionAnalyticsReport["metrics"], "range">; ui: Ui; number: (value: number) => string;
}) {
  const tracked = Boolean(m.sessionFunnel?.collectionStartedAtIso);
  const count = (value: number | null) => value == null ? ui.unavailable : number(value);
  return (
    <s-section heading={ui.sessionFunnelHeading}>
      <s-stack gap="small">
        {!m.sessionFunnel ? <s-text color="subdued">{ui.unavailable}</s-text> : null}
        {m.sessionFunnel && !m.sessionFunnel.collectionEnabled ? (
          <s-text color="subdued">{ui.collectionDisabled}</s-text>
        ) : null}
        {tracked ? (
          <>
            <s-grid gap="small" gridTemplateColumns="@container (inline-size > 600px) 'repeat(3, minmax(0, 1fr))', 1fr">
              <MetricCard label={ui.metricFormViews} value={count(m.formViews)} />
              <MetricCard label={ui.metricTrackedSubmissions} value={count(m.trackedSubmissions)} />
              <MetricCard label={ui.metricSubmissionConversion} value={formatRatePercent(m.submissionConversion)} />
            </s-grid>
            <details>
              <summary>{ui.moreDetails}</summary>
              <s-box paddingBlockStart="small">
                <s-stack gap="small">
                  <MetricTable ui={ui} rows={[
                    [ui.metricFormStarts, count(m.formStarts)],
                    [ui.metricViewToStart, formatRatePercent(m.viewToStart)],
                    [ui.metricStartToSubmit, formatRatePercent(m.startToSubmit)],
                  ]} />
                  <s-text color="subdued">{ui.collectionStart} {m.sessionFunnel?.collectionStartedAtIso?.slice(0, 10)} (UTC)</s-text>
                  <s-paragraph color="subdued">{ui.sessionFunnelNote}</s-paragraph>
                </s-stack>
              </s-box>
            </details>
            <s-paragraph color="subdued">{ui.trackingCoverage}</s-paragraph>
          </>
        ) : m.sessionFunnel?.collectionEnabled ? <s-text color="subdued">{ui.collectionNone}</s-text> : null}
      </s-stack>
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

  return (
    <s-page heading={ui.pageHeading} inlineSize="large">
      {report && !error ? (
        <s-link slot="secondary-actions" href={exportHref}>{ui.exportCsv}</s-link>
      ) : null}
      <s-query-container>
        <s-stack gap="base">
          <AnalyticsFilters key={JSON.stringify(query)} query={query} forms={forms} ui={ui} loading={loading} />
          {error ? <s-banner tone="critical" heading={ui.loadFailed}>{error}</s-banner> : null}
          {loading && !report ? <s-spinner accessibilityLabel={ui.loading} /> : null}

          {report ? (
            <>
              <s-section>
                <s-stack gap="base">
                  <s-grid gap="small"
                    gridTemplateColumns="@container (inline-size > 860px) 'repeat(4, minmax(0, 1fr))', @container (inline-size > 420px) 'repeat(2, minmax(0, 1fr))', 1fr">
                    <MetricCard label={ui.metricSubmissions} value={number(report.metrics.cohort.submitted)} />
                    <MetricCard label={ui.metricPending} value={number(report.metrics.cohort.pending)} />
                    <MetricCard label={ui.metricApproved} value={number(report.metrics.cohort.approved)} />
                    <MetricCard label={ui.metricRejected} value={number(report.metrics.cohort.denied)} />
                  </s-grid>
                  <s-grid gap="small" gridTemplateColumns="@container (inline-size > 480px) 'repeat(2, minmax(0, 1fr))', 1fr">
                    <MetricCard label={ui.metricApprovalRateReviewed} value={formatRatePercent(report.metrics.approvalRateOfReviewed)} />
                    <MetricCard label={ui.metricMedianApprovalTime} value={formatDurationSeconds(report.metrics.medianApprovalTimeSeconds)} />
                  </s-grid>
                  {report.metrics.cohort.submitted === 0 ? (
                    <s-stack gap="small-200">
                      <s-heading>{ui.emptyTitle}</s-heading>
                      <s-text color="subdued">{ui.emptyBody}</s-text>
                    </s-stack>
                  ) : null}
                  <s-text color="subdued">{ui.overviewNote}</s-text>
                </s-stack>
              </s-section>

              {report.daily.some((row) => row.submissions > 0) ? (
                <SubmissionTrend report={report} ui={ui} number={number} />
              ) : null}

              {report.forms.length > 0 ? (
                <s-section heading={ui.formsHeading}>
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
                <s-section heading={ui.countriesHeading}>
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
              <s-section>
                <details>
                  <summary>{ui.moreDetails}</summary>
                  <s-box paddingBlockStart="small">
                    <s-stack gap="small">
                      <s-paragraph color="subdued">{ui.timezoneNote}</s-paragraph>
                      <s-heading>{ui.reviewsInRange}</s-heading>
                      <MetricTable ui={ui} rows={[
                        [ui.metricApproved, number(report.metrics.approvalsCompletedInRange)],
                        [ui.metricRejected, number(report.metrics.rejectionsCompletedInRange)],
                        [ui.autoApprovals, number(report.metrics.autoApprovalsCompletedInRange)],
                        [ui.manualApprovals, number(report.metrics.manualApprovalsCompletedInRange)],
                        [ui.metricApprovalRateSubmitted, formatRatePercent(report.metrics.approvalRateOfSubmitted)],
                        [ui.metricAvgApprovalTime, formatDurationSeconds(report.metrics.avgApprovalTimeSeconds)],
                      ]} />
                    </s-stack>
                  </s-box>
                </details>
              </s-section>
            </>
          ) : null}
        </s-stack>
      </s-query-container>
    </s-page>
  );
}
