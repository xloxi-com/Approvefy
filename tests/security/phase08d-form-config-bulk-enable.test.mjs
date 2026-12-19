/**
 * Phase 08d — Form configuration checkbox selection + bulk enable/disable.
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

const { getFormConfigUiStrings } = await loadTsModule("app/lib/form-config-ui-i18n.ts");

test("form list uses Polaris checkboxes and bulk actions dropdown menu", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /<s-checkbox/);
  assert.match(src, /selectAllFormsAria/);
  assert.match(src, /enableSelected/);
  assert.match(src, /disableSelected/);
  assert.match(src, /deleteSelected/);
  assert.match(src, /onBulkDeleteClick/);
  assert.match(src, /icon="delete"/);
  assert.match(src, /id="form-bulk-actions-menu"/);
  assert.match(src, /<s-menu/);
  assert.match(src, /commandFor="form-bulk-actions-menu"/);
  assert.match(src, /icon="chevron-down"/);
  assert.match(src, /clickDelegate=/);
  assert.match(src, /selectedIds/);
  assert.match(src, /onSetFormsEnabled/);
  assert.match(src, /readPolarisCheckboxChecked/);
  assert.equal(/slot="filters"/.test(src), false);
  // Primary column is Name (Polaris index-table alignment), Form ID is labeled.
  assert.match(src, /listSlot="primary"/);
  assert.match(src, /listSlot="labeled">\{ui\.colFormId\}/);
  assert.match(src, /listSlot="secondary">\{ui\.colStatus\}/);
  assert.match(src, /listSlot="inline">\{ui\.colActions\}/);
  assert.match(src, /direction="inline"[\s\S]*gap="small"[\s\S]*alignItems="center"/);
});

test("setFormsEnabled action updates status via revision and publishes snapshot", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /intent === "setFormsEnabled"/);
  assert.match(src, /updateFormConfigWithRevision/);
  assert.match(src, /publishStorefrontFormSnapshotSafe/);
  assert.match(src, /formsEnabledUpdated/);
  assert.match(src, /JSON\.parse\(String\(formData\.get\("formIds"\)/);
  assert.match(src, /slice\(0, 50\)/);
  assert.match(src, /allowedFormId/);
  assert.equal(/prisma\.formConfig\.updateMany/.test(src), false);
});

test("bulk delete accepts formIds and shows Delete in selection menu", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /intent === "delete"/);
  assert.match(src, /formData\.get\("formIds"\)/);
  assert.match(src, /id: \{ in: formIds \}/);
  assert.match(src, /deletedCount/);
  assert.match(src, /handleBulkDeleteClick/);
  assert.match(src, /deleteConfirmCount/);
});

test("bulk enable i18n present across eight admin languages", () => {
  for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const ui = getFormConfigUiStrings(lang);
    assert.ok(ui.enableSelected.length > 0, lang);
    assert.ok(ui.disableSelected.length > 0, lang);
    assert.ok(ui.deleteSelected.length > 0, lang);
    assert.ok(ui.selectedCount.includes("{count}"), lang);
    assert.ok(ui.formsEnabledToast.includes("{count}"), lang);
    assert.ok(ui.formsDeletedToast.includes("{count}"), lang);
    assert.ok(ui.deleteConfirmCount.includes("{count}"), lang);
    assert.ok(ui.selectAllFormsAria.length > 0, lang);
  }
});

test("no migration or dependency churn for bulk enable", () => {
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /bulk.?enable|setFormsEnabled/i.test(m)),
    false,
  );
});
