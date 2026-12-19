/**
 * Generates Liquid snippets for native phone country <select> options
 * from COUNTRY_PHONES in extensions-src/registration-form/registration-form.js.
 *
 * Options/dial use compact pipe tables + Liquid loops to stay under the TAE
 * 100 KB Liquid budget while preserving Liquid-first name labels + dials.
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function englishRegionName(iso) {
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    return dn.of(iso) || iso;
  } catch {
    return iso;
  }
}

function parseCountryPhones(jsSource) {
  const m = jsSource.match(/var COUNTRY_PHONES = \[([\s\S]*?)\];/);
  if (!m) throw new Error("COUNTRY_PHONES array not found in registration-form.js");
  const arr = [];
  // Compact Phase 13I shape: {c:'XX',d:'+NN'} — English labels via Intl.
  // Legacy shape with n:'Name' still accepted.
  const re = /\{c:'([A-Z]{2})',d:'(\+[0-9]+)'(?:,n:'([^']*)')?\}/g;
  let x;
  while ((x = re.exec(m[1]))) {
    arr.push({ c: x[1], d: x[2], n: x[3] || englishRegionName(x[1]) });
  }
  if (arr.length < 100) throw new Error(`Expected 100+ countries, got ${arr.length}`);
  return arr;
}

function escapePipeField(s) {
  // Pipe/comma are row delimiters — region names must not contain them.
  const out = String(s);
  if (out.includes("|") || out.includes(",")) {
    throw new Error(`Country label contains delimiter: ${out}`);
  }
  return out;
}

export async function generatePhoneCountryLiquid() {
  const jsPath = path.join(root, "extensions-src/registration-form/registration-form.js");
  const jsSource = await readFile(jsPath, "utf8");
  const countries = parseCountryPhones(jsSource);

  const jsonPath = path.join(root, "extensions-src/registration-form/country-phones.json");
  await writeFile(jsonPath, `${JSON.stringify(countries, null, 0)}\n`);

  // Name-first labels; English alpha sort for Liquid-first paint.
  // Storefront JS re-localizes labels and re-sorts by active locale on enhance.
  const sortedForOptions = countries.slice().sort((a, b) =>
    a.n.localeCompare(b.n, "en", { sensitivity: "base" }),
  );

  const optionTable = sortedForOptions
    .map((cp) => `${cp.c}|${cp.d}|${escapePipeField(cp.n)}`)
    .join(",");
  const dialTable = countries.map((cp) => `${cp.c}|${cp.d}`).join(",");

  // Compact tables + loops: same Liquid-first <option> output, far less snippet bytes.
  const opts =
    `{%- assign _phone_sel = selected | default: iso | default: "US" | upcase -%}` +
    `{%- assign _phone_rows = ${JSON.stringify(optionTable)} | split: "," -%}` +
    `{%- for _row in _phone_rows -%}` +
    `{%- assign _p = _row | split: "|" -%}` +
    `<option value="{{ _p[0] }}" data-dial="{{ _p[1] }}"{% if _phone_sel == _p[0] %} selected{% endif %}>{{ _p[2] | escape }}</option>` +
    `{%- endfor -%}\n`;

  const dial =
    `{%- assign _iso = iso | default: "US" | upcase -%}` +
    `{%- assign _dial_found = "+1" -%}` +
    `{%- assign _dial_rows = ${JSON.stringify(dialTable)} | split: "," -%}` +
    `{%- for _row in _dial_rows -%}` +
    `{%- assign _p = _row | split: "|" -%}` +
    `{%- if _p[0] == _iso -%}{%- assign _dial_found = _p[1] -%}{%- break -%}{%- endif -%}` +
    `{%- endfor -%}` +
    `{{ _dial_found }}\n`;

  const snippetDir = path.join(root, "extensions/registration-form/snippets");
  await mkdir(snippetDir, { recursive: true });
  const optsPath = path.join(snippetDir, "approvefy-phone-country-options.liquid");
  const dialPath = path.join(snippetDir, "approvefy-phone-dial.liquid");
  await writeFile(optsPath, opts);
  await writeFile(dialPath, dial);

  return {
    count: countries.length,
    optsPath,
    dialPath,
    jsonPath,
    optsBytes: Buffer.byteLength(opts),
    dialBytes: Buffer.byteLength(dial),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generatePhoneCountryLiquid()
    .then((r) => {
      console.log(`phone countries: ${r.count}`);
      console.log(`wrote ${path.relative(root, r.optsPath)} (${r.optsBytes} B)`);
      console.log(`wrote ${path.relative(root, r.dialPath)} (${r.dialBytes} B)`);
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
