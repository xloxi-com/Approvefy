/**
 * Fills missing non-EN admin i18n strings via Google Translate (unofficial API).
 * Caches per pack/lang in scripts/i18n-cache/*.json — re-run merges new EN keys only.
 * Usage: node scripts/bulk-fill-admin-i18n.mjs [--pack=customers-admin-ui-i18n]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { translate } from "@vitalets/google-translate-api";

const root = path.resolve(import.meta.dirname, "..");
const cacheDir = path.join(root, "scripts", "i18n-cache");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];
const DELAY_MS = 60;

const PACKS = [
  {
    file: "app/lib/customers-admin-ui-i18n.ts",
    enConst: "const EN: CustomersAdminUiStrings",
    byLangType: "CustomersAdminUiStrings",
  },
  {
    file: "app/lib/customer-detail-admin-ui-i18n.ts",
    enConst: "const EN: CustomerDetailUiStrings",
    byLangType: "CustomerDetailUiStrings",
  },
  {
    file: "app/lib/form-config-ui-i18n.ts",
    enConst: "const EN: FormConfigUiStrings",
    byLangType: "FormConfigUiStrings",
  },
  {
    file: "app/lib/home-admin-ui-i18n.ts",
    enConst: "const EN: HomeAdminUiStrings",
    byLangType: "HomeAdminUiStrings",
  },
  {
    file: "app/lib/email-customizer-ui-i18n.ts",
    enConst: "const EN: EmailCustomizerUiStrings",
    byLangType: "EmailCustomizerUiStrings",
  },
  {
    file: "app/lib/pricing-ui-i18n.ts",
    enConst: "const EN: PricingUiStrings",
    byLangType: "PricingUiStrings",
  },
  {
    file: "app/lib/smtp-setup-ui-i18n.ts",
    enConst: "const EN: SmtpSetupUiStrings",
    byLangType: "SmtpSetupUiStrings",
  },
  {
    file: "app/lib/form-builder-admin-ui-i18n.ts",
    enConst: "const EN: FormBuilderAdminUiStrings",
    byLangType: "FormBuilderAdminUiStrings",
    nested: ["fieldLabels", "dateFormatLabels"],
  },
  {
    file: "app/lib/pricing-tier-content-i18n.ts",
    enConst: "const EN: PricingContentPack",
    byLangType: "PricingContentPack",
    arrays: ["basicFeatures", "standardFeatures", "premiumFeatures", "compare"],
  },
  {
    file: "app/lib/admin-ui-i18n.ts",
    enConst: "const EN: AdminUiStrings",
    byLangType: "AdminUiStrings",
  },
  {
    file: "app/lib/customer-action-ui-i18n.ts",
    enConst: "const EN: CustomerActionUiStrings",
    byLangType: "CustomerActionUiStrings",
  },
];

const ALLOW_SAME = new Set([
  "OK", "CSV", "SMTP", "HTML", "DeepL", "Basic", "Standard", "Premium", "B2B", "GDPR",
  "TLS", "SSL", "URL", "API", "ID", "Email", "Gmail", "Shopify", "Approvefy",
]);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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

function parseEnObject(code, marker) {
  const idx = code.indexOf(marker);
  if (idx < 0) throw new Error(`Missing ${marker}`);
  return extractObjectAt(code, code.indexOf("{", idx));
}

function parseLangBlock(code, lang) {
  const needle = `  ${lang}: {`;
  const idx = code.indexOf(needle);
  if (idx < 0) return null;
  try {
    return extractObjectAt(code, code.indexOf("{", idx));
  } catch {
    return null;
  }
}

function deepClone(o) {
  return JSON.parse(JSON.stringify(o));
}

function flattenLeaves(obj, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push({ path: key.split("."), value: v });
    else if (Array.isArray(v)) {
      v.forEach((item, idx) => {
        if (typeof item === "string") out.push({ path: [...key.split("."), String(idx)], value: item });
      });
    } else if (v && typeof v === "object") out.push(...flattenLeaves(v, key));
  }
  return out;
}

function setByPath(obj, path, value) {
  let cur = obj;
  for (let i = 0; i < path.length - 1; i++) {
    const p = path[i];
    if (/^\d+$/.test(p)) {
      const idx = Number(p);
      if (!Array.isArray(cur)) throw new Error("Expected array");
      cur = cur[idx];
    } else {
      if (!(p in cur)) cur[p] = /^\d+$/.test(path[i + 1]) ? [] : {};
      cur = cur[p];
    }
  }
  const last = path[path.length - 1];
  if (/^\d+$/.test(last)) cur[Number(last)] = value;
  else cur[last] = value;
}

function getByPath(obj, path) {
  let cur = obj;
  for (const p of path) {
    if (cur == null) return undefined;
    cur = /^\d+$/.test(p) ? cur[Number(p)] : cur[p];
  }
  return cur;
}

function shouldTranslate(enVal, keyPath) {
  if (typeof enVal !== "string") return false;
  const t = enVal.trim();
  if (t.length <= 2) return false;
  if (ALLOW_SAME.has(t)) return false;
  if (/^Subscribe — (Basic|Standard|Premium)$/.test(t)) return false;
  return true;
}

function protectPlaceholders(text) {
  const tokens = [];
  let i = 0;
  const protectedText = text.replace(/\{\{[\s\S]*?\}\}|\{[a-zA-Z0-9_]+\}/g, (m) => {
    const id = `__PH${i++}__`;
    tokens.push([id, m]);
    return id;
  });
  return { protectedText, tokens };
}

function restorePlaceholders(text, tokens) {
  let out = text;
  for (const [id, m] of tokens) out = out.split(id).join(m);
  return out;
}

async function translateValue(text, to) {
  const { protectedText, tokens } = protectPlaceholders(text);
  const res = await translate(protectedText, { from: "en", to });
  return restorePlaceholders(res.text, tokens);
}

async function fillPack(packFilter) {
  for (const pack of PACKS) {
    if (packFilter && !pack.file.includes(packFilter)) continue;
    const fp = path.join(root, pack.file);
    const code = fs.readFileSync(fp, "utf8");
    const en = parseEnObject(code, pack.enConst);
    const packSlug = path.basename(pack.file, ".ts");

    for (const lang of LANGS) {
      const cachePath = path.join(cacheDir, `${packSlug}.${lang}.json`);
      let locale = fs.existsSync(cachePath)
        ? JSON.parse(fs.readFileSync(cachePath, "utf8"))
        : parseLangBlock(code, lang) || deepClone(en);

      const leaves = flattenLeaves(en);
      let translated = 0;
      for (const { path: p, value: enVal } of leaves) {
        if (!shouldTranslate(enVal, p)) continue;
        const cur = getByPath(locale, p);
        if (cur !== enVal) continue;
        try {
          const tv = await translateValue(enVal, lang);
          setByPath(locale, p, tv);
          translated++;
          await sleep(DELAY_MS);
        } catch (e) {
          console.warn(`FAIL ${packSlug} ${lang} ${p.join(".")}: ${e.message}`);
        }
      }
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(locale, null, 2), "utf8");
      console.log(`${packSlug} ${lang}: +${translated} translations (cache)`);
    }
  }
}

const arg = process.argv.find((a) => a.startsWith("--pack="));
const packFilter = arg ? arg.split("=")[1] : null;

await fillPack(packFilter);
console.log("Done.");