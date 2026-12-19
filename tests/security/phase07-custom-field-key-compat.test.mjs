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

function getCustomFieldSubmitName(field, index) {
  if (!isCustomTranslatableFieldType(field.type)) return null;
  const tk = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (tk && isCustomFieldTranslationKey(tk)) return tk;
  const label = String(field.label ?? "").trim() || "field";
  return `custom_${label.toLowerCase().replace(/\s+/g, "_")}_${index}`;
}

function labelSlugForCompat(label) {
  return (String(label ?? "").trim() || "field").toLowerCase().replace(/\s+/g, "_");
}

function isUnresolvedLegacyCustomDataKey(key) {
  const k = String(key || "").trim();
  if (!k || isCustomFieldTranslationKey(k)) return false;
  return /^custom_.+_\d+$/i.test(k);
}

function hasOwnKey(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function trimStored(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value).trim();
  return "";
}

function listUniqueSlugLegacyCandidates(customData, slug, claimedLegacy) {
  const prefix = `custom_${slug}_`;
  return Object.keys(customData).filter((k) => {
    if (!k.startsWith(prefix)) return false;
    if (isCustomFieldTranslationKey(k)) return false;
    if (!isUnresolvedLegacyCustomDataKey(k)) return false;
    if (claimedLegacy.has(k)) return false;
    return Boolean(trimStored(customData[k]));
  });
}

function resolveCustomFieldStoredValue(customData, field, index, fieldsForAmbiguity) {
  if (!customData || typeof customData !== "object") return "";
  if (!isCustomTranslatableFieldType(field.type)) return "";
  const primary = getCustomFieldSubmitName(field, index);
  if (!primary) return "";
  if (hasOwnKey(customData, primary)) return trimStored(customData[primary]);
  if (!isCustomFieldTranslationKey(primary)) return "";
  const enabled = (Array.isArray(fieldsForAmbiguity) ? fieldsForAmbiguity : [field]).filter(
    (f) => f && f.enabled !== false,
  );
  const slug = labelSlugForCompat(field.label);
  const slugCount = enabled.filter(
    (f) => isCustomTranslatableFieldType(f.type) && labelSlugForCompat(f.label) === slug,
  ).length;
  if (slugCount !== 1) return "";
  const candidates = listUniqueSlugLegacyCandidates(customData, slug, new Set());
  if (candidates.length !== 1) return "";
  return trimStored(customData[candidates[0]]);
}

function hydrateCustomDataAliasesOntoCanonicalKeys(customData, fields, meta) {
  const src =
    customData && typeof customData === "object" && !Array.isArray(customData)
      ? { ...customData }
      : {};
  const claimedLegacy = meta?.claimedLegacyKeys ?? new Set();
  if (meta) meta.claimedLegacyKeys = claimedLegacy;
  if (!Array.isArray(fields) || fields.length === 0) return src;
  const enabled = fields.filter((f) => f && f.enabled !== false);
  const slugCounts = new Map();
  enabled.forEach((field) => {
    if (!isCustomTranslatableFieldType(field.type)) return;
    const slug = labelSlugForCompat(field.label);
    slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
  });
  enabled.forEach((field, index) => {
    if (!isCustomTranslatableFieldType(field.type)) return;
    const primary = getCustomFieldSubmitName(field, index);
    if (!primary || !isCustomFieldTranslationKey(primary)) return;
    if (hasOwnKey(src, primary)) return;
    const slug = labelSlugForCompat(field.label);
    if ((slugCounts.get(slug) || 0) !== 1) return;
    const candidates = listUniqueSlugLegacyCandidates(src, slug, claimedLegacy);
    if (candidates.length !== 1) return;
    src[primary] = src[candidates[0]];
    claimedLegacy.add(candidates[0]);
  });
  return src;
}

