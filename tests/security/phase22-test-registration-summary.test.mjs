/**
 * Phase 22 — Test Registration validation summary accuracy.
 *
 * Reproduces and prevents regressions for the Test Registration summary misreporting an empty,
 * conditionally visible, required Multiple Checkbox as "Required fields: Passed" +
 * "Advanced validation: Failed". Classification must come from structured issue categories
 * (never from translated message text) and categories that were not evaluated must not report Passed.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

async function loadReactTsxModule(relativeEntry) {
  const entry = path.join(repoRoot, relativeEntry);
  const tmpBase = path.join(repoRoot, "tmp");
  fs.mkdirSync(tmpBase, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmpBase, "approvefy-tsx-"));
  const file = path.join(dir, `${path.basename(entry)}.mjs`);
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
    external: ["react", "react/*", "react-dom", "react-dom/*", "react-router"],
    plugins: [
      {
        name: "stub-server-modules",
        setup(build) {
          build.onResolve({ filter: /\.server$/ }, (args) => ({ path: args.path, namespace: "server-stub" }));
          build.onLoad({ filter: /.*/, namespace: "server-stub" }, () => ({
            contents: "export default {};",
            loader: "js",
          }));
        },
      },
    ],
  });
  fs.writeFileSync(file, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const testModeMod = await loadTsModule("app/lib/test-registration-mode.ts");
const regValMod = await loadTsModule("app/lib/registration-validation.ts");
const condMod = await loadTsModule("app/lib/conditional-logic.ts");
const fieldValMod = await loadTsModule("app/lib/field-validation.ts");
const uiMod = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");
const trMod = await loadTsModule("app/lib/test-registration-ui-i18n.ts");
const modalMod = await loadReactTsxModule("app/components/TestRegistrationModal.tsx");

const LANGS = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];

/* ------------------------------------------------------------------ helpers */

const condKeyOf = (f) =>
  condMod.resolveFieldKey({
    type: condMod.normalizeFieldTypeKey(f.type),
    sortKey: f.sortKey ?? null,
    translationKey: f.translationKey ?? null,
    label: f.label ?? null,
  });

function coreFields(overrides = {}) {
  return [
    { type: "first_name", label: "First Name", required: true, enabled: true, step: 1, sortKey: "sk_first", ...overrides.first_name },
    { type: "last_name", label: "Last Name", required: true, enabled: true, step: 1, sortKey: "sk_last", ...overrides.last_name },
    { type: "email", label: "Email", required: true, enabled: true, step: 1, sortKey: "sk_email", ...overrides.email },
  ];
}

const RADIO = {
  type: "radio",
  label: "Business type",
  required: false,
  enabled: true,
  step: 1,
  sortKey: "sk_biz",
  translationKey: "custom_field_biztype0001",
  options: [
    { id: "opt_1", label: "Option 1" },
    { id: "opt_2", label: "Option 2" },
  ],
};

function conditionalCheckbox(extra = {}) {
  return {
    type: "checkbox",
    label: "Product interests",
    required: true,
    enabled: true,
    step: 1,
    sortKey: "sk_interests",
    translationKey: "custom_field_interests02",
    options: [
      { id: "chk_1", label: "Hardware" },
      { id: "chk_2", label: "Software" },
      { id: "chk_3", label: "Services" },
    ],
    conditionalLogic: {
      version: 1,
      enabled: true,
      action: "show",
      match: "all",
      rules: [{ sourceFieldKey: "sk_biz", operator: "equals", value: "Option 2" }],
    },
    ...extra,
  };
}

const ADV_TEXT = {
  type: "text",
  label: "Account code",
  required: false,
  enabled: true,
  step: 1,
  sortKey: "sk_code",
  translationKey: "custom_field_acctcode003",
  validation: { version: 1, rules: [{ type: "minLength", value: 5 }] },
};

function conditionalForm(extraFields = []) {
  return [...coreFields(), RADIO, conditionalCheckbox(), ...extraFields];
}

/** Builds submission values keyed by the same submit names the modal/storefront use. */
function valuesFor(fields, byCondKey, builtins = {}) {
  const customFields = {};
  fields.forEach((f, idx) => {
    const ck = condKeyOf(f);
    if (!(ck in byCondKey)) return;
    customFields[regValMod.resolveSubmitNameForRegistrationField(f, idx)] = byCondKey[ck];
  });
  return {
    email: "buyer@example.com",
    firstName: "Alex",
    lastName: "Buyer",
    ...builtins,
    customFields: { ...customFields, ...(builtins.customFields || {}) },
  };
}

