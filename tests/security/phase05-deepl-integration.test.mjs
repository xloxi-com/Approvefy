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

test("1. .env is gitignored; example documents DeepL without real secrets", () => {
  const gitignore = read(".gitignore");
  assert.match(gitignore, /^\.env$/m);
  const example = read(".env.example");
  assert.match(example, /DEEPL_AUTH_KEY/);
  assert.match(example, /DEEPL_API_URL/);
  // Example may mention free-tier `:fx` suffix in comments, but must not embed a real key UUID.
  assert.doesNotMatch(example, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
});

test("2. Provider normalizes API base URL and supports usage + quota errors", () => {
  const src = read("app/lib/translation-provider.server.ts");
  assert.match(src, /resolveDeepLApiBaseUrl/);
  assert.match(src, /fetchDeepLUsage/);
  assert.match(src, /\/v2\/translate/);
  assert.match(src, /\/v2\/usage/);
  assert.match(src, /character quota/i);
  assert.match(src, /BATCH_SIZE/);
  assert.doesNotMatch(src, /LibreTranslate|api-translator|MyMemory/i);
});

test("3. Client Settings UI never embeds DeepL credentials", () => {
  assert.doesNotMatch(read("app/routes/app.settings.tsx"), /DEEPL_AUTH_KEY|7519eeec/i);
  assert.doesNotMatch(read("app/components/LanguageTranslationsPanel.tsx"), /DEEPL_AUTH_KEY|api-free\.deepl/i);
});

test("4. Auto-translate remains draft-only before Save", () => {
  const settings = read("app/routes/app.settings.tsx");
  const autoBlock = settings.slice(
    settings.indexOf('intent === "autoTranslate"'),
    settings.indexOf('intent === "resetLanguageTranslations"'),
  );
  assert.match(autoBlock, /autoTranslateDraft/);
  assert.doesNotMatch(autoBlock, /prisma\.appSettings\.upsert/);
  assert.match(autoBlock, /buildAutoTranslateDraft/);
});

test("5. Isolated staging runner injects DeepL keys only from .env", () => {
  const src = read("scripts/staging/run-shopify-dev-isolated.cjs");
  assert.match(src, /DEEPL_AUTH_KEY/);
  assert.match(src, /deeplFromDotEnv/);
  assert.match(src, /never load production DATABASE_URL/i);
});

test("6. Storefront config path does not call DeepL", () => {
  const api = read("app/routes/api.config.tsx");
  assert.doesNotMatch(api, /translateTextsWithOfficialProvider|DEEPL_|buildAutoTranslateDraft/);
  assert.match(api, /resolveLanguagePack|resolveEnabledStorefrontLocale/);
});