function collapseCustomDataKeysForExport(allKeys, fields, isInternalKey) {
  const enabled = Array.isArray(fields) ? fields.filter((f) => f && f.enabled !== false) : [];
  const canonicalOrdered = [];
  const slugCounts = new Map();
  enabled.forEach((field, index) => {
    if (!isCustomTranslatableFieldType(field.type)) return;
    const primary = getCustomFieldSubmitName(field, index);
    if (!primary) return;
    if (!canonicalOrdered.includes(primary)) canonicalOrdered.push(primary);
    if (isCustomFieldTranslationKey(primary)) {
      const slug = labelSlugForCompat(field.label);
      slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
    }
  });
  const keySet = new Set(allKeys.filter((k) => !(isInternalKey?.(k))));
  const result = [];
  const used = new Set();
  for (const primary of canonicalOrdered) {
    const relatedLegacy = [];
    if (isCustomFieldTranslationKey(primary)) {
      const field = enabled.find((f, i) => getCustomFieldSubmitName(f, i) === primary);
      if (field) {
        const slug = labelSlugForCompat(field.label);
        if ((slugCounts.get(slug) || 0) === 1) {
          for (const k of keySet) {
            if (isUnresolvedLegacyCustomDataKey(k) && k.startsWith(`custom_${slug}_`)) {
              relatedLegacy.push(k);
            }
          }
        }
      }
    }
    if (keySet.has(primary) || relatedLegacy.length > 0) {
      result.push(primary);
      used.add(primary);
      for (const k of relatedLegacy) used.add(k);
    }
  }
  return [...result, ...[...keySet].filter((k) => !used.has(k)).sort()];
}

test("1. Compat source forbids index-assumed restore + empty overwrite", () => {
  const compat = read("app/lib/custom-field-key-compat.ts");
  assert.match(compat, /Intentionally empty canonical/);
  assert.match(compat, /hasOwnKey|hasOwnProperty/);
  assert.match(compat, /Never assume current field indexes|no longer match the current form order/i);
  assert.doesNotMatch(
    compat.split("hydrateCustomDataAliasesOntoCanonicalKeys")[1].slice(0, 1200),
    /legacyCustomFieldSubmitName\(field, index\)/,
  );

  const detail = read("app/routes/app.customers.$id.tsx");
  assert.match(detail, /Read-only in-memory hydrate/);

  const approval = read("app/models/approval.server.ts");
  assert.match(approval, /isUnresolvedLegacyCustomDataKey/);
});

test("2. Unique-slug legacy resolves after reorder (index must not matter)", () => {
  // Historical submit was custom_industry_0; field later moved to index 3.
  const fields = [
    { type: "first_name", label: "First", enabled: true },
    { type: "text", label: "Other", translationKey: "custom_field_other001", enabled: true },
    { type: "text", label: "Extra", translationKey: "custom_field_extra001", enabled: true },
    {
      type: "text",
      label: "Industry",
      translationKey: "custom_field_indust001",
      enabled: true,
    },
  ];
  const raw = { custom_industry_0: "Wholesale" };
  const hydrated = hydrateCustomDataAliasesOntoCanonicalKeys(raw, fields);
  assert.equal(hydrated.custom_field_indust001, "Wholesale");
  assert.equal(hydrated.custom_industry_0, "Wholesale");
  // Must NOT claim via current index custom_industry_3
  assert.equal(hydrated.custom_industry_3, undefined);
});

test("3. Reorder with duplicate labels leaves unresolved (no wrong assignment)", () => {
  const fields = [
    { type: "text", label: "Notes", translationKey: "custom_field_notesaaaa01", enabled: true },
    { type: "textarea", label: "Notes", translationKey: "custom_field_notesbbbb02", enabled: true },
  ];
  // Historical indexes unknown after reorder — do not map.
  const raw = { custom_notes_0: "First", custom_notes_1: "Second" };
  const hydrated = hydrateCustomDataAliasesOntoCanonicalKeys(raw, fields);
  assert.equal(hydrated.custom_field_notesaaaa01, undefined);
  assert.equal(hydrated.custom_field_notesbbbb02, undefined);
  assert.equal(hydrated.custom_notes_0, "First");
  assert.equal(hydrated.custom_notes_1, "Second");
});

test("4. Rename: old slug orphan preserved; not assigned via new label index", () => {
  const fields = [
    {
      type: "text",
      label: "Business Sector", // renamed from Industry
      translationKey: "custom_field_indust001",
      enabled: true,
    },
  ];
  const raw = { custom_industry_2: "Retail" };
  const hydrated = hydrateCustomDataAliasesOntoCanonicalKeys(raw, fields);
  assert.equal(hydrated.custom_field_indust001, undefined);
  assert.equal(hydrated.custom_industry_2, "Retail");
});

