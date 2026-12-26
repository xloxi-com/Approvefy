/**
 * Phase 4: admin route critical-path splits. Source assertions only.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("phase 4 admin performance", () => {
  test("dashboard returns DB data without awaiting theme diagnostics", () => {
    const home = read("app/lib/home-route.server.ts");
    const ui = read("app/routes/app._index.tsx");
    const layout = read("app/routes/app.tsx");
    assert.match(home, /setupDiagnostics/);
    assert.match(home, /loadHomeSetupDiagnostics/);
    assert.doesNotMatch(home, /scheduleStorefrontFormSnapshotEnsure/);
    assert.match(layout, /scheduleStorefrontFormSnapshotEnsure/);
    assert.match(layout, /runAppInstallSetup/);
    assert.match(ui, /Await resolve=\{data\.setupDiagnostics\}/);
    assert.match(ui, /Await\s+resolve=\{data\.analytics\}/);
  });

  test("customers list keeps fresh DB reads and backgrounds non-forced reconcile", () => {
    const route = read("app/routes/app.customers._index.tsx");
    const model = read("app/models/approval.server.ts");
    assert.match(route, /scheduleBackgroundTask\(reconcile/);
    assert.match(route, /forceShopifySync/);
    assert.match(route, /getAnalytics\(shop\)/);
    assert.match(route, /skipCount: true/);
    assert.match(model, /dedupeRequestInflight\("customers-list"/);
    assert.match(route, /return defaultShouldRevalidate/);
  });

  test("customer details defers activity and payment terms without dropping privacy logs", () => {
    const route = read("app/routes/app.customers.$id.tsx");
    assert.match(route, /appendPersonalDataAccessLog/);
    assert.match(route, /\/app\/api\/payment-terms/);
    assert.match(route, /\/app\/api\/customer-activity/);
    assert.doesNotMatch(route, /fetchPaymentTermsTemplates/);
    assert.match(route, /approveCustomer/);
    assert.match(route, /denyCustomer/);
  });

  test("settings loads section diagnostics only for the visible section", () => {
    const route = read("app/routes/app.settings.tsx");
    const api = read("app/routes/app.api.settings-section.tsx");
    assert.match(route, /\/app\/api\/settings-section/);
    assert.match(route, /smtpDeferred/);
    assert.match(api, /authenticate\.admin/);
    assert.match(api, /part === "email"/);
    assert.match(api, /part === "checkout"/);
    assert.match(api, /part === "language"/);
    assert.match(api, /part === "store"/);
    assert.match(route, /shouldApplySettingsSectionPayload/);
    assert.match(api, /sanitizeSettingsSectionRequestId/);
    assert.doesNotMatch(route.slice(route.indexOf("export const loader"), route.indexOf("function mapCheckoutReadinessToUi")), /inspectCheckoutValidationReadiness/);
  });

  test("form builder lazy-loads appearance and form-config previews on demand", () => {
    const builder = read("app/routes/app.form-builder.tsx");
    const config = read("app/routes/app.form-config.tsx");
    assert.match(builder, /lazy\(\(\) =>\s*import\("\.\.\/components\/FormAppearancePanel"\)/);
    assert.match(config, /\/app\/api\/form-template-preview/);
    assert.doesNotMatch(config, /getTemplatePreviewPayload/);
    assert.match(config, /evaluateTemplatePlanAccess/);
  });

  test("analytics reuses form list reads and derives cohort from form rows", () => {
    const route = read("app/routes/app.analytics.tsx");
    const report = read("app/lib/conversion-analytics.server.ts");
    const analytics = read("app/models/registration-analytics.server.ts");
    assert.match(route, /forms,/);
    assert.match(report, /input\.forms/);
    assert.match(report, /for \(const row of formRows\)/);
    assert.match(analytics, /dedupeRequestInflight\("analytics"/);
    assert.match(report, /WHERE shop = \$\{shop\}/);
  });
});
