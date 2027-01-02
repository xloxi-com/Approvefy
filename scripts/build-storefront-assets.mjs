#!/usr/bin/env node
/**
 * Minifies the storefront scripts of the `registration-form` theme app extension.
 *
 * Edit the readable sources in `extensions-src/registration-form/` (registration
 * form JS/CSS live as ordered modules and are concatenated before minify), then run
 * `npm run build:storefront`. The generated files in `extensions/registration-form/assets/`
 * are what `shopify app dev` / `shopify app deploy` upload.
 *
 * `--check` writes nothing and exits 1 when a generated asset is out of date with its source.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import { generatePhoneCountryLiquid } from "./generate-phone-country-liquid.mjs";
import { generateCountryFlagAssets } from "./generate-country-flag-assets.mjs";
import {
  PRODUCTION_LIQUID_ROOT,
  assertLiquidBudget,
  checkPreviewFixtures,
  formatSizeReport,
  measureLiquidTree,
  measurePreviewLiquidFromProduction,
  optimizeLiquidSource,
  writePreviewFixturesFromProduction,
} from "./optimize-theme-liquid.mjs";
import { writeConcatenatedStorefrontSources } from "./concat-storefront-sources.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** `target` must not be newer than the syntax the source already uses, so minification never
 *  raises the browser baseline (the checkout guard is ES5 and must keep running everywhere). */
export const JS_ASSETS = [
  {
    src: "extensions-src/registration-form/registration-form.js",
    out: "extensions/registration-form/assets/registration-form.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/guest-checkout-guard.js",
    out: "extensions/registration-form/assets/guest-checkout-guard.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/checkout-guard-early.js",
    out: "extensions/registration-form/assets/checkout-guard-early.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/price-visibility.js",
    out: "extensions/registration-form/assets/price-visibility.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/storefront-boot.js",
    out: "extensions/registration-form/assets/storefront-boot.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/registration-form-upload.js",
    out: "extensions/registration-form/assets/registration-form-upload.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/registration-form-i18n.js",
    out: "extensions/registration-form/assets/registration-form-i18n.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/registration-form-status.js",
    out: "extensions/registration-form/assets/registration-form-status.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/registration-form-fields.js",
    out: "extensions/registration-form/assets/registration-form-fields.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/address-autocomplete.js",
    out: "extensions/registration-form/assets/address-autocomplete.js",
    target: "es2020",
  },
];

export const CSS_ASSET = {
  src: "extensions-src/registration-form/styles/registration-form.css",
  out: "extensions/registration-form/assets/registration-form.css",
};

/** @deprecated Use JS_ASSETS — kept for older tests. */
export const ASSETS = JS_ASSETS;

/** Drop unused catch bindings; es2020 supports `catch {` and minify keeps the rest short. */
export function stripUnusedCatchBindings(source) {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const idx = source.indexOf("catch (", i);
    if (idx === -1) return out + source.slice(i);
    out += source.slice(i, idx);
    const match = source.slice(idx).match(/^catch \(([A-Za-z_]\w*)\)\s*\{/);
    if (!match) {
      out += "catch (";
      i = idx + 7;
      continue;
    }
    const name = match[1];
    const bodyStart = idx + match[0].length;
    let depth = 1;
    let j = bodyStart;
    while (j < source.length && depth) {
      const ch = source[j++];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
    }
    const body = source.slice(bodyStart, j - 1);
    out += new RegExp(`\\b${name}\\b`).test(body) ? source.slice(idx, j) : `catch {${body}}`;
    i = j;
  }
  return out;
}

/**
 * Ships the country dial table as one compact string ("AF93AX358...") and expands
 * it at load. Order and values are unchanged; the source keeps the readable table.
 */
