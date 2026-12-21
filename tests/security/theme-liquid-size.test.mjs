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

function utf8Total(dir) {
  const files = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".liquid")) files.push(p);
    }
  };
  walk(dir);
  return files.reduce((sum, file) => sum + fs.readFileSync(file).byteLength, 0);
}

test("production Liquid stays within Shopify 100 KiB and reports 90 KiB headroom", async () => {
  const measurement = await measureLiquidTree(path.join(root, PRODUCTION_LIQUID_ROOT));
  const total = utf8Total(path.join(root, PRODUCTION_LIQUID_ROOT));
  assert.equal(total, measurement.total);
  if (total > LIQUID_WARN_BYTES) {
    console.warn(`warning: production Liquid ${total} exceeds 90 KiB`);
  }
  assert.ok(total <= LIQUID_FAIL_BYTES, `production Liquid ${total} exceeds ${LIQUID_FAIL_BYTES}`);
  assert.ok(total > 80 * 1024, `production Liquid ${total} unexpectedly small`);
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
  if (total > LIQUID_WARN_BYTES) {
    console.warn(`warning: Preview Liquid ${total} exceeds 90 KiB`);
  }
  assert.ok(total <= LIQUID_FAIL_BYTES, `Preview Liquid ${total} exceeds ${LIQUID_FAIL_BYTES}`);
  console.log(`Preview Liquid UTF-8 ${total} bytes; 100 KiB headroom ${LIQUID_FAIL_BYTES - total}`);
});
