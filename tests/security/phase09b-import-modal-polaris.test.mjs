/**
 * Phase 09b — Native Polaris Import Form modal redesign.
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
  formatImportFileSize,
  isAcceptedImportJsonFile,
  validateImportFileClient,
} = await loadTsModule("app/lib/form-import-file.ts");

const {
  getFormConfigIoUiStrings,
  formatImportSelectedFileLabel,
} = await loadTsModule("app/lib/form-config-io-ui-i18n.ts");

const { PORTABLE_FORM_MAX_BYTES, APPROVEFY_FORM_SCHEMA_VERSION } = await loadTsModule(
  "app/lib/form-config-portable.ts",
);

const { normalizeImportedFormConfig } = await loadTsModule("app/lib/form-config-portable.ts");

test("import modal uses native s-modal size=base with action slots", () => {
  const modal = read("app/components/ImportFormModal.tsx");
  assert.match(modal, /<s-modal[\s\S]*size="base"/);
  assert.match(modal, /slot="primary-action"/);
  assert.match(modal, /slot="secondary-actions"/);
  assert.match(modal, /commandFor=\{MODAL_ID\}/);
  assert.match(modal, /command="--hide"/);
  assert.match(modal, /loading=\{importing\}/);
  assert.equal(/position:\s*fixed|transform:\s*translate|z-index:\s*\d{2,}/i.test(modal), false);
  assert.equal(/<input[\s\S]*type=["']file["']/.test(modal), false);
  assert.equal(/size="large-100"/.test(modal), false);
});

test("import modal uses official s-drop-zone JSON-only single file API", () => {
  const modal = read("app/components/ImportFormModal.tsx");
  assert.match(modal, /<s-drop-zone/);
  assert.match(modal, /accept="\.json,application\/json"/);
  assert.equal(/multiple(?:=\{?true\}?)?/.test(modal), false);
  assert.match(modal, /onChange=\{handleDropZoneChange\}/);
  assert.match(modal, /onDropRejected=\{handleDropRejected\}/);
  assert.match(modal, /error=\{dropZoneError/);
});

test("form-config route wires ImportFormModal without native file input", () => {
  const src = read("app/routes/app.form-config.tsx");
  assert.match(src, /import \{ ImportFormModal \}/);
  assert.match(src, /<ImportFormModal/);
  assert.match(src, /intent === "previewImport"/);
  assert.match(src, /intent === "importForm"/);
  assert.match(src, /importInFlightRef/);
  assert.match(src, /lastImportIdempotencyKeyRef/);
  assert.equal(/type=["']file["']/.test(src), false);
  assert.equal(/noFileSelected/.test(src), false);
  assert.equal(/id="import-form-modal"/.test(src), false);
});

test("client file helpers reject type/size and format human-readable sizes", () => {
  assert.equal(PORTABLE_FORM_MAX_BYTES, 512_000);
  assert.equal(formatImportFileSize(512), "512 B");
  assert.equal(formatImportFileSize(1536), "1.5 KB");
  assert.equal(formatImportFileSize(12 * 1024), "12 KB");

  const jsonOk = { name: "form.json", type: "application/json", size: 120 };
  const txt = { name: "form.txt", type: "text/plain", size: 120 };
  const huge = { name: "form.json", type: "application/json", size: PORTABLE_FORM_MAX_BYTES + 1 };

  assert.equal(isAcceptedImportJsonFile(jsonOk), true);
  assert.equal(isAcceptedImportJsonFile(txt), false);

  assert.equal(validateImportFileClient(jsonOk, PORTABLE_FORM_MAX_BYTES).ok, true);
  assert.equal(validateImportFileClient(txt, PORTABLE_FORM_MAX_BYTES).code, "type");
  assert.equal(validateImportFileClient(huge, PORTABLE_FORM_MAX_BYTES).code, "size");
  assert.equal(validateImportFileClient(null, PORTABLE_FORM_MAX_BYTES).code, "empty");
});

test("invalid JSON still fails server preview without enabling form", () => {
  const bad = normalizeImportedFormConfig("{not-json");
  assert.equal(bad.ok, false);
  assert.ok(Array.isArray(bad.errors) && bad.errors.length > 0);
});

test("cancel/reopen reset markers remain in modal + route", () => {
  const modal = read("app/components/ImportFormModal.tsx");
  const route = read("app/routes/app.form-config.tsx");
  assert.match(modal, /dz\.value = ""/);
  assert.match(modal, /handleClearSelection/);
  assert.match(route, /handleClearImportSelection/);
  assert.match(route, /setImportFileName\(""\)/);
  assert.match(route, /setImportFileSizeBytes\(null\)/);
  assert.match(route, /setImportPreview\(null\)/);
  assert.match(route, /setImportRawJson\(""\)/);
});

test("duplicate submission protection and loading states preserved", () => {
  const route = read("app/routes/app.form-config.tsx");
  const modal = read("app/components/ImportFormModal.tsx");
  assert.match(route, /if \(!importRawJson \|\| importInFlightRef\.current \|\| importingForm\) return/);
  assert.match(route, /intent === "importForm"/);
  assert.match(modal, /loading=\{importing\}/);
  assert.match(modal, /disabled=\{!canImport\}/);
  assert.match(modal, /if \(importing\) return/);
});

test("draft-only import semantics unchanged in portable server", () => {
  const portableServer = read("app/lib/form-config-portable.server.ts");
  assert.match(portableServer, /enabled:\s*false/);
  assert.match(portableServer, /isDefault:\s*false/);
  assert.equal(APPROVEFY_FORM_SCHEMA_VERSION, 1);
});

test("import modal i18n covers eight languages for redesign keys", () => {
  const langs = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];
  for (const lang of langs) {
    const ui = getFormConfigIoUiStrings(lang);
    assert.ok(ui.importFormModal.length > 0, lang);
    assert.ok(ui.importDescription.length > 0, lang);
    assert.ok(ui.importFormatMeta.length > 0, lang);
    assert.ok(ui.importDraftBanner.length > 0, lang);
    assert.ok(ui.importFileTypeRejected.length > 0, lang);
    assert.ok(ui.importFileTooLarge.length > 0, lang);
    assert.ok(ui.importRemoveFile.length > 0, lang);
    assert.ok(ui.importAsDraft.length > 0, lang);
    assert.ok(ui.piiWarning.length > 0, lang);
    assert.match(ui.importFormatMeta, /JSON/i);
    assert.match(ui.importFormatMeta, /512/);
  }
  assert.equal(
    formatImportSelectedFileLabel("{name} · {size}", "a.json", "12 KB"),
    "a.json · 12 KB",
  );
});

test("compact banner design markers — no oversized cyan info dump", () => {
  const modal = read("app/components/ImportFormModal.tsx");
  assert.match(modal, /tone="info"/);
  assert.match(modal, /\{ioUi\.importDraftBanner\}/);
  assert.match(modal, /\{ioUi\.piiWarning\}/);
  // Privacy warning is subdued text, not inside the info banner.
  const bannerBlock = modal.match(/<s-banner tone="info">([\s\S]*?)<\/s-banner>/);
  assert.ok(bannerBlock);
  assert.equal(/piiWarning/.test(bannerBlock[1]), false);
  assert.match(bannerBlock[1], /importDraftBanner/);
});

test("no storefront or migration churn from import modal redesign", () => {
  const modal = read("app/components/ImportFormModal.tsx");
  assert.equal(/extensions\/registration-form/i.test(modal), false);
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /import.?modal|polaris.?import/i.test(m)),
    false,
  );
});
