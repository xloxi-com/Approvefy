import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const emptyState = await loadTsModule("app/lib/customers-empty-state.ts");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const ZERO = {
  loading: false,
  loadError: false,
  analyticsFailed: false,
  registrationTotal: 0,
  filteredTotal: 0,
  pageResultCount: 0,
  hasSearch: false,
  hasNonSearchFilters: false,
};

describe("Customers empty state", () => {
  test("shows onboarding empty state for zero registrations", () => {
    assert.equal(emptyState.resolveCustomersListView(ZERO), "onboarding");
    assert.equal(
      emptyState.customersExportEnabled({
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 0,
      }),
      false,
    );
  });

  test("transitions to the populated table after the first registration", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        registrationTotal: 1,
        filteredTotal: 1,
        pageResultCount: 1,
      }),
      "table",
    );
    assert.equal(
      emptyState.customersExportEnabled({
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 1,
      }),
      true,
    );
  });

  test("keeps the populated customer table when page rows exist", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        registrationTotal: 80,
        filteredTotal: 80,
        pageResultCount: 50,
      }),
      "table",
    );
  });

  test("shows search empty state without using page length as the global total", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        registrationTotal: 12,
        filteredTotal: 0,
        pageResultCount: 0,
        hasSearch: true,
      }),
      "search-empty",
    );
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        registrationTotal: 0,
        pageResultCount: 0,
        hasSearch: true,
      }),
      "onboarding",
    );
  });

  test("shows filter empty state for unmatched filters", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        registrationTotal: 12,
        filteredTotal: 0,
        pageResultCount: 0,
        hasNonSearchFilters: true,
      }),
      "filter-empty",
    );
  });

  test("uses loading instead of onboarding while the first empty load is in flight", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        loading: true,
      }),
      "loading",
    );
  });

  test("never treats API or database errors as onboarding empty", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        loadError: true,
      }),
      "error",
    );
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        analyticsFailed: true,
      }),
      "error",
    );
    assert.equal(
      emptyState.customersExportEnabled({
        loadError: true,
        analyticsFailed: false,
        registrationTotal: 4,
      }),
      false,
    );
  });

  test("does not treat a later empty page as a newly installed shop", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        ...ZERO,
        registrationTotal: 51,
        filteredTotal: 51,
        pageResultCount: 0,
      }),
      "table",
    );
  });

  test("hides export with zero records and restores it after the first registration", () => {
    assert.equal(
      emptyState.customersExportEnabled({
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 0,
      }),
      false,
    );
    assert.equal(
      emptyState.customersExportEnabled({
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 1,
      }),
      true,
    );
    const route = read("app/routes/app.customers._index.tsx");
    assert.match(route, /exportEnabled \? \(/);
    assert.match(route, /export-customers-modal/);
    assert.match(read("app/lib/plan-limits.ts"), /planAllowsCsvExport/);
    assert.match(read("app/lib/plan-limits.ts"), /return true;/);
  });

  test("does not reuse a cached zero analytics total after the first registration", () => {
    const analytics = read("app/models/registration-analytics.server.ts");
    assert.match(analytics, /prisma\.registration\.groupBy/);
    assert.match(analytics, /failed: true/);
    assert.doesNotMatch(analytics, /getCache/);
  });

  test("keeps tenant isolation, existing customer actions, and preview-safe routing", () => {
    const route = read("app/routes/app.customers._index.tsx");
    const loader = route.slice(route.indexOf("export const loader"), route.indexOf("export const action"));
    assert.match(loader, /session\.shop/);
    assert.match(loader, /getCustomers\(\s*shop/);
    assert.match(loader, /getAnalytics\(shop\)/);
    assert.match(route, /resolveCustomersListView/);
    assert.match(route, /analytics\.total/);
    assert.match(route, /\/app\/form-config/);
    assert.match(route, /nav\("\/app"\)/);
    assert.match(route, /handleBulkAction\("APPROVE"\)/);
    assert.match(route, /export-customers-modal|showExportModal/);
    assert.match(route, /s-search-field/);
    assert.doesNotMatch(route, /setInterval\(/);
    assert.doesNotMatch(read("app/lib/customers-empty-state.ts"), /preview_test_/);
    assert.match(read("app/lib/customers-admin-ui-i18n.ts"), /No customers yet|emptyOnboardingBody/);
    assert.match(
      read("app/lib/customers-admin-ui-i18n.ts"),
      /Customer registrations will appear here once customers submit your registration form/,
    );
  });
});
