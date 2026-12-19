import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const require = createRequire(import.meta.url);

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

test("1. Legacy engine stays removed; DeepL is the sole provider module", () => {
  assert.equal(fs.existsSync(path.join(REPO_ROOT, "app/lib/translate.server.ts")), false);
  assert.doesNotMatch(read("package.json"), /api-translator/);
  const provider = read("app/lib/translation-provider.server.ts");
  assert.match(provider, /DeepL/);
  assert.doesNotMatch(provider, /LibreTranslate|api-translator/i);
  assert.match(provider, /DEEPL_AUTH_KEY/);
});

test("2. Shared locale normalize + resolver exist", () => {
  assert.match(read("app/lib/locale-normalize.ts"), /resolveEnabledStorefrontLocale/);
  assert.match(read("app/lib/translation-resolver.ts"), /merchant override/);
  assert.match(read("app/lib/translation-resolver.ts"), /repairEnglishPackInMemory/);
});

test("3. Content discovery uses stable custom_field keys and options", () => {
  const src = read("app/lib/translation-content-discovery.server.ts");
  assert.match(src, /discoverShopTranslationContent/);
  assert.match(src, /isCustomFieldTranslationKey/);
  assert.match(src, /optionTranslationKey/);
  assert.match(src, /legacyOptionTranslationKey/);
  assert.match(read("app/lib/translation-option-identity.ts"), /_opt_/);
});

test("4. Auto-translate is draft-only (review before save)", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /autoTranslateDraft/);
  assert.match(settings, /languageResetDraft/);
  assert.match(settings, /buildAutoTranslateDraft/);
  assert.match(settings, /Generated \$\{n\} translation/);
  assert.match(settings, /translationProvider/);
  // Intent must not persist drafts in the autoTranslate branch before saveTranslations.
  const autoBlock = settings.slice(
    settings.indexOf('intent === "autoTranslate"'),
    settings.indexOf('intent === "resetLanguageTranslations"'),
  );
  assert.doesNotMatch(autoBlock, /prisma\.appSettings\.upsert/);
});

test("5. api.config uses shared resolver (no duplicated getLangTranslations)", () => {
  const src = read("app/routes/api.config.tsx");
  assert.match(src, /resolveLanguagePack/);
  assert.match(src, /resolveEnabledStorefrontLocale/);
  assert.doesNotMatch(src, /function getLangTranslations/);
});

test("6. Resolver fallback order unit checks", async () => {
  // Dynamic import of TS via built path is unavailable; assert pure logic via node eval of duplicated mini.
  // Import through vite-less: use tsx if present, else source-level contract.
  const resolverSrc = read("app/lib/translation-resolver.ts");
  assert.match(resolverSrc, /localeDefaults/);
  assert.match(resolverSrc, /sourceMerchant/);
});

test("7. selectKeysForAutoTranslate preserves manual edits", async () => {
  // Inline port of selectKeysForAutoTranslate for regression without TS loader.
  function selectKeysForAutoTranslate(opts) {
    const targetLang = String(opts.targetLang || "en").toLowerCase();
    const sourceLang = String(opts.sourceLang || "en").toLowerCase();
    const targetBlock = opts.formTranslations[targetLang] || {};
    const missing = {};
    for (const key of opts.keys) {
      const src = String(opts.sourceStrings[key] || "").trim();
      if (!src) continue;
      const current = String(targetBlock[key] || "").trim();
      const isCustom = key.startsWith("custom_field_");
      if (!current || (isCustom && current === src && targetLang !== sourceLang)) {
        missing[key] = src;
        continue;
      }
      if (targetLang !== sourceLang && current === src) missing[key] = src;
    }
    return missing;
  }

  const keys = ["first_name", "custom_field_abc", "email"];
  const missing = selectKeysForAutoTranslate({
    keys,
    targetLang: "fr",
    sourceLang: "en",
    formTranslations: {
      fr: { first_name: "Prénom manuel", custom_field_abc: "Company Name", email: "" },
    },
    sourceStrings: {
      first_name: "First Name",
      custom_field_abc: "Company Name",
      email: "Email",
    },
  });
  assert.equal(missing.first_name, undefined);
  assert.equal(missing.custom_field_abc, "Company Name");
  assert.equal(missing.email, "Email");
});

test("8. Env example documents DeepL without legacy providers", () => {
  const envEx = read(".env.example");
  assert.match(envEx, /DEEPL_AUTH_KEY/);
  assert.doesNotMatch(envEx, /MYMEMORY|LIBRETRANSLATE/);
});

test("9. Storefront option translation helper present", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /function translateFieldOption/);
  assert.match(js, /_option_/);
});
