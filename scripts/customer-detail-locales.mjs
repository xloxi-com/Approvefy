import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(import.meta.dirname, "locales");
const langs = ["fr", "de", "es", "it", "nl", "pl", "pt"];

/** @type {Record<string, Record<string, string>>} */
export const locales = Object.fromEntries(
  langs.map((lang) => [
    lang,
    JSON.parse(
      fs.readFileSync(path.join(dir, `customer-detail.${lang}.json`), "utf8"),
    ),
  ]),
);