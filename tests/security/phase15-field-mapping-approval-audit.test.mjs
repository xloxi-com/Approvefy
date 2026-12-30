/**
 * Phase 15 — Form field → Shopify mapping audit regressions.
 * Synthetic / static only — no live Shopify writes, no real emails.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function baseSnapshotInput(overrides = {}) {
  return {
    revision: "1700000000000",
    formId: "form_mapping_audit",
    formType: "wholesale",
    heading: "Create Your Account",
    description: "Please fill out the form.",
    submitButtonText: "Submit",
    fields: [
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        width: "100",
        step: 1,
        sortKey: "a1",
      },
      {
        type: "password",
        label: "Password",
        required: true,
        enabled: false,
        sortKey: "a2",
      },
      {
        type: "first_name",
        label: "First",
        enabled: true,
        sortKey: "a3",
      },
    ],
    appearanceMode: "custom",
    cardLayout: "card",
    appearanceCss: ".approvefy-registration{}",
    defaultLanguage: "en",
    languages: ["en"],
    formTranslations: { en: { submit: "Submit" } },
    catalogEn: { submit: "Submit" },
    catalogByLang: {},
    messages: {
      pendingTitle: "Pending",
      pendingMessage: "Review",
      successMessage: "Thanks",
    },
    showAuthTabs: true,
    shopCountryCode: "US",
    ...overrides,
  };
}

const { buildPublicStorefrontFormSnapshot } = await loadTsModule(
  "app/lib/storefront-form-snapshot.ts",
);

test("snapshot omits password when collectRegistrationPassword is false (NCA)", () => {
  const built = buildPublicStorefrontFormSnapshot(
    baseSnapshotInput({ collectRegistrationPassword: false }),
  );
  assert.ok(!("error" in built), built.error);
  const types = built.snapshot.fields.map((f) => f.type);
  assert.ok(!types.includes("password"), "password must be omitted for NCA");
  assert.ok(types.includes("email"));
  assert.equal(built.snapshot.customerAuth?.collectRegistrationPassword, false);
});

test("snapshot keeps a visible Classic password when collectRegistrationPassword is true", () => {
  const input = baseSnapshotInput({ collectRegistrationPassword: true, accountVersion: "classic" });
  const hidden = buildPublicStorefrontFormSnapshot(input);
  assert.ok(!("error" in hidden), hidden.error);
  assert.equal(hidden.snapshot.fields.some((f) => f.type === "password"), false);
  input.fields = input.fields.map((f) => (f.type === "password" ? { ...f, enabled: true } : f));
  const built = buildPublicStorefrontFormSnapshot(input);
  assert.ok(!("error" in built), built.error);
  const pw = built.snapshot.fields.find((f) => f.type === "password");
  assert.ok(pw);
  assert.equal(built.snapshot.customerAuth?.collectRegistrationPassword, true);
  assert.equal(built.snapshot.customerAuth?.accountVersion, "classic");
});

test("snapshot publisher wires account-version password policy", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /resolveStorefrontCustomerAccountsVersion/);
  assert.match(src, /resolveRegistrationPasswordEligibility/);
  assert.match(src, /collectRegistrationPassword/);
});

test("api.config strips password for NCA and exposes collectRegistrationPassword", () => {
  const src = read("app/routes/api.config.tsx");
  assert.match(src, /collectRegistrationPassword/);
  assert.match(src, /t === "password" && !collectRegistrationPassword/);
});

test("api.register never persists passwords and keeps companyId/taxId on all form types", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /passwordHash:\s*undefined|void password|allowRegistrationPassword/);
  assert.match(src, /if \(companyId\) mergedCustomData\.companyId = companyId/);
  assert.match(src, /if \(taxId\) mergedCustomData\.taxId = taxId/);
  assert.doesNotMatch(
    src,
    /if \(resolvedFormType === "company"\) \{\s*\n\s*if \(companyId\) mergedCustomData\.companyId/,
  );
});

test("storefront JS collects a Classic password only when customerAuth enables it", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /shouldCollectPasswordFromConfig/);
  assert.match(src, /accountVersion \|\| ''\)\.toLowerCase\(\) !== 'classic'/);
  assert.match(src, /stripRegistrationPasswordFields/);
});

test("Form Builder hides Add-field password when NCA and shows native destinations", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /getNativeShopifyDestinationDescription/);
  assert.match(src, /collectRegistrationPassword/);
  assert.match(src, /requestedType === "password"/);
  assert.match(src, /New Customer Accounts stay passwordless/);
});

test("customer metafield mapping excludes password and file_upload", async () => {
  const mod = await loadTsModule("app/lib/customer-metafield-mapping.ts");
  assert.ok(mod.METAFIELD_EXCLUDED_FIELD_TYPES.has("password"));
  assert.ok(mod.METAFIELD_EXCLUDED_FIELD_TYPES.has("file_upload"));
  const compat = mod.isFieldTypeCompatibleWithMetafieldType(
    "checkbox",
    "list.single_line_text_field",
  );
  assert.equal(compat.ok, true);
  const badFile = mod.isFieldTypeCompatibleWithMetafieldType(
    "file_upload",
    "file_reference",
  );
  assert.equal(badFile.ok, false);
});

test("file uploads stay private — no automatic Shopify Files mapping", () => {
  const mapping = read("app/lib/customer-metafield-mapping.ts");
  assert.match(mapping, /file_upload/);
  assert.match(mapping, /Excludes file_reference/);
  const sync = read("app/lib/customer-metafield-sync.server.ts");
  assert.doesNotMatch(sync, /fileCreate|stagedUploadsCreate/);
});

test("B2B tax path uses companyLocationTaxSettingsUpdate without auto exemption", () => {
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  assert.match(engine, /companyLocationTaxSettingsUpdate/);
  assert.match(engine, /taxRegistrationId/);
  assert.doesNotMatch(engine, /taxExempt:\s*true/);
  const company = read("app/lib/shopify-company.server.ts");
  assert.match(company, /companyLocationTaxSettingsUpdate/);
});

test("metafield eligible types cover Phase 4 typed destinations", async () => {
  const mod = await loadTsModule("app/lib/customer-metafield-mapping.ts");
  const cases = [
    ["text", "single_line_text_field", true],
    ["textarea", "multi_line_text_field", true],
    ["number", "number_integer", true],
    ["number", "number_decimal", true],
    ["date", "date", true],
    ["dropdown", "single_line_text_field", true],
    ["radio", "single_line_text_field", true],
    ["checkbox", "boolean", true],
    ["checkbox", "list.single_line_text_field", true],
    ["url", "url", true],
  ];
  for (const [ft, mt, ok] of cases) {
    const r = mod.isFieldTypeCompatibleWithMetafieldType(ft, mt);
    assert.equal(r.ok, ok, `${ft} → ${mt}`);
  }
});