export function packCountryPhones(source) {
  return source.replace(/var COUNTRY_PHONES = \[((?:\{c:'[A-Z]{2}',d:'\+\d+'\},?)+)\];/, (_all, body) => {
    const packed = Array.from(body.matchAll(/\{c:'([A-Z]{2})',d:'\+(\d+)'\}/g), (m) => m[1] + m[2]).join("");
    return (
      `var COUNTRY_PHONES = '${packed}'.match(/[A-Z]{2}\\d+/g).map(function (s) { ` +
      `return { c: s.slice(0, 2), d: '+' + s.slice(2) }; });`
    );
  });
}

/**
 * State properties used only inside registration-form.js. Never list a name that
 * Liquid, another asset, or a string lookup reads.
 */
export const PRIVATE_FORM_PROPS = [
  "_approvefyAnalyticsSessionKey",
  "_approvefyCtiHooked",
  "_approvefyFlagErr",
  "_approvefyHome",
  "_approvefyOpts",
  "_approvefyPhoneCleanup",
  "_approvefyPhoneList",
  "__approvefyStatusRefreshBound",
  "__approvefyStatusLogoutBound",
  "_approvefySubmitInFlight",
  "_approvefyTrigger",
  "_approvefyUserTouched",
  "_approvefyUsesPopover",
  "__approvefyFormPlanLockedMessage",
  "__approvefyLastConfig",
  "__approvefyPendingLocaleFieldRestore",
  "__approvefyPreserveResolvedUi",
  "__approvefyRegistrationFormMounted",
  "__approvefyPhoneCountryListGlobalsBound",
  "__approvefySelectDropdownGlobalsBound",
  "__approvefyCountryDropdownGlobalsBound",
  "__approvefyShopifyFirstSignInContinueUrl",
  "__registrationFormSteps",
  "__registrationFormType",
  "__approvefyRuntimeInstance",
];

export async function buildAsset({ src, target }) {
  const isMainForm = src.endsWith("/registration-form.js");
  let source = await readFile(path.join(root, src), "utf8");
  if (isMainForm) {
    // `catch (e) { void e; }` only silences linters; es2020 supports `catch {}`.
    // Short names keep a `_afy` prefix so they cannot collide with other DOM properties.
    source = stripUnusedCatchBindings(
      packCountryPhones(source).replace(/catch \((\w+)\) \{\s*void \1;\s*\}/g, "catch {}"),
    ).replace(
      new RegExp(`\\.(${PRIVATE_FORM_PROPS.join("|")})\\b`, "g"),
      (_all, name) => `._afy${PRIVATE_FORM_PROPS.indexOf(name)}`,
    );
  }
  const result = await transform(source, {
    loader: "js",
    minify: true,
    target,
    legalComments: "none",
  });
  return `/* Generated from ${src} by scripts/build-storefront-assets.mjs. Edit the source, not this file. */\n${result.code}`;
}

/**
 * Drop pretty-print spaces around CSS punctuation without changing values.
 * Spaces after ')' stay so color-mix(... ) 16% remains valid; spaces before '('
 * stay so media keywords such as "and (" stay valid.
 */
