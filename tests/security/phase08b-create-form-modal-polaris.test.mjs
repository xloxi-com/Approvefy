/**
 * Phase 08b — Create Form template modal Polaris redesign.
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
  getTemplateGalleryUiStrings,
  localizeTemplateCategory,
} = await loadTsModule("app/lib/registration-form-template-ui-i18n.ts");

const { getTemplateCatalogSummaries, REGISTRATION_FORM_TEMPLATES } = await loadTsModule(
  "app/lib/registration-form-templates.ts",
);

test("create modal uses native s-modal size=large with footer cancel slot", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /id="create-form-modal"/);
  assert.match(src, /size="large"/);
  assert.equal(/create-form-modal[\s\S]*size="large-100"/.test(src), false);
  assert.match(src, /slot="secondary-actions"/);
  assert.match(src, /slot="primary-action"/);
  assert.match(src, /commandFor="create-form-modal"/);
  assert.match(src, /command="--hide"/);
  assert.match(src, /RegistrationFormTemplateGallery/);
  assert.equal(/position:\s*fixed|transform:\s*translate\(|z-index:\s*\d{2,}/i.test(src), false);
});

test("gallery uses search + category s-select row instead of category buttons", () => {
  const gallery = read("app/components/RegistrationFormTemplateGallery.tsx");
  assert.match(gallery, /<s-search-field/);
  assert.match(gallery, /<s-select/);
  assert.match(gallery, /name="templateCategory"/);
  assert.match(gallery, /<s-option/);
  assert.match(
    gallery,
    /gridTemplateColumns="@container \(inline-size > 420px\) 1fr 11rem, 1fr"/,
  );
});

test("gallery uses selectable Polaris card blocks without per-card action buttons", () => {
  const gallery = read("app/components/RegistrationFormTemplateGallery.tsx");
  assert.match(
    gallery,
    /gridTemplateColumns="@container \(inline-size > 540px\) 1fr 1fr, 1fr"/,
  );
  assert.match(gallery, /<s-clickable/);
  assert.match(gallery, /borderColor=\{selected \? "strong"/);
  assert.match(gallery, /background=\{selected \? "subdued"/);
  assert.match(gallery, /onSelect\(template\.id\)/);
  assert.match(gallery, /<s-badge/);
  assert.match(gallery, /<s-icon/);
  assert.match(gallery, /copy\.description/);
  // Per-card Preview / Create removed; footer owns actions.
  assert.equal(
    /variant="primary"[\s\S]{0,80}ui\.createFromTemplate/.test(gallery),
    false,
  );
  assert.equal(
    /variant="secondary"[\s\S]{0,80}ui\.previewTemplate/.test(gallery),
    false,
  );
  assert.equal(/name="registrationTemplate"/.test(gallery), false);
});

test("nine templates, search/filter/preview/plan gates remain wired", () => {
  assert.equal(REGISTRATION_FORM_TEMPLATES.length, 9);
  assert.equal(getTemplateCatalogSummaries().length, 9);
  const gallery = read("app/components/RegistrationFormTemplateGallery.tsx");
  assert.match(gallery, /evaluateTemplatePlanAccess/);
  assert.match(gallery, /previewId/);
  assert.match(gallery, /localizeTemplateCopy/);
  assert.match(gallery, /query\.trim\(\)/);
  assert.match(gallery, /category !== "all"/);
  assert.match(gallery, /basicBlocksNewForm/);
  assert.match(gallery, /onUpgrade/);
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /handleCreateFromTemplate/);
  assert.match(src, /setPreviewTemplateId/);
  assert.match(src, /selectedTemplateId/);
});

test("template gallery i18n includes categoryLabel across eight languages", () => {
  const langs = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];
  for (const lang of langs) {
    const ui = getTemplateGalleryUiStrings(lang);
    assert.ok(ui.categoryLabel.length > 0, lang);
    assert.ok(ui.searchPlaceholder.length > 0, lang);
    assert.ok(ui.createFromTemplate.length > 0, lang);
    assert.ok(ui.useThisTemplate.length > 0, lang);
    assert.ok(ui.customizeAfterCreate.length > 0, lang);
    assert.ok(ui.previewStepLabel.includes("{n}"), lang);
    assert.equal(localizeTemplateCategory("all", ui), ui.categoryAll);
    assert.equal(localizeTemplateCategory("wholesale", ui), ui.categoryWholesale);
  }
});

test("no storefront or migration churn from create modal redesign", () => {
  const gallery = read("app/components/RegistrationFormTemplateGallery.tsx");
  assert.equal(/extensions\/registration-form/i.test(gallery), false);
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /create.?form.?modal|template.?gallery.?ui/i.test(m)),
    false,
  );
});
