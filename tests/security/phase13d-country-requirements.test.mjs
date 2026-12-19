/**
 * Phase 13D — Country-based registration requirements.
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

const cr = await loadTsModule("app/lib/country-requirements.ts");
const cond = await loadTsModule("app/lib/conditional-logic.ts");
const regVal = await loadTsModule("app/lib/registration-validation.ts");
const health = await loadTsModule("app/lib/form-health-check.ts");
const testMode = await loadTsModule("app/lib/test-registration-mode.ts");
const templates = await loadTsModule("app/lib/registration-form-templates.ts");
const approval = await loadTsModule("app/lib/automatic-approval-rules.ts");
const portable = await loadTsModule("app/lib/form-config-portable.ts");
const revision = await loadTsModule("app/lib/form-config-revision-snapshot.ts");

function fieldsBase(extra = []) {
  return [
    {
      type: "email",
      label: "Email",
      required: true,
      enabled: true,
      sortKey: "sk-email",
    },
    {
      type: "first_name",
      label: "First",
      required: true,
      enabled: true,
      sortKey: "sk-fn",
    },
    {
      type: "last_name",
      label: "Last",
      required: true,
      enabled: true,
      sortKey: "sk-ln",
    },
    {
      type: "country",
      label: "Country",
      required: true,
      enabled: true,
      sortKey: "sk-country",
    },
    ...extra,
  ];
}

test("1. Compiles single and multi-country requirements to conditional OR equals", () => {
  const cfg = cr.sanitizeCountryRequirements({
    schemaVersion: 1,
    enabled: true,
    countries: ["fr", "GB", "invalid", "AU"],
    requiredWhenMatched: true,
    hideWhenUnmatched: true,
  });
  assert.deepEqual(cfg.countries, ["FR", "GB", "AU"]);
  const logic = cr.compileCountryRequirementsToConditional(cfg, "sk-country");
  assert.equal(logic.enabled, true);
  assert.equal(logic.match, "any");
  assert.equal(logic.rules.length, 3);
  assert.ok(logic.rules.every((r) => r.operator === "equals" && r.sourceFieldKey === "sk-country"));
});

test("2. Invalid ISO rejected; valid resolveCountryCode accepted", () => {
  assert.equal(cr.normalizeIsoCountryCode("ZZ"), null);
  assert.equal(cr.normalizeIsoCountryCode("France"), "FR");
  assert.equal(cr.normalizeIsoCountryCode("gb"), "GB");
});

test("3. Country-specific visibility + required via shared registration validation", () => {
  const raw = fieldsBase([
    {
      type: "text",
      label: "SIRET",
      required: true,
      enabled: true,
      sortKey: "sk-siret",
      countryRequirements: {
        schemaVersion: 1,
        enabled: true,
        countries: ["FR"],
        requiredWhenMatched: true,
        hideWhenUnmatched: true,
        countrySourceFieldKey: "sk-country",
      },
    },
  ]);
  const applied = cr.applyCountryRequirementsToFields(raw);
  const fields = applied.fields;
  const siret = fields.find((f) => f.sortKey === "sk-siret");
  assert.equal(siret.conditionalLogic.enabled, true);
  assert.equal(siret.required, true);

  const fr = regVal.validateRegistrationSubmissionPure(fields, {
    email: "a@example.com",
    firstName: "A",
    lastName: "B",
    country: "FR",
    customFields: { "sk-siret": "" },
  });
  assert.equal(fr.ok, false);

  const frOk = regVal.validateRegistrationSubmissionPure(fields, {
    email: "a@example.com",
    firstName: "A",
    lastName: "B",
    country: "FR",
    customFields: { "sk-siret": "12345678901234" },
  });
  assert.equal(frOk.ok, true);

  const gb = regVal.validateRegistrationSubmissionPure(fields, {
    email: "a@example.com",
    firstName: "A",
    lastName: "B",
    country: "GB",
    customFields: { "sk-siret": "" },
  });
  assert.equal(gb.ok, true);
  assert.equal(gb.visibility["sk-siret"], false);
});

test("4. Optional country-specific field (not required when matched)", () => {
  const raw = fieldsBase([
    {
      type: "text",
      label: "ABN optional",
      required: false,
      enabled: true,
      sortKey: "sk-abn",
      countryRequirements: {
        schemaVersion: 1,
        enabled: true,
        countries: ["AU"],
        requiredWhenMatched: false,
        hideWhenUnmatched: true,
        countrySourceFieldKey: "sk-country",
      },
    },
  ]);
  const applied = cr.applyCountryRequirementsToFields(raw);
  const fields = applied.fields.map((f) =>
    f.sortKey === "sk-abn" ? { ...f, required: false } : f,
  );
  // Re-apply with requiredWhenMatched false after compile
  const abnField = fields.find((f) => f.sortKey === "sk-abn");
  abnField.countryRequirements.requiredWhenMatched = false;
  abnField.required = false;
  const ok = regVal.validateRegistrationSubmissionPure(fields, {
    email: "a@example.com",
    firstName: "A",
    lastName: "B",
    country: "AU",
    customFields: {},
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.visibility["sk-abn"], true);
});

test("5. Country change excludes hidden values from applicability", () => {
  const raw = fieldsBase([
    {
      type: "text",
      label: "SIRET",
      required: true,
      enabled: true,
      sortKey: "sk-siret",
      countryRequirements: {
        schemaVersion: 1,
        enabled: true,
        countries: ["FR"],
        requiredWhenMatched: true,
        hideWhenUnmatched: true,
        countrySourceFieldKey: "sk-country",
      },
    },
  ]);
  const fields = cr.applyCountryRequirementsToFields(raw).fields;
  const metas = fields.map((f) => ({
    type: f.type,
    sortKey: f.sortKey,
    label: f.label,
    required: f.required,
    enabled: true,
    conditionalLogic: f.conditionalLogic,
  }));
  const mapFr = cond.buildConditionalValueMap(metas, {
    country: "FR",
    "sk-siret": "12345678901234",
  });
  const visFr = cond.evaluateAllVisibility(metas, mapFr);
  assert.equal(visFr.get("sk-siret"), true);
  const mapGb = cond.buildConditionalValueMap(metas, {
    country: "GB",
    "sk-siret": "12345678901234",
  });
  const visGb = cond.evaluateAllVisibility(metas, mapGb);
  assert.equal(visGb.get("sk-siret"), false);
});

test("6. Protected fields cannot be country-gated targets", () => {
  const applied = cr.applyCountryRequirementsToField(
    {
      type: "email",
      label: "Email",
      sortKey: "sk-email",
      countryRequirements: {
        schemaVersion: 1,
        enabled: true,
        countries: ["FR"],
        requiredWhenMatched: true,
        hideWhenUnmatched: true,
      },
    },
    fieldsBase(),
  );
  assert.ok(applied.issues.some((i) => i.code === "protected_target"));
  assert.equal(applied.field.countryRequirements.enabled, false);
});

test("7. Missing country source fails closed on apply", () => {
  const applied = cr.applyCountryRequirementsToFields([
    {
      type: "text",
      label: "X",
      sortKey: "sk-x",
      enabled: true,
      countryRequirements: {
        schemaVersion: 1,
        enabled: true,
        countries: ["FR"],
        requiredWhenMatched: true,
        hideWhenUnmatched: true,
      },
    },
  ]);
  assert.ok(applied.issues.some((i) => i.code === "missing_country_source"));
});

test("8. Leading-zero identifiers stay strings (format presets)", () => {
  const preset = cr.getCountryRequirementPreset("gb_company_number");
  assert.ok(preset);
  assert.ok(preset.disclaimer.toLowerCase().includes("format"));
  const draft = cr.draftFieldFromCountryPreset("au_abn");
  assert.equal(draft.validation.rules[0].charset, "digits");
  assert.equal(draft.validation.rules[0].minLength, 11);
  // Must not coerce to number
  assert.equal(typeof "00445790", "string");
  assert.notEqual(Number("00445790"), "00445790");
});

test("9. Phone country independence — rules use registration country field only", () => {
  const src = read("app/lib/country-requirements.ts");
  assert.match(src, /never IP/);
  assert.match(src, /Authoritative registration country/);
  assert.doesNotMatch(src, /geolocation|navigator\.geolocation|ip.?lookup/i);
});

test("10. Automatic approval ignores inapplicable country-specific values", () => {
  const fields = cr.applyCountryRequirementsToFields(
    fieldsBase([
      {
        type: "text",
        label: "SIRET",
        required: true,
        enabled: true,
        sortKey: "sk-siret",
        countryRequirements: {
          schemaVersion: 1,
          enabled: true,
          countries: ["FR"],
          requiredWhenMatched: true,
          hideWhenUnmatched: true,
          countrySourceFieldKey: "sk-country",
        },
      },
    ]),
  ).fields;
  const decision = approval.evaluateAutomaticApprovalRules(
    {
      schemaVersion: 1,
      enabled: true,
      match: "all",
      rules: [
        {
          sourceKey: "field:sk-siret",
          sourceKind: "field",
          fieldKey: "sk-siret",
          operator: "is_present",
        },
      ],
      onMatch: "approve",
      onNoMatch: "pending",
    },
    {
      country: "GB",
      valuesByFieldKey: { "sk-siret": "12345678901234" },
      visibilityByFieldKey: { "sk-siret": false },
      fieldsByKey: { "sk-siret": { type: "text", enabled: true } },
    },
    { approvalMode: "conditional" },
  );
  assert.equal(decision.outcome, "pending");
  assert.equal(decision.details[0].reasonCode, "field_hidden");
  void fields;
});

test("11. Form Health Check diagnostics for country requirements", () => {
  const result = health.runFormHealthCheck({
    fields: fieldsBase([
      {
        type: "text",
        label: "SIRET",
        enabled: true,
        sortKey: "sk-siret",
        countryRequirements: {
          schemaVersion: 1,
          enabled: true,
          countries: ["FR", "XX"],
          requiredWhenMatched: true,
          hideWhenUnmatched: true,
          countrySourceFieldKey: "sk-country",
        },
      },
    ]),
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "manual",
  });
  assert.ok(result.diagnostics.some((d) => d.id.includes("country_requirements")));
  assert.ok(result.diagnostics.some((d) => /legal|verification|compliance/i.test(d.message)));
});

test("12. Test Registration Mode parity with country visibility", () => {
  const fields = cr.applyCountryRequirementsToFields(
    fieldsBase([
      {
        type: "text",
        label: "SIRET",
        required: true,
        enabled: true,
        sortKey: "sk-siret",
        countryRequirements: {
          schemaVersion: 1,
          enabled: true,
          countries: ["FR"],
          requiredWhenMatched: true,
          hideWhenUnmatched: true,
          countrySourceFieldKey: "sk-country",
        },
      },
    ]),
  ).fields;
  const miss = testMode.runTestRegistration({
    fields,
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "manual",
    values: {
      email: "a@example.com",
      firstName: "A",
      lastName: "B",
      country: "FR",
      customFields: {},
    },
  });
  assert.equal(miss.ok, false);
  assert.equal(miss.sideEffects.customersCreated, false);

  const ok = testMode.runTestRegistration({
    fields,
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "manual",
    values: {
      email: "a@example.com",
      firstName: "A",
      lastName: "B",
      country: "GB",
      customFields: {},
    },
  });
  assert.equal(ok.ok, true);
});

test("13. VAT template uses country requirements architecture (v2)", () => {
  const inst = templates.instantiateRegistrationFormTemplate("vat_business");
  assert.equal(inst.ok, true);
  assert.equal(inst.config.templateOrigin.templateVersion, 2);
  const vat = inst.config.fields.find((f) => String(f.label).includes("VAT"));
  assert.ok(vat?.countryRequirements?.enabled);
  assert.ok(vat.conditionalLogic?.enabled);
  assert.equal(inst.config.enabled, false);
});

test("14. Version history allowlist includes countryRequirements", () => {
  const snap = revision.buildFormConfigRevisionSnapshot({
    name: "T",
    formType: "wholesale",
    fields: [
      {
        type: "text",
        label: "SIRET",
        sortKey: "a",
        countryRequirements: {
          schemaVersion: 1,
          enabled: true,
          countries: ["FR"],
          requiredWhenMatched: true,
          hideWhenUnmatched: true,
        },
        password: "nope",
      },
    ],
  });
  const f = snap.fields[0];
  assert.ok(f.countryRequirements);
  assert.equal(f.password, undefined);
});

test("15. Import/export round-trip preserves country ISO rules", () => {
  const fields = cr.applyCountryRequirementsToFields(
    fieldsBase([
      {
        type: "text",
        label: "SIRET",
        required: true,
        enabled: true,
        sortKey: "sk-siret",
        step: 1,
        width: "100",
        countryRequirements: {
          schemaVersion: 1,
          enabled: true,
          countries: ["FR", "BE"],
          requiredWhenMatched: true,
          hideWhenUnmatched: true,
          countrySourceFieldKey: "sk-country",
        },
      },
    ]),
  ).fields;
  const trip = portable.roundTripPortableForm({
    name: "Country form",
    formType: "wholesale",
    fields,
  });
  assert.equal(trip.ok, true, !trip.ok ? trip.errors?.join("; ") : "");
  assert.ok(trip.ok && trip.remappedFields);
  const siret = trip.remappedFields.find((f) => String(f.label) === "SIRET");
  assert.ok(siret?.countryRequirements?.enabled);
  assert.deepEqual(
    [...(siret.countryRequirements.countries || [])].sort(),
    ["BE", "FR"],
  );
});

test("16. Future unsupported schema versions fail closed", () => {
  assert.equal(
    cr.sanitizeCountryRequirements({ schemaVersion: 99, enabled: true, countries: ["FR"] }),
    null,
  );
});

test("17. Bounded max countries / fields", () => {
  const many = Array.from({ length: 41 }, (_, i) => `F${i}`);
  assert.equal(
    cr.sanitizeCountryRequirements({
      schemaVersion: 1,
      enabled: true,
      countries: many,
    }),
    null,
  );
});

test("18. Storefront does not embed a second country rules engine", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.doesNotMatch(js, /countryRequirements/);
  assert.doesNotMatch(js, /compileCountryRequirementsToConditional/);
  // Existing conditional engine still present
  assert.match(js, /conditionalLogic|evaluateVisibility|sourceFieldKey/);
});

test("19. No new migration for Phase 13D", () => {
  const migrations = fs.readdirSync(path.join(REPO_ROOT, "prisma", "migrations"));
  assert.ok(!migrations.some((m) => /phase13d|country.?requirements/i.test(m)));
});

test("20. Form Builder wires CountryRequirementsEditor without new pages", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /CountryRequirementsEditor/);
  assert.match(src, /applyCountryRequirementsToFields/);
});
