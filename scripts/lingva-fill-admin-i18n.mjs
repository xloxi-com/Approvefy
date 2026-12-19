/**
 * Fill i18n-cache via Lingva (unofficial Google Translate proxy). ~1 req/s.
 * Usage: node scripts/lingva-fill-admin-i18n.mjs [pack-slug]
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cacheDir = path.join(root, "scripts", "i18n-cache");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];
const DELAY_MS = 1100;

const CHECKOUT_STUB = {
  blockedGuestMessage: "__guest__",
  blockedUnapprovedMessage: "__unapproved__",
  blockedStrictB2bMessage: "__strict__",
};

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

function parseEnObject(code, marker) {
  const idx = code.indexOf(marker);
  if (idx < 0) throw new Error(`Missing ${marker}`);
  const slice = extractObjectSlice(code, code.indexOf("{", idx));
  if (marker.includes("FormBuilderAdminUiStrings")) {
    const chrome = parseEnObject(code, "const EN_CHROME =");
    const field = parseEnObject(code, "const EN_FIELD:");
    const date = parseEnObject(code, "const EN_DATE:");
    return { ...chrome, fieldLabels: field, dateFormatLabels: date };
  }
  if (marker.includes("AdminUiStrings")) {
    return Function(
      `"use strict"; const DEFAULT_CHECKOUT_MESSAGES = arguments[0]; return (${slice});`,
    )(CHECKOUT_STUB);
  }
  return Function(`"use strict"; return (${slice});`)();
}

function parseLangBlock(code, fullEn, lang) {
  const byIdx = code.indexOf("const BY_LANG");
  const section = byIdx >= 0 ? code.slice(byIdx) : code;
  const re = new RegExp(`^  ${lang}:\\s*\\{`, "m");
  const m = section.match(re);
  if (!m) return null;
  const idx = section.indexOf(m[0]);
  const raw = extractObjectSlice(section, section.indexOf("{", idx));
  try {
    if (raw.includes("...EN")) {
      return Function(
        `"use strict"; const EN = arguments[0]; return (${raw});`,
      )(fullEn);
    }
    return Function(`"use strict"; return (${raw});`)();
  } catch {
    return null;
  }
}

function flattenLeaves(obj, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push({ path: key.split("."), value: v });
    else if (Array.isArray(v)) {
      v.forEach((item, idx) => {
        if (typeof item === "string") out.push({ path: key.split(".").concat(String(idx)), value: item });
      });
    } else if (v && typeof v === "object") out.push(...flattenLeaves(v, key));
  }
  return out;
}

function setByPath(obj, pathParts, value) {
  let cur = obj;
  for (let i = 0; i < pathParts.length - 1; i++) {
    const p = pathParts[i];
    if (!(p in cur)) cur[p] = /^\d+$/.test(pathParts[i + 1]) ? [] : {};
    cur = cur[p];
  }
  const last = pathParts[pathParts.length - 1];
  if (/^\d+$/.test(last)) cur[Number(last)] = value;
  else cur[last] = value;
}

function getByPath(obj, pathParts) {
  let cur = obj;
  for (const p of pathParts) {
    if (cur == null) return undefined;
    cur = /^\d+$/.test(p) ? cur[Number(p)] : cur[p];
  }
  return cur;
}

const ALLOW_SAME = new Set([
  "OK", "CSV", "SMTP", "HTML", "DeepL", "Basic", "Standard", "Premium", "B2B", "GDPR",
  "Email", "Gmail", "Shopify", "Approvefy", "TLS", "SSL", "URL", "API",
]);

function shouldTranslate(enVal) {
  if (typeof enVal !== "string") return false;
  const t = enVal.trim();
  if (t.length <= 2) return false;
  if (ALLOW_SAME.has(t)) return false;
  if (/^Subscribe — (Basic|Standard|Premium)$/.test(t)) return false;
  return true;
}

function protect(text) {
  const tokens = [];
  let i = 0;
  const out = text.replace(/\{\{[\s\S]*?\}\}|\{[a-zA-Z0-9_]+\}/g, (m) => {
    const id = `⟦PH${i++}⟧`;
    tokens.push([id, m]);
    return id;
  });
  return { out, tokens };
}

function restore(text, tokens) {
  let r = text;
  for (const [id, m] of tokens) r = r.split(id).join(m);
  return r;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function lingvaTranslate(text, to) {
  const { out, tokens } = protect(text);
  const url = `https://lingva.ml/api/v1/en/${to}/${encodeURIComponent(out)}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status}`);
      const j = await res.json();
      if (!j.translation) throw new Error("no translation");
      return restore(j.translation, tokens);
    } catch (e) {
      await sleep(2500 * (attempt + 1));
    }
  }
  return text;
}

const PACKS = [
  { file: "app/lib/customers-admin-ui-i18n.ts", marker: "const EN: CustomersAdminUiStrings" },
  { file: "app/lib/customer-detail-admin-ui-i18n.ts", marker: "const EN: CustomerDetailUiStrings" },
  { file: "app/lib/form-config-ui-i18n.ts", marker: "const EN: FormConfigUiStrings" },
  { file: "app/lib/home-admin-ui-i18n.ts", marker: "const EN: HomeAdminUiStrings" },
  { file: "app/lib/email-customizer-ui-i18n.ts", marker: "const EN: EmailCustomizerUiStrings" },
  { file: "app/lib/pricing-ui-i18n.ts", marker: "const EN: PricingUiStrings" },
  { file: "app/lib/form-builder-admin-ui-i18n.ts", marker: "const EN: FormBuilderAdminUiStrings" },
  { file: "app/lib/pricing-tier-content-i18n.ts", marker: "const EN: PricingContentPack" },
  { file: "app/lib/admin-ui-i18n.ts", marker: "const EN: AdminUiStrings" },
];

const onlySlug = process.argv[2];

for (const pack of PACKS) {
  const slug = path.basename(pack.file, ".ts");
  if (onlySlug && onlySlug !== slug) continue;

  const fp = path.join(root, pack.file);
  const code = fs.readFileSync(fp, "utf8");
  const en = parseEnObject(code, pack.marker);
  const enLeaves = flattenLeaves(en);

  for (const lang of LANGS) {
    const cachePath = path.join(cacheDir, `${slug}.${lang}.json`);
    let locale = fs.existsSync(cachePath)
      ? JSON.parse(fs.readFileSync(cachePath, "utf8"))
      : parseLangBlock(code, en, lang) ?? JSON.parse(JSON.stringify(en));

    let translatedCount = 0;
    for (const { path: p, value: enVal } of enLeaves) {
      if (!shouldTranslate(enVal)) continue;
      const cur = getByPath(locale, p);
      if (cur !== enVal) continue;
      const t = await lingvaTranslate(enVal, lang);
      setByPath(locale, p, t);
      translatedCount++;
      process.stdout.write(`\r${slug} ${lang}: ${translatedCount}   `);
      await sleep(DELAY_MS);
    }
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify(locale, null, 2), "utf8");
    console.log(`\n${slug} ${lang}: wrote cache (${translatedCount} new)`);
  }
}

console.log("Done. Run: node scripts/apply-i18n-cache.mjs && node scripts/gen-customer-i18n.mjs && node scripts/gen-customer-detail-i18n.mjs");