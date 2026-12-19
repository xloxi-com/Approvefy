/**
 * Phase 13F — Conversion / registration lifecycle analytics.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

const analytics = await loadTsModule("app/lib/conversion-analytics.ts");
const tags = await loadTsModule("app/lib/form-customer-tags.ts");

test("1. Date ranges use inclusive UTC start and exclusive end", () => {
  const now = new Date(Date.UTC(2026, 11, 6, 15, 30, 0));
  const r30 = analytics.resolveAnalyticsDateRange({ preset: "30d", now });
  assert.equal(r30.ok, true);
  assert.equal(r30.range.preset, "30d");
  assert.equal(r30.range.endDateUtcInclusive, "2026-12-06");
  assert.equal(r30.range.end.toISOString(), "2026-12-07T00:00:00.000Z");
  assert.ok(r30.range.start < r30.range.end);

  const custom = analytics.resolveAnalyticsDateRange({
    preset: "custom",
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    now,
  });
  assert.equal(custom.ok, true);
  assert.equal(custom.range.startDateUtc, "2026-11-01");
  assert.equal(custom.range.end.toISOString(), "2026-12-01T00:00:00.000Z");
});

test("2. Custom range rejects inverted, oversized, and malformed dates", () => {
  const now = new Date(Date.UTC(2026, 11, 6));
  assert.equal(
    analytics.resolveAnalyticsDateRange({
      preset: "custom",
      startDate: "2026-12-01",
      endDate: "2026-11-01",
      now,
    }).ok,
    false,
  );
  assert.equal(
    analytics.resolveAnalyticsDateRange({
      preset: "custom",
      startDate: "2025-01-01",
      endDate: "2026-12-01",
      now,
    }).ok,
    false,
  );
  assert.equal(
    analytics.resolveAnalyticsDateRange({
      preset: "custom",
      startDate: "nope",
      endDate: "2026-11-01",
      now,
    }).ok,
    false,
  );
});

test("3. Rates never return NaN or Infinity for zero denominators", () => {
  const zero = analytics.computeRate(5, 0);
  assert.equal(zero.available, false);
  assert.equal(zero.reason, "zero_denominator");
  assert.equal(analytics.formatRatePercent(zero), "—");

  const ok = analytics.computeRate(1, 4);
  assert.equal(ok.available, true);
  assert.equal(ok.rate, 0.25);
  assert.equal(analytics.formatRatePercent(ok), "25.0%");
});

test("4. Lifecycle metrics without session funnel keep conversion unavailable", () => {
  const range = analytics.resolveAnalyticsDateRange({
    preset: "7d",
    now: new Date(Date.UTC(2026, 11, 6)),
  }).range;
  const metrics = analytics.buildLifecycleMetrics({
    range,
    cohort: { submitted: 10, pending: 4, approved: 5, denied: 1, other: 0 },
    approvalsCompletedInRange: 3,
    rejectionsCompletedInRange: 1,
    autoApprovalsCompletedInRange: 2,
    manualApprovalsCompletedInRange: 1,
    avgApprovalTimeSeconds: 3600,
    medianApprovalTimeSeconds: 1800,
  });
  assert.equal(metrics.formViews, null);
  assert.equal(metrics.formStarts, null);
  assert.equal(metrics.submissionConversion.available, false);
  assert.equal(metrics.abandonment.available, false);
  assert.equal(metrics.approvalRateOfSubmitted.available, true);
  assert.equal(metrics.approvalRateOfSubmitted.rate, 0.5);
  assert.equal(metrics.approvalRateOfReviewed.available, true);
  assert.ok(Math.abs(metrics.approvalRateOfReviewed.rate - 5 / 6) < 1e-9);
});

test("5. Median and average helpers", () => {
  assert.equal(analytics.medianOf([]), null);
  assert.equal(analytics.medianOf([3]), 3);
  assert.equal(analytics.medianOf([1, 3, 2]), 2);
  assert.equal(analytics.medianOf([1, 2, 3, 4]), 2.5);
  assert.equal(analytics.averageOf([2, 4]), 3);
  assert.equal(analytics.formatDurationSeconds(null), "—");
  assert.match(analytics.formatDurationSeconds(90), /m/);
});

test("6. CSV sanitization blocks formula injection", () => {
  assert.equal(analytics.sanitizeCsvCell("=CMD()"), "'=CMD()");
  assert.equal(analytics.sanitizeCsvCell("+1"), "'+1");
  assert.equal(analytics.sanitizeCsvCell("-1"), "'-1");
  assert.equal(analytics.sanitizeCsvCell("@sum"), "'@sum");
  assert.equal(analytics.sanitizeCsvCell('say "hi"'), '"say ""hi"""');
  const csv = analytics.buildCsv([
    ["a", "b"],
    ["=1+1", "ok"],
  ]);
  assert.match(csv, /'=1\+1/);
  assert.doesNotMatch(csv, /(?:^|,)=1\+1/);
});

test("7. Form id is stashed in internal customData without exposing PII keys", () => {
  const data = {};
  tags.stashFormIdInCustomData(data, "form_abc");
  assert.equal(data[tags.FORM_ID_CUSTOM_DATA_KEY], "form_abc");
  assert.equal(tags.extractFormIdFromCustomData(data), "form_abc");
  assert.equal(tags.isInternalRegistrationCustomDataKey(tags.FORM_ID_CUSTOM_DATA_KEY), true);
});

test("8. api.register persists form id for analytics attribution", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /stashFormIdInCustomData/);
  assert.match(src, /submittedFormId/);
});

test("9. Analytics page is authenticated admin-only and supports CSV export", () => {
  const src = read("app/routes/app.analytics.tsx");
  assert.match(src, /authenticate\.admin/);
  assert.match(src, /export===\"csv\"|export\"\) === \"csv\"/);
  assert.match(src, /buildConversionAnalyticsCsv/);
  assert.match(src, /loadConversionAnalyticsReport/);
  assert.doesNotMatch(src, /Math\.random\(\)|fake|sample data/i);
});

test("10. Server aggregator uses indexed Registration queries and bounded duration sample", () => {
  const src = read("app/lib/conversion-analytics.server.ts");
  assert.match(src, /"createdAt" >= \$\{range\.start\}/);
  assert.match(src, /LIMIT 5000/);
  assert.match(src, /ApprovalAuditLog/);
  assert.match(src, /approval\.completed/);
  assert.match(src, /date_trunc\('day'/);
  assert.doesNotMatch(src, /findMany\(\{[\s\S]*include:\s*\{/);
});

test("11. Metric definitions document available view/start stages after 13F.2", () => {
  assert.equal(analytics.METRIC_DEFINITIONS.formViews.availability, "available");
  assert.equal(analytics.METRIC_DEFINITIONS.formStarts.availability, "available");
  assert.equal(analytics.METRIC_DEFINITIONS.successfulSubmissions.availability, "derived");
});

test("12. Preview and test registration paths do not call conversion analytics writers", () => {
  const preview = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  const testMode = read("app/lib/test-registration-mode.ts");
  const health = read("app/lib/form-health-check.ts");
  for (const src of [preview, testMode, health]) {
    assert.doesNotMatch(src, /loadConversionAnalyticsReport|stashFormIdInCustomData|AnalyticsEvent/);
  }
});

test("13. Storefront uses first-party analytics-session only (no third-party trackers)", () => {
  const js = read("extensions/registration-form/assets/registration-form.js");
  const css = read("extensions/registration-form/assets/registration-form.css");
  assert.match(js, /analytics-session/);
  assert.match(js, /form_view/);
  assert.match(js, /form_start/);
  assert.doesNotMatch(js, /gtag\(|google-analytics|segment\.com|mixpanel/i);
  assert.doesNotMatch(css, /form_view|analytics-beacon/);
  assert.equal(js.includes("data-fb-preview-mode"), false);
});

test("14. Nav exposes Analytics and web-components route includes /app/analytics", () => {
  const nav = read("app/routes/app.tsx");
  assert.match(nav, /\/app\/analytics/);
  assert.match(nav, /appNavUi\.analytics/);
  const i18n = read("app/lib/settings-app-nav-ui-i18n.ts");
  assert.match(i18n, /analytics:\s*string/);
  assert.match(i18n, /analytics:\s*"Analytics"/);
});

test("15. Migration proposal documents analytics schema and consent requirements", () => {
  const proposal = read("docs/approvefy-v2-conversion-analytics-migration-proposal.md");
  assert.match(proposal, /AnalyticsEvent|RegistrationAnalyticsEvent|RegistrationAnalyticsSession|form_view/);
  assert.match(proposal, /explicit approval|owner approval|without explicit|APPROVED|implemented/i);
  assert.match(proposal, /Customer Privacy|consent/i);
});
