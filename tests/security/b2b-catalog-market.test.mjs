/**
 * B2B catalog and market assignment, address gating, and Checkout Protection Off.
 * Shopify and the database are not contacted.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const catalog = await loadTsModule("app/lib/b2b-catalog-assignment.ts");
const catalogI18n = await loadTsModule("app/lib/b2b-catalog-ui-i18n.ts");
const checkout = await loadTsModule("app/lib/checkout-validation-config.ts");
const persistence = await loadTsModule("app/lib/b2b-persistence.server.ts", {
  keepServerModules: ["form-customer-tags.server"],
});

test("approval no longer creates company locations without a later catalog step", () => {
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  assert.match(engine, /applyCatalogAssignment/);
  assert.match(engine, /catalog_assignment/);
  assert.doesNotMatch(engine, /marketUpdate/);
  assert.doesNotMatch(engine, /if \(formFields\.length === 0\) return;/);
  const createBlock = engine.slice(engine.indexOf("mutation V2CompanyCreate"), engine.indexOf("mutation V2CompanyCreate") + 900);
  assert.doesNotMatch(createBlock, /catalog/i);
});

test("direct catalog eligibility uses plan feature and write_products, not catalog list success", () => {
  const server = read("app/lib/b2b-catalog-assignment.server.ts");
  const inspect = server.slice(
    server.indexOf("async function readDirectCatalogFeatureEnabled"),
    server.indexOf("type LocationContext"),
  );
  assert.match(inspect, /directConnectionCatalogAssignmentEnabled/);
  assert.match(inspect, /write_products/);
  assert.doesNotMatch(inspect, /listCompanyLocationCatalogs/);
  assert.doesNotMatch(inspect, /catalogs\.supported/);
});

test("direct catalog assignment uses catalogContextUpdate and preserves other contexts", () => {
  const server = read("app/lib/b2b-catalog-assignment.server.ts");
  assert.match(server, /catalogContextUpdate/);
  assert.match(server, /contextsToAdd: \{ companyLocationIds: \$companyLocationIds \}/);
  assert.match(server, /contextsToRemove: \{ companyLocationIds: \$companyLocationIds \}/);
  assert.match(server, /previousApprovefyDirectCatalogId/);
  assert.match(server, /companyLocationIds: \[locationId\]/);
  assert.doesNotMatch(server, /mutation[^{]*marketUpdate/);
  assert.doesNotMatch(server, /marketUpdate\s*\(/);
  assert.doesNotMatch(server, /ECO-OI/);
});

test("customer details places catalog controls in the main column and payment terms in the sidebar", () => {
  const page = read("app/routes/app.customers.$id.tsx");
  const registration = page.indexOf("{cdUi.registrationDetails}");
  const tax = page.indexOf("<s-heading>Tax details</s-heading>");
  const catalogUi = page.indexOf("<B2bCatalogMarketSection");
  const status = page.indexOf("{cdUi.status}");
  const checkout = page.indexOf("<s-heading>Checkout</s-heading>");
  const payment = page.indexOf("<s-heading>Payment terms</s-heading>");
  assert.ok(
    registration > 0 &&
      tax > registration &&
      catalogUi > tax &&
      status > catalogUi &&
      checkout > status &&
      payment > checkout,
  );
  assert.equal(page.split("<s-heading>Tax details</s-heading>").length - 1, 1);
  assert.equal(page.split("<B2bCatalogMarketSection").length - 1, 1);
  assert.match(page, /gridTemplateColumns="@container \(inline-size > 768px\) 2fr 1fr, 1fr"/);
  assert.match(page, /maxInlineSize="1014px"/);
  assert.match(page, /retryCatalogSync/);
  assert.match(page, /b2bCatalogUseAsDefault/);
  const catalog = read("app/components/B2bCatalogMarketSection.tsx");
  assert.match(catalog, /commandFor="b2b-catalog-info-popover"/);
  assert.match(catalog, /ui\.nativePricingNote/);
  assert.match(catalog, /retryNeeded/);
  assert.doesNotMatch(catalog, /\{canRetry \? \(/);
  assert.match(catalog, /\{ui\.planLabel\}: \{planDisplayName \|\| "—"\} · \{ui\.b2bCapabilityLabel\}/);
});

test("market membership requires country and never invents specified-location membership", () => {
  const missingCountry = catalog.evaluateMarketMembership({
    marketStatus: "ACTIVE",
    marketType: "COMPANY_LOCATION",
    conditionTypes: ["COMPANY_LOCATION", "REGION"],
    companyLocationApplicationLevel: "ALL",
    specifiedCompanyLocationIds: [],
    regionApplicationLevel: "SPECIFIED",
    regionCountryCodes: ["DE"],
    companyLocationId: "gid://shopify/CompanyLocation/11",
    shippingCountryCode: null,
  });
  assert.equal(missingCountry.member, false);
  assert.equal(missingCountry.missingAddress, true);

  const specified = catalog.evaluateMarketMembership({
    marketStatus: "ACTIVE",
    marketType: "COMPANY_LOCATION",
    conditionTypes: ["COMPANY_LOCATION"],
    companyLocationApplicationLevel: "SPECIFIED",
    specifiedCompanyLocationIds: ["gid://shopify/CompanyLocation/99"],
    regionApplicationLevel: null,
    regionCountryCodes: [],
    companyLocationId: "gid://shopify/CompanyLocation/11",
    shippingCountryCode: "DE",
  });
  assert.equal(specified.member, false);
  assert.equal(specified.requiresManualSetup, true);

  const inherited = catalog.evaluateMarketMembership({
    marketStatus: "ACTIVE",
    marketType: "COMPANY_LOCATION",
    conditionTypes: ["COMPANY_LOCATION", "REGION"],
    companyLocationApplicationLevel: "ALL",
    specifiedCompanyLocationIds: [],
    regionApplicationLevel: "SPECIFIED",
    regionCountryCodes: ["DE"],
    companyLocationId: "gid://shopify/CompanyLocation/11",
    shippingCountryCode: "DE",
  });
  assert.equal(inherited.member, true);
});

test("legacy direct records keep the assigned catalog ID for later removal", () => {
  const record = catalog.readCatalogAssignmentRecord({
    _approvefyCatalogAssignment: {
      method: "direct",
      catalogId: "gid://shopify/CompanyLocationCatalog/44",
      override: true,
      syncStatus: "synchronized",
    },
  });
  assert.equal(catalog.previousApprovefyDirectCatalogId(record), "gid://shopify/CompanyLocationCatalog/44");
});

test("market membership uses Shopify location country and warns when it is missing", () => {
  const server = read("app/lib/b2b-catalog-assignment.server.ts");
  assert.match(server, /shippingCountryCode: location.shippingCountryCode/);
  assert.doesNotMatch(server, /readRegistrationCountryCode/);
  const page = read("app/routes/app.customers.$id.tsx");
  assert.match(page, /readRegistrationCountryCode\(details.customData\)/);
  assert.match(page, /addressWarning/);
});

test("approval retries reuse an existing company location instead of creating another", () => {
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  assert.match(engine, /pendingRemoteCreateStep === "location"/);
  assert.match(engine, /recoveredCompany\?\.locations\.length === 1/);
  assert.match(engine, /activateNewClassicCustomerWithStoredPassword/);
  const retry = read("app/routes/app.customers.$id.tsx");
  const retryBlock = retry.slice(retry.indexOf('intent === "retryCatalogSync"'), retry.indexOf('intent === "retryApproval"'));
  assert.doesNotMatch(retryBlock, /activateNewClassicCustomerWithStoredPassword/);
  assert.match(retryBlock, /status !== "approved"/);
});

test("shop catalog defaults stay isolated to the normalized tenant shop", () => {
  const persistence = read("app/lib/b2b-persistence.server.ts");
  assert.match(persistence, /export function normalizeTenantShop/);
  assert.match(persistence, /where: \{ shop: normalizedShop \}/);
  const assignment = read("app/lib/b2b-catalog-assignment.server.ts");
  assert.match(assignment, /getB2bAccessSettingsForShop\(input\.shop\)/);
  assert.match(assignment, /saveB2bAccessSettingsForShop\(shop/);
  const page = read("app/routes/app.customers.$id.tsx");
  assert.match(page, /getB2bAccessSettingsForShop\(shop\)/);
  assert.match(page, /saveShopCatalogAssignmentDefault\(shop/);
  assert.match(persistence, /trim\(\)\.toLowerCase\(\)/);
});

test("shop defaults and per-customer overrides resolve without hardcoded IDs", () => {
  const defaults = persistence.parseB2bAccessSettings({
    catalogAssignmentDefault: {
      method: "market",
      marketId: "gid://shopify/Market/22",
      catalogId: "",
    },
  });
  assert.equal(defaults.catalogAssignmentDefault.method, "market");
  assert.equal(defaults.catalogAssignmentDefault.marketId, "gid://shopify/Market/22");

  const inherited = catalog.resolveCatalogAssignmentSelection({}, defaults.catalogAssignmentDefault);
  assert.equal(inherited.override, false);
  assert.equal(inherited.marketId, "gid://shopify/Market/22");

  const customData = {};
  catalog.writeCatalogAssignmentRecord(customData, {
    method: "direct",
    catalogId: "gid://shopify/CompanyLocationCatalog/33",
    override: true,
    syncStatus: "failed",
  });
  const override = catalog.resolveCatalogAssignmentSelection(customData, defaults.catalogAssignmentDefault);
  assert.equal(override.method, "direct");
  assert.equal(override.catalogId, "gid://shopify/CompanyLocationCatalog/33");
  assert.equal(catalog.readCatalogAssignmentRecord(customData).syncStatus, "failed");
});

test("catalog UI strings exist for all eight admin languages", () => {
  for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const pack = catalogI18n.getB2bCatalogUiStrings(lang);
    assert.equal(typeof pack.heading, "string");
    assert.ok(pack.heading.length > 0);
    assert.ok(pack.retrySync.length > 0);
    assert.ok(pack.manualSetup.length > 0);
    assert.ok(pack.useAsDefault.length > 0);
    assert.ok(pack.infoLabel.length > 0);
    assert.ok(pack.infoHeading.length > 0);
  }
});

test("Checkout Protection Off hides Grant permissions unless a live rule may still run", () => {
  assert.deepEqual(
    checkout.resolveCheckoutProtectionView({
      desiredMode: "off",
      selectedMode: "off",
      remote: { activationStatus: "missing_permission", remoteEnabled: false },
      hasRequiredScopes: false,
      verifiedLive: true,
    }),
    { status: "inactive", showPermissionRequest: false },
  );
  assert.deepEqual(
    checkout.resolveCheckoutProtectionView({
      desiredMode: "off",
      selectedMode: "legacy_tag",
      remote: { activationStatus: "not_configured", remoteEnabled: false },
      hasRequiredScopes: false,
      verifiedLive: true,
    }),
    { status: "inactive", showPermissionRequest: true },
  );
  const lifecycle = read("app/lib/checkout-validation-lifecycle.server.ts");
  assert.match(lifecycle, /desiredMode === "off" && !unverifiedRemoteRule/);
});
