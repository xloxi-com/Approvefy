/**
 * Theme app extension Liquid size protection.
 * Warning threshold is 90 KiB; Shopify's enforced limit is 100 KiB.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  LIQUID_FAIL_BYTES,
  LIQUID_WARN_BYTES,
  PREVIEW_PACKAGE_ROOT,
  PRODUCTION_LIQUID_ROOT,
  measureLiquidTree,
} from "../../scripts/optimize-theme-liquid.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const REQUIRED_LIQUID_FILES = [
  "blocks/app-embed.liquid",
  "blocks/header-register.liquid",
  "blocks/registration-form.liquid",
  "snippets/account-entry-redirect.liquid",
  "snippets/approvefy-chevron.liquid",
  "snippets/approvefy-customer-status.liquid",
  "snippets/approvefy-phone-country-options.liquid",
  "snippets/approvefy-phone-dial.liquid",
  "snippets/approvefy-proxy-base.liquid",
  "snippets/approvefy-storefront-form-fields.liquid",
  "snippets/approvefy-form-field.liquid",
  "snippets/approvefy-form-field-basic.liquid",
  "snippets/approvefy-form-field-choice.liquid",
  "snippets/approvefy-form-field-file.liquid",
  "snippets/approvefy-form-field-phone.liquid",
  "snippets/approvefy-form-field-country.liquid",
  "snippets/approvefy-form-field-cti.liquid",
  "snippets/approvefy-form-option-label.liquid",
  "snippets/approvefy-status-card.liquid",
  "snippets/approvefy-storefront-form.liquid",
  "snippets/checkout-guard-early.liquid",
  "snippets/price-visibility-css-selector.liquid",
  "snippets/price-visibility-join-selectors.liquid",
  "snippets/price-visibility-hide-buy.liquid",
  "snippets/price-visibility-messages.liquid",
  "snippets/price-visibility-early.liquid",
  "snippets/registration-form-embed.liquid",
];

function listLiquidFiles(dir, prefix = "") {
  const files = [];
  for (const name of fs.readdirSync(dir)) {
    const rel = prefix ? `${prefix}/${name}` : name;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) files.push(...listLiquidFiles(full, rel.replace(/\\/g, "/")));
    else if (name.endsWith(".liquid")) files.push(rel.replace(/\\/g, "/"));
  }
  return files.sort();
}

function utf8Total(dir) {
  return listLiquidFiles(dir).reduce((sum, rel) => sum + fs.readFileSync(path.join(dir, rel)).byteLength, 0);
}

function assertRequiredLiquidFiles(dir, label) {
  const present = new Set(listLiquidFiles(dir));
  for (const rel of REQUIRED_LIQUID_FILES) {
    assert.ok(present.has(rel), `${label} missing required Liquid file ${rel}`);
    const bytes = fs.readFileSync(path.join(dir, rel)).byteLength;
    assert.ok(bytes > 0, `${label} required Liquid file ${rel} is empty`);
  }
  assert.deepEqual([...present].sort(), [...REQUIRED_LIQUID_FILES].sort(), `${label} Liquid file set drifted`);
}

test("production Liquid stays within Shopify 100 KiB and reports 90 KiB headroom", async () => {
  const productionDir = path.join(root, PRODUCTION_LIQUID_ROOT);
  const measurement = await measureLiquidTree(productionDir);
  const total = utf8Total(productionDir);
  assert.equal(total, measurement.total);
  assertRequiredLiquidFiles(productionDir, "production");
  if (total > LIQUID_WARN_BYTES) {
    console.warn(`warning: production Liquid ${total} exceeds 90 KiB`);
  }
  assert.ok(total <= LIQUID_FAIL_BYTES, `production Liquid ${total} exceeds ${LIQUID_FAIL_BYTES}`);
  console.log(`production Liquid UTF-8 ${total} bytes; 100 KiB headroom ${LIQUID_FAIL_BYTES - total}`);
});

test("assembled Preview Liquid stays within Shopify 100 KiB", async () => {
  const packaged = spawnSync(process.execPath, ["scripts/package-preview-storefront.mjs"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(packaged.status, 0, packaged.stderr || packaged.stdout);
  const previewRoot = path.join(root, PREVIEW_PACKAGE_ROOT);
  const total = utf8Total(previewRoot);
  assertRequiredLiquidFiles(previewRoot, "Preview");
  if (total > LIQUID_WARN_BYTES) {
    console.warn(`warning: Preview Liquid ${total} exceeds 90 KiB`);
  }
  assert.ok(total <= LIQUID_FAIL_BYTES, `Preview Liquid ${total} exceeds ${LIQUID_FAIL_BYTES}`);
  console.log(`Preview Liquid UTF-8 ${total} bytes; 100 KiB headroom ${LIQUID_FAIL_BYTES - total}`);
});
