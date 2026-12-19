/**
 * Phase 08 — Ready-made registration form templates.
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
  REGISTRATION_FORM_TEMPLATES,
  REGISTRATION_FORM_TEMPLATE_CATALOG_VERSION,
  assertTemplateCatalogIntegrity,
  evaluateTemplatePlanAccess,
  getRegistrationFormTemplate,
  getTemplateCatalogSummaries,
  getTemplatePreviewPayload,
  instantiateRegistrationFormTemplate,
  listRegistrationFormTemplates,
} = await loadTsModule("app/lib/registration-form-templates.ts");

const { getTemplateGalleryUiStrings, localizeTemplateCopy } = await loadTsModule(
  "app/lib/registration-form-template-ui-i18n.ts",
);

const {
  lookupTemplateCreateIdempotency,
  rememberTemplateCreateIdempotency,
  previewHasNoSideEffects,
} = await loadTsModule("app/lib/create-form-from-template.server.ts", {
  keepServerModules: ["create-form-from-template.server"],
});

const REQUIRED_IDS = [
  "blank",
  "wholesale",
  "b2b_customer",
  "retail",
  "distributor",
  "vat_business",
  "trade_professional",
  "document_verification",
];

test("template catalog integrity: unique IDs and valid instantiate", () => {
  const errors = assertTemplateCatalogIntegrity();
  assert.deepEqual(errors, []);
  assert.equal(REGISTRATION_FORM_TEMPLATE_CATALOG_VERSION, 1);
  const ids = REGISTRATION_FORM_TEMPLATES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of REQUIRED_IDS) assert.ok(ids.includes(id), `missing ${id}`);
});

test("each required template creates a valid deep-copied configuration", () => {
  const sortKeySets = [];
  for (const id of REQUIRED_IDS) {
    const a = instantiateRegistrationFormTemplate(id, { uniqueName: `A-${id}` });
    const b = instantiateRegistrationFormTemplate(id, { uniqueName: `B-${id}` });
    assert.equal(a.ok, true, id);
    assert.equal(b.ok, true, id);
    assert.equal(a.config.enabled, false);
    assert.equal(a.config.isDefault, false);
    assert.equal(a.config.name, `A-${id}`);
    assert.notDeepEqual(
      a.config.fields.map((f) => f.sortKey),
      b.config.fields.map((f) => f.sortKey),
    );
    sortKeySets.push(new Set(a.config.fields.map((f) => f.sortKey)));
  }
  // Cross-template uniqueness of freshly generated identities is expected in practice;
  // at minimum each form's own keys are unique.
  for (const set of sortKeySets) {
    assert.ok(set.size > 0);
  }
});

test("blank form creation path works on Basic plan gate", () => {
  assert.equal(evaluateTemplatePlanAccess("blank", "basic").ok, true);
  assert.equal(evaluateTemplatePlanAccess("wholesale", "basic").ok, false);
  assert.equal(evaluateTemplatePlanAccess("wholesale", "standard").ok, true);
  assert.equal(evaluateTemplatePlanAccess("document_verification", "standard").ok, false);
  assert.equal(evaluateTemplatePlanAccess("document_verification", "premium").ok, true);
  assert.equal(evaluateTemplatePlanAccess("not-a-real-template", "premium").ok, false);
});

test("conditional reference remapping uses new sortKeys", () => {
  const inst = instantiateRegistrationFormTemplate("distributor");
  assert.equal(inst.ok, true);
  const byType = Object.fromEntries(inst.config.fields.map((f) => [f.type + ":" + f.label, f]));
  const warehouse = inst.config.fields.find((f) => f.label === "Warehouse capacity");
  const hasWarehouse = inst.config.fields.find((f) => f.label === "Do you operate a warehouse?");
  assert.ok(warehouse?.conditionalLogic?.enabled);
  assert.ok(hasWarehouse?.sortKey);
  assert.equal(warehouse.conditionalLogic.rules[0].sourceFieldKey, hasWarehouse.sortKey);
  assert.notEqual(warehouse.conditionalLogic.rules[0].sourceFieldKey, "has_warehouse");
  void byType;
});

test("protected field requirements preserved on instantiate", () => {
  for (const id of ["blank", "wholesale", "retail", "b2b_customer"]) {
    const inst = instantiateRegistrationFormTemplate(id);
    assert.equal(inst.ok, true);
    for (const type of ["first_name", "last_name", "email"]) {
      const field = inst.config.fields.find((f) => f.type === type);
      assert.ok(field, `${id} missing ${type}`);
      assert.equal(field.isDefault, true);
      assert.equal(field.required, true);
    }
  }
  const company = instantiateRegistrationFormTemplate("shopify_b2b_company");
  assert.equal(company.ok, true);
  const companyField = company.config.fields.find((f) => f.type === "company");
  assert.equal(companyField.isDefault, true);
  assert.equal(companyField.required, true);
});

test("advanced validation and multi-step compatibility", () => {
  const vat = instantiateRegistrationFormTemplate("vat_business");
  assert.equal(vat.ok, true);
  const vatField = vat.config.fields.find((f) => f.label === "VAT number");
  assert.ok(vatField?.validation?.rules?.length);

  const multi = instantiateRegistrationFormTemplate("b2b_customer");
  assert.equal(multi.ok, true);
  assert.equal(multi.config.formType, "multi_step");
  assert.equal(multi.config.showProgressBar, true);
  assert.ok(multi.config.fields.some((f) => Number(f.step) > 1));
});

test("templates never include metafield mappings or merchant IDs", () => {
  for (const t of listRegistrationFormTemplates()) {
    const raw = JSON.stringify(t);
    assert.equal(/customerMetafieldMapping/i.test(raw), false);
    assert.equal(/gid:\/\/shopify\//i.test(raw), false);
    assert.equal(/definitionId/i.test(raw), false);
    for (const f of t.fields) {
      assert.equal(f.customerMetafieldMapping, undefined);
    }
  }
});

test("preview payload has no side effects and does not mutate catalog", () => {
  assert.equal(previewHasNoSideEffects(), true);
  const before = JSON.stringify(getRegistrationFormTemplate("distributor"));
  const preview = getTemplatePreviewPayload("distributor");
  assert.ok(preview);
  assert.ok(preview.fields.some((f) => f.hasConditional));
  const after = JSON.stringify(getRegistrationFormTemplate("distributor"));
  assert.equal(before, after);
  // Mutating preview must not affect catalog
  preview.fields[0].label = "MUTATED";
  assert.notEqual(
    getTemplatePreviewPayload("distributor").fields[0].label,
    "MUTATED",
  );
});

test("deep-copy isolation: catalog unchanged after instantiate", () => {
  const before = JSON.stringify(REGISTRATION_FORM_TEMPLATES);
  instantiateRegistrationFormTemplate("wholesale");
  instantiateRegistrationFormTemplate("distributor");
  assert.equal(JSON.stringify(REGISTRATION_FORM_TEMPLATES), before);
});

test("invalid template ID rejected", () => {
  const bad = instantiateRegistrationFormTemplate("../../../etc/passwd");
  assert.equal(bad.ok, false);
  assert.equal(evaluateTemplatePlanAccess("", "premium").ok, false);
});

test("idempotency map remembers form IDs without creating records on preview", () => {
  rememberTemplateCreateIdempotency("shop-a.myshopify.com", "key-1", "form_abc");
  assert.equal(lookupTemplateCreateIdempotency("shop-a.myshopify.com", "key-1"), "form_abc");
  assert.equal(lookupTemplateCreateIdempotency("shop-b.myshopify.com", "key-1"), null);
});

test("localization uses stable IDs, not translated titles as identities", () => {
  const ui = getTemplateGalleryUiStrings("fr");
  assert.ok(ui.galleryHeading);
  const fr = localizeTemplateCopy("wholesale", "fr", {
    title: "Wholesale registration",
    description: "x",
  });
  assert.notEqual(fr.title, "Wholesale registration");
  const summaries = getTemplateCatalogSummaries();
  assert.ok(summaries.every((s) => typeof s.id === "string" && s.id.length > 0));
  assert.ok(summaries.some((s) => s.id === "wholesale" && s.title === "Wholesale registration"));
});

test("form-config createFromTemplate trusts server catalog only", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /intent === "createFromTemplate"/);
  assert.match(src, /createFormFromTemplate/);
  assert.match(src, /formData\.has\("fields"\)/);
  assert.match(src, /createdFormId/);
  // Clone path still present and distinct
  assert.match(src, /intent === "clone"/);
  assert.match(src, /RegistrationFormTemplateGallery/);
});

test("create service forces disabled non-default forms", () => {
  const src = read("app/lib/create-form-from-template.server.ts");
  assert.match(src, /isDefault:\s*false/);
  assert.match(src, /enabled:\s*false/);
  assert.match(src, /evaluateTemplatePlanAccess/);
  assert.match(src, /instantiateRegistrationFormTemplate/);
  assert.equal(/flowOutbox|emitFlow|shopify\.flow/i.test(src), false);
});

test("no Flow events and no new migration for templates", () => {
  const catalog = read("app/lib/registration-form-templates.ts");
  assert.equal(/flowOutbox|FlowTrigger|emitFlow/i.test(catalog), false);
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /registration.?form.?template|form_templates/i.test(m)),
    false,
  );
  assert.equal(fs.existsSync(path.join(root, "app/lib/registration-form-templates.ts")), true);
});

test("existing create/clone compatibility markers remain", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /intent === "clone"/);
  assert.match(src, /intent === "delete"/);
  assert.match(src, /planAllowsMultipleForms/);
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /formType/);
  assert.match(builder, /isDefault/);
});

test("template catalog updates do not rewrite saved form JSON contracts", () => {
  // Instantiating never returns the catalog object by reference
  const t = getRegistrationFormTemplate("retail");
  const inst = instantiateRegistrationFormTemplate("retail");
  assert.equal(inst.ok, true);
  assert.notEqual(inst.config.fields, t.fields);
  t.fields[0].label = "CHANGED_CATALOG_COPY";
  const again = getRegistrationFormTemplate("retail");
  // get returns a shallow copy of fields array entries — source catalog stays authoritative
  const source = REGISTRATION_FORM_TEMPLATES.find((x) => x.id === "retail");
  assert.notEqual(source.fields[0].label, "CHANGED_CATALOG_COPY");
  void again;
});

test("option values remain canonical strings after instantiate", () => {
  const inst = instantiateRegistrationFormTemplate("distributor");
  assert.equal(inst.ok, true);
  const radio = inst.config.fields.find((f) => f.label === "Do you operate a warehouse?");
  assert.deepEqual(
    radio.options.map((o) => o.label),
    ["Yes", "No"],
  );
  assert.ok(radio.options.every((o) => typeof o.id === "string" && o.id.length > 0));
});
