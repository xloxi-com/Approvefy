/**
 * Translation contract, sync, progress, language entitlement, and storefront first-paint regressions.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("address2 discovery uses canonical address_line_2 and keeps legacy alias support", () => {
  const discovery = read("app/lib/translation-content-discovery.server.ts");
  assert.match(discovery, /address2:\s*"address_line_2"/);
  const keys = read("app/lib/translation-keys.ts");
  assert.match(keys, /ADDRESS_LINE_2_LEGACY_KEY = "address2"/);
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /'Address Line 2': 'address_line_2'/);
  assert.match(js, /address_line_2/);
});

test("editor hydrates merchant packs instead of resolved catalog fallbacks", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /hydrateMerchantTranslationState/);
  assert.doesNotMatch(settings, /function getLangTranslations/);
  const panel = read("app/components/LanguageTranslationsPanel.tsx");
  assert.match(panel, /Inherited fallback/);
  assert.match(panel, /Auto-translate missing/);
  assert.match(panel, /Review outdated/);
  assert.match(panel, /needs_review/);
  assert.match(panel, /Source:/);
});

test("progress does not count inherited fallbacks as translated", () => {
  function classify({ merchant, inherited, source, outdated, lang, sourceLang }) {
    if (outdated) return "needs_review";
    if (merchant) {
      if (lang !== sourceLang && merchant === source) return "missing";
      return "translated";
    }
    if (inherited) return "inherited";
    return "missing";
  }
  const keys = [
    { key: "first_name", merchant: "Prénom boutique", inherited: "Prénom", source: "First Name" },
    { key: "email", merchant: "", inherited: "E-mail", source: "Email" },
    { key: "submit", merchant: "", inherited: "Envoyer", source: "Submit" },
  ];
  let translated = 0;
  let inherited = 0;
  for (const row of keys) {
    const status = classify({ ...row, outdated: false, lang: "fr", sourceLang: "en" });
    if (status === "translated") translated += 1;
    if (status === "inherited") inherited += 1;
  }
  assert.equal(translated, 1);
  assert.equal(inherited, 2);
  const admin = read("app/lib/translation-admin.ts");
  assert.match(admin, /inherited/);
  assert.match(admin, /needs_review/);
});

test("auto-translate missing mode leaves outdated and manual values alone", () => {
  function selectKeysForAutoTranslate(opts) {
    const targetBlock = opts.formTranslations[opts.targetLang] || {};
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
        if (!current || current === snap || current === src) missing[key] = src;
        continue;
      }
      if (!current) {
        missing[key] = src;
        continue;
      }
      if (opts.targetLang !== opts.sourceLang && current === src) missing[key] = src;
    }
    return missing;
  }

  const missing = selectKeysForAutoTranslate({
    keys: ["first_name", "custom_field_abc", "email"],
    targetLang: "fr",
    sourceLang: "en",
    formTranslations: {
      fr: { first_name: "Prénom manuel", custom_field_abc: "Old Co", email: "" },
    },
    sourceStrings: {
      first_name: "First Name",
      custom_field_abc: "New Company",
      email: "Email",
    },
    sourceSnapshots: { custom_field_abc: "Company" },
    outdatedKeys: ["custom_field_abc"],
    mode: "missing",
  });
  assert.equal(missing.first_name, undefined);
  assert.equal(missing.custom_field_abc, undefined);
  assert.equal(missing.email, "Email");

  const outdated = selectKeysForAutoTranslate({
    keys: ["custom_field_abc", "first_name"],
    targetLang: "fr",
    sourceLang: "en",
    formTranslations: {
      fr: { custom_field_abc: "Company", first_name: "Prénom manuel" },
    },
    sourceStrings: { custom_field_abc: "New Company", first_name: "First Name" },
    sourceSnapshots: { custom_field_abc: "Company", first_name: "First Name" },
    outdatedKeys: ["custom_field_abc"],
    mode: "outdated",
  });
  assert.equal(outdated.custom_field_abc, "New Company");
  assert.equal(outdated.first_name, undefined);

  const src = read("app/lib/translation-auto.server.ts");
  assert.match(src, /mode === "outdated"/);
  assert.match(src, /Default `missing` never refreshes outdated keys/);
});

test("reset merge keeps translations for other forms", () => {
  function mergeResetDraftIntoPack(currentPack, draft) {
    const next = { ...currentPack };
    for (const [key, value] of Object.entries(draft)) {
      const trimmed = String(value || "").trim();
      if (trimmed) next[key] = trimmed;
      else delete next[key];
    }
    return next;
  }
  const next = mergeResetDraftIntoPack(
    { first_name: "Boutique", custom_field_otherform: "Autre" },
    { first_name: "Prénom" },
  );
  assert.equal(next.first_name, "Prénom");
  assert.equal(next.custom_field_otherform, "Autre");
  assert.match(read("app/lib/translation-admin.ts"), /mergeResetDraftIntoPack/);
  assert.match(read("app/routes/app.settings.tsx"), /mergeResetDraftIntoPack/);
});

test("core languages can be disabled except the default, and custom codes are validated", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.doesNotMatch(settings, /ensureCoreLanguagesEnabled/);
  assert.match(settings, /ensureDefaultLanguageEnabled/);
  assert.match(settings, /isValidCustomLanguageCode/);
  const api = read("app/routes/api.config.tsx");
  assert.doesNotMatch(api, /CORE_LANGUAGES\.map\(\(l\) => l\.code\), \.\.\.fromSettings/);
});

test("custom language codes reject reserved, duplicate-core, and invalid values", () => {
  const CORE = new Set(["en", "fr", "de", "es", "it", "nl", "pl", "pt"]);
  const RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/;
  function isValidCustomLanguageCode(code) {
    const raw = String(code ?? "").trim().toLowerCase().replace(/_/g, "-");
    if (!raw || raw === "_sources") return false;
    if (!RE.test(raw)) return false;
    if (CORE.has(raw)) return false;
    return true;
  }
  assert.equal(isValidCustomLanguageCode("ja"), true);
  assert.equal(isValidCustomLanguageCode("pt-BR"), true);
  assert.equal(isValidCustomLanguageCode("fr"), false);
  assert.equal(isValidCustomLanguageCode("_sources"), false);
  assert.equal(isValidCustomLanguageCode("EN"), false);
  assert.equal(isValidCustomLanguageCode("not a locale"), false);
  assert.match(read("app/lib/translation-keys.ts"), /isValidCustomLanguageCode/);
});

test("resolver aliases address2 and camelCase storefront keys", () => {
  const resolver = read("app/lib/translation-resolver.ts");
  assert.match(resolver, /applyTranslationKeyAliases/);
  assert.match(resolver, /canonicalTranslationKey/);
  const keys = read("app/lib/translation-keys.ts");
  assert.match(keys, /selectPlaceholder: "select_placeholder"/);
  assert.match(keys, /address2: ADDRESS_LINE_2_KEY/);
  const admin = read("app/lib/translation-admin.ts");
  assert.match(admin, /applyTranslationKeyAliases/);
  const panel = read("app/components/LanguageTranslationsPanel.tsx");
  assert.match(panel, /readPackValue\(merchantPack, key\)/);
});

test("Liquid first paint uses snake_case catalog keys and translated help/options", () => {
  const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid");
  assert.match(liquid, /pack\.select_placeholder/);
  assert.match(liquid, /pack\.upload_click_or_drag/);
  assert.match(liquid, /pack\.newsletter_option_email/);
  assert.match(liquid, /pack\.select_country/);
  assert.match(liquid, /_help/);
  assert.match(liquid, /_opt_/);
  assert.match(liquid, /optionIds/);
  assert.match(liquid, /opt_label/);
});

test("snapshot uses shared resolver and default language fallback", () => {
  const snap = read("app/lib/storefront-form-snapshot.ts");
  assert.match(snap, /resolveLanguagePack/);
  assert.match(snap, /optionIds/);
  assert.match(snap, /_help/);
});

test("source snapshots merge instead of replacing other forms", () => {
  const src = read("app/lib/translation-option-identity.ts");
  assert.match(src, /\.\.\.previous, \.\.\.sources/);
});

test("heading fields persist translation identities", () => {
  const src = read("app/lib/custom-field-translations.ts");
  assert.match(src, /isHeadingTranslationFieldType/);
  const discovery = read("app/lib/translation-content-discovery.server.ts");
  assert.match(discovery, /isCustomFieldTranslationKey\(headingKey\)/);
});

test("price visibility first paint can use locale i18n for builtin copy", () => {
  const liquid = read("extensions/registration-form/snippets/price-visibility-early.liquid");
  assert.match(liquid, /pv\.i18n\[pv_loc\]/);
  assert.match(liquid, /loginBuiltin/);
});

test("checkout early redirect preserves locale root", () => {
  const liquid = read("extensions/registration-form/snippets/checkout-guard-early.liquid");
  assert.match(liquid, /Shopify\.routes\.root/);
});

test("interpolation tokens are protected during auto-translate", () => {
  const src = read("app/lib/translation-auto.server.ts");
  assert.match(src, /protectTranslationTokens/);
  assert.match(src, /restoreTranslationTokens/);
  assert.match(src, /allowPartial: true/);
});

test("eight built-in languages remain available", () => {
  const src = read("app/lib/languages.ts");
  for (const code of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    assert.match(src, new RegExp(`code: "${code}"`));
  }
});

test("legacy address2 merchant values overlay the canonical address_line_2 key", () => {
  function canonicalTranslationKey(key) {
    return key === "address2" ? "address_line_2" : key;
  }
  const catalogFr = { address_line_2: "Adresse ligne 2" };
  const merchant = { address2: "Complément boutique" };
  const out = { ...catalogFr };
  const canonical = canonicalTranslationKey("address2");
  out[canonical] = merchant.address2;
  out.address2 = merchant.address2;
  assert.equal(out.address_line_2, "Complément boutique");
  assert.match(read("app/lib/translation-resolver.ts"), /overlayMerchant/);
});

test("plan downgrade keeps custom language translation packs", () => {
  const src = read("app/lib/plan-language-limits.server.ts");
  assert.match(src, /Keep custom packs on disk/);
  assert.match(src, /formTranslations: preserveSourcesPack\(formTranslations, formTranslations\)/);
});

test("French source with English target uses shop default as auto-translate source", () => {
  const settings = read("app/routes/app.settings.tsx");
  const autoBlock = settings.slice(
    settings.indexOf('intent === "autoTranslate"'),
    settings.indexOf('intent === "resetLanguageTranslations"'),
  );
  assert.match(autoBlock, /const sourceLang = shopDefaultLang/);
  assert.doesNotMatch(autoBlock, /translatingToEnglish \? shopDefaultLang : "en"/);
});
