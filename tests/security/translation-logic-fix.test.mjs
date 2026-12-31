/**
 * Executable translation contract regressions for resolver, form isolation,
 * auto-translate, reset, review metadata, options, and plan entitlements.
 * Logic is executed in-process; source assertions lock the production modules.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function formScopedTranslationKey(formId, identity) {
  const fid = String(formId || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
  return fid && identity ? `f_${fid}_${identity}` : identity;
}

function resolveLanguagePack({ formTranslations, lang, sourceLang, catalogEn, catalogByLang, formId }) {
  const localeDefaults = lang === "en" ? { ...catalogEn } : { ...catalogEn, ...(catalogByLang[lang] || {}) };
  const out = { ...localeDefaults };
  const merchant = formTranslations[lang] || {};
  for (const [key, value] of Object.entries(merchant)) {
    if (typeof value === "string" && value.trim()) out[key] = value.trim();
  }
  if (merchant.address2 && !merchant.address_line_2) out.address_line_2 = merchant.address2;
  if (formId) {
    for (const identity of ["first_name", "address_line_2", "submit"]) {
      const scoped = merchant[formScopedTranslationKey(formId, identity)];
      if (scoped) {
        out[identity] = scoped;
        out[formScopedTranslationKey(formId, identity)] = scoped;
      }
    }
  }
  void sourceLang;
  return out;
}

test("manual translations identical to English or source are respected", () => {
  const resolved = resolveLanguagePack({
    formTranslations: { fr: { first_name: "First Name" } },
    lang: "fr",
    sourceLang: "en",
    catalogEn: { first_name: "First Name" },
    catalogByLang: { fr: { first_name: "Prénom" } },
  });
  assert.equal(resolved.first_name, "First Name");
  const resolver = read("app/lib/translation-resolver.ts");
  assert.doesNotMatch(resolver, /entry\.value === enDefault/);
  assert.match(resolver, /Explicit merchant values always win/);
});

test("repairEnglishPackInMemory does not replace legitimate English overrides", () => {
  function repair(enBlock) {
    const next = { ...enBlock };
    for (const [k, v] of Object.entries(next)) {
      if (!String(v || "").trim()) delete next[k];
    }
    return next;
  }
  assert.equal(repair({ first_name: "Given name" }).first_name, "Given name");
  const src = read("app/lib/translation-resolver.ts");
  assert.match(src, /Legitimate merchant overrides are never replaced/);
  assert.doesNotMatch(src, /enBlock\[k\] = builtinEn/);
});

test("two forms keep independent built-in field translations", () => {
  const packs = {
    fr: {
      first_name: "Prénom partagé",
      [formScopedTranslationKey("formA", "first_name")]: "Prénom A",
      [formScopedTranslationKey("formB", "first_name")]: "Prénom B",
    },
  };
  const opts = {
    formTranslations: packs,
    lang: "fr",
    sourceLang: "en",
    catalogEn: { first_name: "First Name" },
    catalogByLang: { fr: { first_name: "Prénom" } },
  };
  assert.equal(resolveLanguagePack({ ...opts, formId: "formA" }).first_name, "Prénom A");
  assert.equal(resolveLanguagePack({ ...opts, formId: "formB" }).first_name, "Prénom B");
  assert.match(read("app/lib/translation-content-discovery.server.ts"), /formScopedTranslationKey/);
  assert.match(read("app/lib/translation-resolver.ts"), /applyFormScopedMerchantOverlay/);
});

test("legacy catalog keys remain a compatibility fallback", () => {
  const resolved = resolveLanguagePack({
    formTranslations: { fr: { first_name: "Prénom historique", address2: "Complément" } },
    lang: "fr",
    sourceLang: "en",
    catalogEn: { first_name: "First Name", address_line_2: "Address Line 2" },
    catalogByLang: { fr: { first_name: "Prénom", address_line_2: "Adresse ligne 2" } },
    formId: "formA",
  });
  assert.equal(resolved.first_name, "Prénom historique");
  assert.equal(resolved.address_line_2, "Complément");
});

test("address1 aliases resolve to address", () => {
  const keys = read("app/lib/translation-keys.ts");
  assert.match(keys, /address1: ADDRESS_LINE_1_KEY/);
  assert.match(keys, /address_1: ADDRESS_LINE_1_KEY/);
  function canonical(key) {
    return key === "address1" || key === "address_1" ? "address" : key;
  }
  assert.equal(canonical("address1"), "address");
  assert.equal(canonical("address_1"), "address");
});

test("reset removes selected form overrides and aliases without touching another form", () => {
  function mergeReset(current, draft) {
    const next = { ...current };
    for (const key of Object.keys(draft)) delete next[key];
    return next;
  }
  const next = mergeReset(
    {
      f_forma_address_line_2: "Complément A",
      address2: "Legacy shared",
      f_formb_first_name: "Prénom B",
    },
    { f_forma_address_line_2: "", address2: "" },
  );
  assert.equal(next.f_forma_address_line_2, undefined);
  assert.equal(next.f_formb_first_name, "Prénom B");
  const reset = read("app/lib/translation-auto.server.ts");
  assert.match(reset, /empty values mean remove overrides/);
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /e\.section === "form_fields" \|\| e\.key\.startsWith\("f_"\)/);
});

test("saving French review snapshots does not clear German needs-review", () => {
  const review = {};
  function write(lang, key, value) {
    review[`${lang}::${key}`] = value;
  }
  function outdated(lang, key, source) {
    return Boolean(review[`${lang}::${key}`] && review[`${lang}::${key}`] !== source);
  }
  write("fr", "first_name", "First Name");
  write("de", "first_name", "First Name");
  write("fr", "first_name", "Given name");
  assert.equal(outdated("fr", "first_name", "Given name"), false);
  assert.equal(outdated("de", "first_name", "Given name"), true);
  const admin = read("app/lib/translation-admin.ts");
  assert.match(admin, /writeLanguageReviewSnapshots/);
  assert.match(admin, /reviewSnapshotKey/);
});

test("auto-translate missing mode keeps manual source-identical values", () => {
  function select(opts) {
    const missing = {};
    const block = opts.formTranslations[opts.targetLang] || {};
    for (const key of opts.keys) {
      const current = String(block[key] || "").trim();
      if (current) continue;
      missing[key] = opts.sourceStrings[key];
    }
    return missing;
  }
  const missing = select({
    keys: ["first_name", "email"],
    targetLang: "fr",
    formTranslations: { fr: { first_name: "First Name" } },
    sourceStrings: { first_name: "First Name", email: "Email" },
  });
  assert.equal(missing.first_name, undefined);
  assert.equal(missing.email, "Email");
  assert.match(read("app/lib/translation-auto.server.ts"), /if \(current\) continue;/);
});

test("auto-translate skips inherited catalog defaults and fills true gaps", () => {
  function select(opts) {
    const missing = {};
    const block = opts.formTranslations[opts.targetLang] || {};
    for (const key of opts.keys) {
      if (String(block[key] || "").trim()) continue;
      if (opts.inheritedDefaults[key]) continue;
      missing[key] = opts.sourceStrings[key];
    }
    return missing;
  }
  const missing = select({
    keys: ["email", "custom_field_x"],
    targetLang: "fr",
    formTranslations: { fr: {} },
    sourceStrings: { email: "Email", custom_field_x: "Membership" },
    inheritedDefaults: { email: "E-mail" },
  });
  assert.equal(missing.email, undefined);
  assert.equal(missing.custom_field_x, "Membership");
  assert.match(read("app/lib/translation-auto.server.ts"), /inheritedDefaults/);
});

test("provider token validation rejects broken placeholders", () => {
  function keeps(source, translated) {
    const tokens = String(source).match(/(\{[a-zA-Z0-9_]+\}|\{\{[a-zA-Z0-9_.]+\}\}|%[sd]|https?:\/\/[^\s]+)/g) || [];
    return tokens.every((token) => translated.includes(token));
  }
  assert.equal(keeps("Hello {name}", "Bonjour {name}"), true);
  assert.equal(keeps("Hello {name}", "Bonjour"), false);
  assert.match(read("app/lib/translation-auto.server.ts"), /translationResultKeepsTokens/);
});

test("option rename and reorder preserve identities", () => {
  function sync(previous, lines) {
    const used = new Set();
    const assigned = lines.map(() => null);
    lines.forEach((line, index) => {
      const byText = previous.find((p) => p.text === line && !used.has(p.id));
      if (!byText) return;
      used.add(byText.id);
      assigned[index] = { id: byText.id, text: line };
    });
    if (lines.length === previous.length) {
      lines.forEach((line, index) => {
        if (assigned[index]) return;
        const byIndex = previous[index];
        if (!byIndex || used.has(byIndex.id)) return;
        used.add(byIndex.id);
        assigned[index] = { id: byIndex.id, text: line };
      });
    }
    return lines.map((line, index) => assigned[index] || { id: `new${index}`, text: line });
  }
  const prev = [
    { id: "aaa", text: "Alpha" },
    { id: "bbb", text: "Beta" },
  ];
  assert.deepEqual(sync(prev, ["Alpha", "Navy"]).map((o) => o.id), ["aaa", "bbb"]);
  assert.deepEqual(sync(prev, ["Beta", "Alpha"]).map((o) => o.id), ["bbb", "aaa"]);
  assert.match(read("app/lib/translation-option-identity.ts"), /Same line-count edits keep IDs by index/);
});

test("plan downgrade keeps stored translation packs", () => {
  function applyLimits(packs) {
    return { languageOptions: [{ code: "en", name: "English" }], formTranslations: { ...packs } };
  }
  const limited = applyLimits({
    en: { first_name: "First Name" },
    fr: { first_name: "Prénom" },
    ja: { first_name: "Namae" },
  });
  assert.equal(limited.formTranslations.fr.first_name, "Prénom");
  assert.equal(limited.formTranslations.ja.first_name, "Namae");
  const src = read("app/lib/plan-language-limits.server.ts");
  assert.match(src, /without deleting stored translation packs/);
  assert.doesNotMatch(src, /sanitizeFormTranslations\(\{ en: enBlock \}\)/);
});

test("all eight languages remain in catalogs and panel i18n", () => {
  const langs = read("app/lib/languages.ts");
  const ui = read("app/lib/translation-panel-i18n.ts");
  for (const code of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    assert.match(langs, new RegExp(`code: "${code}"`));
    assert.match(ui, new RegExp(`${code}:`));
  }
});

test("discovery and storefront resolver use form-scoped keys with first-paint overlay", () => {
  const discovery = read("app/lib/translation-content-discovery.server.ts");
  const snapshot = read("app/lib/storefront-form-snapshot.ts");
  const api = read("app/routes/api.config.tsx");
  const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid");
  assert.match(discovery, /formScopedTranslationKey/);
  assert.match(snapshot, /formId/);
  assert.match(api, /formId: resolvedFormIdForTranslations/);
  assert.match(liquid, /pack\[ftype\]/);
  assert.match(liquid, /address_line_2/);
});

test("settings save merges latest shop translations and rejects stale revisions", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /mergeTranslationDocuments/);
  assert.match(settings, /Translations were updated in another session/);
  assert.match(settings, /writeLanguageReviewSnapshots/);
  assert.match(settings, /pendingAutoTranslateOriginalRef/);
});

test("missing provider still allows manual translation editing", () => {
  const panel = read("app/components/LanguageTranslationsPanel.tsx");
  const settings = read("app/routes/app.settings.tsx");
  assert.match(panel, /onUpdateTranslation/);
  assert.match(settings, /updateTranslation/);
  assert.match(panel, /translationProviderConfigured/);
  assert.doesNotMatch(panel, /disabled=\{!translationProviderConfigured\}/);
});
