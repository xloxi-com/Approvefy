#!/usr/bin/env node
/**
 * Copies compact 4x3 SVG flags into the theme app extension assets folder.
 * Source of truth for ISO coverage is COUNTRY_PHONES in registration-form.js.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "extensions-src/registration-form/flags");
const outDir = path.join(root, "extensions/registration-form/assets");

const ALIASES = {
  AC: "sh",
  TA: "sh",
  UK: "gb",
};

function parseCountryPhones(jsSource) {
  const match = jsSource.match(/var COUNTRY_PHONES = \[([\s\S]*?)\];/);
  if (!match) throw new Error("COUNTRY_PHONES array not found");
  return Array.from(match[1].matchAll(/\{c:'([A-Z]{2})'/g), (row) => row[1]);
}

function minifySvg(svg) {
  return `${svg
    .replace(/<\?xml[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s+/g, " ")
    .replace(/>\s+</g, "><")
    .trim()}\n`;
}

export async function generateCountryFlagAssets({ check = false } = {}) {
  const js = await readFile(path.join(root, "extensions-src/registration-form/registration-form.js"), "utf8");
  const codes = parseCountryPhones(js);
  if (!check) await mkdir(srcDir, { recursive: true });
  const missing = [];
  let stale = 0;
  for (const iso of codes) {
    const lower = iso.toLowerCase();
    const alias = (ALIASES[iso] || lower).toLowerCase();
    const srcPath = path.join(srcDir, `${alias}.svg`);
    let svg = await readFile(srcPath, "utf8").catch(() => "");
    if (!svg) {
      missing.push(iso);
      continue;
    }
    const output = minifySvg(svg);
    const outPath = path.join(outDir, `approvefy-flag-${lower}.svg`);
    if (check) {
      const current = await readFile(outPath, "utf8").catch(() => "");
      if (current !== output) stale += 1;
    } else {
      await writeFile(outPath, output);
    }
  }
  if (missing.length) {
    throw new Error(`Missing local flag SVGs for: ${missing.join(", ")}`);
  }
  return { count: codes.length, stale };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  generateCountryFlagAssets({ check })
    .then((result) => {
      if (check && result.stale) {
        console.error(`out of date: ${result.stale} flag assets (run npm run build:storefront)`);
        process.exitCode = 1;
        return;
      }
      console.log(`country flags: ${result.count}`);
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
