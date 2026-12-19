import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

function exists(rel) {
  return fs.existsSync(path.join(REPO_ROOT, rel));
}

test("1. Legacy translate.server.ts is removed", () => {
  assert.equal(exists("app/lib/translate.server.ts"), false);
});

test("2. package.json has no api-translator dependency", () => {
  const pkg = JSON.parse(read("package.json"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.equal(deps["api-translator"], undefined);
  assert.doesNotMatch(read("package-lock.json"), /api-translator/);
});

test("3. Settings keeps manual save and does not restore legacy translate.server", () => {
  const src = read("app/routes/app.settings.tsx");
  assert.match(src, /intent === "saveTranslations"/);
  assert.match(src, /intent === "autoTranslate"/);
  assert.doesNotMatch(src, /translate\.server/);
  assert.doesNotMatch(src, /MyMemoryLimitError/);
  assert.doesNotMatch(src, /LibreTranslate/);
});

test("4. Form Builder no longer syncs translations after save", () => {
  const fb = read("app/routes/app.form-builder.tsx");
  assert.doesNotMatch(fb, /syncFormBuilderTranslationsAfterFormSave/);
  assert.ok(!fs.existsSync(path.join(REPO_ROOT, "app/lib/custom-field-translations.server.ts")));
  assert.match(read("app/lib/custom-field-translations.ts"), /newCustomFieldTranslationKey/);
  assert.match(read("app/lib/custom-field-translations.ts"), /collectCustomFieldTranslationEntries/);
});

test("5. Built-in translation catalogs and api.config locale resolution remain", () => {
  assert.match(read("app/lib/translations.server.ts"), /DEFAULT_TRANSLATIONS_EN/);
  assert.match(read("app/routes/api.config.tsx"), /resolveLanguagePack/);
  assert.match(read("app/routes/api.config.tsx"), /DEFAULT_TRANSLATIONS_EN/);
});
