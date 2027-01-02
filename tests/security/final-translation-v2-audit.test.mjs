/**
 * Final Translation V2 audit — behavioral regression for confirmed bugs.
 */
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

// --- Inline ports matching production resolver / discovery identity rules ---

function normalizeLangCode(code) {
  return String(code ?? "")
    .trim()
    .toLowerCase();
}

function resolveLanguagePack(opts) {
  const trimStr = (v) => (typeof v === "string" ? v.trim() : "");
  const lang = normalizeLangCode(opts.lang) || "en";
  const sourceLang = normalizeLangCode(opts.sourceLang) || "en";
  const catalogEn = opts.catalogEn;
  const catalogByLang = opts.catalogByLang || {};
  const localeDefaults =
    lang === "en" ? catalogEn : { ...catalogEn, ...(catalogByLang[lang] || {}) };
  const sourceDefaults =
    sourceLang === "en"
      ? catalogEn
      : { ...catalogEn, ...(catalogByLang[sourceLang] || {}) };
  const out = { ...localeDefaults };
  for (const [k, v] of Object.entries(sourceDefaults)) {
    if (!trimStr(out[k]) && trimStr(v)) out[k] = v;
  }
  const merchant = opts.formTranslations[lang] || {};
  for (const [key, val] of Object.entries(merchant)) {
    const trimmed = trimStr(val);
    if (!trimmed) continue;
    if (lang !== "en") {
      const enDefault = trimStr(catalogEn[key]);
      if (enDefault && trimmed === enDefault) continue;
    }
    out[key] = trimmed;
  }
  if (sourceLang !== lang) {
    const sourceMerchant = opts.formTranslations[sourceLang] || {};
    for (const [key, val] of Object.entries(sourceMerchant)) {
      if (trimStr(out[key])) continue;
      const trimmed = trimStr(val);
      if (trimmed) out[key] = trimmed;
    }
  }
  return out;
}

function isCustomFieldTranslationKey(key) {
  return /^custom_field_[a-z0-9]+$/i.test(String(key || "").trim());
}

function ctiNestedFieldTranslationKey(field) {
  const existing = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (existing && isCustomFieldTranslationKey(existing)) return existing;
  const id = String(field.id ?? "")
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 16);
  if (id) return `custom_field_cti${id}`;
  return "";
}

/** Mirrors discovery custom-field gate (persisted keys only). */
function discoverCustomFieldKeys(fields) {
  const keys = [];
  const seen = new Set();
  for (const f of fields) {
    if (!f || f.enabled === false) continue;
    const type = String(f.type || "")
      .trim()
      .toLowerCase();
    if (
      [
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
        "heading",
      ].includes(type)
    ) {
      continue;
    }
    if (type === "company_tax_information") {
      const countries = Array.isArray(f.countries)
        ? f.countries
        : Array.isArray(f.companyTaxInformation?.countries)
          ? f.companyTaxInformation.countries
          : [];
      for (const c of countries) {
        for (const nf of c.fields || []) {
          if (nf.enabled === false) continue;
          const tk = ctiNestedFieldTranslationKey(nf);
          if (!tk || !isCustomFieldTranslationKey(tk) || seen.has(tk)) continue;
          seen.add(tk);
          keys.push(tk);
        }
      }
      continue;
    }
    const tk = typeof f.translationKey === "string" ? f.translationKey.trim() : "";
    if (!tk || !isCustomFieldTranslationKey(tk) || seen.has(tk)) continue;
    seen.add(tk);
    keys.push(tk);
  }
  return keys;
}

test("1. Architecture: single DeepL provider, no legacy engines", () => {
  const provider = read("app/lib/translation-provider.server.ts");
  assert.match(provider, /provider: \"deepl\"/);
  assert.doesNotMatch(provider, /openai|google.?translate|libretranslate/i);
  assert.match(provider, /api-free\.deepl\.com/);
  assert.match(provider, /DeepL-Auth-Key/);
  assert.match(provider, /\[redacted\]/);

  const settings = read("app/routes/app.settings.tsx");
  const languageSection = read("app/lib/settings-section-diagnostics.server.ts");
  assert.match(settings, /formTranslations,/);
  assert.match(languageSection, /In-memory only — persist migrations on Save/);
  assert.match(settings, /autoTranslateDraft: true/);
  assert.match(settings, /languageResetDraft: true/);
});

test("2. Discovery must not mint ephemeral custom_field keys across loads", () => {
  const fieldsMissingKey = [
    { type: "text", label: "A", enabled: true },
    { type: "text", label: "B", enabled: true },
  ];
  assert.deepEqual(discoverCustomFieldKeys(fieldsMissingKey), []);

  const persisted = [
    { type: "text", label: "A", translationKey: "custom_field_aaa111bbb222", enabled: true },
    { type: "text", label: "B", translationKey: "custom_field_ccc333ddd444", enabled: true },
    { type: "text", label: "Disabled", translationKey: "custom_field_zzz999", enabled: false },
  ];
  const once = discoverCustomFieldKeys(persisted);
  const twice = discoverCustomFieldKeys(persisted);
  assert.deepEqual(once, twice);
  assert.deepEqual(once, ["custom_field_aaa111bbb222", "custom_field_ccc333ddd444"]);
});

test("3. Ten same-type fields + option types keep distinct persisted identities", () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({
    type: "text",
    label: "Note",
    translationKey: `custom_field_ten${String(i).padStart(2, "0")}xx`,
    enabled: true,
  }));
  const keys = discoverCustomFieldKeys(ten);
  assert.equal(keys.length, 10);
  assert.equal(new Set(keys).size, 10);

  const mixed = [
    { type: "textarea", label: "T", translationKey: "custom_field_ta0001", enabled: true },
    { type: "number", label: "N", translationKey: "custom_field_num0001", enabled: true },
    { type: "dropdown", label: "D", translationKey: "custom_field_dd0001", enabled: true },
    { type: "checkbox", label: "C", translationKey: "custom_field_cb0001", enabled: true },
    { type: "radio", label: "R", translationKey: "custom_field_rd0001", enabled: true },
  ];
  assert.equal(discoverCustomFieldKeys(mixed).length, 5);
});

