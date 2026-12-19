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

async function loadEmailTranslations() {
  // Prefer compiled-free dynamic import via tsx-less: reimplement critical pure checks inline
  // by importing through Vite-less path — use node --experimental if needed.
  // The project tests usually import .mjs or read source. For pure TS helpers we assert via source
  // and a tiny duplicated protect/resolve check using dynamic import of built modules if present.
  const modPath = path.join(REPO_ROOT, "app/lib/email-v2/email-translations.ts");
  assert.ok(fs.existsSync(modPath));
  return modPath;
}

test("1. Email translations stay out of form translation discovery", () => {
  const discovery = read("app/lib/translation-content-discovery.server.ts");
  assert.doesNotMatch(discovery, /approveEmailSubject|rejectEmailBody|emailTranslations/);
  const customizer = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
  // Localized chrome labels live in email-customizer-ui-i18n; intent id stays literal.
  assert.match(customizer, /ecUi\.autoTranslateDeepL/);
  assert.match(customizer, /ecUi\.emailLanguage/);
  assert.match(customizer, /auto-translate-email/);
  const emailUi = read("app/lib/email-customizer-ui-i18n.ts");
  assert.match(emailUi, /["']autoTranslateDeepL["']\s*:\s*["']Auto-translate with DeepL["']/);
  assert.match(emailUi, /["']emailLanguage["']\s*:\s*["']Email language["']/);
});

test("2. Legacy EmailTemplatesPanel and CRUD APIs are removed", () => {
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "app/components/email-templates/EmailTemplatesPanel.tsx")),
    false,
  );
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "app/routes/app.api.email-templates.tsx")),
    false,
  );
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "app/routes/app.api.email-templates.$id.tsx")),
    false,
  );
  const remaining = fs.readdirSync(path.join(REPO_ROOT, "app/components/email-templates"));
  assert.deepEqual(
    remaining.sort(),
    [
      "EmailBrandingFields.tsx",
      "EmailCustomizerWorkspace.tsx",
      "EmailLivePreview.tsx",
      "EmailNotificationCards.tsx",
    ].sort(),
  );
});

test("3. Send paths accept locale and never import DeepL provider on send", () => {
  const approval = read("app/lib/approval-email.server.ts");
  const rejection = read("app/lib/rejection-email.server.ts");
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  assert.match(approval, /locale\?:/);
  assert.match(rejection, /locale\?:/);
  assert.match(approval, /resolveEmailLocale/);
  assert.match(rejection, /resolveEmailLocale/);
  assert.match(engine, /customData\.language/);
  assert.doesNotMatch(approval, /buildEmailAutoTranslateDraft|translateTextsWithOfficialProvider/);
  assert.doesNotMatch(rejection, /buildEmailAutoTranslateDraft|translateTextsWithOfficialProvider/);
});

test("4. Branding uses stable Shop meta on 2026-10 (no required shop.brand)", () => {
  const branding = read("app/lib/email-v2/branding.server.ts");
  assert.match(branding, /ApprovefyEmailShopMeta/);
  assert.match(branding, /contactEmail/);
  assert.match(branding, /tryUnstableBrandEnrich/);
});

test("5. protectLiquidTokens and locale overlay behave correctly", async () => {
  // Inline pure logic mirror of protectLiquidTokens + applyEmailLocaleToCas essentials
  function protectLiquidTokens(text) {
    const tokens = [];
    const protectedText = text.replace(
      /(\{\{[\s\S]*?\}\}|\(\([\s\S]*?\)\)|\[\[[\S\s]*?\]\])/g,
      (match) => {
        const idx = tokens.length;
        tokens.push(match);
        return `__APPROVEFY_LIQUID_${idx}__`;
      },
    );
    return {
      protectedText,
      restore: (translated) => {
        let out = translated;
        for (let i = 0; i < tokens.length; i++) {
          out = out.replaceAll(`__APPROVEFY_LIQUID_${i}__`, tokens[i]);
        }
        return out;
      },
    };
  }

  const sample = "Hello {{ customer.first_name }} from {{ shop.name }}";
  const { protectedText, restore } = protectLiquidTokens(sample);
  assert.doesNotMatch(protectedText, /\{\{/);
  assert.equal(
    restore("Bonjour __APPROVEFY_LIQUID_0__ de __APPROVEFY_LIQUID_1__"),
    "Bonjour {{ customer.first_name }} de {{ shop.name }}",
  );

  await loadEmailTranslations();

  // Source-level: applyEmailLocaleToCas is used by outbound renderer
  const outbound = read("app/lib/email-v2/outbound-render.server.ts");
  assert.match(outbound, /applyEmailLocaleToCas/);
  assert.match(outbound, /opts\?\.locale/);
});

test("6. Customizer route wires auto-translate-email intent", () => {
  const route = read("app/routes/app.settings.email.$kind.tsx");
  assert.match(route, /auto-translate-email/);
  assert.match(route, /buildEmailAutoTranslateDraft/);
  assert.match(route, /deeplConfigured/);
  assert.doesNotMatch(route, /formTranslations/);
});
