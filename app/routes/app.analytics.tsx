import { useMemo } from "react";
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
import { getConversionAnalyticsUiStrings } from "../lib/conversion-analytics-ui-i18n";
import { useAdminUiLanguage } from "../lib/use-admin-ui";
import prisma from "../db.server";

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

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <s-section padding="base">
      <s-stack gap="small-200">
        <s-heading>{label}</s-heading>
        <s-text type="strong">{value}</s-text>
        {hint ? <s-paragraph color="subdued">{hint}</s-paragraph> : null}
      </s-stack>
    </s-section>
  );
}

export default function AnalyticsPage() {
  const { forms, report, error, query } = useLoaderData<typeof loader>();
  const adminLang = useAdminUiLanguage();
  const ui = useMemo(() => getConversionAnalyticsUiStrings(adminLang), [adminLang]);
  const [searchParams] = useSearchParams();
  const navigation = useNavigation();
  const loading = navigation.state === "loading";

  const exportHref = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.set("export", "csv");
    return `?${params.toString()}`;
  }, [searchParams]);

  const m = report?.metrics;
  const cohortEmpty = !m || m.cohort.submitted === 0;
  const showCustom = query.preset === "custom";

  return (
    <s-page heading={ui.pageHeading} inlineSize="large">
      <s-link slot="secondary-actions" href={exportHref}>
        {ui.exportCsv}
      </s-link>

      <s-stack gap="base">
        <s-paragraph color="subdued">{ui.subtitle}</s-paragraph>
        <s-paragraph color="subdued">{ui.timezoneNote}</s-paragraph>

        <s-section heading={ui.rangeLabel}>
          <Form method="get">
            <s-stack gap="base">
              <s-stack direction="inline" gap="small" alignItems="end">
                <s-select label={ui.rangeLabel} name="preset" value={query.preset}>
                  <s-option value="7d">{ui.range7d}</s-option>
                  <s-option value="30d">{ui.range30d}</s-option>
                  <s-option value="90d">{ui.range90d}</s-option>
                  <s-option value="custom">{ui.rangeCustom}</s-option>
                </s-select>
                <s-select label={ui.formFilter} name="formId" value={query.formId}>
                  <s-option value="">{ui.allForms}</s-option>
                  {forms.map((f) => (
                    <s-option key={f.id} value={f.id}>
                      {f.enabled ? f.name : `${f.name} (disabled)`}
                    </s-option>
                  ))}
                </s-select>
                <s-button type="submit" variant="primary" loading={loading}>
                  {ui.applyRange}
                </s-button>
              </s-stack>
              {showCustom ? (
                <s-stack direction="inline" gap="small">
                  <s-text-field label={ui.startDate} name="startDate" value={query.startDate} />
                  <s-text-field label={ui.endDate} name="endDate" value={query.endDate} />
                </s-stack>
              ) : null}
            </s-stack>
          </Form>
        </s-section>

        {error ? (
          <s-banner tone="critical" heading={ui.loadFailed}>
            {error}
          </s-banner>
        ) : null}

        {loading && !report ? <s-spinner accessibilityLabel={ui.loading} /> : null}

        {m ? (
          <>
            <s-grid
              gap="base"
              gridTemplateColumns="@container (inline-size <= 640px) 1fr, 1fr 1fr 1fr 1fr"
            >
              <MetricCard label={ui.metricSubmissions} value={String(m.cohort.submitted)} />
              <MetricCard label={ui.metricPending} value={String(m.cohort.pending)} />
              <MetricCard label={ui.metricApproved} value={String(m.cohort.approved)} />
              <MetricCard label={ui.metricRejected} value={String(m.cohort.denied)} />
            </s-grid>

            <s-grid
              gap="base"
              gridTemplateColumns="@container (inline-size <= 640px) 1fr, 1fr 1fr 1fr"
            >
              <MetricCard
                label={ui.metricApprovalRateSubmitted}
                value={formatRatePercent(m.approvalRateOfSubmitted)}
                hint="approved ÷ submissions"
              />
              <MetricCard
                label={ui.metricApprovalRateReviewed}
                value={formatRatePercent(m.approvalRateOfReviewed)}
                hint="approved ÷ (approved + rejected)"
              />
              <MetricCard
                label={ui.metricMedianApprovalTime}
                value={formatDurationSeconds(m.medianApprovalTimeSeconds)}
                hint={`Avg ${formatDurationSeconds(m.avgApprovalTimeSeconds)}`}
              />
            </s-grid>

            <s-section heading={ui.sessionFunnelHeading}>
              <s-stack gap="base">
                <s-banner tone="info">{ui.sessionFunnelNote}</s-banner>
                <s-paragraph color="subdued">{ui.trackingCoverage}</s-paragraph>
                {m.sessionFunnel && !m.sessionFunnel.collectionEnabled ? (
                  <s-banner tone="warning">{ui.collectionDisabled}</s-banner>
                ) : null}
                <s-paragraph color="subdued">
                  {m.sessionFunnel?.collectionStartedAtIso
                    ? `${ui.collectionStart} ${m.sessionFunnel.collectionStartedAtIso.slice(0, 10)} (UTC)`
                    : ui.collectionNone}
                </s-paragraph>
                <s-grid
                  gap="base"
                  gridTemplateColumns="@container (inline-size <= 640px) 1fr, 1fr 1fr 1fr"
                >
                  <MetricCard
                    label={ui.metricFormViews}
                    value={m.formViews == null ? ui.unavailable : String(m.formViews)}
                    hint={METRIC_DEFINITIONS.formViews.summary}
                  />
                  <MetricCard
                    label={ui.metricFormStarts}
                    value={m.formStarts == null ? ui.unavailable : String(m.formStarts)}
                    hint={METRIC_DEFINITIONS.formStarts.summary}
                  />
                  <MetricCard
                    label={ui.metricTrackedSubmissions}
                    value={m.trackedSubmissions == null ? ui.unavailable : String(m.trackedSubmissions)}
                    hint={METRIC_DEFINITIONS.trackedSubmissions.summary}
                  />
                </s-grid>
                <s-grid
                  gap="base"
                  gridTemplateColumns="@container (inline-size <= 640px) 1fr, 1fr 1fr 1fr"
                >
                  <MetricCard
                    label={ui.metricViewToStart}
                    value={formatRatePercent(m.viewToStart)}
                    hint={METRIC_DEFINITIONS.viewToStart.summary}
                  />
                  <MetricCard
                    label={ui.metricViewToSubmit}
                    value={formatRatePercent(m.submissionConversion)}
                    hint={METRIC_DEFINITIONS.viewToSubmit.summary}
                  />
                  <MetricCard
                    label={ui.metricStartToSubmit}
                    value={formatRatePercent(m.startToSubmit)}
                    hint={METRIC_DEFINITIONS.startToSubmit.summary}
                  />
                </s-grid>
                <s-section padding="none">
                  <s-table>
                    <s-table-header-row>
                      <s-table-header listSlot="primary">{ui.colMetric}</s-table-header>
                      <s-table-header format="numeric">{ui.colValue}</s-table-header>
                    </s-table-header-row>
                    <s-table-body>
                      <s-table-row>
                        <s-table-cell>{ui.metricFormViews}</s-table-cell>
                        <s-table-cell>{m.formViews ?? "—"}</s-table-cell>
                      </s-table-row>
                      <s-table-row>
                        <s-table-cell>{ui.metricFormStarts}</s-table-cell>
                        <s-table-cell>{m.formStarts ?? "—"}</s-table-cell>
                      </s-table-row>
                      <s-table-row>
                        <s-table-cell>{ui.metricTrackedSubmissions}</s-table-cell>
                        <s-table-cell>{m.trackedSubmissions ?? "—"}</s-table-cell>
                      </s-table-row>
                      <s-table-row>
                        <s-table-cell>{ui.metricViewToStart}</s-table-cell>
                        <s-table-cell>{formatRatePercent(m.viewToStart)}</s-table-cell>
                      </s-table-row>
                      <s-table-row>
                        <s-table-cell>{ui.metricViewToSubmit}</s-table-cell>
                        <s-table-cell>{formatRatePercent(m.submissionConversion)}</s-table-cell>
                      </s-table-row>
                      <s-table-row>
                        <s-table-cell>{ui.metricStartToSubmit}</s-table-cell>
                        <s-table-cell>{formatRatePercent(m.startToSubmit)}</s-table-cell>
                      </s-table-row>
                    </s-table-body>
                  </s-table>
                </s-section>
              </s-stack>
            </s-section>

            <s-section heading={ui.funnelHeading}>
              <s-stack gap="small">
                <s-banner tone="info">{ui.funnelNote}</s-banner>
                <s-paragraph>
                  Submitted {m.cohort.submitted} → Pending {m.cohort.pending} → Approved{" "}
                  {m.cohort.approved} → Rejected {m.cohort.denied}
                </s-paragraph>
                <s-paragraph color="subdued">
                  {ui.reviewsInRange}: {m.approvalsCompletedInRange} approved /{" "}
                  {m.rejectionsCompletedInRange} rejected · {ui.autoApprovals}:{" "}
                  {m.autoApprovalsCompletedInRange} · {ui.manualApprovals}:{" "}
                  {m.manualApprovalsCompletedInRange}
                </s-paragraph>
              </s-stack>
            </s-section>

            {cohortEmpty ? (
              <s-banner tone="info" heading={ui.emptyTitle}>
                {ui.emptyBody}
              </s-banner>
            ) : null}

            <s-section heading={ui.trendHeading}>
              {report && report.daily.length > 0 ? (
                <s-section padding="none">
                  <s-table>
                    <s-table-header-row>
                      <s-table-header listSlot="primary">{ui.colDay}</s-table-header>
                      <s-table-header listSlot="secondary" format="numeric">
                        {ui.colSubmissions}
                      </s-table-header>
                    </s-table-header-row>
                    <s-table-body>
                      {report.daily.map((row) => (
                        <s-table-row key={row.dateUtc}>
                          <s-table-cell>{row.dateUtc}</s-table-cell>
                          <s-table-cell>{row.submissions}</s-table-cell>
                        </s-table-row>
                      ))}
                    </s-table-body>
                  </s-table>
                </s-section>
              ) : (
                <s-paragraph color="subdued">{ui.emptyBody}</s-paragraph>
              )}
            </s-section>

            <s-section heading={ui.formsHeading}>
              {report && report.forms.length > 0 ? (
                <s-section padding="none">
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
                        <s-table-row key={row.formId || "unknown"}>
                          <s-table-cell>{row.formName}</s-table-cell>
                          <s-table-cell>{row.submitted}</s-table-cell>
                          <s-table-cell>{row.pending}</s-table-cell>
                          <s-table-cell>{row.approved}</s-table-cell>
                          <s-table-cell>{row.denied}</s-table-cell>
                        </s-table-row>
                      ))}
                    </s-table-body>
                  </s-table>
                </s-section>
              ) : (
                <s-paragraph color="subdued">{ui.emptyBody}</s-paragraph>
              )}
            </s-section>

            <s-section heading={ui.countriesHeading}>
              {report && report.countries.length > 0 ? (
                <s-section padding="none">
                  <s-table>
                    <s-table-header-row>
                      <s-table-header listSlot="primary">{ui.colCountry}</s-table-header>
                      <s-table-header format="numeric">{ui.colSubmissions}</s-table-header>
                    </s-table-header-row>
                    <s-table-body>
                      {report.countries.map((row) => (
                        <s-table-row key={row.countryCode}>
                          <s-table-cell>{row.label}</s-table-cell>
                          <s-table-cell>{row.submitted}</s-table-cell>
                        </s-table-row>
                      ))}
                    </s-table-body>
                  </s-table>
                </s-section>
              ) : (
                <s-paragraph color="subdued">{ui.emptyBody}</s-paragraph>
              )}
            </s-section>

            <s-section heading={ui.allTimeHeading}>
              <s-paragraph>
                Total {report?.allTime.submitted ?? 0} · Pending {report?.allTime.pending ?? 0} ·
                Approved {report?.allTime.approved ?? 0} · Rejected {report?.allTime.denied ?? 0}
              </s-paragraph>
            </s-section>

            <s-section heading={ui.definitionsHeading}>
              <s-stack gap="small">
                {Object.values(METRIC_DEFINITIONS).map((def) => (
                  <s-paragraph key={def.id}>
                    <s-text type="strong">{def.id}</s-text> — {def.summary}
                  </s-paragraph>
                ))}
              </s-stack>
            </s-section>
          </>
        ) : null}
      </s-stack>
    </s-page>
  );
}
