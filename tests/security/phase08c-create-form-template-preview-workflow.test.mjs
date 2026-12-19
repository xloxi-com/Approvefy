/**
 * Phase 08c — Create Form selectable templates + visual preview workflow.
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
  getTemplatePreviewPayload,
  REGISTRATION_FORM_TEMPLATES,
  evaluateTemplatePlanAccess,
} = await loadTsModule("app/lib/registration-form-templates.ts");

const { getTemplateGalleryUiStrings } = await loadTsModule(
  "app/lib/registration-form-template-ui-i18n.ts",
);

test("footer hosts Preview + Create form; preview hosts Back + Use this template", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /slot="primary-action"/);
  assert.match(src, /templateUi\.previewTemplate/);
  assert.match(src, /templateUi\.createFromTemplate/);
  assert.match(src, /templateUi\.backToGallery/);
  assert.match(src, /templateUi\.useThisTemplate/);
  assert.match(src, /setPreviewTemplateId\(selectedTemplateId\)/);
  assert.match(src, /setPreviewTemplateId\(null\)/);
  assert.match(src, /resetCreateModalState/);
});

test("modal reset restores blank selection and clears preview on hide/open", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /setSelectedTemplateId\("blank"\)/);
  assert.match(src, /setPreviewTemplateId\(null\)/);
  assert.match(src, /resetCreateModalState\(\)/);
  assert.match(src, /active=\{createModalOpen\}/);
  const gallery = read("app/components/RegistrationFormTemplateGallery.tsx");
  assert.match(gallery, /if \(!active\)/);
  assert.match(gallery, /setQuery\(""\)/);
  assert.match(gallery, /setCategory\("all"\)/);
});

test("visual preview renders Polaris field controls without raw keys/types", () => {
  const gallery = read("app/components/RegistrationFormTemplateGallery.tsx");
  assert.match(gallery, /VisualTemplatePreview/);
  assert.match(gallery, /<s-email-field/);
  assert.match(gallery, /<s-text-field/);
  assert.match(gallery, /<s-text-area/);
  assert.match(gallery, /<s-select/);
  assert.match(gallery, /<s-choice-list/);
  assert.match(gallery, /ui\.customizeAfterCreate/);
  assert.match(gallery, /ui\.previewStepLabel/);
  // Raw type/key must not be rendered as merchant-visible text nodes.
  assert.equal(/\{field\.type\}/.test(gallery), false);
  assert.equal(/>\s*\{field\.key\}\s*</.test(gallery), false);
  assert.equal(/ui\.previewFields/.test(gallery), false);
  assert.equal(/ui\.previewConditional/.test(gallery), false);
  assert.equal(/ui\.previewValidation/.test(gallery), false);
});

test("preview payload includes options/labels for visual controls without mutation", () => {
  const wholesale = getTemplatePreviewPayload("wholesale");
  assert.ok(wholesale);
  const businessType = wholesale.fields.find((f) => f.key === "business_type");
  assert.ok(businessType);
  assert.equal(businessType.type, "dropdown");
  assert.ok(Array.isArray(businessType.options));
  assert.ok(businessType.options.length >= 2);
  assert.equal(typeof businessType.label, "string");
  assert.ok(businessType.label.length > 0);
  assert.equal(typeof businessType.width, "string");

  const before = JSON.stringify(getTemplatePreviewPayload("b2b_customer"));
  const multi = getTemplatePreviewPayload("b2b_customer");
  assert.ok(multi);
  const steps = new Set(multi.fields.map((f) => f.step));
  assert.ok(steps.size >= 2, "multi-step template exposes step structure");
  multi.fields[0].label = "MUTATED";
  multi.fields[0].options.push("MUTATED_OPT");
  assert.equal(JSON.stringify(getTemplatePreviewPayload("b2b_customer")), before);
});

test("preview path never creates customers or persists registration data", () => {
  const gallery = read("app/components/RegistrationFormTemplateGallery.tsx");
  const src = read("app/routes/app.form-config.tsx");
  assert.equal(/createFormFromTemplate|createFormConfigWithRevision/.test(gallery), false);
  assert.equal(/approveCustomer|customersCreate|customerCreate/.test(gallery), false);
  assert.match(src, /intent", "createFromTemplate"/);
  // Preview only toggles local previewTemplateId — create remains the sole persistence path.
  assert.match(src, /setPreviewTemplateId/);
  assert.equal(/previewImport|importForm/.test(gallery), false);
});

test("plan restrictions still gate create while preview remains available", () => {
  assert.equal(evaluateTemplatePlanAccess("blank", "basic").ok, true);
  assert.equal(evaluateTemplatePlanAccess("wholesale", "basic").ok, false);
  assert.equal(evaluateTemplatePlanAccess("document_verification", "standard").ok, false);
  assert.equal(evaluateTemplatePlanAccess("document_verification", "premium").ok, true);

  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /createDisabled/);
  assert.match(src, /evaluateTemplatePlanAccess/);
  assert.match(src, /basicBlocksNewForm/);
  assert.equal(REGISTRATION_FORM_TEMPLATES.length, 9);
});

test("new forms remain disabled non-default via create service contract", () => {
  const service = read("app/lib/create-form-from-template.server.ts");
  assert.match(service, /isDefault:\s*false/);
  assert.match(service, /enabled:\s*false/);
  const catalog = read("app/lib/registration-form-templates.ts");
  assert.match(catalog, /enabled:\s*false/);
  assert.match(catalog, /isDefault:\s*false/);
});

test("i18n customize and use-template copy present in all admin languages", () => {
  for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const ui = getTemplateGalleryUiStrings(lang);
    assert.match(ui.customizeAfterCreate, /./);
    assert.match(ui.useThisTemplate, /./);
    assert.match(ui.previewStepLabel, /\{n\}/);
  }
});

test("no migration or dependency churn for preview workflow", () => {
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /template.?preview.?workflow|create.?form.?preview/i.test(m)),
    false,
  );
  const pkg = JSON.parse(read("package.json"));
  assert.equal(typeof pkg.dependencies?.["@shopify/polaris-web-components"], "undefined");
});
