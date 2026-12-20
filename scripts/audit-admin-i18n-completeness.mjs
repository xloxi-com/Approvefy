/**
 * Audits admin i18n packs: per-language key counts and strings identical to EN.
 * Usage: node scripts/audit-admin-i18n-completeness.mjs
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];

const ALLOW_IDENTICAL = new Set([
  "OK",
  "CSV",
  "SMTP",
  "HTML",
  "DeepL",
  "Basic",
  "Standard",
  "Premium",
  "B2B",
  "GDPR",
  "TLS",
  "SSL",
  "URL",
  "API",
  "ID",
  "—",
  "-",
  "Email",
  "Gmail",
  "Shopify",
  "Approvefy",
]);

function isAllowedIdentical(enVal, key) {
  if (typeof enVal !== "string") return true;
  const t = enVal.trim();
  if (t.length <= 2) return true;
  if (ALLOW_IDENTICAL.has(t)) return true;
  if (/^(Basic|Standard|Premium)(\s|$|—|,)/.test(t)) return true;
  if (key.toLowerCase().includes("csv") && t.includes("CSV")) return true;
  if (key.startsWith("dateFormatLabels.") && /\(e\.g\.|YYYY|MM|DD/.test(enVal)) return true;
  if (/^(Total|Action|Name|Mobile|Desktop|Copyright|Newsletter|Filter|Status)$/i.test(t) && t === enVal)
    return true;
  if (t === enVal && /^[A-Z0-9\s/&().,'":;!?—–-]+$/.test(t) && t.length < 12) return true;
  const COGNATES = new Set([
    "Actions",
    "Date",
    "Port",
    "Datum",
    "Data",
    "Status",
    "Details",
    "Premium",
    "Password",
    "Error",
    "Plan",
    "Options",
    "Preheader",
    "Radio",
    "Text",
    "Number",
    "Format",
    "Label",
    "Standard",
  ]);
  if (COGNATES.has(t) && t === enVal) return true;
  return false;
}

/** Shallow-merge nested objects one level (fieldLabels, dateFormatLabels). */
function deepMergeEn(en, overlay) {
  const out = { ...en };
  for (const [k, v] of Object.entries(overlay || {})) {
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      en[k] &&
      typeof en[k] === "object" &&
      !Array.isArray(en[k])
    ) {
      out[k] = { ...en[k], ...v };
    } else {
      out[k] = v;
    }
  }
  return out;
}

function extractObjectAt(code, startBraceIdx) {
  const start = startBraceIdx;
  let depth = 0;
  let i = start;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  const block = code.slice(start, i);
  return Function(`"use strict"; return (${block});`)();
}

const CHECKOUT_STUB = {
  blockedGuestMessage: "__guest__",
  blockedUnapprovedMessage: "__unapproved__",
  blockedStrictB2bMessage: "__strict__",
};

function findLangBlockStart(section, lang) {
  const re = new RegExp(`^  ${lang}:\\s*\\{`, "m");
  const m = section.match(re);
  if (!m) return -1;
  return section.indexOf(m[0]);
}

function parseLangBlockInSection(section, lang, en) {
  const idx = findLangBlockStart(section, lang);
  if (idx < 0) return {};
  const brace = section.indexOf("{", idx);
  try {
    const block = extractObjectSlice(section, brace);
    if (block.includes("...EN")) {
      return Function(
        `"use strict"; const EN = arguments[0]; const DEFAULT_CHECKOUT_MESSAGES = arguments[1]; return (${block});`,
      )(en, CHECKOUT_STUB);
    }
    return Function(`"use strict"; return (${block});`)();
  } catch {
    return {};
  }
}

function extractObjectSlice(code, startBraceIdx) {
  let depth = 0;
  let i = startBraceIdx;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  return code.slice(startBraceIdx, i);
}

function parseEnFromCode(code, marker) {
  const idx = code.indexOf(marker);
  if (idx < 0) return null;
  const brace = code.indexOf("{", idx);
  const block = extractObjectSlice(code, brace);
  try {
    return Function(
      `"use strict"; const DEFAULT_CHECKOUT_MESSAGES = arguments[0]; return (${block});`,
    )(CHECKOUT_STUB);
  } catch {
    return null;
  }
}

function parsePricingContentPack(filePath) {
  const code = fs.readFileSync(filePath, "utf8");
  const en = parseEnFromCode(code, "const EN: PricingContentPack");
  if (!en) return null;
  const byIdx = code.indexOf("const BY_LANG");
  const section = byIdx >= 0 ? code.slice(byIdx) : code;
  const byLang = {};
  for (const lang of LANGS) {
    byLang[lang] = parseLangBlockInSection(section, lang, en);
  }
  return { en, byLang };
}

