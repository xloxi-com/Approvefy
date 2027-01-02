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

test("1. Editor omits obsolete unreachable catalog keys", () => {
  const src = read("app/lib/translation-content-discovery.server.ts");
  assert.doesNotMatch(src, /"step_x_of_y"/);
  assert.doesNotMatch(src, /"notice_message"/);
  assert.doesNotMatch(src, /"logged_in_checkout_modal_title"/);
  assert.doesNotMatch(src, /"logged_in_checkout_continue"/);
  // Catalog still retains them for resolver fallback / legacy packs.
  const catalog = read("app/lib/translations.server.ts");
  assert.match(catalog, /step_x_of_y:/);
  assert.match(catalog, /notice_message:/);
});

test("2. Discovery gates validation/chrome by form capabilities", () => {
  const src = read("app/lib/translation-content-discovery.server.ts");
  assert.match(src, /detectFormEditorCapabilities/);
  assert.match(src, /hasFile/);
  assert.match(src, /hasDate/);
  assert.match(src, /multiStep/);
  assert.match(src, /VALIDATION_FILE/);
  assert.match(src, /FORM_CHROME_MULTISTEP/);
});

test("3. Auto-translate / save avoid extra Shopify readiness round-trips", () => {
  const settings = read("app/routes/app.settings.tsx");
  const autoBlock = settings.slice(
    settings.indexOf('intent === "autoTranslate"'),
    settings.indexOf('intent === "resetLanguageTranslations"'),
  );
  assert.doesNotMatch(autoBlock, /inspectCheckoutValidationReadiness/);
  assert.match(autoBlock, /customerAccountsVersion/);
  const saveBlock = settings.slice(
    settings.indexOf('intent === "saveTranslations"'),
    settings.indexOf('intent !== "save"'),
  );
  assert.doesNotMatch(saveBlock, /inspectCheckoutValidationReadiness/);
});

test("4. DeepL is sole provider; credentials never rendered client-side", () => {
  const provider = read("app/lib/translation-provider.server.ts");
  assert.match(provider, /DEEPL_AUTH_KEY/);
  assert.match(provider, /getTranslationProviderStatus/);
  const settings = read("app/routes/app.settings.tsx");
  assert.doesNotMatch(settings, /DEEPL_AUTH_KEY/);
  assert.doesNotMatch(settings, /process\.env\.DEEPL/);
  const panel = read("app/components/LanguageTranslationsPanel.tsx");
  assert.doesNotMatch(panel, /DEEPL_AUTH_KEY|api-key|auth_key/i);
});

test("5. Stable option IDs + legacy migration remain non-destructive", () => {
  const id = read("app/lib/translation-option-identity.ts");
  assert.match(id, /_opt_/);
  assert.match(id, /migrateLegacyOptionKeysInPacks/);
  assert.match(id, /TRANSLATION_SOURCES_PACK/);
  const sf = read("extensions-src/registration-form/registration-form.js");
  assert.match(sf, /_opt_/);
  assert.match(sf, /_option_/);
});

test("6. Settings load still does not write formTranslations", () => {
  const settings = read("app/routes/app.settings.tsx");
  const loader = settings.slice(
    settings.indexOf("export const loader"),
    settings.indexOf("export const action"),
  );
  const languageSection = read("app/lib/settings-section-diagnostics.server.ts");
  assert.match(languageSection, /migrateLegacyOptionKeysInPacks/);
  assert.doesNotMatch(loader, /formTranslations[\s\S]{0,120}prisma\.appSettings\.upsert/);
  assert.doesNotMatch(languageSection, /prisma\.appSettings\.(upsert|update)/);
});

test("7. Feature flags still hide auth / checkout / password sections", () => {
  const src = read("app/lib/translation-content-discovery.server.ts");
  assert.match(src, /showAuthTabs/);
  assert.match(src, /showCheckoutApprovalPopup/);
  assert.match(src, /passwordCollectionAllowed/);
});

test("8. No legacy translation packages restored", () => {
  assert.equal(fs.existsSync(path.join(REPO_ROOT, "app/lib/translate.server.ts")), false);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies?.["api-translator"], undefined);
  assert.equal(pkg.devDependencies?.["api-translator"], undefined);
});