export function minifyStorefrontCss(css) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length) {
        if (css[j] === "\\") {
          j += 2;
          continue;
        }
        if (css[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      out += css.slice(i, j);
      i = j;
      continue;
    }
    if (/\s/.test(ch)) {
      let j = i;
      while (j < css.length && /\s/.test(css[j])) j += 1;
      const prev = out[out.length - 1] || "";
      const next = css[j] || "";
      const dropAfter = /[{}:;,[]/.test(prev);
      // Keep spaces before ':' so descendant selectors such as ".field :is(input)"
      // and ".field :hover" stay distinct from compound selectors.
      const dropBefore = /[};,)\]{]/.test(next);
      if (!(dropAfter || dropBefore) && prev && next) out += " ";
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Merge consecutive rules that share an identical declaration body.
 * Cascade order stays the same because nothing sits between the merged rules.
 */
export function mergeConsecutiveCssRules(css) {
  function skipString(source, i) {
    const quote = source[i];
    let j = i + 1;
    while (j < source.length) {
      if (source[j] === "\\") {
        j += 2;
        continue;
      }
      if (source[j] === quote) return j + 1;
      j += 1;
    }
    return source.length;
  }

  function parseBlock(source, start, end) {
    const rules = [];
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(source[i])) i += 1;
      if (i >= end) break;
      let selStart = i;
      while (i < end) {
        const ch = source[i];
        if (ch === '"' || ch === "'") {
          i = skipString(source, i);
          continue;
        }
        if (ch === "{") break;
        i += 1;
      }
      if (i >= end) break;
      const selector = source.slice(selStart, i).trim();
      const bodyStart = i + 1;
      let depth = 1;
      i += 1;
      while (i < end && depth) {
        const ch = source[i];
        if (ch === '"' || ch === "'") {
          i = skipString(source, i);
          continue;
        }
        if (ch === "{") depth += 1;
        else if (ch === "}") depth -= 1;
        i += 1;
      }
      const body = source.slice(bodyStart, i - 1);
      const nested = selector.startsWith("@") && /\{/.test(body);
      rules.push({
        selector,
        body: nested ? parseBlock(body, 0, body.length) : body,
        nested,
      });
    }
    return rules;
  }

  function emit(rules) {
    const merged = [];
    for (const rule of rules) {
      if (rule.nested) {
        merged.push({ ...rule, body: emit(rule.body) });
        continue;
      }
      const prev = merged[merged.length - 1];
      if (prev && !prev.nested && prev.body === rule.body) {
        prev.selector = `${prev.selector},${rule.selector}`;
        continue;
      }
      merged.push({ ...rule });
    }
    return merged
      .map((rule) => (rule.nested ? `${rule.selector}{${rule.body}}` : `${rule.selector}{${rule.body}}`))
      .join("");
  }

  return emit(parseBlock(css, 0, css.length));
}

/** Collapse pretty-printed CSS while keeping quoted strings and `property: value` spaces. */
export function compactPrettyCss(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let out = "";
  let i = 0;
  while (i < withoutComments.length) {
    const ch = withoutComments[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < withoutComments.length) {
        if (withoutComments[j] === "\\") {
          j += 2;
          continue;
        }
        if (withoutComments[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      out += withoutComments.slice(i, j);
      i = j;
      continue;
    }
    if (/\s/.test(ch)) {
      let j = i;
      while (j < withoutComments.length && /\s/.test(withoutComments[j])) j += 1;
      const prev = out[out.length - 1] || "";
      const next = withoutComments[j] || "";
      if (prev && next && !/[{};,]/.test(prev) && !/[{};,]/.test(next)) out += " ";
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out.trim();
}

export async function buildStorefrontCss() {
  const srcPath = path.join(root, CSS_ASSET.src);
  const source = await readFile(srcPath, "utf8");
  const result = await postcss([
    tailwindcss({ config: path.join(root, "tailwind.storefront.config.cjs") }),
    autoprefixer,
  ]).process(source, { from: srcPath });
  const banner = `/* Generated from ${CSS_ASSET.src} by scripts/build-storefront-assets.mjs. Edit the source, not this file. */\n`;
  // Collapse leftover pretty-print whitespace so the shipped CSS stays under the 51,000 B ceiling.
  const compactCss = mergeConsecutiveCssRules(
    minifyStorefrontCss(result.css.replace(/\n+/g, "").replace(/[ \t]{2,}/g, " ")),
  );
  return banner + compactCss;
}

async function main() {
  const check = process.argv.includes("--check");
  let stale = 0;

  const concat = await writeConcatenatedStorefrontSources({ check });
  if (check && concat.stale.length) {
    stale += concat.stale.length;
    for (const file of concat.stale) {
      console.error(`out of date: ${file} (run npm run build:storefront)`);
    }
  } else if (!check) {
    console.log(
      `concatenated registration-form.js from ${concat.js.files.length} modules; css from ${concat.css.files.length} modules`,
    );
  }

  const phoneLiquid = await generatePhoneCountryLiquid();
  if (!check) {
    console.log(
      `phone country liquid: ${phoneLiquid.count} options → snippets/approvefy-phone-country-options.liquid`,
    );
  }

  const flagAssets = await generateCountryFlagAssets({ check });
  if (check && flagAssets.stale) {
    stale += flagAssets.stale;
    console.error(`out of date: ${flagAssets.stale} country flag assets (run npm run build:storefront)`);
  } else if (!check) {
    console.log(`country flags: ${flagAssets.count}`);
  }

  for (const asset of JS_ASSETS) {
    const output = await buildAsset(asset);
    const outPath = path.join(root, asset.out);
    if (check) {
      const current = await readFile(outPath, "utf8").catch(() => "");
      if (current !== output) {
        stale++;
        console.error(`out of date: ${asset.out} (run npm run build:storefront)`);
      }
      continue;
    }
    await writeFile(outPath, output);
    const srcBytes = Buffer.byteLength(await readFile(path.join(root, asset.src), "utf8"));
    console.log(`${asset.out}: ${srcBytes} -> ${Buffer.byteLength(output)} bytes`);
  }

  const pvCssSrc = path.join(root, "extensions-src/registration-form/styles/price-visibility.css");
  const pvCssOut = path.join(root, "extensions/registration-form/assets/price-visibility.css");
  const pvCssSrcText = await readFile(pvCssSrc, "utf8");
  const pvCss = compactPrettyCss(pvCssSrcText);
  if (check) {
    const currentPvCss = await readFile(pvCssOut, "utf8").catch(() => "");
    if (currentPvCss !== pvCss) {
      stale++;
      console.error(`out of date: extensions/registration-form/assets/price-visibility.css (run npm run build:storefront)`);
    }
  } else {
    await writeFile(pvCssOut, pvCss);
    console.log(
      `extensions/registration-form/assets/price-visibility.css: ${Buffer.byteLength(pvCssSrcText)} -> ${Buffer.byteLength(pvCss)} bytes`,
    );
  }

  const cssOutput = await buildStorefrontCss();
  const cssOutPath = path.join(root, CSS_ASSET.out);
  if (check) {
    const currentCss = await readFile(cssOutPath, "utf8").catch(() => "");
    if (currentCss !== cssOutput) {
      stale++;
      console.error(`out of date: ${CSS_ASSET.out} (run npm run build:storefront)`);
    }
  } else {
    await writeFile(cssOutPath, cssOutput);
    const cssSrcBytes = Buffer.byteLength(
      await readFile(path.join(root, CSS_ASSET.src), "utf8")
    );
    console.log(`${CSS_ASSET.out}: ${cssSrcBytes} -> ${Buffer.byteLength(cssOutput)} bytes`);
  }

  const liquidRoot = path.join(root, PRODUCTION_LIQUID_ROOT);
  async function walkLiquid(dir, acc = []) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walkLiquid(full, acc);
      else if (entry.name.endsWith(".liquid")) acc.push(full);
    }
    return acc;
  }
  for (const file of await walkLiquid(liquidRoot)) {
    const current = await readFile(file, "utf8");
    const optimized = optimizeLiquidSource(current);
    if (current !== optimized) {
      if (check) {
        stale++;
        console.error(`out of date: ${path.relative(root, file)} (run npm run build:storefront)`);
      } else {
        await writeFile(file, optimized);
      }
    }
  }
  if (!check) await writePreviewFixturesFromProduction();
  else stale += await checkPreviewFixtures();

  const productionLiquid = await measureLiquidTree(liquidRoot);
  console.log(formatSizeReport("production", productionLiquid));
  try {
    assertLiquidBudget("production", productionLiquid.total);
  } catch (err) {
    stale++;
    console.error(err.message);
  }

  const previewLiquid = await measurePreviewLiquidFromProduction();
  console.log(formatSizeReport("preview", previewLiquid));
  try {
    assertLiquidBudget("preview", previewLiquid.total);
  } catch (err) {
    stale++;
    console.error(err.message);
  }

  if (stale) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}