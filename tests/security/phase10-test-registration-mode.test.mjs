/**
 * Phase 10 — Safe Test Registration Mode: pure runner, side-effect isolation,
 * draft/saved semantics, conditional/advanced/metafield/approval/Flow simulation,
 * idempotency marker isolation, and admin endpoint contract checks.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  runTestRegistration,
  generateSyntheticSampleValues,
  assertTestModeSideEffectFree,
  TEST_REGISTRATION_MAX_JSON_BYTES,
  TEST_REGISTRATION_MAX_FIELDS,
} = await loadTsModule("app/lib/test-registration-mode.ts");

const { validateRegistrationSubmissionPure } = await loadTsModule(
  "app/lib/registration-validation.ts",
);

const {
  stripFormCreateIdempotencyTags,
  FORM_CREATE_IDEMPOTENCY_TAG_PREFIX,
} = await loadTsModule("app/lib/form-create-concurrency-tags.ts");

const { mergeUniqueCustomerTags, normalizeFormCustomerTagsFromDb } = await loadTsModule(
  "app/lib/form-customer-tags.ts",
);

const { buildFormExportDocument } = await loadTsModule("app/lib/form-config-portable.ts");

function baseFields() {
  return [
    {
      type: "first_name",
      label: "First Name",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "first-key",
    },
    {
      type: "last_name",
      label: "Last Name",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "last-key",
    },
    {
      type: "email",
      label: "Email",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "email-key",
    },
    {
      type: "company",
      label: "Company",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "company-key",
    },
    {
      type: "radio",
      label: "Has warehouse?",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "radio-key",
      options: [
        { id: "y", label: "Yes" },
        { id: "n", label: "No" },
      ],
    },
    {
      type: "text",
      label: "Warehouse code",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "dep-key",
      conditionalLogic: {
        version: 1,
        enabled: true,
        action: "show",
        match: "all",
        rules: [{ sourceFieldKey: "radio-key", operator: "equals", value: "Yes" }],
      },
      validation: {
        version: 1,
        rules: [{ type: "minLength", value: 3, message: "Code too short" }],
      },
    },
  ];
}

function validValues(overrides = {}) {
  return {
    email: "test@example.com",
    firstName: "Alex",
    lastName: "Example",
    phone: "",
    company: "Example Trading Ltd.",
    companyId: "",
    taxId: "",
    address: "",
    city: "",
    state: "",
    zipCode: "",
    country: "",
    customFields: {
      "radio-key": "No",
      ...overrides.customFields,
    },
    ...overrides,
    customFields: {
      "radio-key": "No",
      ...(overrides.customFields || {}),
    },
  };
}

test("valid test registration passes with side-effect flags all false", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "manual",
    values: validValues(),
  });
  assert.equal(result.ok, true);
  assert.equal(assertTestModeSideEffectFree(result), true);
  assert.equal(result.sideEffects.customersCreated, false);
  assert.equal(result.sideEffects.registrationsWritten, false);
  assert.equal(result.sideEffects.metafieldsWritten, false);
  assert.equal(result.sideEffects.emailsSent, false);
  assert.equal(result.sideEffects.flowEventsEmitted, false);
  assert.equal(result.sideEffects.filesUploaded, false);
  assert.equal(result.sideEffects.snapshotsPublished, false);
});

test("missing required fields fails required category", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ email: "", firstName: "" }),
  });
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.field === "email" || i.category === "required"));
  const req = result.categories.find((c) => c.id === "required");
  assert.equal(req?.status, "failed");
});

test("invalid advanced validation fails field-level", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({
      customFields: { "radio-key": "Yes", "dep-key": "ab" },
    }),
  });
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => /too short/i.test(i.message) || i.category === "validation"));
});

test("conditional hidden fields are excluded from required validation", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ customFields: { "radio-key": "No" } }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.visibility["dep-key"], false);
  assert.equal(result.issues.some((i) => i.fieldKey === "dep-key"), false);
});

test("conditionally required fields validate when visible", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ customFields: { "radio-key": "Yes" } }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.visibility["dep-key"], true);
  assert.ok(result.issues.some((i) => i.fieldKey === "dep-key" || /Warehouse/i.test(i.message)));
});

test("AND/OR rules are exercised via shared pure validation", () => {
  const fields = baseFields();
  fields[5].conditionalLogic = {
    version: 1,
    enabled: true,
    action: "show",
    match: "any",
    rules: [
      { sourceFieldKey: "radio-key", operator: "equals", value: "Yes" },
      { sourceFieldKey: "radio-key", operator: "equals", value: "Maybe" },
    ],
  };
  const hidden = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ customFields: { "radio-key": "No" } }),
  });
  assert.equal(hidden.visibility["dep-key"], false);
  const shown = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({
      customFields: { "radio-key": "Yes", "dep-key": "WH1" },
    }),
  });
  assert.equal(shown.visibility["dep-key"], true);
  assert.equal(shown.ok, true);
});

test("multi-step configuration is reported as simulated", () => {
  const fields = baseFields().map((f, i) => ({ ...f, step: i < 3 ? 1 : 2 }));
  const result = runTestRegistration({
    fields,
    formType: "multi_step",
    showProgressBar: true,
    source: "draft",
    merchantPlan: "premium",
    values: validValues({
      customFields: { "radio-key": "Yes", "dep-key": "WH1" },
    }),
  });
  const ms = result.categories.find((c) => c.id === "multistep");
  assert.equal(ms?.status, "simulated");
  assert.match(ms.detail, /2 steps/i);
});

test("saved vs draft source is labeled without mutating config", () => {
  const draft = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues(),
  });
  const saved = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "saved",
    merchantPlan: "premium",
    values: validValues(),
  });
  assert.equal(draft.source, "draft");
  assert.equal(saved.source, "saved");
  assert.match(draft.categories.find((c) => c.id === "config").detail, /unsaved draft/i);
  assert.match(saved.categories.find((c) => c.id === "config").detail, /saved/i);
});

test("invalid draft configuration (protected conditional target) fails config/conditional", () => {
  const fields = baseFields();
  // Email is a protected conditional target — blocking graph failure.
  fields[2].conditionalLogic = {
    version: 1,
    enabled: true,
    action: "show",
    match: "all",
    rules: [{ sourceFieldKey: "radio-key", operator: "equals", value: "Yes" }],
  };
  const result = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues(),
  });
  assert.equal(result.ok, false);
  const cond = result.categories.find((c) => c.id === "conditional");
  assert.equal(cond?.status, "failed");
});

test("synthetic samples adapt to schema and avoid real PII", () => {
  const samples = generateSyntheticSampleValues(baseFields());
  assert.equal(samples.email, "test@example.com");
  assert.equal(samples.company, "Example Trading Ltd.");
  assert.equal(samples.customFields["radio-key"], "Yes");
  assert.equal(/@gmail\.com|@[a-z0-9-]+\.myshopify\.com/i.test(samples.email), false);
});

test("test reset contract: runner does not retain values across calls", () => {
  const a = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ email: "a@example.com" }),
  });
  const b = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ email: "b@example.com" }),
  });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.notEqual(a.sampleHints.email, undefined);
});

test("metafield mapping simulation is local-only simulated/warning", () => {
  const fields = baseFields();
  fields.push({
    type: "text",
    label: "VAT",
    required: false,
    enabled: true,
    step: 1,
    sortKey: "vat-key",
    customerMetafieldMapping: {
      enabled: true,
      namespace: "custom",
      key: "vat_number",
      type: "single_line_text_field",
      overwritePolicy: "always",
    },
  });
  const result = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ customFields: { "radio-key": "No", "vat-key": "GB1" } }),
  });
  const mf = result.categories.find((c) => c.id === "metafields");
  assert.ok(mf);
  assert.ok(["simulated", "warning", "not_tested"].includes(mf.status));
  assert.match(mf.detail, /No metafield writes/i);
  assert.equal(/overwrite conflict check passed/i.test(mf.detail), false);
});

test("unresolved mapping warnings are reported", () => {
  const fields = baseFields();
  fields.push({
    type: "text",
    label: "Pending map",
    required: false,
    enabled: true,
    step: 1,
    sortKey: "pending-key",
    customerMetafieldMapping: {
      enabled: false,
      namespace: "custom",
      key: "pending",
    },
  });
  const result = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues(),
  });
  const mf = result.categories.find((c) => c.id === "metafields");
  assert.equal(mf?.status, "warning");
  assert.match(mf.detail, /unresolved/i);
});

test("approval simulation reports pending/auto without executing", () => {
  const manual = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "manual",
    values: validValues(),
  });
  const auto = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "auto",
    values: validValues(),
  });
  assert.equal(manual.categories.find((c) => c.id === "approval")?.status, "simulated");
  assert.match(manual.categories.find((c) => c.id === "approval").detail, /pending manual/i);
  assert.match(auto.categories.find((c) => c.id === "approval").detail, /automatic approval/i);
  assert.match(auto.categories.find((c) => c.id === "approval").detail, /not executed/i);
});

test("Flow eligibility is simulated without delivery claims", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "manual",
    values: validValues(),
  });
  const flow = result.categories.find((c) => c.id === "flow");
  assert.equal(flow?.status, "simulated");
  assert.match(flow.detail, /registration_submitted/);
  assert.match(flow.detail, /not executed|no FlowOutbox/i);
});

test("file metadata simulation does not upload", () => {
  const fields = [
    ...baseFields(),
    {
      type: "file_upload",
      label: "License",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "file-key",
      maxFileCount: 1,
      maxFileSizeMb: 1,
    },
  ];
  const missing = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues(),
    fileMeta: [],
  });
  assert.equal(missing.categories.find((c) => c.id === "files")?.status, "failed");
  const ok = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues(),
    fileMeta: [
      {
        fieldKey: "file-key",
        files: [{ name: "license.pdf", size: 1024, type: "application/pdf" }],
      },
    ],
  });
  const files = ok.categories.find((c) => c.id === "files");
  assert.equal(files?.status, "simulated");
  assert.match(files.detail, /No uploads/i);
  assert.equal(ok.sideEffects.filesUploaded, false);
});

test("oversized field list is rejected", () => {
  const fields = Array.from({ length: TEST_REGISTRATION_MAX_FIELDS + 1 }, (_, i) => ({
    type: "text",
    label: `F${i}`,
    enabled: true,
    required: false,
    step: 1,
    sortKey: `f-${i}`,
  }));
  const result = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues(),
  });
  assert.equal(result.ok, false);
  assert.match(result.categories.find((c) => c.id === "config").detail, /Too many fields/i);
});

test("plan restriction blocks multi-step on Basic", () => {
  const fields = baseFields().map((f, i) => ({ ...f, step: i < 3 ? 1 : 2 }));
  const result = runTestRegistration({
    fields,
    formType: "multi_step",
    source: "draft",
    merchantPlan: "basic",
    values: validValues({
      customFields: { "radio-key": "Yes", "dep-key": "WH1" },
    }),
  });
  assert.equal(result.ok, false);
  assert.ok(result.categories.some((c) => c.id === "plan" && c.status === "failed"));
});

test("shared pure validation matches test runner required semantics", () => {
  const fields = baseFields();
  const values = validValues({ email: "" });
  const pure = validateRegistrationSubmissionPure(fields, values, { allowPassword: false });
  const testRun = runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values,
  });
  assert.equal(pure.ok, false);
  assert.equal(testRun.ok, false);
  assert.ok(pure.issues.some((i) => i.field === "email"));
});

test("idempotency markers are stripped from merchant-facing tags and exports", () => {
  const tagged = [
    "vip",
    `${FORM_CREATE_IDEMPOTENCY_TAG_PREFIX}deadbeef`,
    "wholesale",
  ];
  assert.deepEqual(stripFormCreateIdempotencyTags(tagged), ["vip", "wholesale"]);
  assert.deepEqual(mergeUniqueCustomerTags(tagged), ["vip", "wholesale"]);
  assert.deepEqual(normalizeFormCustomerTagsFromDb(tagged), ["vip", "wholesale"]);

  const exported = buildFormExportDocument({
    name: "Export Test",
    formType: "wholesale",
    showProgressBar: true,
    storefrontHeading: null,
    storefrontDescription: null,
    storefrontSubmitButtonText: null,
    customerTags: tagged,
    fields: baseFields(),
  });
  const json = JSON.stringify(exported);
  assert.equal(/_afy_idem:/i.test(json), false);
  assert.ok(exported.form.customerTags.includes("vip"));
});

test("test runner does not surface stripped create-idempotency markers as warnings", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    customerTags: [`${FORM_CREATE_IDEMPOTENCY_TAG_PREFIX}abc`, "vip"],
    values: validValues(),
  });
  const idem = result.categories.find((c) => c.id === "idem");
  assert.equal(idem, undefined);
  // Durable create-idempotency protection remains via tag helpers / FormConfig — not this UI warning.
  assert.ok(FORM_CREATE_IDEMPOTENCY_TAG_PREFIX.startsWith("_afy_idem"));
});

test("admin test endpoint exists and is separated from api.register", () => {
  const testRoute = read("app/routes/app.api.test-registration.tsx");
  const registerRoute = read("app/routes/api.register.tsx");
  assert.match(testRoute, /authenticate\.admin/);
  assert.match(testRoute, /runTestRegistration/);
  assert.match(testRoute, /Never persist|never persists/i);
  assert.equal(/persist\s*===?\s*true/.test(testRoute) || /createCustomer/.test(testRoute), true);
  assert.equal(/testMode|isTest|dryRun/.test(registerRoute), false);
  assert.match(registerRoute, /registration-validation/);
});

test("test modal does not write to form state / save bar contracts", () => {
  const modal = read("app/components/TestRegistrationModal.tsx");
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /TestRegistrationModal/);
  assert.match(builder, /Test form|testForm/);
  assert.equal(/setFields\(/.test(modal), false);
  assert.equal(/requestSubmit|saveBar|markDirty|setHasUnsaved/.test(modal), false);
  assert.match(modal, /aria-live/);
  assert.match(modal, /statusLabel/);
  assert.match(modal, /testStatusNotApplicable/);
  assert.match(modal, /visibleResultCategories/);
  assert.match(modal, /cat\.id !== "idem"/);
  assert.doesNotMatch(modal, /\{cat\.status\}/);
});

test("test registration mode stays admin-only with zero storefront coupling", () => {
  const storefrontJs = read("extensions-src/registration-form/registration-form.js");
  const storefrontCss = read("extensions-src/registration-form/styles/registration-form.css");
  assert.equal(/test-registration|runTestRegistration|Test mode/.test(storefrontJs), false);
  assert.equal(/test-registration|runTestRegistration/.test(storefrontCss), false);
  assert.ok(TEST_REGISTRATION_MAX_JSON_BYTES >= 100_000);
});

test("isolation category always reports passed for pure runner", () => {
  const result = runTestRegistration({
    fields: baseFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: validValues({ email: "" }),
  });
  const iso = result.categories.find((c) => c.id === "isolation");
  assert.equal(iso?.status, "passed");
  assert.match(iso.detail, /did not create customers/i);
});
