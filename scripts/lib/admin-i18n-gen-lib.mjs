import fs from "node:fs";
import path from "node:path";

export const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];

export function writeCache(root, cacheBaseName, locales) {
  const cacheDir = path.join(root, "scripts", "i18n-cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  for (const lang of LANGS) {
    fs.writeFileSync(
      path.join(cacheDir, `${cacheBaseName}.${lang}.json`),
      JSON.stringify(locales[lang], null, 2),
      "utf8",
    );
  }
}

/**
 * @param {{
 *   root: string;
 *   outFile: string;
 *   typeName: string;
 *   en: Record<string, string>;
 *   locales: Record<string, Record<string, string>>;
 *   cacheBaseName: string;
 *   extraTs?: string;
 *   getterName: string;
 * }} opts
 */
export function emitAdminI18nTs(opts) {
  const { en, locales, typeName, getterName, extraTs = "" } = opts;
  const keys = Object.keys(en);
  const typeBlock = keys.map((k) => `  ${k}: string;`).join("\n");
  const out = `import { normalizeLangCode } from "./languages";

export type ${typeName} = {
${typeBlock}
};

const EN: ${typeName} = ${JSON.stringify(en, null, 2)};

type Lang = ${LANGS.map((l) => `"${l}"`).join(" | ")};

const BY_LANG: Record<Lang, ${typeName}> = {
${LANGS.map((l) => `  ${l}: ${JSON.stringify(locales[l], null, 2)},`).join("\n")}
};

${extraTs}
export function ${getterName}(lang: string): ${typeName} {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}
`;
  fs.writeFileSync(path.join(opts.root, opts.outFile), out, "utf8");
  writeCache(opts.root, opts.cacheBaseName, locales);
  return keys.length;
}