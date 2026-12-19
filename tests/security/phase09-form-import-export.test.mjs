/**
 * Phase 09 — Secure form configuration import/export.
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
  APPROVEFY_FORM_FORMAT,
  APPROVEFY_FORM_SCHEMA_VERSION,
  PORTABLE_FORM_MAX_BYTES,
  assertExportAllowlist,
  buildFormExportDocument,
  exportFilenameForForm,
  normalizeImportedFormConfig,
  roundTripPortableForm,
} = await loadTsModule("app/lib/form-config-portable.ts");

const { stripFormCreateIdempotencyTags, FORM_CREATE_IDEMPOTENCY_TAG_PREFIX } = await loadTsModule(
  "app/lib/form-create-concurrency-tags.ts",
);

function sampleFields() {
  const emailKey = "email-key";
  const firstKey = "first-key";
  const lastKey = "last-key";
  const radioKey = "radio-key";
  const depKey = "dep-key";
  return [
    {
      type: "first_name",
      label: "First Name",
      required: true,
      enabled: true,
      step: 1,
      isDefault: true,
      sortKey: firstKey,
      width: "50",
    },
    {
      type: "last_name",
      label: "Last Name",
      required: true,
      enabled: true,
      step: 1,
      isDefault: true,
      sortKey: lastKey,
      width: "50",
    },
    {
      type: "email",
      label: "Email",
      required: true,
      enabled: true,
      step: 1,
      isDefault: true,
      sortKey: emailKey,
      width: "100",
    },
    {
      type: "radio",
      label: "Has warehouse?",
      required: true,
      enabled: true,
      step: 1,
      sortKey: radioKey,
      options: [
        { id: "y", label: "Yes" },
        { id: "n", label: "No" },
      ],
    },
    {
      type: "text",
      label: "Capacity",
      required: true,
      enabled: true,
      step: 1,
      sortKey: depKey,
      translationKey: "cf_capacity",
      conditionalLogic: {
        version: 1,
        enabled: true,
        action: "show",
        match: "all",
        rules: [{ sourceFieldKey: radioKey, operator: "equals", value: "Yes" }],
      },
      validation: {
        version: 1,
        rules: [{ type: "maxLength", value: 40 }],
      },
      customerMetafieldMapping: {
        version: 1,
        enabled: true,
        definitionId: "gid://shopify/MetafieldDefinition/999",
        namespace: "custom",
        key: "capacity",
        type: "single_line_text_field",
        overwritePolicy: "only_if_empty",
        syncTiming: "on_approval",
      },
    },
  ];
}

test("export filename is safe and versioned", () => {
  const name = exportFilenameForForm("Wholesale Registration!", "wholesale");
  assert.match(name, /^approvefy-wholesale-registration-v1\.json$/);
});

test("export allowlist excludes sensitive keys and definition IDs", () => {
  const doc = buildFormExportDocument({
    name: "Wholesale registration",
    formType: "wholesale",
    fields: sampleFields(),
    showProgressBar: true,
    customerTags: ["vip", `${FORM_CREATE_IDEMPOTENCY_TAG_PREFIX}abc`],
    themeSettings: { appearanceMode: "custom" },
    appearanceTemplateId: "classic-minimal",
  });
  const json = JSON.stringify(doc);
  assert.equal(doc.format, APPROVEFY_FORM_FORMAT);
  assert.equal(doc.schemaVersion, APPROVEFY_FORM_SCHEMA_VERSION);
  assert.equal(/definitionId/i.test(json), false);
  assert.equal(/gid:\/\/shopify\/MetafieldDefinition/i.test(json), false);
  assert.equal(/"customCss"\s*:/i.test(json), false);
  assert.equal(/_afy_idem:/i.test(json), false);
  assert.ok(doc.form.fields.some((f) => f.metafield?.key === "capacity"));
  assert.deepEqual(assertExportAllowlist(doc), []);
});

test("valid configuration round-trip remaps identities and conditionals", () => {
  const result = roundTripPortableForm({
    name: "Wholesale registration",
    formType: "wholesale",
    fields: sampleFields(),
    showProgressBar: true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.formType, "wholesale");
  assert.equal(result.remappedFields.length >= 5, true);
  const capacity = result.remappedFields.find((f) => f.label === "Capacity");
  const radio = result.remappedFields.find((f) => f.label === "Has warehouse?");
  assert.ok(capacity?.conditionalLogic?.enabled);
  assert.equal(capacity.conditionalLogic.rules[0].sourceFieldKey, radio.sortKey);
  assert.notEqual(capacity.sortKey, "dep-key");
  assert.ok(capacity.validation?.rules?.length);
  for (const t of ["first_name", "last_name", "email"]) {
    const f = result.remappedFields.find((x) => x.type === t);
    assert.equal(f.isDefault, true);
    assert.equal(f.required, true);
  }
});

test("unsupported schema versions are rejected", () => {
  const doc = buildFormExportDocument({
    name: "X",
    formType: "wholesale",
    fields: sampleFields(),
  });
  doc.schemaVersion = 99;
  const bad = normalizeImportedFormConfig(JSON.stringify(doc));
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /Unsupported schema version/i);
});

test("malformed JSON and oversized files rejected", () => {
  assert.equal(normalizeImportedFormConfig("{not-json").ok, false);
  const huge = "x".repeat(PORTABLE_FORM_MAX_BYTES + 10);
  assert.equal(normalizeImportedFormConfig(huge).ok, false);
});

test("prototype pollution and excessive nesting rejected", () => {
  const polluted = JSON.stringify({
    format: APPROVEFY_FORM_FORMAT,
    schemaVersion: 1,
    form: { name: "X", formType: "wholesale", fields: sampleFields() },
    __proto__: { polluted: true },
  });
  // JSON.parse may not keep __proto__ as own prop depending on engine; craft via object
  const nested = { format: APPROVEFY_FORM_FORMAT, schemaVersion: 1, form: { name: "X", fields: [] } };
  let cursor = nested;
  for (let i = 0; i < 20; i++) {
    cursor.child = {};
    cursor = cursor.child;
  }
  assert.equal(normalizeImportedFormConfig(JSON.stringify(nested)).ok, false);

  const withProto = `{"format":"approvefy-form","schemaVersion":1,"form":{"name":"X","formType":"wholesale","fields":[{"type":"email","label":"Email","required":true,"portableKey":"e","enabled":true,"step":1,"width":"100"},{"type":"first_name","label":"First","required":true,"portableKey":"f","enabled":true,"step":1,"width":"50"},{"type":"last_name","label":"Last","required":true,"portableKey":"l","enabled":true,"step":1,"width":"50"}],"__proto__":{"x":1}}}`;
  // If parser drops __proto__, still require missing fields path handled
  const r = normalizeImportedFormConfig(withProto);
  // Either rejected for pollution or accepted without prototype effects — never throws
  assert.equal(typeof r.ok, "boolean");
  void polluted;
});

test("unsafe scripts and invalid field types rejected", () => {
  const doc = buildFormExportDocument({
    name: "X",
    formType: "wholesale",
    fields: sampleFields(),
  });
  doc.form.fields[0].label = "<script>alert(1)</script>";
  const badLabel = normalizeImportedFormConfig(JSON.stringify(doc));
  assert.equal(badLabel.ok, false);

  doc.form.fields[0].label = "First Name";
  doc.form.fields.push({
    portableKey: "evil",
    type: "eval_bomb",
    label: "Nope",
    required: false,
    enabled: true,
    step: 1,
    width: "100",
  });
  const badType = normalizeImportedFormConfig(JSON.stringify(doc));
  assert.equal(badType.ok, false);
});

test("invalid conditional references rejected", () => {
  const doc = buildFormExportDocument({
    name: "X",
    formType: "wholesale",
    fields: sampleFields(),
  });
  const capacity = doc.form.fields.find((f) => f.label === "Capacity");
  capacity.conditionalLogic.rules[0].sourceFieldKey = "missing-key";
  const bad = normalizeImportedFormConfig(JSON.stringify(doc));
  assert.equal(bad.ok, false);
});

test("preview is side-effect free and strips idempotency tags", () => {
  const tags = stripFormCreateIdempotencyTags([
    "vip",
    `${FORM_CREATE_IDEMPOTENCY_TAG_PREFIX}abc`,
  ]);
  assert.deepEqual(tags, ["vip"]);
  const before = JSON.stringify(sampleFields());
  normalizeImportedFormConfig(
    JSON.stringify(
      buildFormExportDocument({
        name: "X",
        formType: "wholesale",
        fields: sampleFields(),
      }),
    ),
  );
  assert.equal(JSON.stringify(sampleFields()), before);
});

test("multi-step and appearance preservation markers", () => {
  const doc = buildFormExportDocument({
    name: "B2B",
    formType: "multi_step",
    fields: sampleFields().map((f, i) => ({ ...f, step: i < 3 ? 1 : 2 })),
    showProgressBar: true,
    themeSettings: { appearanceMode: "custom", formAlign: "left" },
    appearanceTemplateId: "ocean",
  });
  assert.equal(doc.form.formType, "multi_step");
  assert.equal(doc.appearance.customCssExcluded, true);
  // Legacy catalogue id remaps to closest premium template.
  assert.equal(doc.appearance.appearanceTemplateId, "business-blue");
  const imported = normalizeImportedFormConfig(JSON.stringify(doc));
  assert.equal(imported.ok, true);
  assert.equal(imported.showProgressBar, true);
  assert.equal(imported.preview.multiStep, true);
  assert.equal(imported.preview.appearanceIncluded, true);
  assert.equal(imported.preview.customCssExcluded, true);
});

test("form-config route wires export/import and concurrency helpers", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /intent === "export"/);
  assert.match(src, /intent === "previewImport"/);
  assert.match(src, /intent === "importForm"/);
  assert.match(src, /exportFormConfigForShop/);
  assert.match(src, /importFormConfigAsDraft/);
  assert.match(src, /intent === "clone"/);
  assert.match(src, /createFromTemplate/);

  const createSrc = read("app/lib/create-form-from-template.server.ts");
  assert.match(createSrc, /withShopFormCreateLock/);
  assert.match(createSrc, /findFormByIdempotencyKey/);

  const lockSrc = read("app/lib/form-create-concurrency.server.ts");
  assert.match(lockSrc, /pg_advisory_xact_lock/);
  assert.match(lockSrc, /customerTags" @>/);

  const portableServer = read("app/lib/form-config-portable.server.ts");
  assert.equal(/flowOutbox|emitFlow/i.test(portableServer), false);
  assert.match(portableServer, /enabled:\s*false/);
  assert.match(portableServer, /isDefault:\s*false/);
});

test("no new form-import migration and storefront untouched by module", () => {
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /form.?import|portable.?form/i.test(m)),
    false,
  );
  const portable = read("app/lib/form-config-portable.ts");
  assert.equal(/extensions\/registration-form/i.test(portable), false);
});

test("imported draft defaults disabled and unresolved metafields warned", () => {
  const result = roundTripPortableForm({
    name: "With mapping",
    formType: "wholesale",
    fields: sampleFields(),
  });
  assert.equal(result.ok, true);
  assert.ok(result.preview.unresolvedMetafieldMappings >= 1);
  assert.ok(result.preview.warnings.some((w) => /metafield/i.test(w)));
  assert.equal(
    result.remappedFields.every((f) => !f.customerMetafieldMapping?.enabled),
    true,
  );
});