function parseFormBuilderPack(filePath) {
  const code = fs.readFileSync(filePath, "utf8");
  try {
    const chrome = parseEnFromCode(code, "const EN_CHROME =");
    const field = parseEnFromCode(code, "const EN_FIELD:");
    const date = parseEnFromCode(code, "const EN_DATE:");
    if (!chrome || !field || !date) return null;
    const en = { ...chrome, fieldLabels: field, dateFormatLabels: date };
    const byIdx = code.indexOf("const BY_LANG");
    const section = byIdx >= 0 ? code.slice(byIdx) : code;
    const byLang = {};
    for (const lang of LANGS) {
      byLang[lang] = parseLangBlockInSection(section, lang, en);
    }
    return { en, byLang };
  } catch {
    return null;
  }
}

function parsePackModule(filePath) {
  const code = fs.readFileSync(filePath, "utf8");
  if (code.includes("const EN: FormBuilderAdminUiStrings")) {
    return parseFormBuilderPack(filePath);
  }
  const markers = [
    "const EN: AdminUiStrings",
    "const EN: CustomersAdminUiStrings",
    "const EN: CustomerDetailUiStrings",
    "const EN: FormBuilderAdminUiStrings",
    "const EN: FormConfigUiStrings",
    "const EN: HomeAdminUiStrings",
    "const EN: EmailCustomizerUiStrings",
    "const EN: EmailManagementUiStrings",
    "const EN: PricingUiStrings",
    "const EN: PreviewTestBillingUiStrings",
    "const EN: SmtpSetupUiStrings",
    "const EN: CustomerActionUiStrings",
  ];
  const marker = markers.find((m) => code.includes(m));
  if (!marker) return null;
  const en = parseEnFromCode(code, marker);
  if (!en) return null;

  const byLang = {};
  const byIdx = code.indexOf("const BY_LANG");
  const section = byIdx >= 0 ? code.slice(byIdx) : code;
  for (const lang of LANGS) {
    byLang[lang] = parseLangBlockInSection(section, lang, en);
  }

  return { en, byLang };
}

function flattenStrings(obj, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push([key, v]);
    else if (Array.isArray(v)) {
      v.forEach((item, idx) => {
        if (typeof item === "string") out.push([`${key}.${idx}`, item]);
      });
    } else if (v && typeof v === "object") out.push(...flattenStrings(v, key));
  }
  return out;
}

const PACKS = [
  "app/lib/admin-ui-i18n.ts",
  "app/lib/customers-admin-ui-i18n.ts",
  "app/lib/customer-detail-admin-ui-i18n.ts",
  "app/lib/form-builder-admin-ui-i18n.ts",
  "app/lib/form-config-ui-i18n.ts",
  "app/lib/home-admin-ui-i18n.ts",
  "app/lib/email-customizer-ui-i18n.ts",
  "app/lib/email-management-ui-i18n.ts",
  "app/lib/pricing-ui-i18n.ts",
  "app/lib/preview-test-billing-ui.ts",
  "app/lib/pricing-tier-content-i18n.ts",
  "app/lib/smtp-setup-ui-i18n.ts",
  "app/lib/customer-action-ui-i18n.ts",
];

console.log("Admin i18n completeness audit\n");
console.log("Pack | keys | lang | identical | allowed-skip | prose-gaps");
console.log("-".repeat(72));

let totalGaps = 0;

for (const rel of PACKS) {
  const fp = path.join(root, rel);
  if (!fs.existsSync(fp)) {
    console.log(`${rel} — MISSING`);
    continue;
  }

  let parsed = parsePackModule(fp);

  if (!parsed && rel.includes("pricing-tier-content")) {
    parsed = parsePricingContentPack(fp);
  }

  if (!parsed) {
    console.log(`${rel} — PARSE FAILED`);
    continue;
  }

  const { en, byLang } = parsed;
  const enFlat = flattenStrings(en);
  const keyCount = enFlat.length;

  for (const lang of LANGS) {
    const overlay = byLang[lang] || {};
    const merged = deepMergeEn(en, overlay);
    const mergedFlat = Object.fromEntries(flattenStrings(merged));
    let identical = 0;
    let allowed = 0;
    let gaps = 0;
    const gapKeys = [];

    for (const [key, enVal] of enFlat) {
      const lv = mergedFlat[key];
      if (lv === enVal) {
        identical++;
        if (isAllowedIdentical(enVal, key)) allowed++;
        else {
          gaps++;
          if (gapKeys.length < 8) gapKeys.push(key);
        }
      }
    }

    totalGaps += gaps;
    const name = path.basename(rel, ".ts");
    console.log(
      `${name} | ${keyCount} | ${lang} | ${identical} | ${allowed} | ${gaps}${gaps ? ` e.g. ${gapKeys.join(", ")}` : ""}`,
    );
  }
}

console.log("-".repeat(72));
console.log(`Total prose gaps (fr..pt): ${totalGaps}`);
