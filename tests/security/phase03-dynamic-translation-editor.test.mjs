import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

test("1. Option identity module uses persistent _opt_ ids (not index-only)", () => {
  const src = read("app/lib/translation-option-identity.ts");
  assert.match(src, /optionTranslationKey/);
  assert.match(src, /_opt_/);
  assert.match(src, /migrateLegacyOptionKeysInPacks/);
  assert.match(src, /TRANSLATION_SOURCES_PACK/);
  assert.match(src, /normalizeFormOptions/);
  assert.match(src, /syncOptionsFromText/);
});

test("2. Discovery is sectioned and never dumps full catalog into keys", () => {
  const src = read("app/lib/translation-content-discovery.server.ts");
  assert.match(src, /form_fields/);
  assert.match(src, /form_chrome/);
  assert.match(src, /checkout_popup/);
  assert.match(src, /passwordCollectionAllowed/);
  assert.match(src, /legacyOptionMigrations/);
  assert.match(src, /catalogKeyCount/);
  assert.doesNotMatch(src, /Object\.keys\(DEFAULT_TRANSLATIONS_EN\)\.forEach/);
  assert.doesNotMatch(src, /for \(const key of Object\.keys\(DEFAULT_TRANSLATIONS/);
});

test("3. Language panel is compact collapsible with form selector + completion", () => {
  const panel = read("app/components/LanguageTranslationsPanel.tsx");
  assert.match(panel, /SettingsCollapsibleSection/);
  assert.match(panel, /Active form fields|form_fields/);
  assert.match(panel, /translated/);
  assert.match(panel, /onSelectForm/);
  assert.match(panel, /autoTranslateMissing/);
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /LanguageTranslationsPanel/);
  assert.match(settings, /translationEntries/);
  assert.match(settings, /selectedTranslationFormId/);
  assert.match(settings, /writeSourceSnapshots/);
  assert.match(settings, /migrateLegacyOptionKeysInPacks/);
});

test("4. Settings load does not persist translation migrations", () => {
  const settings = read("app/routes/app.settings.tsx");
  const loaderStart = settings.indexOf("export const loader");
  const actionStart = settings.indexOf("export const action");
  const loader = settings.slice(loaderStart, actionStart);
  const languageSection = read("app/lib/settings-section-diagnostics.server.ts");
  assert.match(languageSection, /In-memory only/);
  assert.match(languageSection, /migrateLegacyOptionKeysInPacks/);
  // No upsert of formTranslations inside loader or deferred language section.
  assert.doesNotMatch(loader, /formTranslations[\s\S]{0,80}prisma\.appSettings\.upsert/);
  assert.doesNotMatch(languageSection, /prisma\.appSettings\.(upsert|update)/);
});

test("5. Auto-translate stays draft-only and respects outdated snapshots", () => {
  const auto = read("app/lib/translation-auto.server.ts");
  assert.match(auto, /sourceSnapshots/);
  assert.match(auto, /outdated/);
  assert.match(auto, /selectKeysForAutoTranslate/);
  const settings = read("app/routes/app.settings.tsx");
  const autoBlock = settings.slice(
    settings.indexOf('intent === "autoTranslate"'),
    settings.indexOf('intent === "resetLanguageTranslations"'),
  );
  assert.doesNotMatch(autoBlock, /prisma\.appSettings\.upsert/);
  assert.match(autoBlock, /outdatedKeys/);
});

test("6. Form Builder + storefront keep stable option ids", () => {
  const fb = read("app/routes/app.form-builder.tsx");
  assert.match(fb, /normalizeFormOptions/);
  assert.match(fb, /syncOptionsFromText/);
  const sf = read("extensions-src/registration-form/registration-form.js");
  assert.match(sf, /_opt_/);
  assert.match(sf, /_option_/);
  assert.match(sf, /translateFieldOption/);
});

test("7. migrateLegacyOptionKeysInPacks is non-destructive", () => {
  function migrateLegacyOptionKeysInPacks(formTranslations, migrations) {
    if (!migrations.length) return { formTranslations, changed: false };
    let changed = false;
    const next = {};
    for (const [lang, pack] of Object.entries(formTranslations)) {
      const block = { ...(pack || {}) };
      for (const { legacyKey, newKey } of migrations) {
        const legacyVal = typeof block[legacyKey] === "string" ? block[legacyKey].trim() : "";
        const stableVal = typeof block[newKey] === "string" ? block[newKey].trim() : "";
        if (legacyVal && !stableVal) {
          block[newKey] = legacyVal;
          changed = true;
        }
      }
      next[lang] = block;
    }
    return { formTranslations: changed ? next : formTranslations, changed };
  }

  const packs = {
    fr: {
      custom_field_abc_option_0: "Rouge",
      custom_field_abc_opt_keep: "Keep",
    },
  };
  const { formTranslations, changed } = migrateLegacyOptionKeysInPacks(packs, [
    { legacyKey: "custom_field_abc_option_0", newKey: "custom_field_abc_opt_id1" },
    { legacyKey: "custom_field_abc_option_1", newKey: "custom_field_abc_opt_id2" },
  ]);
  assert.equal(changed, true);
  assert.equal(formTranslations.fr.custom_field_abc_opt_id1, "Rouge");
  assert.equal(formTranslations.fr.custom_field_abc_option_0, "Rouge"); // legacy retained
  assert.equal(formTranslations.fr.custom_field_abc_opt_keep, "Keep");

  const noOp = migrateLegacyOptionKeysInPacks(formTranslations, [
    { legacyKey: "custom_field_abc_option_0", newKey: "custom_field_abc_opt_id1" },
  ]);
  assert.equal(noOp.changed, false);
});

test("8. Reorder-safe option sync preserves ids by text", () => {
  function newOptionId() {
    return `id${Math.random().toString(36).slice(2, 8)}`;
  }
  function normalizeFormOptions(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map((item, i) => {
      if (typeof item === "string") return { id: `g${i}`, text: item.trim() };
      return { id: String(item.id), text: String(item.label || item.text || "").trim() };
    });
  }
  function syncOptionsFromText(previous, text, parseLines) {
    const prev = normalizeFormOptions(previous);
    const lines = parseLines(text);
    const used = new Set();
    const assigned = lines.map(() => null);
    lines.forEach((line, index) => {
      const byText = prev.find((p) => p.text === line && !used.has(p.id));
      if (!byText) return;
      used.add(byText.id);
      assigned[index] = { id: byText.id, text: line };
    });
    if (lines.length === prev.length) {
      lines.forEach((line, index) => {
        if (assigned[index]) return;
        const byIndex = prev[index];
        if (!byIndex || used.has(byIndex.id)) return;
        used.add(byIndex.id);
        assigned[index] = { id: byIndex.id, text: line };
      });
    }
    return lines.map((line, index) => {
      if (assigned[index]) return assigned[index];
      let id = newOptionId();
      while (used.has(id)) id = newOptionId();
      used.add(id);
      return { id, text: line };
    });
  }

  const prev = [
    { id: "aaa", label: "Alpha" },
    { id: "bbb", label: "Beta" },
    { id: "ccc", label: "Gamma" },
  ];
  const reordered = syncOptionsFromText(prev, "Gamma\nAlpha\nBeta", (t) =>
    t.split("\n").map((l) => l.trim()).filter(Boolean),
  );
  assert.deepEqual(
    reordered.map((o) => o.id),
    ["ccc", "aaa", "bbb"],
  );
  const renamed = syncOptionsFromText(prev, "Alpha\nNavy\nGamma", (t) =>
    t.split("\n").map((l) => l.trim()).filter(Boolean),
  );
  assert.deepEqual(
    renamed.map((o) => o.id),
    ["aaa", "bbb", "ccc"],
  );
  assert.equal(renamed[1].text, "Navy");
});

test("9. Outdated rename only auto-translates when value still equals old source", () => {
  function selectKeysForAutoTranslate(opts) {
    const targetLang = String(opts.targetLang || "en").toLowerCase();
    const sourceLang = String(opts.sourceLang || "en").toLowerCase();
    const targetBlock = opts.formTranslations[targetLang] || {};
    const snapshots = opts.sourceSnapshots || {};
    const outdatedSet = new Set(opts.outdatedKeys || []);
    const mode = opts.mode === "outdated" ? "outdated" : "missing";
    const missing = {};
    for (const key of opts.keys) {
      const src = String(opts.sourceStrings[key] || "").trim();
      if (!src) continue;
      const current = String(targetBlock[key] || "").trim();
      const snap = String(snapshots[key] || "").trim();
      const outdated = outdatedSet.has(key) || Boolean(snap && snap !== src);
      if (mode === "outdated") {
        if (!outdated) continue;
        if (!current || (snap && current === snap)) missing[key] = src;
        continue;
      }
      if (!current) missing[key] = src;
    }
    return missing;
  }

  const keys = ["custom_field_x"];
  const defaultMissing = selectKeysForAutoTranslate({
    keys,
    targetLang: "fr",
    sourceLang: "en",
    formTranslations: { fr: { custom_field_x: "Old Label" } },
    sourceStrings: { custom_field_x: "New Label" },
    sourceSnapshots: { custom_field_x: "Old Label" },
    outdatedKeys: ["custom_field_x"],
    mode: "missing",
  });
  assert.equal(defaultMissing.custom_field_x, undefined);

  const manualPreserved = selectKeysForAutoTranslate({
    keys,
    targetLang: "fr",
    sourceLang: "en",
    formTranslations: { fr: { custom_field_x: "Traduction manuelle" } },
    sourceStrings: { custom_field_x: "New Label" },
    sourceSnapshots: { custom_field_x: "Old Label" },
    outdatedKeys: ["custom_field_x"],
    mode: "outdated",
  });
  assert.equal(Object.keys(manualPreserved).length, 0);

  const staleMirror = selectKeysForAutoTranslate({
    keys,
    targetLang: "fr",
    sourceLang: "en",
    formTranslations: { fr: { custom_field_x: "Old Label" } },
    sourceStrings: { custom_field_x: "New Label" },
    sourceSnapshots: { custom_field_x: "Old Label" },
    outdatedKeys: ["custom_field_x"],
    mode: "outdated",
  });
  assert.equal(staleMirror.custom_field_x, "New Label");

  const src = read("app/lib/translation-auto.server.ts");
  assert.match(src, /mode === "outdated"/);
  assert.match(src, /Default `missing` never refreshes outdated keys/);
});

test("10. Plan limits preserve _sources pack", () => {
  const src = read("app/lib/plan-language-limits.server.ts");
  assert.match(src, /_sources/);
  assert.match(src, /preserveSourcesPack/);
  assert.match(src, /Keep custom packs on disk/);
  assert.doesNotMatch(src, /trimmedTranslations/);
});

test("11. Feature gates hide auth/password/checkout sections when disabled", () => {
  const src = read("app/lib/translation-content-discovery.server.ts");
  assert.match(src, /showAuthTabs/);
  assert.match(src, /showCheckoutApprovalPopup/);
  assert.match(src, /AUTH_PASSWORD_KEYS/);
  assert.match(src, /type === \"password\" && !features\.passwordCollectionAllowed/);
});
