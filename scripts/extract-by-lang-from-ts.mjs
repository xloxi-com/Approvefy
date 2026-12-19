import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];

/**
 * @param {string} rel
 * @param {string} enMarker
 */
export function readEn(rel, enMarker) {
  const code = fs.readFileSync(path.join(root, rel), "utf8");
  const idx = code.indexOf(enMarker);
  const slice = code.slice(code.indexOf("{", idx), code.indexOf("};", idx) + 1);
  return Function(`"use strict"; return (${slice});`)();
}

/**
 * @param {string} rel
 */
export function readByLang(rel) {
  const code = fs.readFileSync(path.join(root, rel), "utf8");
  const byIdx = code.indexOf("const BY_LANG");
  const section = code.slice(byIdx);
  /** @type {Record<string, Record<string, string>>} */
  const out = {};
  for (const lang of LANGS) {
    const re = new RegExp(`^  ${lang}:\\s*\\{`, "m");
    const m = section.match(re);
    if (!m) continue;
    const idx = section.indexOf(m[0]);
    const raw = section.slice(
      section.indexOf("{", idx),
      section.indexOf("\n  },", section.indexOf("{", idx)) + 1,
    );
    try {
      out[lang] = Function(`"use strict"; return (${raw});`)();
    } catch {
      // multiline fallback
      const end = section.indexOf(`\n  ${lang === "pt" ? "};" : `${LANGS[LANGS.indexOf(lang) + 1] || "};"}`}`);
    }
  }
  return out;
}

function extractObjectSlice(code, startIdx) {
  let depth = 0;
  let i = code.indexOf("{", startIdx);
  const start = i;
  for (; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}") {
      depth--;
      if (depth === 0) {
        return code.slice(start, i + 1);
      }
    }
  }
  throw new Error("unclosed");
}

export function readByLangSafe(rel) {
  const code = fs.readFileSync(path.join(root, rel), "utf8");
  const byIdx = code.indexOf("const BY_LANG");
  const section = code.slice(byIdx);
  /** @type {Record<string, Record<string, string>>} */
  const out = {};
  for (const lang of LANGS) {
    const marker = `  ${lang}: `;
    const idx = section.indexOf(marker);
    if (idx < 0) continue;
    const raw = extractObjectSlice(section, idx + marker.length);
    out[lang] = Function(`"use strict"; return (${raw});`)();
  }
  return out;
}