function run(fields, values, extra = {}) {
  return testModeMod.runTestRegistration({
    fields,
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "manual",
    values,
    ...extra,
  });
}

const cat = (result, id) => result.categories.find((c) => c.id === id);
const statusOf = (result, id) => cat(result, id)?.status;

/**
 * Renders the real Test Registration summary in `lang` and returns `{ categoryId -> { tone, text } }`.
 * Rows are matched by their localized title, so an untranslated title fails the lookup.
 */
function renderSummaryRows(result, lang = "en") {
  const Summary = modalMod.TestRegistrationResultSummary;
  assert.equal(typeof Summary, "function", "TestRegistrationResultSummary must be exported for summary rendering");
  const ui = uiMod.getFormBuilderAdminUiStrings(lang);
  const tr = trMod.getTestRegistrationUiStrings(lang);
  const idByTitle = Object.fromEntries(Object.entries(tr.categories).map(([id, title]) => [title, id]));
  const html = renderToStaticMarkup(React.createElement(Summary, { result, ui, tr }));
  const rows = {};
  const re = /<s-badge tone="([a-z]+)">([^<]*)<\/s-badge><s-text type="strong">([^<]*)<\/s-text>/g;
  let m;
  while ((m = re.exec(html))) {
    const id = idByTitle[m[3]];
    assert.ok(id, `unlocalized category title "${m[3]}" for ${lang}`);
    rows[id] = { tone: m[1], text: m[2] };
  }
  return { rows, html, ui, tr };
}

/* -------------------------------------------------------------- scenarios */

