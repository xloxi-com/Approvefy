import fs from "node:fs";
import path from "node:path";
import { LANGS } from "./admin-i18n-gen-lib.mjs";

/**
 * @param {string} root
 * @param {string} cacheBaseName
 */
export function readCacheLocales(root, cacheBaseName) {
  const cacheDir = path.join(root, "scripts", "i18n-cache");
  /** @type {Record<string, Record<string, string>>} */
  const locales = {};
  for (const lang of LANGS) {
    const fp = path.join(cacheDir, `${cacheBaseName}.${lang}.json`);
    locales[lang] = JSON.parse(fs.readFileSync(fp, "utf8"));
  }
  return locales;
}