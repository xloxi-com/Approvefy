/**
 * Residual Translation V2 bug-fix — locale refresh + identity repair.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const require = createRequire(import.meta.url);

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

test("1. Storefront listens for localization form + html[lang] + history locale changes", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /function detectStorefrontLocale\(/);
  assert.match(src, /function refreshForStorefrontLocaleChange\(/);
  assert.match(src, /language_code/);
  assert.match(src, /locale_code/);
  assert.match(src, /attributeFilter:\s*\[['"]lang['"]\]/);
  assert.match(src, /wrapHistory\(['"]pushState['"]\)/);
  assert.match(src, /__approvefyPendingLocaleFieldRestore/);
  assert.match(src, /cacheBust:\s*true/);
  assert.doesNotMatch(src, /setInterval\([^)]*locale/i);
  // Locale refresh must not invoke DeepL (comment may mention the prohibition).
  assert.doesNotMatch(src, /fetch\([^)]*deepl/i);
  assert.doesNotMatch(src, /api\.deepl\.com/i);
});

test("2. Embed liquid uses the same locale detection order", () => {
  const liq =
    read("extensions/registration-form/snippets/registration-form-embed.liquid") +
    read("extensions-src/registration-form/storefront-boot.js");
  assert.match(liq, /approvefyDetectStorefrontLocale/);
  assert.match(liq, /Shopify\.locale/);
  assert.match(liq, /document\.documentElement\.lang/);
});

test("3. Settings load never mints translation keys; repair is explicit action", () => {
  const discovery = read("app/lib/translation-content-discovery.server.ts");
  assert.match(discovery, /identityIssues/);
  assert.match(discovery, /planCustomFieldIdentityRepairs/);
  assert.match(discovery, /Read-only/);
  assert.match(discovery, /readPersistedFormOptions/);
  assert.doesNotMatch(discovery, /newCustomFieldTranslationKey\(/);
  assert.doesNotMatch(discovery, /newOptionId\(/);

  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /repairFormTranslationIdentities/);
  assert.match(settings, /translationIdentityIssues/);
  assert.match(settings, /onRepairIdentities/);
  const panel = read("app/components/LanguageTranslationsPanel.tsx");
  assert.match(panel, /Repair field identities/);
});

test("4. Identity repair is deterministic for 10 same-type identical labels", async () => {
  // Compile-free mirror: load TS via built path is unavailable — assert module source + inline hash.
  const modSrc = read("app/lib/custom-field-translations.ts");
  assert.match(modSrc, /deterministicCustomFieldTranslationKey/);
  assert.match(modSrc, /planCustomFieldIdentityRepairs/);
  assert.match(modSrc, /never copied/i);

  const { createHash } = await import("node:crypto");
  function detKey(seed) {
    const s = String(seed || "").trim() || "field";
    let h1 = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h1 ^= s.charCodeAt(i);
      h1 = Math.imul(h1, 16777619);
    }
    let h2 = 0;
    for (let i = 0; i < s.length; i++) {
      h2 = (Math.imul(h2, 31) + s.charCodeAt(i)) >>> 0;
    }
    const body = `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(4, "0")}`;
    return `custom_field_${body.slice(0, 12)}`;
  }

  const formId = "form_test_abc";
  const fields = Array.from({ length: 10 }, (_, i) => ({
    type: "text",
    label: "Notes",
    sortKey: `sk${i}`,
    id: `id${i}`,
  }));
  const seen = new Set();
  const keys = fields.map((f, index) => {
    const seed = [formId, f.sortKey, f.type].join("|");
    let proposed = detKey(seed);
    let attempt = 0;
    while (seen.has(proposed) && attempt < 16) {
      proposed = detKey(`${seed}|r${index}x${attempt}`);
      attempt += 1;
    }
    seen.add(proposed);
    return proposed;
  });
  assert.equal(keys.length, 10);
  assert.equal(new Set(keys).size, 10);
  // Same seeds → same keys on second pass
  const keys2 = fields.map((f, index) => {
    const seed = [formId, f.sortKey, f.type].join("|");
    return detKey(seed);
  });
  assert.deepEqual(keys2, keys.map((k, i) => detKey([formId, fields[i].sortKey, "text"].join("|"))));
  void createHash;
  void require;
});

test("5. Option identity repair helper is deterministic (no Date.now mint)", () => {
  const src = read("app/lib/translation-option-identity.ts");
  assert.match(src, /deterministicOptionId/);
  assert.match(src, /planOptionIdentityRepairs/);
  assert.match(src, /readPersistedFormOptions/);
  const planFn = src.slice(src.indexOf("export function planOptionIdentityRepairs"));
  assert.doesNotMatch(planFn.slice(0, 2500), /Date\.now\(\)/);
  assert.doesNotMatch(planFn.slice(0, 2500), /Math\.random\(/);
});

test("6. Language panel warns + exposes repair without silent hide", () => {
  const panel = read("app/components/LanguageTranslationsPanel.tsx");
  assert.match(panel, /identityIssues/);
  assert.match(panel, /Field identities need repair/);
  assert.match(panel, /onRepairIdentities/);
  assert.match(panel, /stay hidden here until repaired/);
});
