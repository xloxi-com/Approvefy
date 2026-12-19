/**
 * One translate request per pack × language (batched strings). Respects rate limits.
 */
import fs from "node:fs";
import path from "node:path";
import { translate } from "@vitalets/google-translate-api";

const root = path.resolve(import.meta.dirname, "..");
const cacheDir = path.join(root, "scripts", "i18n-cache");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];
const SEG = "\n〈I18N_SEG〉\n";
const PACK_DELAY_MS = 3500;

import { pathToFileURL } from "node:url";

// Reuse parsers from bulk-fill (inline minimal)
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
  return Function(`"use strict"; return (${code.slice(start, i)});`)();
}

const CHECKOUT_STUB = {
  blockedGuestMessage: "__guest__",
  blockedUnapprovedMessage: "__unapproved__",
  blockedStrictB2bMessage: "__strict__",
};

function parseEnObject(code, marker) {
  const idx = code.indexOf(marker);
  if (idx < 0) throw new Error(`Missing ${marker}`);
  const block = code.slice(code.indexOf("{", idx));
  const slice = (() => {
    let depth = 0;
    let i = 0;
    for (; i < block.length; i++) {
      const c = block[i];
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
    }
    return block.slice(0, i);
  })();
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
  if (slice.includes("...EN")) {
    throw new Error("spread EN without context");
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
  try {
    const slice = extractObjectAt(section, section.indexOf("{", idx));
    const block = section.slice(
      section.indexOf("{", idx),
      section.indexOf("{", idx) + JSON.stringify(slice).length,
    );
    const raw = (() => {
      let depth = 0;
      const start = section.indexOf("{", idx);
      let i = start;
      for (; i < section.length; i++) {
        const c = section[i];
        if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
      return section.slice(start, i);
    })();
    if (raw.includes("...EN")) {
      return Function(
        `"use strict"; const EN = arguments[0]; return (${raw});`,
      )(fullEn);
    }
    return slice;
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

function setByPath(obj, path, value) {
  let cur = obj;
  for (let i = 0; i < path.length - 1; i++) {
    const p = path[i];
    if (/^\d+$/.test(p)) cur = cur[Number(p)];
    else {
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

function deepClone(o) {
  return JSON.parse(JSON.stringify(o));
}

const ALLOW_SAME = new Set([
  "OK", "CSV", "SMTP", "HTML", "DeepL", "Basic", "Standard", "Premium", "B2B", "GDPR",
  "Email", "Gmail", "Shopify", "Approvefy",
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
    const id = `__PH${i++}__`;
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

const PACKS = [
  { file: "app/lib/customers-admin-ui-i18n.ts", marker: "const EN: CustomersAdminUiStrings" },
  { file: "app/lib/customer-detail-admin-ui-i18n.ts", marker: "const EN: CustomerDetailUiStrings" },
  { file: "app/lib/form-config-ui-i18n.ts", marker: "const EN: FormConfigUiStrings" },
  { file: "app/lib/home-admin-ui-i18n.ts", marker: "const EN: HomeAdminUiStrings" },
  { file: "app/lib/email-customizer-ui-i18n.ts", marker: "const EN: EmailCustomizerUiStrings" },
  { file: "app/lib/pricing-ui-i18n.ts", marker: "const EN: PricingUiStrings" },
  { file: "app/lib/smtp-setup-ui-i18n.ts", marker: "const EN: SmtpSetupUiStrings" },
  { file: "app/lib/form-builder-admin-ui-i18n.ts", marker: "const EN: FormBuilderAdminUiStrings" },
  { file: "app/lib/pricing-tier-content-i18n.ts", marker: "const EN: PricingContentPack" },
  { file: "app/lib/customer-action-ui-i18n.ts", marker: "const EN: CustomerActionUiStrings" },
  { file: "app/lib/admin-ui-i18n.ts", marker: "const EN: AdminUiStrings" },
];

async function translateBatch(strings, to) {
  if (strings.length === 0) return [];
  const joined = strings.join(SEG);
  const { out, tokens } = protect(joined);
  let attempt = 0;
  while (attempt < 5) {
    try {
      const res = await translate(out, { from: "en", to });
      const restored = restore(res.text, tokens);
      const parts = restored.split(SEG);
      if (parts.length === strings.length) return parts;
      console.warn(`Split mismatch ${parts.length} vs ${strings.length}, retry`);
    } catch (e) {
      const wait = 8000 * (attempt + 1);
      console.warn(`Rate limit/wait ${wait}ms: ${e.message?.slice(0, 80)}`);
      await sleep(wait);
    }
    attempt++;
  }
  return strings;
}

for (const pack of PACKS) {
  const fp = path.join(root, pack.file);
  const code = fs.readFileSync(fp, "utf8");
  const en = parseEnObject(code, pack.marker);
  const slug = path.basename(pack.file, ".ts");
  const enLeaves = flattenLeaves(en);

  for (const lang of LANGS) {
    const cachePath = path.join(cacheDir, `${slug}.${lang}.json`);
    let locale = fs.existsSync(cachePath)
      ? JSON.parse(fs.readFileSync(cachePath, "utf8"))
      : parseLangBlock(code, en, lang) || deepClone(en);

    const todo = [];
    const paths = [];
    for (const { path: p, value: enVal } of enLeaves) {
      if (!shouldTranslate(enVal)) continue;
      const cur = getByPath(locale, p);
      if (cur === enVal) {
        todo.push(enVal);
        paths.push(p);
      }
    }

    if (todo.length === 0) {
      console.log(`${slug} ${lang}: complete`);
      continue;
    }

    console.log(`${slug} ${lang}: translating ${todo.length} strings (1 request)...`);
    const translated = await translateBatch(todo, lang);
    paths.forEach((p, i) => setByPath(locale, p, translated[i]));
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify(locale, null, 2), "utf8");
    await sleep(PACK_DELAY_MS);
  }
}

console.log("Batched fill done. Run: node scripts/apply-i18n-cache.mjs");