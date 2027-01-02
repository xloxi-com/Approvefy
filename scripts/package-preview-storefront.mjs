#!/usr/bin/env node
/**
 * Builds the isolated Preview storefront package from production sources.
 * Preview JS never falls back to /apps/customer-approval.
 */
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";
import { PREVIEW_RESOLVER_JS } from "./storefront-app-proxy-base.mjs";
import {
  PREVIEW_PACKAGE_ROOT,
  PRODUCTION_LIQUID_ROOT,
  assertLiquidBudget,
  formatSizeReport,
  measureLiquidTree,
  toPreviewLiquid,
} from "./optimize-theme-liquid.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const previewExt = path.join(
  root,
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form",
);

const JS_ASSETS = [
  {
    src: "extensions-src/registration-form/registration-form.js",
    out: "assets/registration-form.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/guest-checkout-guard.js",
    out: "assets/guest-checkout-guard.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/checkout-guard-early.js",
    out: "assets/checkout-guard-early.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/registration-form-upload.js",
    out: "assets/registration-form-upload.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/registration-form-i18n.js",
    out: "assets/registration-form-i18n.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/registration-form-status.js",
    out: "assets/registration-form-status.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/registration-form-fields.js",
    out: "assets/registration-form-fields.js",
    target: "es2020",
  },
  {
    src: "extensions-src/registration-form/price-visibility.js",
    out: "assets/price-visibility.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/storefront-boot.js",
    out: "assets/storefront-boot.js",
    target: "es5",
  },
  {
    src: "extensions-src/registration-form/address-autocomplete.js",
    out: "assets/address-autocomplete.js",
    target: "es2020",
  },
];

const SHARED_LIQUID_FILES = [
  "blocks/header-register.liquid",
  "snippets/account-entry-redirect.liquid",
  "snippets/approvefy-chevron.liquid",
  "snippets/approvefy-phone-country-options.liquid",
  "snippets/approvefy-phone-dial.liquid",
  "snippets/approvefy-storefront-form-fields.liquid",
  "snippets/approvefy-form-field.liquid",
  "snippets/approvefy-form-field-basic.liquid",
  "snippets/approvefy-form-field-choice.liquid",
  "snippets/approvefy-form-field-file.liquid",
  "snippets/approvefy-form-field-phone.liquid",
  "snippets/approvefy-form-field-country.liquid",
  "snippets/approvefy-form-field-cti.liquid",
  "snippets/approvefy-form-option-label.liquid",
  "snippets/approvefy-storefront-form.liquid",
  "snippets/approvefy-status-card.liquid",
  "snippets/approvefy-customer-status.liquid",
  "snippets/checkout-guard-early.liquid",
  "snippets/price-visibility-css-selector.liquid",
  "snippets/price-visibility-join-selectors.liquid",
  "snippets/price-visibility-hide-buy.liquid",
  "snippets/price-visibility-messages.liquid",
  "snippets/price-visibility-early.liquid",
];

const LIQUID_FILES = [
  "snippets/approvefy-proxy-base.liquid",
  "snippets/registration-form-embed.liquid",
  "blocks/registration-form.liquid",
  "blocks/app-embed.liquid",
];

const SHARED_ASSETS = [
  "assets/registration-form.css",
  "assets/guest-checkout-guard.css",
  "assets/header-register.css",
  "assets/price-visibility.css",
];

function applyPreviewResolver(source) {
  const start = source.indexOf("function approvefyResolveAppProxyBase()");
  const end = source.indexOf("function approvefyAppProxyUrl", start);
  if (start < 0 || end < 0) {
    throw new Error("Preview resolver replacement failed");
  }
  const lineStart = source.lastIndexOf("\n", start) + 1;
  const indent = source.slice(lineStart, start);
  const resolver = PREVIEW_RESOLVER_JS.trimEnd()
    .split("\n")
    .map((line) => (line.startsWith("  ") ? indent + line.slice(2) : `${indent}${line}`))
    .join("\n");
  const replaced = `${source.slice(0, start)}${resolver}\n\n${indent}${source.slice(end)}`;
  if (replaced.includes("var fallback = '/apps/customer-approval';")) {
    throw new Error("Preview source still falls back to the production proxy path");
  }
  return replaced;
}

async function minifyPreviewAsset({ src, target }) {
  const raw = await readFile(path.join(root, src), "utf8");
  let source = raw.includes("function approvefyResolveAppProxyBase()")
    ? applyPreviewResolver(raw)
    : raw;
  if (src.endsWith("address-autocomplete.js")) {
    source = source.replace(
      "var fallback = '/apps/customer-approval';",
      "var fallback = '/apps/customer-approval-preview';",
    );
    if (source.includes("var fallback = '/apps/customer-approval';")) {
      throw new Error("Preview autocomplete still falls back to the production proxy path");
    }
  }
  if (src.endsWith("storefront-boot.js")) {
    source = source.replaceAll("/apps/customer-approval", "/apps/customer-approval-preview");
    if (source.includes("/apps/customer-approval'") || source.includes('/apps/customer-approval"')) {
      throw new Error("Preview storefront boot still falls back to the production proxy path");
    }
  }
  const result = await transform(source, {
    loader: "js",
    minify: true,
    target,
    legalComments: "none",
  });
  return `/* Generated from ${src} by scripts/package-preview-storefront.mjs. Edit the source, not this file. */\n${result.code}`;
}

async function main() {
  await mkdir(path.join(previewExt, "assets"), { recursive: true });
  await mkdir(path.join(previewExt, "snippets"), { recursive: true });
  await mkdir(path.join(previewExt, "blocks"), { recursive: true });

  for (const asset of JS_ASSETS) {
    const output = await minifyPreviewAsset(asset);
    await writeFile(path.join(previewExt, asset.out), output);
    console.log(`preview ${asset.out}: ${Buffer.byteLength(output)} bytes`);
  }

  for (const rel of SHARED_ASSETS) {
    await copyFile(
      path.join(root, "extensions/registration-form", rel),
      path.join(previewExt, rel),
    );
  }

  const productionAssets = path.join(root, "extensions/registration-form/assets");
  for (const name of await readdir(productionAssets)) {
    if (!/^approvefy-flag-[a-z]{2}\.svg$/.test(name)) continue;
    await copyFile(path.join(productionAssets, name), path.join(previewExt, "assets", name));
  }

  for (const rel of SHARED_LIQUID_FILES) {
    await copyFile(
      path.join(root, "extensions/registration-form", rel),
      path.join(previewExt, rel),
    );
    console.log(`preview liquid shared → ${rel}`);
  }

  for (const rel of LIQUID_FILES) {
    const production = await readFile(path.join(root, PRODUCTION_LIQUID_ROOT, rel), "utf8");
    const previewBody = toPreviewLiquid(rel, production);
    const fixture = path.join(root, "tests/fixtures/shopify-preview", path.basename(rel));
    try {
      const fixtureBody = await readFile(fixture, "utf8");
      if (fixtureBody !== previewBody) {
        throw new Error(`Preview fixture drifted from production: ${path.basename(rel)}`);
      }
    } catch (err) {
      if (err && err.code !== "ENOENT") throw err;
    }
    await writeFile(path.join(previewExt, rel), previewBody);
    console.log(`preview liquid derived → ${rel}`);
  }

  const previewLiquid = await measureLiquidTree(path.join(root, PREVIEW_PACKAGE_ROOT));
  console.log(formatSizeReport("preview", previewLiquid));
  assertLiquidBudget("preview", previewLiquid.total);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
