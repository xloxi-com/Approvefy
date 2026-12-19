/**
 * Translation coverage audit (no TS loader required).
 * node scripts/audit-translation-coverage.cjs
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function extractObjectAt(src, start) {
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return src.slice(start + 1, i);
    }
  }
  return null;
}

function extractConstObject(src, name) {
  const markers = [`export const ${name}`, `const ${name}`];
  for (const marker of markers) {
    const idx = src.indexOf(marker);
    if (idx < 0) continue;
    return extractObjectAt(src, src.indexOf("{", idx));
  }
  return null;
}

function lineKeys(body) {
  return [...body.matchAll(/^[ \t]*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)].map((m) => m[1]);
}

function typeStringKeys(src, typeName) {
  const idx = src.indexOf(`export type ${typeName}`);
  if (idx < 0) return [];
  const body = extractObjectAt(src, src.indexOf("{", idx));
  if (!body) return [];
  return [...body.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*string/gm)].map((m) => m[1]);
}

function langKeys(src, lang) {
  const re = new RegExp(`\\b${lang}\\s*:\\s*\\{`);
  const m = src.match(re);
  if (!m) return [];
  const body = extractObjectAt(src, src.indexOf("{", m.index));
  return body ? lineKeys(body) : [];
}

function packReport(fileRel, typeName) {
  const src = fs.readFileSync(path.join(ROOT, fileRel), "utf8");
  const typeKeys = typeStringKeys(src, typeName);
  const perLang = {};
  for (const lang of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const localized = langKeys(src, lang);
    const missing = typeKeys.filter((k) => !localized.includes(k));
    perLang[lang] = {
      localizedKeys: localized.length,
      fallingBackToEn: missing.length,
      missingKeys: missing,
    };
  }
  return { file: fileRel, typeKeys: typeKeys.length, perLang };
}

const translations = fs.readFileSync(path.join(ROOT, "app/lib/translations.server.ts"), "utf8");
const storefront = { totalKeys: 0, perLang: {} };
const enBody = extractConstObject(translations, "DEFAULT_TRANSLATIONS_EN");
const enKeys = enBody ? lineKeys(enBody) : [];
storefront.totalKeys = enKeys.length;
for (const L of ["EN", "FR", "DE", "ES", "IT", "NL", "PL", "PT"]) {
  const body = extractConstObject(translations, `DEFAULT_TRANSLATIONS_${L}`);
  const keys = body ? lineKeys(body) : [];
  const missing = enKeys.filter((k) => !keys.includes(k));
  storefront.perLang[L.toLowerCase()] = {
    keys: keys.length,
    missing: missing.length,
    missingKeys: missing,
  };
}

const report = {
  supportedLanguages: ["en", "fr", "de", "es", "it", "nl", "pl", "pt"],
  storefront,
  adminPacks: [
    packReport("app/lib/settings-ui-i18n.ts", "SettingsStoreUiStrings"),
    packReport("app/lib/settings-approval-ui-i18n.ts", "SettingsApprovalUiStrings"),
    packReport("app/lib/settings-nav-ui-i18n.ts", "SettingsNavUiStrings"),
    packReport("app/lib/settings-checkout-ui-i18n.ts", "SettingsCheckoutUiStrings"),
    packReport("app/lib/settings-app-nav-ui-i18n.ts", "SettingsAppNavUiStrings"),
  ],
  email: {
    fields: ["subject", "preheader", "heading", "bodyHtml", "buttonLabel", "footerText"],
    note: "Per-language merchant packs in customerApprovalSettings; EN defaults + optional DeepL",
  },
  checkoutValidation: {
    note: "Merchant metafield messages (blockedGuest/Unapproved/StrictB2b); Function has no locale packs. Shopify-hosted auth stays Shopify-owned.",
  },
};

console.log(JSON.stringify(report, null, 2));
