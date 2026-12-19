/**
 * Emit `export const locales = …` from i18n-cache for embedding in gen scripts.
 * Usage: node scripts/dump-cache-locales-module.mjs customers-admin-ui-i18n
 */
import fs from "node:fs";
import path from "node:path";
import { readCacheLocales } from "./lib/read-i18n-cache-locales.mjs";

const slug = process.argv[2];
if (!slug) {
  console.error("usage: dump-cache-locales-module.mjs <cache-base>");
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, "..");
const locales = readCacheLocales(root, slug);
process.stdout.write(`export const locales = ${JSON.stringify(locales, null, 2)};\n`);