describe("Phase 22 — Test Registration summary classification", () => {
  test("22.1 empty visible required Multiple Checkbox reports Required fields: Failed (not Advanced)", () => {
    const fields = conditionalForm();
    const result = run(fields, valuesFor(fields, { sk_biz: "Option 2", sk_interests: "" }));
    assert.equal(result.ok, false);
    assert.equal(result.visibility.sk_interests, true);
    const issue = result.issues.find((i) => i.fieldKey === "sk_interests");
    assert.ok(issue, `expected an issue for the checkbox, got ${JSON.stringify(result.issues)}`);
    assert.equal(issue.category, "required");
    assert.equal(statusOf(result, "required"), "failed", JSON.stringify(result.categories));
    assert.notEqual(statusOf(result, "advanced"), "failed", JSON.stringify(result.categories));
    assert.match(cat(result, "required").detail, /Product interests/);

    const { rows, ui } = renderSummaryRows(result);
    assert.deepEqual(rows.required, { tone: "critical", text: ui.testStatusFailed });
    assert.notEqual(rows.advanced.text, ui.testStatusFailed);
  });

  test("22.2 empty visible required Radio and required Dropdown report Required fields", () => {
    for (const type of ["radio", "dropdown"]) {
      const field = {
        type,
        label: `Required ${type}`,
        required: true,
        enabled: true,
        step: 1,
        sortKey: `sk_req_${type}`,
        translationKey: `custom_field_req${type}`.padEnd(25, "0"),
        options: ["Alpha", "Beta"],
        validation: { version: 1, rules: [{ type: "allowedOptions" }] },
      };
      const fields = [...coreFields(), field];
      const result = run(fields, valuesFor(fields, { [field.sortKey]: "" }));
      assert.equal(result.ok, false, type);
      assert.equal(statusOf(result, "required"), "failed", `${type}: ${JSON.stringify(result.categories)}`);
      assert.notEqual(statusOf(result, "advanced"), "failed", `${type}: ${JSON.stringify(result.categories)}`);
      assert.ok(result.issues.every((i) => i.category === "required"), JSON.stringify(result.issues));
    }
  });

  test("22.3 empty required text, country, address and core-with-advanced-rule fields report Required fields only", () => {
    const cases = [
      {
        name: "text",
        fields: [...coreFields(), { ...ADV_TEXT, required: true }],
        values: (f) => valuesFor(f, { sk_code: "" }),
      },
      {
        name: "country",
        fields: [...coreFields(), { type: "country", label: "Country", required: true, enabled: true, step: 1, sortKey: "sk_country" }],
        values: () => valuesFor([], {}, { country: "" }),
      },
      {
        name: "address",
        fields: [
          ...coreFields(),
          { type: "address", label: "Street", required: true, enabled: true, step: 1, sortKey: "sk_addr" },
          { type: "country", label: "Country", required: true, enabled: true, step: 1, sortKey: "sk_country" },
        ],
        values: () => valuesFor([], {}, { address: "", country: "US" }),
      },
      {
        name: "phone with advanced rule",
        fields: [
          ...coreFields(),
          {
            type: "phone",
            label: "Phone",
            required: true,
            enabled: true,
            step: 1,
            sortKey: "sk_phone",
            validation: { version: 1, rules: [{ type: "maxLength", value: 30 }] },
          },
        ],
        values: () => valuesFor([], {}, { phone: "" }),
      },
      {
        name: "email with advanced rule",
        fields: coreFields({ email: { validation: { version: 1, rules: [{ type: "maxLength", value: 120 }] } } }),
        values: () => valuesFor([], {}, { email: "" }),
      },
    ];
    for (const c of cases) {
      const result = run(c.fields, c.values(c.fields));
      assert.equal(result.ok, false, c.name);
      assert.equal(statusOf(result, "required"), "failed", `${c.name}: ${JSON.stringify(result.categories)}`);
      assert.notEqual(statusOf(result, "advanced"), "failed", `${c.name}: ${JSON.stringify(result.categories)}`);
      assert.ok(
        result.issues.every((i) => i.category === "required"),
        `${c.name}: ${JSON.stringify(result.issues)}`,
      );
      const perField = new Map();
      for (const i of result.issues) perField.set(i.field, (perField.get(i.field) || 0) + 1);
      assert.ok([...perField.values()].every((n) => n === 1), `${c.name}: duplicate issues ${JSON.stringify(result.issues)}`);
    }
  });

  test("22.4 address provided without a country is a required failure, never an unclassified issue", () => {
    const fields = [
      ...coreFields(),
      { type: "address", label: "Street", required: false, enabled: true, step: 1, sortKey: "sk_addr" },
      { type: "country", label: "Country", required: false, enabled: true, step: 1, sortKey: "sk_country" },
    ];
    const result = run(fields, valuesFor([], {}, { address: "1 Main St", country: "" }));
    assert.equal(result.ok, false);
    assert.equal(statusOf(result, "required"), "failed", JSON.stringify(result.categories));
    for (const issue of result.issues) {
      assert.ok(["required", "validation", "format", "option"].includes(issue.category), JSON.stringify(issue));
    }
  });

  test("22.5 required file upload: missing file fails Required fields; simulated file metadata satisfies it", () => {
    const file = {
      type: "file_upload",
      label: "Resale certificate",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "sk_cert",
      translationKey: "custom_field_resalecert4",
      maxFileCount: 1,
      maxFileSizeMb: 5,
    };
    const fields = [...coreFields(), file];
    const missing = run(fields, valuesFor([], {}));
    assert.equal(statusOf(missing, "required"), "failed", JSON.stringify(missing.categories));
    assert.notEqual(statusOf(missing, "advanced"), "failed");
    assert.equal(statusOf(missing, "files"), "failed");

    const attached = run(fields, valuesFor([], {}), {
      fileMeta: [{ fieldKey: "sk_cert", files: [{ name: "cert.pdf", size: 2048, type: "application/pdf" }] }],
    });
    assert.equal(statusOf(attached, "required"), "passed", JSON.stringify(attached.categories));
    assert.equal(statusOf(attached, "files"), "simulated");
    assert.equal(attached.ok, true, JSON.stringify(attached.issues));
  });

  test("22.6 minimum checkbox selection rules: field minimum is Required, advanced rules are Advanced", () => {
    const basicMin = conditionalCheckbox({ conditionalLogic: undefined, minRequired: 2 });
    let fields = [...coreFields(), basicMin];
    let result = run(fields, valuesFor(fields, { sk_interests: JSON.stringify(["Hardware"]) }));
    assert.equal(statusOf(result, "required"), "failed", JSON.stringify(result.categories));
    assert.notEqual(statusOf(result, "advanced"), "failed");

    const advancedMin = conditionalCheckbox({
      conditionalLogic: undefined,
      required: false,
      validation: { version: 1, rules: [{ type: "minSelections", value: 2 }] },
    });
    fields = [...coreFields(), advancedMin];
    result = run(fields, valuesFor(fields, { sk_interests: JSON.stringify(["Hardware"]) }));
    assert.equal(statusOf(result, "required"), "passed", JSON.stringify(result.categories));
    assert.equal(statusOf(result, "advanced"), "failed", JSON.stringify(result.categories));

    const advancedMax = conditionalCheckbox({
      conditionalLogic: undefined,
      validation: { version: 1, rules: [{ type: "maxSelections", value: 1 }] },
    });
    fields = [...coreFields(), advancedMax];
    result = run(fields, valuesFor(fields, { sk_interests: JSON.stringify(["Hardware", "Software"]) }));
    assert.equal(statusOf(result, "required"), "passed", JSON.stringify(result.categories));
    assert.equal(statusOf(result, "advanced"), "failed", JSON.stringify(result.categories));
  });

  test("22.7 conditionally hidden required fields never generate required errors", () => {
    const fields = conditionalForm();
    const result = run(fields, valuesFor(fields, { sk_biz: "Option 1", sk_interests: "" }));
    assert.equal(result.visibility.sk_interests, false);
    assert.equal(result.issues.length, 0, JSON.stringify(result.issues));
    assert.equal(statusOf(result, "required"), "passed");
    assert.notEqual(statusOf(result, "advanced"), "failed");
    assert.equal(result.ok, true);
  });

  test("22.8 advanced validation failure only reports Advanced validation: Failed", () => {
    const fields = conditionalForm([ADV_TEXT]);
    const result = run(
      fields,
      valuesFor(fields, { sk_biz: "Option 2", sk_interests: JSON.stringify(["Hardware"]), sk_code: "ab" }),
    );
    assert.equal(result.ok, false);
    assert.equal(statusOf(result, "required"), "passed", JSON.stringify(result.categories));
    assert.equal(statusOf(result, "advanced"), "failed", JSON.stringify(result.categories));
    const { rows, ui } = renderSummaryRows(result);
    assert.equal(rows.required.text, ui.testStatusPassed);
    assert.equal(rows.advanced.text, ui.testStatusFailed);
  });

  test("22.9 required and advanced failures together report both as Failed", () => {
    const fields = conditionalForm([ADV_TEXT]);
    const result = run(fields, valuesFor(fields, { sk_biz: "Option 2", sk_interests: "", sk_code: "ab" }));
    assert.equal(statusOf(result, "required"), "failed", JSON.stringify(result.categories));
    assert.equal(statusOf(result, "advanced"), "failed", JSON.stringify(result.categories));
    const { rows, ui } = renderSummaryRows(result);
    assert.equal(rows.required.text, ui.testStatusFailed);
    assert.equal(rows.advanced.text, ui.testStatusFailed);
  });

  test("22.10 successful validation reports Passed for both, and the summary updates after correction", () => {
    const fields = conditionalForm([ADV_TEXT]);
    const failing = run(fields, valuesFor(fields, { sk_biz: "Option 2", sk_interests: "", sk_code: "ab" }));
    const corrected = run(
      fields,
      valuesFor(fields, { sk_biz: "Option 2", sk_interests: JSON.stringify(["Software"]), sk_code: "ACC-12345" }),
    );
    assert.equal(corrected.ok, true, JSON.stringify(corrected.issues));
    assert.equal(statusOf(corrected, "required"), "passed");
    assert.equal(statusOf(corrected, "advanced"), "passed");
    const before = renderSummaryRows(failing);
    const after = renderSummaryRows(corrected);
    assert.equal(before.rows.required.text, before.ui.testStatusFailed);
    assert.equal(after.rows.required.text, after.ui.testStatusPassed);
    assert.equal(after.rows.advanced.text, after.ui.testStatusPassed);
    assert.match(after.html, new RegExp(`>${after.ui.testPassed}</s-badge>`));
  });

  test("22.11 categories that were not evaluated never report Passed", () => {
    // No applicable required fields and no submitted values → nothing evaluated.
    const optionalOnly = coreFields({
      first_name: { required: false },
      last_name: { required: false },
      email: { required: false },
    });
    let result = run(optionalOnly, { email: "", firstName: "", lastName: "", customFields: {} });
    assert.equal(statusOf(result, "required"), "not_tested", JSON.stringify(result.categories));
    assert.equal(statusOf(result, "advanced"), "not_tested", JSON.stringify(result.categories));
    let { rows, ui } = renderSummaryRows(result);
    assert.equal(rows.required.text, ui.testStatusNotApplicable);
    assert.equal(rows.advanced.text, ui.testStatusNotApplicable);

    // Advanced rules on a field whose required value is missing were skipped → Not tested.
    const fields = conditionalForm().map((f) =>
      f.sortKey === "sk_interests"
        ? { ...f, validation: { version: 1, rules: [{ type: "maxSelections", value: 2 }] } }
        : f,
    );
    result = run(fields, valuesFor(fields, { sk_biz: "Option 2", sk_interests: "" }));
    assert.equal(statusOf(result, "required"), "failed");
    assert.equal(statusOf(result, "advanced"), "not_tested", JSON.stringify(result.categories));
    assert.equal(cat(result, "advanced").reason, "blocked");
    ({ rows, ui } = renderSummaryRows(result));
    assert.equal(rows.advanced.text, ui.testStatusNotTested);

    // Approval / Flow blocked by failed validation use a structured reason, not message text.
    assert.equal(cat(result, "approval").reason, "blocked");
    assert.equal(cat(result, "flow").reason, "blocked");
    assert.equal(rows.approval.text, ui.testStatusNotTested);
    const modalSrc = read("app/components/TestRegistrationModal.tsx");
    assert.doesNotMatch(modalSrc, /validation failed\/i/);
  });

  test("22.12 classification is identical in all eight languages and ignores translated message text", () => {
    const REQUIRED_TEXT = {
      en: "This field is required.",
      fr: "Ce champ est obligatoire.",
      de: "Dieses Feld ist erforderlich.",
      es: "Este campo es obligatorio.",
      it: "Questo campo è obbligatorio.",
      nl: "Dit veld is verplicht.",
      pl: "To pole jest wymagane.",
      pt: "Este campo é obrigatório.",
    };
    for (const lang of LANGS) {
      const ui = uiMod.getFormBuilderAdminUiStrings(lang);
      assert.ok(ui.testStatusFailed && ui.testStatusNotTested, lang);
      // Checkbox custom message and advanced text custom message both read like "required" in `lang`.
      const fields = [
        ...coreFields(),
        RADIO,
        conditionalCheckbox({
          validation: { version: 1, rules: [{ type: "maxSelections", value: 3 }], errorMessage: REQUIRED_TEXT[lang] },
        }),
        { ...ADV_TEXT, validation: { ...ADV_TEXT.validation, errorMessage: REQUIRED_TEXT[lang] } },
      ];
      const reqOnly = run(fields, valuesFor(fields, { sk_biz: "Option 2", sk_interests: "", sk_code: "ACCT-1" }));
      const advOnly = run(
        fields,
        valuesFor(fields, { sk_biz: "Option 2", sk_interests: JSON.stringify(["Hardware"]), sk_code: "ab" }),
      );
      assert.equal(statusOf(reqOnly, "required"), "failed", `${lang}: ${JSON.stringify(reqOnly.categories)}`);
      assert.notEqual(statusOf(reqOnly, "advanced"), "failed", `${lang}: ${JSON.stringify(reqOnly.categories)}`);
      assert.equal(statusOf(advOnly, "required"), "passed", `${lang}: ${JSON.stringify(advOnly.categories)}`);
      assert.equal(statusOf(advOnly, "advanced"), "failed", `${lang}: ${JSON.stringify(advOnly.categories)}`);

      const r1 = renderSummaryRows(reqOnly, lang);
      assert.deepEqual(r1.rows.required, { tone: "critical", text: ui.testStatusFailed }, lang);
      assert.notEqual(r1.rows.advanced.text, ui.testStatusFailed, lang);
      const r2 = renderSummaryRows(advOnly, lang);
      assert.deepEqual(r2.rows.required, { tone: "success", text: ui.testStatusPassed }, lang);
      assert.deepEqual(r2.rows.advanced, { tone: "critical", text: ui.testStatusFailed }, lang);
      assert.ok(ui.testSimulateFileUpload && ui.testSimulateFileUpload.trim(), `${lang}: testSimulateFileUpload`);
    }
  });

  test("22.13 unsaved draft and saved configuration produce identical validation summaries", () => {
    const fields = conditionalForm([ADV_TEXT]);
    const savedFields = JSON.parse(JSON.stringify(fields));
    const scenarios = [
      { sk_biz: "Option 2", sk_interests: "" },
      { sk_biz: "Option 2", sk_interests: JSON.stringify(["Hardware"]), sk_code: "ab" },
      { sk_biz: "Option 1", sk_interests: "" },
      { sk_biz: "Option 2", sk_interests: JSON.stringify(["Hardware"]), sk_code: "ACCT-99" },
    ];
    for (const s of scenarios) {
      const draft = run(fields, valuesFor(fields, s), { source: "draft" });
      const saved = run(savedFields, valuesFor(savedFields, s), { source: "saved" });
      const pick = (r) =>
        r.categories
          .filter((c) => c.id !== "config")
          .map((c) => ({ id: c.id, status: c.status, reason: c.reason ?? null, detail: c.detail }));
      assert.deepEqual(pick(saved), pick(draft), JSON.stringify(s));
      assert.deepEqual(saved.issues, draft.issues);
      assert.equal(saved.ok, draft.ok);
    }
    const route = read("app/routes/app.api.test-registration.tsx");
    assert.match(route, /fileMeta/);
    assert.match(route, /categories: result\.categories/);
  });

  test("22.14 all 26 field types: empty required values are classified as Required, never Advanced", () => {
    const RULE_FOR = {
      first_name: { type: "maxLength", value: 80 },
      last_name: { type: "maxLength", value: 80 },
      email: { type: "maxLength", value: 120 },
      phone: { type: "maxLength", value: 30 },
      company: { type: "maxLength", value: 120 },
      company_id: { type: "maxLength", value: 60 },
      tax_id: { type: "maxLength", value: 60 },
      address: { type: "maxLength", value: 200 },
      address2: { type: "maxLength", value: 200 },
      city: { type: "maxLength", value: 100 },
      state: { type: "maxLength", value: 100 },
      zip_code: { type: "maxLength", value: 20 },
      country: { type: "allowedOptions" },
      text: { type: "maxLength", value: 200 },
      textarea: { type: "maxLength", value: 2000 },
      number: { type: "maxValue", value: 1000000 },
      date: { type: "maxDate", value: "2100-01-01" },
      url: { type: "maxLength", value: 500 },
      dropdown: { type: "allowedOptions" },
      radio: { type: "allowedOptions" },
      checkbox: { type: "maxSelections", value: 3 },
    };
    const CORE_BUILTIN = {
      first_name: "firstName",
      last_name: "lastName",
      email: "email",
      phone: "phone",
      company: "company",
      company_id: "companyId",
      tax_id: "taxId",
      address: "address",
      address2: "address2",
      city: "city",
      state: "state",
      zip_code: "zipCode",
      country: "country",
    };
    const ALL_TYPES = [
      "heading", "first_name", "last_name", "email", "password", "phone", "company", "company_id",
      "tax_id", "address", "address2", "city", "state", "zip_code", "country", "text", "textarea",
      "number", "date", "url", "dropdown", "checkbox", "radio", "file_upload", "newsletter",
      "company_tax_information",
    ];
    assert.equal(new Set(ALL_TYPES).size, 26);
    let withAdvancedRule = 0;

    for (const type of ALL_TYPES) {
      const target = {
        type,
        label: `Target ${type}`,
        required: true,
        enabled: true,
        step: 1,
        sortKey: `sk_t_${type}`,
      };
      if (!CORE_BUILTIN[type] && type !== "password" && type !== "heading") {
        target.translationKey = `custom_field_${type.replace(/_/g, "")}`.padEnd(25, "0").slice(0, 25);
      }
      if (["dropdown", "radio", "checkbox"].includes(type)) target.options = ["Alpha", "Beta", "Gamma"];
      if (type === "newsletter") target.newsletterChannels = { email: true, sms: false, whatsapp: false };
      if (type === "company_tax_information") {
        target.companyTaxInformation = {
          showCompany: false,
          address: { enabled: false, showAllCountries: true },
          countries: [
            { countryCode: "IE", fields: [{ id: "ie_cro", key: "cro_number", label: "CRO Number", type: "text", required: true }] },
          ],
        };
      }
      const rule = RULE_FOR[type];
      if (rule) {
        assert.ok(fieldValMod.ruleTypesForFieldType(type).includes(rule.type), `${type} supports ${rule.type}`);
        target.validation = { version: 1, rules: [rule] };
        assert.deepEqual(fieldValMod.validateFieldValidationConfigs([target]), [], `${type} rule config must be valid`);
        withAdvancedRule += 1;
      }

      const isCoreName = ["first_name", "last_name", "email"].includes(type);
      const fields = isCoreName
        ? coreFields({ [type]: { validation: target.validation } })
        : [...coreFields(), target];
      const builtins = {};
      if (isCoreName) builtins[CORE_BUILTIN[type]] = "";
      else if (CORE_BUILTIN[type]) builtins[CORE_BUILTIN[type]] = "";
      if (["address", "address2", "city", "state", "zip_code"].includes(type)) builtins.country = "US";
      if (type === "company_tax_information") builtins.country = "IE";
      const values = valuesFor(fields, { [condKeyOf(target)]: type === "newsletter" ? "[]" : "" }, builtins);

      const pure = regValMod.validateRegistrationSubmissionPure(fields, values, { allowPassword: true });
      if (type === "heading") {
        assert.equal(pure.ok, true, `heading: ${JSON.stringify(pure.issues)}`);
        continue;
      }
      assert.equal(pure.ok, false, `${type} empty required must fail`);
      assert.ok(
        pure.issues.every((i) => i.category === "required"),
        `${type}: every issue must be 'required', got ${JSON.stringify(pure.issues)}`,
      );

      if (type === "password") continue; // Test Registration never collects passwords.
      const result = testModeMod.runTestRegistration({
        fields,
        formType: "company",
        source: "draft",
        merchantPlan: "premium",
        approvalMode: "manual",
        values,
      });
      assert.equal(statusOf(result, "required"), "failed", `${type}: ${JSON.stringify(result.categories)}`);
      assert.notEqual(statusOf(result, "advanced"), "failed", `${type}: ${JSON.stringify(result.categories)}`);
    }
    assert.ok(withAdvancedRule >= 20, `advanced-rule coverage: ${withAdvancedRule}`);
  });

  test("22.15 Test Registration modal renders a metadata-only file simulation control", () => {
    const fields = [
      ...coreFields(),
      { type: "file_upload", label: "Resale certificate", required: true, enabled: true, step: 1, sortKey: "sk_cert", translationKey: "custom_field_resalecert4" },
    ];
    for (const lang of ["en", "de"]) {
      const ui = uiMod.getFormBuilderAdminUiStrings(lang);
      const html = renderToStaticMarkup(
        React.createElement(modalMod.TestRegistrationModal, {
          open: true,
          onClose: () => {},
          formId: null,
          formType: "wholesale",
          showProgressBar: false,
          draftFields: fields,
          isDirty: true,
          customerTags: "",
          adminUiLanguage: lang,
        }),
      );
      assert.ok(html.includes(ui.testSimulateFileUpload), `${lang}: simulated upload toggle missing`);
    }
    const modalSrc = read("app/components/TestRegistrationModal.tsx");
    assert.match(modalSrc, /fileMeta/);
  });

  test("22.16 summary titles and details render in all eight languages without English fallback", () => {
    const en = trMod.getTestRegistrationUiStrings("en");
    const fields = [
      ...conditionalForm([ADV_TEXT]),
      { type: "file_upload", label: "Resale certificate", required: true, enabled: true, step: 1, sortKey: "sk_cert", translationKey: "custom_field_resalecert4" },
    ];
    const scenarios = [
      run(fields, valuesFor(fields, { sk_biz: "Option 2", sk_interests: "", sk_code: "ab" })),
      run(
        fields,
        valuesFor(fields, { sk_biz: "Option 2", sk_interests: JSON.stringify(["Hardware"]), sk_code: "ACCT-99" }),
        { fileMeta: [{ fieldKey: "sk_cert", files: [{ name: "test-document.pdf", size: 1024, type: "application/pdf" }] }], approvalMode: "auto" },
      ),
    ];
    for (const result of scenarios) {
      for (const c of result.categories) {
        assert.ok(c.detailKey in en.details, `${c.id}: unknown detailKey ${c.detailKey}`);
        assert.equal(c.label, en.categories[c.id], `${c.id}: English label comes from the dictionary`);
        assert.equal(c.detail, trMod.testRegistrationDetailText(en, c.detailKey, c.detailParams), c.id);
      }
    }
    assert.deepEqual(cat(scenarios[0], "required").detailParams, { fields: ["Product interests", "Resale certificate"] });
    assert.deepEqual(cat(scenarios[0], "advanced").detailParams, { fields: ["Account code"] });

    for (const lang of LANGS) {
      const tr = trMod.getTestRegistrationUiStrings(lang);
      for (const result of scenarios) {
        const { rows, html } = renderSummaryRows(result, lang);
        assert.equal(Object.keys(rows).length, result.categories.length, lang);
        for (const c of result.categories) {
          const localized = trMod.testRegistrationDetailText(tr, c.detailKey, c.detailParams);
          assert.ok(html.includes(localized.replace(/&/g, "&amp;")), `${lang}/${c.id}: localized detail missing`);
          if (lang !== "en") {
            assert.notEqual(tr.details[c.detailKey], en.details[c.detailKey], `${lang}/${c.detailKey} untranslated`);
            assert.ok(!html.includes(`>${c.label}<`), `${lang}/${c.id}: English title rendered`);
            assert.ok(!html.includes(c.detail), `${lang}/${c.id}: English detail rendered`);
          }
        }
        assert.match(html, /Product interests|Resale certificate|registration_submitted/, lang);
      }
    }
  });

  test("22.17 inline field errors, route errors and modal chrome are localized by code", () => {
    const en = trMod.getTestRegistrationUiStrings("en");
    const fields = conditionalForm([ADV_TEXT]);
    const result = run(fields, valuesFor(fields, { sk_biz: "Option 2", sk_interests: "", sk_code: "ab" }));
    const reqIssue = result.issues.find((i) => i.fieldKey === "sk_interests");
    const advIssue = result.issues.find((i) => i.fieldKey === "sk_code");
    assert.equal(reqIssue.code, "required");
    assert.equal(advIssue.code, "minLength");
    assert.equal(advIssue.custom, false);

    const custom = run(
      [...coreFields(), { ...ADV_TEXT, validation: { ...ADV_TEXT.validation, errorMessage: "Use your 5-digit code" } }],
      valuesFor([...coreFields(), ADV_TEXT], { sk_code: "ab" }),
    ).issues.find((i) => i.fieldKey === "sk_code");
    assert.equal(custom.custom, true);

    const modalSrc = read("app/components/TestRegistrationModal.tsx");
    for (const literal of ["Previous", "Next", "Close", "Select…", "No fields on this step.", "Test registration failed.", "Could not run test registration."]) {
      assert.ok(!modalSrc.includes(`>${literal}<`) && !modalSrc.includes(`\n              ${literal}\n`) && !modalSrc.includes(`"${literal}"`), `modal hardcodes "${literal}"`);
    }
    const route = read("app/routes/app.api.test-registration.tsx");
    const routeCodes = [...route.matchAll(/code: "([a-zA-Z]+)"/g)].map((m) => m[1]);
    assert.ok(routeCodes.length >= 10, `route error codes: ${routeCodes}`);

    for (const lang of LANGS) {
      const tr = trMod.getTestRegistrationUiStrings(lang);
      assert.equal(trMod.testRegistrationIssueMessage(tr, reqIssue), tr.issues.required, lang);
      assert.equal(trMod.testRegistrationIssueMessage(tr, advIssue), tr.issues.minLength, lang);
      assert.equal(trMod.testRegistrationIssueMessage(tr, { code: "safePattern" }), tr.issues.format, lang);
      assert.equal(trMod.testRegistrationIssueMessage(tr, { code: "unknownRule" }), tr.issues.invalidValue, lang);
      assert.equal(trMod.testRegistrationIssueMessage(tr, custom), "Use your 5-digit code", `${lang}: merchant text stays verbatim`);
      for (const code of routeCodes) {
        assert.ok(code in tr.errors, `${lang}: missing route error ${code}`);
        assert.equal(trMod.testRegistrationErrorMessage(tr, code), tr.errors[code]);
      }
      assert.equal(trMod.testRegistrationErrorMessage(tr, undefined), tr.modal.runFailed);
      if (lang !== "en") {
        for (const group of ["categories", "details", "issues", "errors", "modal"]) {
          for (const [key, text] of Object.entries(tr[group])) {
            assert.ok(text.trim(), `${lang}.${group}.${key} empty`);
            assert.notEqual(text, en[group][key], `${lang}.${group}.${key} untranslated`);
          }
        }
      }
      const html = renderToStaticMarkup(
        React.createElement(modalMod.TestRegistrationModal, {
          open: true,
          onClose: () => {},
          formId: null,
          formType: "wholesale",
          showProgressBar: false,
          draftFields: [...coreFields(), RADIO],
          isDirty: true,
          customerTags: "",
          adminUiLanguage: lang,
        }),
      );
      assert.ok(html.includes(tr.modal.close), `${lang}: close button`);
      assert.ok(html.includes(tr.modal.selectPlaceholder), `${lang}: select placeholder`);
    }
  });
});
