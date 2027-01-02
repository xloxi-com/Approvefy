/**
 * Targeted registration persistence + Admin Customers synchronization checks.
 * Source, list-filter, and cache invariants only — no live store mutations.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const listQuery = await loadTsModule("app/lib/registration-list-query.ts");
const emptyState = await loadTsModule("app/lib/customers-empty-state.ts");

describe("Registration persistence and Admin Customers synchronization", () => {
  test("successful registration persistence commits a pending row and returns its id", () => {
    const persist = read("app/lib/registration-quota-concurrency.server.ts");
    const register = read("app/routes/api.register.tsx");
    assert.match(persist, /status: "pending"/);
    assert.match(persist, /tx\.registration\.create/);
    assert.match(register, /persistNewRegistrationAtomically/);
    assert.match(register, /success: true/);
    assert.match(register, /registrationId: registration\.id/);
    assert.match(register, /invalidateAnalyticsCache\(shop\)/);
  });

  test("failed persistence never reports success and never returns a registration id", () => {
    const register = read("app/routes/api.register.tsx");
    assert.match(register, /error: "registration_save_failed"/);
    assert.match(register, /if \(!registration\)/);
    const form = read("extensions-src/registration-form/registration-form.js");
    assert.match(form, /persistedRegistrationId/);
    assert.match(form, /data\.error = 'registration_save_failed'/);
    assert.match(form, /persistedRegistrationId\.length > 0/);
    assert.match(form, /registrationSaveFailed: 'registration_save_failed'/);
  });

  test("storefront pending review requires an authoritative server registration", () => {
    const form = read("extensions-src/registration-form/registration-form.js");
    assert.match(form, /pendingFromServer === true/);
    assert.doesNotMatch(
      form,
      /pendingFromServer !== false && readLoggedInPendingSubmittedSession\(\)/,
    );
    assert.match(
      form,
      /registrationUiState === 'pending' \|\| pendingFromServer === true/,
    );
    const config = read("app/routes/api.config.tsx");
    assert.match(config, /loggedInCustomerHasPendingRegistration/);
    assert.match(config, /resolveCustomerRegistration\(verifiedShop, gid \|\| pendingCheckDigits/);
    const lookup = read("app/lib/customer-registration-lookup.server.ts");
    assert.match(lookup, /customerId: \{ in: \[gid, digits\] \}/);
  });

  test("Admin customer-list and count reads stay shop-scoped and uncached", () => {
    const customers = read("app/models/approval.server.ts");
    const analytics = read("app/models/registration-analytics.server.ts");
    const route = read("app/routes/app.customers._index.tsx");
    assert.match(customers, /const where: Record<string, unknown> = \{ shop \}/);
    assert.match(analytics, /where: \{ shop \}/);
    assert.match(analytics, /Always read from the database/);
    assert.doesNotMatch(analytics, /getCache/);
    assert.match(route, /getCustomers\(\s*shop/);
    assert.match(route, /getAnalytics\(shop\)/);
    assert.match(route, /session\.shop/);
    assert.match(route, /"Cache-Control": "private, no-cache, no-store, must-revalidate"/);
  });

  test("Customers GET revisit and tab return revalidate current list data", () => {
    const route = read("app/routes/app.customers._index.tsx");
    const should = route.slice(
      route.indexOf("export function shouldRevalidate"),
      route.indexOf("export const loader"),
    );
    assert.doesNotMatch(should, /return false/);
    assert.match(should, /return defaultShouldRevalidate/);
    assert.match(route, /visibilitychange/);
    assert.match(route, /pageshow/);
    assert.match(route, /revalidator\.revalidate\(\)/);
    assert.doesNotMatch(route, /setInterval\(/);
  });

  test("cross-isolate cache consistency does not depend on process-local list keys", () => {
    const analytics = read("app/models/registration-analytics.server.ts");
    const cache = read("app/lib/cache.server.ts");
    assert.match(analytics, /isolate-local/);
    assert.match(analytics, /prisma\.registration\.groupBy/);
    assert.match(cache, /lru-cache/);
    assert.doesNotMatch(read("app/models/approval.server.ts"), /shopKey\(shop, "customers"\)/);
    assert.doesNotMatch(read("app/models/approval.server.ts"), /shopKey\(shop, "analytics"\)/);
  });

  test("shop isolation keeps another tenant's registration out of this shop list", () => {
    const where = { shop: "test-kqnmlfaz.myshopify.com" };
    listQuery.applyRegistrationListFilters(where, {
      query: "",
      status: "all",
      from: null,
      to: null,
      formType: null,
    });
    assert.equal(where.shop, "test-kqnmlfaz.myshopify.com");
    assert.equal(where.status, undefined);

    const companyWhere = { shop: "test-kqnmlfaz.myshopify.com" };
    listQuery.applyRegistrationListFilters(companyWhere, {
      query: "",
      status: "pending",
      formType: "company",
    });
    assert.equal(companyWhere.shop, "test-kqnmlfaz.myshopify.com");
    assert.equal(companyWhere.status, "pending");
    assert.deepEqual(companyWhere.customData, {
      path: ["_approvefyFormType"],
      equals: "company",
    });
  });

  test("duplicate submission prevention remains shop-locked", () => {
    const persist = read("app/lib/registration-quota-concurrency.server.ts");
    const register = read("app/routes/api.register.tsx");
    assert.match(persist, /afy-reg-persist:v1/);
    assert.match(persist, /reason: "duplicate_phone"/);
    assert.match(persist, /reason: "duplicate_email"/);
    assert.match(register, /error: "phone_already_registered"/);
    assert.match(register, /logged_in_customer_id/);
  });

  test("committed pending registrations leave the Customers onboarding empty state", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        loading: false,
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 1,
        filteredTotal: 1,
        pageResultCount: 1,
        hasSearch: false,
        hasNonSearchFilters: false,
      }),
      "table",
    );
    assert.equal(
      emptyState.resolveCustomersListView({
        loading: false,
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 0,
        filteredTotal: 0,
        pageResultCount: 0,
        hasSearch: false,
        hasNonSearchFilters: false,
      }),
      "onboarding",
    );
  });
});
