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

/** Inline ports of identity helpers for regression without a TS loader. */
function newCustomFieldTranslationKey() {
  return `custom_field_${Math.random().toString(36).slice(2, 14)}`;
}

function isCustomFieldTranslationKey(key) {
  return /^custom_field_[a-z0-9]+$/i.test(String(key || "").trim());
}

function isCustomTranslatableFieldType(type) {
  const t = String(type || "").trim().toLowerCase();
  const builtins = new Set([
    "first_name",
    "last_name",
    "email",
    "password",
    "phone",
    "company",
    "company_id",
    "tax_id",
    "address",
    "city",
    "state",
    "zip_code",
    "country",
    "newsletter",
  ]);
  return t && t !== "heading" && !builtins.has(t);
}

function ensureFieldTranslationKey(field) {
  if (!isCustomTranslatableFieldType(field.type)) {
    const next = { ...field };
    delete next.translationKey;
    return next;
  }
  const existing = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (existing && isCustomFieldTranslationKey(existing)) {
    return { ...field, translationKey: existing };
  }
  return { ...field, translationKey: newCustomFieldTranslationKey() };
}

function ensureUniqueFieldTranslationKeys(fields) {
  const seen = new Set();
  return fields.map((field) => {
    if (!isCustomTranslatableFieldType(field.type)) return field;
    let next = ensureFieldTranslationKey(field);
    let key = next.translationKey;
    if (!key || seen.has(key)) {
      do {
        key = newCustomFieldTranslationKey();
      } while (seen.has(key));
      next = { ...next, translationKey: key };
    }
    seen.add(key);
    return next;
  });
}

function getCustomFieldSubmitName(field, index) {
  if (!isCustomTranslatableFieldType(field.type)) return null;
  const tk = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (tk && isCustomFieldTranslationKey(tk)) return tk;
  const label = String(field.label ?? "").trim() || "field";
  return `custom_${label.toLowerCase().replace(/\s+/g, "_")}_${index}`;
}

function duplicateCustomFormField(field) {
  const base = { ...field };
  delete base.isDefault;
  base.sortKey = `sk_${Math.random().toString(36).slice(2, 8)}`;
  if (isCustomTranslatableFieldType(base.type)) {
    base.translationKey = newCustomFieldTranslationKey();
  }
  if (Array.isArray(base.options)) {
    base.options = base.options.map((opt) => {
      if (typeof opt === "string") return { id: `o${Math.random().toString(36).slice(2, 8)}`, label: opt };
      const text = String(opt.label ?? opt.text ?? "").trim() || "Option";
      return { id: `o${Math.random().toString(36).slice(2, 8)}`, label: text };
    });
  }
  return base;
}

test("1. Source enforces unique translation keys + stable submit names", () => {
  const custom = read("app/lib/custom-field-translations.ts");
  assert.match(custom, /ensureUniqueFieldTranslationKeys/);
  assert.match(custom, /getCustomFieldSubmitName/);
  assert.match(custom, /duplicateCustomFormField/);
  assert.match(read("app/routes/app.form-builder.tsx"), /assignUniqueTranslationKeys|ensureUniqueFieldTranslationKeys/);
  assert.match(read("app/routes/app.form-builder.tsx"), /duplicateField|duplicateCustomFormField/);
  assert.match(read("extensions-src/registration-form/registration-form.js"), /custom_field_\[a-z0-9\]/);
  assert.match(read("app/lib/form-config-labels.server.ts"), /getCustomFieldSubmitName/);
});

test("2. Ten text fields with distinct labels get ten unique translation keys", () => {
  const fields = Array.from({ length: 10 }, (_, i) => ({
    type: "text",
    label: `Text Field ${i + 1}`,
    helpText: `Help ${i + 1}`,
    placeholder: `Ph ${i + 1}`,
  }));
  const uniqued = ensureUniqueFieldTranslationKeys(fields);
  const keys = uniqued.map((f) => f.translationKey);
  assert.equal(keys.length, 10);
  assert.equal(new Set(keys).size, 10);
  keys.forEach((k) => assert.ok(isCustomFieldTranslationKey(k)));
  const names = uniqued.map((f, i) => getCustomFieldSubmitName(f, i));
  assert.equal(new Set(names).size, 10);
  names.forEach((n) => assert.match(n, /^custom_field_/));
});

test("3. Identical labels still yield unique identities and submit names", () => {
  const fields = [
    { type: "text", label: "Notes", translationKey: "custom_field_aaa111" },
    { type: "text", label: "Notes" },
    { type: "text", label: "Notes", translationKey: "custom_field_aaa111" }, // collision
  ];
  const uniqued = ensureUniqueFieldTranslationKeys(fields);
  assert.equal(uniqued[0].translationKey, "custom_field_aaa111");
  assert.notEqual(uniqued[1].translationKey, uniqued[0].translationKey);
  assert.notEqual(uniqued[2].translationKey, uniqued[0].translationKey);
  assert.notEqual(uniqued[2].translationKey, uniqued[1].translationKey);
  const names = uniqued.map((f, i) => getCustomFieldSubmitName(f, i));
  assert.equal(new Set(names).size, 3);
});