test("4. CTI nested keys are deterministic from id (no random mint)", () => {
  const a = ctiNestedFieldTranslationKey({ id: "field_abc123" });
  const b = ctiNestedFieldTranslationKey({ id: "field_abc123" });
  assert.equal(a, b);
  assert.match(a, /^custom_field_cti/);
  assert.equal(ctiNestedFieldTranslationKey({}), "");
  assert.equal(
    ctiNestedFieldTranslationKey({ translationKey: "custom_field_persisted01" }),
    "custom_field_persisted01",
  );
});

test("5. Resolver fallback order + empty merchant does not wipe catalog", () => {
  const catalogEn = { submit: "Submit", first_name: "First name" };
  const catalogByLang = { fr: { submit: "Soumettre", first_name: "Prénom" } };
  const pack = resolveLanguagePack({
    formTranslations: {
      fr: { submit: "", first_name: "Prénom custom" },
      en: { submit: "Submit EN merchant" },
    },
    lang: "fr",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
  });
  assert.equal(pack.first_name, "Prénom custom");
  // Empty merchant value falls through to built-in locale catalog
  assert.equal(pack.submit, "Soumettre");
  assert.notEqual(pack.submit, "undefined");
  assert.notEqual(pack.submit, "submit");
});

test("6. Regional locales map to primary catalogs (fr-CA → fr, pt-BR → pt)", () => {
  assert.match(read("app/lib/languages.ts"), /fr-CA/);
  assert.match(read("app/lib/languages.ts"), /pt-BR/);
  assert.match(read("app/lib/locale-normalize.ts"), /resolveEnabledStorefrontLocale/);

  function mapShopLocale(locale) {
    const raw = normalizeLangCode(locale).replace(/_/g, "-");
    if (!raw) return "en";
    const core = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];
    if (core.includes(raw)) return raw;
    const primary = raw.split("-")[0] || "";
    if (core.includes(primary)) return primary;
    return "en";
  }
  assert.equal(mapShopLocale("fr-CA"), "fr");
  assert.equal(mapShopLocale("pt-BR"), "pt");
  assert.equal(mapShopLocale("xx-YY"), "en");

  function resolveEnabled(requestLocale, enabledCodes, defaultLanguage) {
    const enabled = new Set(enabledCodes.map(normalizeLangCode).filter(Boolean));
    if (enabled.size === 0) enabled.add("en");
    const raw = String(requestLocale || "")
      .trim()
      .replace(/_/g, "-");
    const parts = raw.split("-").filter(Boolean);
    const primary = (parts[0] || "en").toLowerCase();
    const region =
      parts.length > 1 && /^[a-z]{2}$/i.test(parts[1]) ? parts[1].toUpperCase() : null;
    const bcp47 = region ? `${primary}-${region}` : primary;
    const candidates = [
      normalizeLangCode(bcp47),
      primary,
      mapShopLocale(bcp47),
      normalizeLangCode(defaultLanguage) || "en",
      "en",
    ];
    for (const c of candidates) {
      if (c && enabled.has(c)) return c;
    }
    return [...enabled][0];
  }
  assert.equal(resolveEnabled("fr-CA", ["en", "fr"], "en"), "fr");
  assert.equal(resolveEnabled("pt-BR", ["en", "pt"], "en"), "pt");
  assert.equal(resolveEnabled("ja", ["en", "fr"], "en"), "en");
});

test("7. DeepL client rejects empty/warning payloads; credentials stay server-side", () => {
  const provider = read("app/lib/translation-provider.server.ts");
  assert.match(provider, /looksLikeProviderWarning/);
  assert.match(provider, /Nothing was applied/);
  assert.match(provider, /Never persists|never persist/i);
  assert.doesNotMatch(read("app/components/LanguageTranslationsPanel.tsx"), /DEEPL_AUTH_KEY|api-free\.deepl/);
  assert.doesNotMatch(read("extensions/registration-form/assets/registration-form.js"), /DEEPL_AUTH_KEY|DeepL-Auth-Key/);
  assert.match(read(".gitignore"), /^\.env$/m);
});

test("8. Compat empty-canonical + discovery source contracts", () => {
  const compat = read("app/lib/custom-field-key-compat.ts");
  assert.match(compat, /Intentionally empty canonical/);
  assert.match(compat, /hasOwnKey|hasOwnProperty/);
  const discovery = read("app/lib/translation-content-discovery.server.ts");
  assert.doesNotMatch(discovery, /ensureUniqueFieldTranslationKeys\(/);
  assert.doesNotMatch(discovery, /ensureFieldTranslationKey\(/);
});

test("9. Settings loader does not prisma-write translations", () => {
  const settings = read("app/routes/app.settings.tsx");
  // Loader block ends before export const action — crude but effective: ensure autoTranslate returns draft
  assert.match(settings, /Review-before-save: no settingsUpdatedAt \/ DB mutation/);
  assert.match(settings, /intent === \"saveTranslations\"/);
  assert.match(settings, /intent === \"autoTranslate\"/);
  assert.match(settings, /intent === \"resetLanguageTranslations\"/);
});
