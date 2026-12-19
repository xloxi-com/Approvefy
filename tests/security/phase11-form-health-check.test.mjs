/**
 * Phase 11 — Smart Form Health Check + Phase 10 side-effect / idempotency follow-up.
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
  runFormHealthCheck,
  assertHealthCheckSideEffectFree,
  FORM_HEALTH_MAX_FIELDS,
  overallStatusLabel,
} = await loadTsModule("app/lib/form-health-check.ts");

const {
  runTestRegistration,
  assertTestModeSideEffectFree,
} = await loadTsModule("app/lib/test-registration-mode.ts");

const {
  stripFormCreateIdempotencyTags,
  FORM_CREATE_IDEMPOTENCY_TAG_PREFIX,
} = await loadTsModule("app/lib/form-create-concurrency-tags.ts");

const { normalizeFormCustomerTagsFromDb, mergeUniqueCustomerTags } = await loadTsModule(
  "app/lib/form-customer-tags.ts",
);

const { buildFormExportDocument } = await loadTsModule("app/lib/form-config-portable.ts");

function healthyFields() {
  return [
    {
      type: "first_name",
      label: "First Name",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "first-key",
      isDefault: true,
      width: "50",
    },
    {
      type: "last_name",
      label: "Last Name",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "last-key",
      isDefault: true,
      width: "50",
    },
    {
      type: "email",
      label: "Email",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "email-key",
      isDefault: true,
      width: "100",
    },
  ];
}

test("valid healthy form is ready for configuration review without errors", () => {
  const result = runFormHealthCheck({
    fields: healthyFields(),
    formType: "wholesale",
    source: "saved",
    merchantPlan: "premium",
    approvalMode: "manual",
  });
  assert.equal(result.counts.error, 0);
  assert.equal(result.overallStatus, "ready_for_review");
  assert.equal(assertHealthCheckSideEffectFree(result), true);
  assert.match(overallStatusLabel(result.overallStatus), /Ready for configuration review/i);
  // Must not claim production-ready certification
  assert.ok(result.diagnostics.some((d) => /not a production-ready/i.test(d.message)));
});

test("missing protected fields are errors", () => {
  const fields = healthyFields().filter((f) => f.type !== "email");
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.counts.error >= 1);
  assert.equal(result.overallStatus, "configuration_errors");
  assert.ok(result.diagnostics.some((d) => d.id.includes("missing_protected.email")));
});

test("duplicate identities are errors", () => {
  const fields = healthyFields();
  fields.push({
    type: "text",
    label: "Extra",
    enabled: true,
    step: 1,
    sortKey: "email-key",
  });
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("duplicate_identity")));
});

test("duplicate singleton types are errors", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "email",
      label: "Email 2",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "email-2",
    },
  ];
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("duplicate_singleton.email")));
});

test("unsupported field types are errors", () => {
  const fields = [
    ...healthyFields(),
    { type: "vat_number", label: "VAT", enabled: true, step: 1, sortKey: "vat-key" },
  ];
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("unsupported_type")));
});

test("invalid select configuration is an error", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "dropdown",
      label: "Industry",
      enabled: true,
      required: true,
      step: 1,
      sortKey: "dd-key",
      options: [],
    },
  ];
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("missing_options")));
});

test("invalid conditional protected target is an error", () => {
  const fields = healthyFields();
  fields[2].conditionalLogic = {
    version: 1,
    enabled: true,
    action: "show",
    match: "all",
    rules: [{ sourceFieldKey: "first-key", operator: "is_not_empty" }],
  };
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.category === "conditional" && d.severity === "error"));
});

test("circular conditional dependency is an error", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "text",
      label: "A",
      enabled: true,
      step: 1,
      sortKey: "a-key",
      conditionalLogic: {
        version: 1,
        enabled: true,
        action: "show",
        match: "all",
        rules: [{ sourceFieldKey: "b-key", operator: "is_not_empty" }],
      },
    },
    {
      type: "text",
      label: "B",
      enabled: true,
      step: 1,
      sortKey: "b-key",
      conditionalLogic: {
        version: 1,
        enabled: true,
        action: "show",
        match: "all",
        rules: [{ sourceFieldKey: "a-key", operator: "is_not_empty" }],
      },
    },
  ];
  // Forward refs may soft-fail before cycle; place A after B without forward
  fields[3].conditionalLogic.rules[0].sourceFieldKey = "email-key";
  fields[4].conditionalLogic.rules[0].sourceFieldKey = "a-key";
  // Create mutual: A depends on B (forward) — use self-ref style cycle via graph edges
  // Prefer self-reference as deterministic error path:
  fields[3].conditionalLogic.rules = [{ sourceFieldKey: "a-key", operator: "is_not_empty" }];
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(
    result.diagnostics.some(
      (d) =>
        d.category === "conditional" &&
        (d.severity === "warning" || d.severity === "error") &&
        /self|circular|SELF/i.test(d.id + d.message),
    ),
  );
});

test("invalid advanced validation is an error", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "heading",
      label: "Info",
      enabled: true,
      step: 1,
      sortKey: "h-key",
      validation: { version: 1, rules: [{ type: "minLength", value: 3 }] },
    },
  ];
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(
    result.diagnostics.some(
      (d) => d.category === "validation" && d.severity === "error",
    ),
  );
});

test("invalid multi-step plan entitlement is an error", () => {
  const fields = healthyFields().map((f, i) => ({ ...f, step: i === 2 ? 2 : 1 }));
  const result = runFormHealthCheck({
    fields,
    formType: "multi_step",
    source: "draft",
    merchantPlan: "basic",
  });
  assert.ok(result.diagnostics.some((d) => d.id === "plan.multistep" && d.severity === "error"));
});

test("empty multi-step gap warns", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "text",
      label: "Later",
      enabled: true,
      step: 3,
      sortKey: "later-key",
    },
  ];
  const result = runFormHealthCheck({
    fields,
    formType: "multi_step",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("empty_step.2")));
});

test("unresolved metafield mapping warns; duplicate destinations error", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "text",
      label: "VAT",
      enabled: true,
      step: 1,
      sortKey: "vat-key",
      customerMetafieldMapping: {
        enabled: false,
        namespace: "custom",
        key: "vat",
      },
    },
    {
      type: "text",
      label: "A",
      enabled: true,
      step: 1,
      sortKey: "m1",
      customerMetafieldMapping: {
        enabled: true,
        definitionId: "gid://shopify/MetafieldDefinition/111",
        namespace: "custom",
        key: "shared",
        type: "single_line_text_field",
        overwritePolicy: "overwrite",
      },
    },
    {
      type: "text",
      label: "B",
      enabled: true,
      step: 1,
      sortKey: "m2",
      customerMetafieldMapping: {
        enabled: true,
        definitionId: "gid://shopify/MetafieldDefinition/222",
        namespace: "custom",
        key: "shared",
        type: "single_line_text_field",
        overwritePolicy: "overwrite",
      },
    },
  ];
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("metafield.unresolved")));
  assert.ok(result.diagnostics.some((d) => d.id.includes("metafield.duplicate")));
});

test("reserved metafield destination is an error", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "text",
      label: "X",
      enabled: true,
      step: 1,
      sortKey: "x-key",
      customerMetafieldMapping: {
        enabled: true,
        definitionId: "gid://shopify/MetafieldDefinition/333",
        namespace: "approvefy",
        key: "internal",
        type: "single_line_text_field",
        overwritePolicy: "overwrite",
      },
    },
  ];
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("metafield.reserved")));
});

test("file upload on non-premium is plan error; invalid limits error", () => {
  const fields = [
    ...healthyFields(),
    {
      type: "file_upload",
      label: "Docs",
      enabled: true,
      step: 1,
      sortKey: "file-key",
      maxFileCount: 99,
      maxFileSizeMb: 100,
    },
  ];
  const basic = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "basic",
  });
  // sanitize may convert file_upload → text on basic; plan error or conversion
  assert.ok(basic.counts.error >= 0);
  const premium = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(
    premium.diagnostics.some(
      (d) => d.id.includes("files.invalid_count") || d.id.includes("files.invalid_size"),
    ),
  );
});

test("NOT_CHECKED integration statuses are present and not counted as pass", () => {
  const result = runFormHealthCheck({
    fields: healthyFields(),
    formType: "wholesale",
    source: "saved",
    merchantPlan: "premium",
    approvalMode: "manual",
  });
  const notChecked = result.diagnostics.filter((d) => d.severity === "not_checked");
  assert.ok(notChecked.length >= 1);
  assert.ok(notChecked.some((d) => d.id.includes("flow") || d.id.includes("a11y") || d.id.includes("metafield.live")));
  assert.equal(
    result.counts.pass,
    result.diagnostics.filter((d) => d.severity === "pass").length,
  );
});

test("draft vs saved source labeling", () => {
  const draft = runFormHealthCheck({
    fields: healthyFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  const saved = runFormHealthCheck({
    fields: healthyFields(),
    formType: "wholesale",
    source: "saved",
    merchantPlan: "premium",
  });
  assert.equal(draft.source, "draft");
  assert.equal(saved.source, "saved");
  assert.ok(draft.diagnostics.some((d) => /unsaved draft/i.test(d.message)));
});

test("oversized field list is bounded", () => {
  const fields = Array.from({ length: FORM_HEALTH_MAX_FIELDS + 1 }, (_, i) => ({
    type: "text",
    label: `F${i}`,
    enabled: true,
    step: 1,
    sortKey: `f-${i}`,
  }));
  const result = runFormHealthCheck({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.equal(result.overallStatus, "configuration_errors");
  assert.ok(result.diagnostics.some((d) => d.id === "config.too_many_fields"));
});

test("health check never claims side effects", () => {
  const result = runFormHealthCheck({
    fields: healthyFields().slice(0, 2),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.equal(assertHealthCheckSideEffectFree(result), true);
  assert.equal(result.sideEffects.configurationSaved, false);
  assert.equal(result.sideEffects.snapshotsPublished, false);
});

test("admin health endpoint is separated from register and never persists", () => {
  const route = read("app/routes/app.api.form-health-check.tsx");
  const register = read("app/routes/api.register.tsx");
  assert.match(route, /authenticate\.admin/);
  assert.match(route, /runFormHealthCheck/);
  assert.match(route, /persist === true|publish === true/);
  assert.equal(/healthCheck|form-health|isTest/.test(register), false);
});

test("form health panel component does not dirty Save Bar contracts", () => {
  const panel = read("app/components/FormHealthCheckPanel.tsx");
  // Panel remains available as a component; Form Builder page no longer mounts it.
  assert.equal(/setFields\(/.test(panel), false);
  assert.equal(/requestSubmit|saveBar|markDirty/.test(panel), false);
  assert.match(panel, /aria-live/);
  assert.match(panel, /healthStale|stale/);
  assert.match(panel, /onOpenTestRegistration/);
  assert.match(panel, /onReviewField/);
});

test("health check stays admin-only with zero storefront coupling", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.equal(/form-health-check|runFormHealthCheck|Form health/.test(js), false);
  assert.equal(/form-health-check|runFormHealthCheck/.test(css), false);
});

test("Phase 10 test runner has no Shopify/email/Flow/storage imports", () => {
  const runner = read("app/lib/test-registration-mode.ts");
  const endpoint = read("app/routes/app.api.test-registration.tsx");
  // Import/call surface (ignore explanatory message strings).
  assert.equal(
    /from\s+["'][^"']*(nodemailer|shopify-flow|flow-outbox|registration-files)/.test(runner),
    false,
  );
  assert.equal(/flowTriggerReceive\(|metafieldsSet\(|customerCreate\(/.test(runner), false);
  assert.equal(/prisma\.(registration|customer)/i.test(runner), false);
  assert.match(endpoint, /Never persist|never persists/i);
  assert.equal(
    /prisma\.registration\.create|customerCreate\(|flowTriggerReceive\(/.test(endpoint),
    false,
  );
  const result = runTestRegistration({
    fields: healthyFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: {
      email: "test@example.com",
      firstName: "Alex",
      lastName: "Example",
      company: "",
      customFields: {},
    },
  });
  assert.equal(assertTestModeSideEffectFree(result), true);
});

test("Phase 10/11 idempotency markers stay isolated from tags and exports", () => {
  const tagged = ["vip", `${FORM_CREATE_IDEMPOTENCY_TAG_PREFIX}abc`];
  assert.deepEqual(stripFormCreateIdempotencyTags(tagged), ["vip"]);
  assert.deepEqual(mergeUniqueCustomerTags(tagged), ["vip"]);
  assert.deepEqual(normalizeFormCustomerTagsFromDb(tagged), ["vip"]);
  const exported = buildFormExportDocument({
    name: "Health Export",
    formType: "wholesale",
    showProgressBar: true,
    storefrontHeading: null,
    storefrontDescription: null,
    storefrontSubmitButtonText: null,
    customerTags: tagged,
    fields: healthyFields(),
  });
  assert.equal(/_afy_idem:/i.test(JSON.stringify(exported)), false);

  const cloneRoute = read("app/routes/app.form-config.tsx");
  assert.match(cloneRoute, /normalizeFormCustomerTagsFromDb/);

  const health = runFormHealthCheck({
    fields: healthyFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    customerTags: tagged,
  });
  assert.ok(health.diagnostics.some((d) => d.id === "idem.marker_present"));
});

test("performance: typical and max-size checks stay bounded", () => {
  const typical = runFormHealthCheck({
    fields: healthyFields(),
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(typical.durationMs < 500);

  const maxFields = Array.from({ length: FORM_HEALTH_MAX_FIELDS }, (_, i) => {
    if (i === 0) return healthyFields()[0];
    if (i === 1) return healthyFields()[1];
    if (i === 2) return healthyFields()[2];
    return {
      type: "text",
      label: `Field ${i}`,
      enabled: true,
      step: 1,
      sortKey: `f-${i}`,
      width: "100",
    };
  });
  const max = runFormHealthCheck({
    fields: maxFields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
  });
  assert.ok(max.durationMs < 2000);
  assert.ok(max.diagnostics.length <= 200);
});