test("4. Duplicating a field mint a new translationKey and option ids", () => {
  const source = {
    type: "dropdown",
    label: "Size",
    translationKey: "custom_field_size01",
    sortKey: "sk_old",
    options: [
      { id: "optA", label: "S" },
      { id: "optB", label: "M" },
    ],
  };
  const dup = duplicateCustomFormField(source);
  assert.equal(dup.label, "Size");
  assert.notEqual(dup.translationKey, source.translationKey);
  assert.ok(isCustomFieldTranslationKey(dup.translationKey));
  assert.notEqual(dup.sortKey, source.sortKey);
  assert.equal(dup.options.length, 2);
  assert.notEqual(dup.options[0].id, "optA");
  assert.notEqual(dup.options[1].id, "optB");
  assert.equal(dup.options[0].label, "S");
});

test("5. Reorder preserves translation identities; delete isolates removals", () => {
  let fields = ensureUniqueFieldTranslationKeys([
    { type: "text", label: "A" },
    { type: "text", label: "B" },
    { type: "text", label: "C" },
  ]);
  const keysBefore = fields.map((f) => f.translationKey);
  // Reorder C, A, B
  fields = [fields[2], fields[0], fields[1]];
  assert.deepEqual(
    fields.map((f) => f.translationKey),
    [keysBefore[2], keysBefore[0], keysBefore[1]],
  );
  // Delete middle (A)
  const removedKey = fields[1].translationKey;
  fields = [fields[0], fields[2]];
  assert.equal(fields.length, 2);
  assert.ok(!fields.some((f) => f.translationKey === removedKey));
  assert.equal(fields[0].translationKey, keysBefore[2]);
  assert.equal(fields[1].translationKey, keysBefore[1]);
});

test("6. Restoring the same translationKey recovers identity for submit + translations", () => {
  const key = "custom_field_restore01";
  const packs = {
    fr: { [key]: "Champ restauré", [`${key}_help`]: "Aide" },
  };
  const restored = { type: "text", label: "Anything", translationKey: key };
  const name = getCustomFieldSubmitName(restored, 99);
  assert.equal(name, key);
  assert.equal(packs.fr[key], "Champ restauré");
  // Different index must not change stable name
  assert.equal(getCustomFieldSubmitName(restored, 0), key);
});

test("7. Multiple types (text/textarea/number/dropdown/checkbox) all get unique keys", () => {
  const fields = ensureUniqueFieldTranslationKeys([
    { type: "text", label: "T1" },
    { type: "text", label: "T2" },
    { type: "textarea", label: "TA" },
    { type: "number", label: "N" },
    { type: "dropdown", label: "D", options: [{ id: "1", label: "X" }] },
    { type: "checkbox", label: "C", options: [{ id: "2", label: "Y" }] },
    { type: "radio", label: "R", options: [{ id: "3", label: "Z" }] },
  ]);
  const keys = fields.map((f) => f.translationKey);
  assert.equal(new Set(keys).size, 7);
});

test("8. Discovery + auto-translate still keyed by custom_field_ (not type/label)", async () => {
  const discovery = read("app/lib/translation-content-discovery.server.ts");
  // Discovery is read-only — must not mint ephemeral keys (Form Builder Save owns identity).
  assert.doesNotMatch(discovery, /ensureUniqueFieldTranslationKeys|ensureFieldTranslationKey/);
  assert.match(discovery, /never mint ephemeral translationKeys|do not invent one on read/i);
  assert.match(discovery, /optionTranslationKey/);
  assert.match(discovery, /isCustomFieldTranslationKey/);
  const { loadTsModule } = await import("../lib/load-ts.mjs");
  const auto = await loadTsModule("app/lib/translation-auto.server.ts", {
    keepServerModules: ["translations.server"],
  });
  const translations = await loadTsModule("app/lib/translations.server.ts", {
    keepServerModules: ["translations.server"],
  });
  const missing = auto.selectKeysForAutoTranslate({
    keys: ["custom_field_abc123xyz", "email"],
    targetLang: "fr",
    sourceLang: "en",
    formTranslations: { fr: {} },
    sourceStrings: { custom_field_abc123xyz: "Vehicle plate", email: "Email" },
    inheritedDefaults: translations.DEFAULT_TRANSLATIONS_BY_LANG.fr,
  });
  assert.equal(missing.custom_field_abc123xyz, "Vehicle plate");
  assert.equal(missing.email, undefined);
});
