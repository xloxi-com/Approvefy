import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(import.meta.dirname, "locales");
const fr = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "_fr-customers.json"), "utf8"),
);

/** @type {Record<string, Record<string, string>>} */
export const locales = {
  fr,
  de: JSON.parse(fs.readFileSync(path.join(dir, "customers-admin.de.json"), "utf8")),
  es: JSON.parse(fs.readFileSync(path.join(dir, "customers-admin.es.json"), "utf8")),
  it: JSON.parse(fs.readFileSync(path.join(dir, "customers-admin.it.json"), "utf8")),
  nl: JSON.parse(fs.readFileSync(path.join(dir, "customers-admin.nl.json"), "utf8")),
  pl: JSON.parse(fs.readFileSync(path.join(dir, "customers-admin.pl.json"), "utf8")),
  pt: JSON.parse(fs.readFileSync(path.join(dir, "customers-admin.pt.json"), "utf8")),
};