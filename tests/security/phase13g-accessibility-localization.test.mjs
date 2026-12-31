/**
 * Phase 13G — Accessibility & localization regression contracts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CORE = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

function placeholders(s) {
  const out = new Set();
  String(s || "").replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (_, name) => {
    out.add(name);
    return _;
  });
  return [...out].sort().join(",");
}

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
  }
  return out;
}

test("1. Admin locale resolution ignores storefront defaultLanguage", async () => {
  const mod = await loadTsModule("app/lib/admin-locale.server.ts");
  const reqFr = new Request("https://admin.example/app?locale=fr");
  const resolved = mod.resolveAdminUiLanguage({
    request: reqFr,
    merchantAdminUiLanguage: null,
  });
  assert.equal(resolved.language, "fr");
  assert.equal(resolved.source, "query");

  const reqDePref = new Request("https://admin.example/app");
  const pref = mod.resolveAdminUiLanguage({
    request: reqDePref,
    merchantAdminUiLanguage: "de",
  });
  assert.equal(pref.language, "de");
  assert.equal(pref.source, "merchant_preference");

  // Storefront defaultLanguage is not an input — changing it cannot affect this resolver.
  assert.equal(
    typeof mod.resolveAdminUiLanguage({
      request: new Request("https://admin.example/app?locale=it"),
      merchantAdminUiLanguage: "en",
    }).language,
    "string",
  );
  assert.equal(
    mod.resolveAdminUiLanguage({
      request: new Request("https://admin.example/app?locale=it"),
      merchantAdminUiLanguage: "en",
    }).language,
    "it",
  );
});

test("2. Unsupported admin locale falls back to English catalog code", async () => {
  const mod = await loadTsModule("app/lib/admin-locale.server.ts");
  const resolved = mod.resolveAdminUiLanguage({
    request: new Request("https://admin.example/app?locale=ja-JP"),
    merchantAdminUiLanguage: null,
  });
  assert.equal(resolved.language, "en");
});

test("3. Storefront language mapping is independent of admin resolver inputs", async () => {
  const lang = await loadTsModule("app/lib/languages.ts");
  assert.equal(lang.mapShopLocaleToAppLanguage("pt-BR"), "pt");
  assert.equal(lang.mapShopLocaleToAppLanguage("fr-CA"), "fr");
  assert.equal(lang.mapShopLocaleToAppLanguage("zh-CN"), "en");
  // Country / dial code must not drive language.
  assert.equal(lang.mapShopLocaleToAppLanguage("US"), "en");
  assert.equal(lang.mapShopLocaleToAppLanguage("+33"), "en");
});

test("4. Merchant field label overrides are preserved over catalog defaults", async () => {
  const resolver = await loadTsModule("app/lib/translation-resolver.ts");
  const catalogEn = { email: "Email", company: "Company Name" };
  const pack = resolver.resolveLanguagePack({
    formTranslations: {
      fr: { email: "Courriel professionnel", company: "Company Name" },
    },
    lang: "fr",
    sourceLang: "en",
    catalogByLang: {
      fr: { email: "E-mail", company: "Nom de l'entreprise" },
    },
    catalogEn,
  });
  // Merchant override wins.
  assert.equal(pack.email, "Courriel professionnel");
  // Identical-to-EN merchant value is ignored so catalog locale string remains.
  assert.equal(pack.company, "Nom de l'entreprise");
});

test("5. Form Builder chrome packs complete for all core locales", async () => {
  const fb = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");
  const en = flatten(fb.getFormBuilderAdminUiStrings("en"));
  for (const code of CORE.filter((c) => c !== "en")) {
    const loc = flatten(fb.getFormBuilderAdminUiStrings(code));
    for (const key of Object.keys(en)) {
      assert.ok(key in loc, `${code} missing ${key}`);
      assert.equal(placeholders(en[key]), placeholders(loc[key]), `${code}.${key} placeholders`);
    }
    assert.notEqual(loc.versionHistory, en.versionHistory, `${code} versionHistory still English`);
    assert.notEqual(loc.livePreviewHeading, en.livePreviewHeading, `${code} livePreviewHeading still English`);
  }
});

test("6. Canonical identifiers stay untranslated in field option values", async () => {
  const fb = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");
  const optsFr = fb.getFieldTypeOptions("fr");
  const optsEn = fb.getFieldTypeOptions("en");
  assert.deepEqual(
    optsFr.map((o) => o.value),
    optsEn.map((o) => o.value),
  );
  assert.ok(optsFr.every((o) => /^[a-z0-9_]+$/.test(o.value)));
});

test("7. Liquid unique IDs use block_id when present", () => {
  const form = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
  assert.match(form, /field_id_prefix/);
  assert.match(form, /custom-registration-form-' \| append: block_id_safe/);
  assert.match(form, /data-approvefy-registration-root/);
  assert.match(form, /data-approvefy-form-message/);
  const fields = readFormFieldsLiquid(REPO_ROOT);
  assert.match(fields, /field_id_prefix/);
  assert.match(fields, /id="\{\{ field_id_prefix \}\}-\{\{ field_index \}\}"/);
});

test("8. Storefront JS prefers scoped form lookup and gates analytics session attribution", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /function getRegistrationFormElement\(rootEl\)/);
  assert.match(src, /form\[data-approvefy-liquid-form\]/);
  assert.match(src, /approvefyAnalyticsProcessingAllowed\(\)/);
  assert.match(
    src,
    /approvefyAnalyticsProcessingAllowed\(\)[\s\S]{0,120}formData\.set\('analyticsSessionKey'/,
  );
  assert.match(src, /aria-invalid/);
  assert.match(src, /aria-describedby/);
  assert.match(src, /buildPhoneNativeSelectHTML/);
  assert.match(src, /role="progressbar"/);
});

test("9. Conditional hidden fields are excluded from interaction via aria-hidden", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /setAttribute\('aria-hidden',\s*'true'\)/);
  assert.match(src, /removeAttribute\('aria-hidden'\)/);
});

test("10. Form Builder keyboard reorder alternatives exist", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /fbUi\.moveUp/);
  assert.match(builder, /fbUi\.moveDown/);
});

test("11. Analytics metrics expose accessible summaries", async () => {
  const analytics = await loadTsModule("app/lib/conversion-analytics.ts");
  for (const def of Object.values(analytics.METRIC_DEFINITIONS)) {
    assert.ok(def.id && String(def.id).trim().length > 0);
    assert.ok(def.summary && String(def.summary).trim().length > 0);
  }
  const page = read("app/routes/app.analytics.tsx");
  assert.match(page, /METRIC_DEFINITIONS\.formViews\.summary/);
  assert.match(page, /accessibilityLabel/);
  const ui = await loadTsModule("app/lib/conversion-analytics-ui-i18n.ts");
  const en = ui.getConversionAnalyticsUiStrings("en");
  const fr = ui.getConversionAnalyticsUiStrings("fr");
  assert.ok(en.metricFormViews && en.metricFormViews.trim().length > 0);
  assert.notEqual(fr.metricFormViews, en.metricFormViews);
});

test("12. Translation verification script is wired", () => {
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scripts/verify-i18n-coverage.mjs")));
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts["check:i18n"], "node scripts/verify-i18n-coverage.mjs");
});

test("13. Admin/storefront language isolation comments remain authoritative", () => {
  const admin = read("app/lib/admin-locale.server.ts");
  assert.match(admin, /Storefront customer language/);
  const approval = read("app/lib/settings-approval-ui-i18n.ts");
  assert.match(approval, /Storefront customer language remains separate/);
  const locale = read("app/lib/locale-normalize.ts");
  assert.match(locale, /independently/);
  assert.doesNotMatch(locale, /always English chrome/);
});
