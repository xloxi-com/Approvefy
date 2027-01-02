#!/usr/bin/env node
/**
 * Concatenate ordered storefront source modules into the canonical readable files
 * that tests and `build:storefront` already consume.
 *
 * Production still ships one registration-form.js and one registration-form.css.
 * Source modularity must not create extra CDN requests or a load waterfall.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const REGISTRATION_FORM_JS_MODULE_DIR =
  "extensions-src/registration-form/modules/registration-form";
export const REGISTRATION_FORM_CSS_MODULE_DIR =
  "extensions-src/registration-form/styles/modules";
export const REGISTRATION_FORM_JS_CONCAT =
  "extensions-src/registration-form/registration-form.js";
export const REGISTRATION_FORM_CSS_CONCAT =
  "extensions-src/registration-form/styles/registration-form.css";

async function listOrderedModules(relDir, ext) {
  const abs = path.join(root, relDir);
  const names = (await readdir(abs))
    .filter((name) => name.endsWith(ext))
    .sort((a, b) => a.localeCompare(b, "en"));
  if (!names.length) {
    throw new Error(`No ${ext} modules found in ${relDir}`);
  }
  return names.map((name) => path.join(relDir, name).replace(/\\/g, "/"));
}

export async function concatOrderedSources(relFiles) {
  const parts = [];
  for (const rel of relFiles) {
    parts.push(await readFile(path.join(root, rel), "utf8"));
  }
  return parts.join("");
}

export async function concatRegistrationFormJs() {
  const files = await listOrderedModules(REGISTRATION_FORM_JS_MODULE_DIR, ".js");
  return {
    files,
    source: await concatOrderedSources(files),
  };
}

export async function concatRegistrationFormCss() {
  const files = await listOrderedModules(REGISTRATION_FORM_CSS_MODULE_DIR, ".css");
  return {
    files,
    source: await concatOrderedSources(files),
  };
}

export async function writeConcatenatedStorefrontSources({ check = false } = {}) {
  const js = await concatRegistrationFormJs();
  const css = await concatRegistrationFormCss();
  const stale = [];

  const currentJs = await readFile(path.join(root, REGISTRATION_FORM_JS_CONCAT), "utf8").catch(() => "");
  const currentCss = await readFile(path.join(root, REGISTRATION_FORM_CSS_CONCAT), "utf8").catch(() => "");

  if (currentJs !== js.source) {
    if (check) stale.push(REGISTRATION_FORM_JS_CONCAT);
    else await writeFile(path.join(root, REGISTRATION_FORM_JS_CONCAT), js.source);
  }
  if (currentCss !== css.source) {
    if (check) stale.push(REGISTRATION_FORM_CSS_CONCAT);
    else await writeFile(path.join(root, REGISTRATION_FORM_CSS_CONCAT), css.source);
  }

  return { js, css, stale };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  writeConcatenatedStorefrontSources({ check })
    .then((result) => {
      if (check && result.stale.length) {
        for (const file of result.stale) {
          console.error(`out of date: ${file} (run npm run build:storefront)`);
        }
        process.exitCode = 1;
        return;
      }
      console.log(
        `concatenated registration-form.js from ${result.js.files.length} modules; css from ${result.css.files.length} modules`,
      );
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