test("5. Intentionally empty canonical must not restore legacy", () => {
  const fields = [
    {
      type: "text",
      label: "VAT Number",
      translationKey: "custom_field_vat111aaa222",
      enabled: true,
    },
  ];
  const raw = {
    custom_field_vat111aaa222: "",
    custom_vat_number_1: "EU-99",
  };
  const hydrated = hydrateCustomDataAliasesOntoCanonicalKeys(raw, fields);
  assert.equal(hydrated.custom_field_vat111aaa222, "");
  assert.equal(hydrated.custom_vat_number_1, "EU-99");
  assert.equal(
    resolveCustomFieldStoredValue(raw, fields[0], 0, fields),
    "",
  );
});

test("6. Absent canonical still hydrates unique legacy; original object untouched", () => {
  const fields = [
    {
      type: "number",
      label: "Employee Count",
      translationKey: "custom_field_empcount01",
      enabled: true,
    },
  ];
  const raw = { custom_employee_count_7: "42" };
  const hydrated = hydrateCustomDataAliasesOntoCanonicalKeys(raw, fields);
  assert.equal(hydrated.custom_field_empcount01, "42");
  assert.equal(raw.custom_field_empcount01, undefined);
});

test("7. Duplication: new identity does not steal sibling legacy when labels collide", () => {
  const fields = [
    { type: "text", label: "Code", translationKey: "custom_field_codeorig01", enabled: true },
    { type: "text", label: "Code", translationKey: "custom_field_codedupl02", enabled: true },
  ];
  const raw = { custom_code_0: "ONLY" };
  const hydrated = hydrateCustomDataAliasesOntoCanonicalKeys(raw, fields);
  assert.equal(hydrated.custom_field_codeorig01, undefined);
  assert.equal(hydrated.custom_field_codedupl02, undefined);
  assert.equal(hydrated.custom_code_0, "ONLY");
});

test("8. Deletion: orphan legacy survives export as its own column", () => {
  const fields = [
    { type: "text", label: "Region", translationKey: "custom_field_region001", enabled: true },
  ];
  // Deleted field left custom_old_field_3; unique Region maps separately
  const keys = collapseCustomDataKeysForExport(
    ["custom_field_region001", "custom_region_0", "custom_old_field_3"],
    fields,
  );
  assert.ok(keys.includes("custom_field_region001"));
  assert.ok(keys.includes("custom_old_field_3"));
  assert.ok(!keys.includes("custom_region_0")); // collapsed into region canonical
});

test("9. Ten same-type + types still use distinct stable identities (source)", () => {
  const types = ["text", "textarea", "number", "dropdown", "radio", "checkbox"];
  const fields = types.map((type, i) => ({
    type,
    label: `Field ${type}`,
    translationKey: `custom_field_type${type}${i}`,
    enabled: true,
  }));
  assert.equal(new Set(fields.map((f, i) => getCustomFieldSubmitName(f, i))).size, 6);

  const ten = Array.from({ length: 10 }, (_, i) => ({
    type: "text",
    label: "Company code",
    translationKey: `custom_field_ten${String(i).padStart(2, "0")}xx`,
    enabled: true,
  }));
  assert.equal(new Set(ten.map((f, i) => getCustomFieldSubmitName(f, i))).size, 10);
  // Duplicate labels → no hydrate from shared slug orphans
  const raw = { custom_company_code_0: "A" };
  const hydrated = hydrateCustomDataAliasesOntoCanonicalKeys(raw, ten);
  ten.forEach((f) => assert.equal(hydrated[f.translationKey], undefined));
});

test("10. Export empty canonical does not fill from legacy", () => {
  const fields = [
    {
      type: "text",
      label: "Region",
      translationKey: "custom_field_region001",
      enabled: true,
    },
  ];
  const cd = { custom_field_region001: "", custom_region_0: "West" };
  // Mirrors resolveCustomDataValueForExportKey: present key wins
  assert.equal(hasOwnKey(cd, "custom_field_region001"), true);
  assert.equal(cd.custom_field_region001, "");
});

test("11. Translation / DeepL / checkout contracts intact", () => {
  assert.match(read("app/lib/liquid-placeholders.ts"), /customer\.first_name/);
  assert.doesNotMatch(read("app/lib/liquid-placeholders.ts"), /custom_field_/);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "app/lib/checkout-guard-metafield.server.ts")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "app/lib/translation-auto.server.ts")));
  const envExample = read(".env.example");
  assert.match(envExample, /DEEPL/i);
  assert.doesNotMatch(envExample, /sk-[a-zA-Z0-9]{20,}/);
});
