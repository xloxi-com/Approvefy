import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadTsModule } from "../lib/load-ts.mjs";

const { groupDailySubmissions } = await loadTsModule("app/lib/analytics-trend.ts");
const route = fs.readFileSync(new URL("../../app/routes/app.analytics.tsx", import.meta.url), "utf8");

test("analytics trend keeps zero days and sums actual submissions", () => {
  assert.deepEqual(groupDailySubmissions("2026-12-01", "2026-12-03", [
    { dateUtc: "2026-12-01", submissions: 2 },
    { dateUtc: "2026-12-03", submissions: 4 },
  ]), [
    { startDate: "2026-12-01", endDate: "2026-12-01", submissions: 2 },
    { startDate: "2026-12-02", endDate: "2026-12-02", submissions: 0 },
    { startDate: "2026-12-03", endDate: "2026-12-03", submissions: 4 },
  ]);
});

test("366-day trend stays bounded, preserves dates and counts, and rejects out-of-range data", () => {
  const start = "2024-01-01";
  const end = "2024-12-31";
  const daily = Array.from({ length: 366 }, (_, i) => ({
    dateUtc: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
    submissions: i % 5,
  }));
  const buckets = groupDailySubmissions(start, end, [
    ...daily, { dateUtc: "2025-01-01", submissions: 999 },
  ]);
  assert.ok(buckets.length <= 30);
  assert.equal(buckets[0].startDate, start);
  assert.equal(buckets.at(-1).endDate, end);
  assert.equal(buckets.reduce((sum, b) => sum + b.submissions, 0),
    daily.reduce((sum, row) => sum + row.submissions, 0));
  for (let i = 1; i < buckets.length; i++) {
    assert.equal(Date.parse(buckets[i].startDate) - Date.parse(buckets[i - 1].endDate), 86_400_000);
  }
});

test("invalid and oversized dates are rejected instead of creating unbounded chart bars", () => {
  assert.deepEqual(groupDailySubmissions("2026-02-30", "2026-03-01", []), []);
  assert.deepEqual(groupDailySubmissions("2026-12-03", "2026-12-01", []), []);
  assert.deepEqual(groupDailySubmissions("2025-01-01", "2026-12-01", []), []);
  assert.deepEqual(groupDailySubmissions("bad", "2026-12-01", []), []);
});

test("custom filters update before submitting, and empty sections are suppressed", () => {
  assert.match(route, /onChange=\{\(e\) => setPreset\(readPolarisFieldValue\(e\)\)\}/);
  assert.match(route, /const custom = preset === "custom"/);
  assert.match(route, /<AnalyticsFilters key=\{JSON.stringify\(query\)\}/);
  assert.match(route, /report\.daily\.some\(\(row\) => row\.submissions > 0\)/);
  assert.match(route, /report\.forms\.length > 0/);
  assert.match(route, /report\.countries\.length > 0/);
  assert.match(route, /funnel\?\.collectionStartedAtIso/);
  assert.match(route, /ui\.trackingCoverage/);
});

test("analytics page uses the standard centered Polaris width", () => {
  assert.match(route, /<s-page heading=\{ui\.pageHeading\} inlineSize="base">/);
  assert.doesNotMatch(route, /inlineSize="large"/);
});

test("analytics content blocks use Polaris section cards with headings", () => {
  assert.match(route, /function AnalyticsBlock\(/);
  assert.match(route, /<s-heading>\{heading\}<\/s-heading>/);
  assert.match(route, /<AnalyticsBlock\s+heading=\{ui\.trendHeading\}/);
  assert.match(route, /<AnalyticsBlock heading=\{ui\.statusHeading\}>/);
  assert.match(route, /<AnalyticsBlock heading=\{ui\.formsHeading\}>/);
  assert.match(route, /<AnalyticsBlock heading=\{ui\.countriesHeading\}>/);
  assert.doesNotMatch(route, /<s-section[^>]*heading=\{ui\.(trendHeading|statusHeading|formsHeading|countriesHeading)\}/);
  assert.doesNotMatch(route, /padding="none"/);
});

test("analytics filters stay compact with hidden labels and short selects", () => {
  assert.match(route, /const FILTER_GRID = "@container \(inline-size > 640px\) 260px 260px auto, 1fr"/);
  assert.match(route, /labelAccessibilityVisibility="exclusive"/);
  assert.doesNotMatch(route, /<s-section padding="base" accessibilityLabel=\{ui\.rangeLabel\}>/);
  assert.doesNotMatch(route, /FILTER_GRID = "@container \(inline-size > 640px\) 1fr 1fr auto, 1fr"/);
});

test("KPI grid and form filter use valid Polaris values", () => {
  assert.match(
    route,
    /@container \(inline-size <= 400px\) 1fr, 1fr auto 1fr auto 1fr auto 1fr/,
  );
  assert.doesNotMatch(route, /'repeat\(/);
  assert.doesNotMatch(route, /@container \(inline-size > \d+px\).*, @container/);
  assert.match(route, /const ALL_FORMS_VALUE = "all"/);
  assert.match(route, /<s-option value=\{ALL_FORMS_VALUE\}>\{ui\.allForms\}<\/s-option>/);
  assert.doesNotMatch(route, /<s-option value="">/);
  assert.match(route, /formId: selectedFormId === ALL_FORMS_VALUE \? null : selectedFormId/);
  assert.doesNotMatch(route, /style=\{\{/);
  assert.doesNotMatch(route, /<svg/);
});

test("empty dashboards keep zero KPIs and one compact empty state", () => {
  assert.match(route, /report\.allTime\.submitted === 0/);
  assert.match(route, /ui\.emptyTitle/);
  assert.match(route, /ui\.emptyFilterTitle/);
  assert.match(route, /<s-empty-state heading=\{shopEmpty \? ui\.emptyTitle : ui\.emptyFilterTitle\}>/);
  assert.match(route, /formatRatePercent\(report\.metrics\.approvalRateOfReviewed\)/);
  assert.match(route, /ui\.aboutMetrics/);
  assert.match(route, /ui\.trendDetails/);
  assert.match(route, /ui\.trendHide/);
  assert.match(route, /ui\.overviewNote/);
  assert.match(route, /<s-section heading=\{ui\.aboutMetrics\}/);
  assert.doesNotMatch(route, /<details>/);
  assert.doesNotMatch(route, /<summary>/);
  assert.doesNotMatch(route, /from ["']@shopify\/polaris["']/);
});

test("analytics retains authentication and private CSV responses", () => {
  assert.match(route, /authenticate\.admin\(request\)/);
  assert.match(route, /where: \{ shop \}/);
  assert.match(route, /loadConversionAnalyticsReport\(\{\s*shop,/);
  assert.match(route, /buildConversionAnalyticsCsv\(result\.report\)/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
});

test("all eight admin languages contain the new dashboard labels", async () => {
  const { getConversionAnalyticsUiStrings } = await loadTsModule("app/lib/conversion-analytics-ui-i18n.ts");
  for (const language of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const ui = getConversionAnalyticsUiStrings(language);
    for (const key of ["trendHeading", "trendDetails", "trendHide", "trendGrouped", "overviewNote", "formDisabled", "moreDetails", "hideDetails", "collectionDisabled", "collectionNone", "emptyTitle", "emptyBody", "emptyFilterTitle", "emptyFilterBody", "aboutMetrics", "statusHeading", "metricSubmissions", "colShare"]) {
      assert.ok(typeof ui[key] === "string" && ui[key].length > 0, language + ":" + key);
    }
    assert.doesNotMatch(ui.collectionDisabled, /APPROVEFY_ANALYTICS_COLLECTION/);
  }
});
