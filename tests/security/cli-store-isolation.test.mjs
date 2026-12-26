import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const isolation = require("../../scripts/staging/verify-cli-store-isolation.cjs");
const guard = require("../../scripts/dev-safety-guard.cjs");
const preview = require("../../scripts/staging/isolated-preview-env.cjs");

describe("Shopify CLI store-specific URL isolation", () => {
  test("installed CLI supports Next-Gen chosen-store preview URL overrides", () => {
    const result = isolation.verifyInstalledShopifyCliStoreIsolation();
    assert.equal(result.ok, true, result.errors.join("; "));
    assert.ok(result.version, "CLI version should be readable");
  });

  test("missing CLI isolation markers fail closed", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-cli-isolation-"));
    try {
      fs.mkdirSync(path.join(tmp, "dist"));
      fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ version: "0.0.0" }));
      fs.writeFileSync(path.join(tmp, "dist", "chunk.js"), "console.log('no preview isolation');");
      const result = isolation.verifyInstalledShopifyCliStoreIsolation({ cliRoot: tmp });
      assert.equal(result.ok, false);
      assert.ok(result.errors.some((e) => e.includes("/app_dev/unstable/graphql.json")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("production Shopify client remains blocked outside the authorized store preview", () => {
    const env = {
      APPROVEFY_DEV_ENV: "local",
      DATABASE_URL: preview.LOCAL_STAGING_DB,
      DIRECT_URL: preview.LOCAL_STAGING_DB,
      SHOPIFY_API_KEY: preview.AUTHORIZED_PREVIEW_APP_ID,
      SHOPIFY_CLIENT_ID: preview.AUTHORIZED_PREVIEW_APP_ID,
      APPROVEFY_EXPECTED_DEV_CLIENT_ID: preview.AUTHORIZED_PREVIEW_APP_ID,
    };
    const blocked = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env,
      argv: ["--config=staging-dev", `--store=${preview.AUTHORIZED_PREVIEW_STORE}`],
      cwd: root,
    });
    assert.equal(blocked.ok, false);

    const wrongStore = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env: {
        ...env,
        APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP: preview.AUTHORIZED_PREVIEW_APP_ID,
        APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE: preview.AUTHORIZED_PREVIEW_STORE,
        APPROVEFY_DEV_ALLOWED_SHOP: preview.AUTHORIZED_PREVIEW_STORE,
      },
      argv: ["--config=staging-dev", "--store=other-store.myshopify.com"],
      cwd: root,
    });
    assert.equal(wrongStore.ok, false);

    const productionToml = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env: {
        ...env,
        APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP: preview.AUTHORIZED_PREVIEW_APP_ID,
        APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE: preview.AUTHORIZED_PREVIEW_STORE,
        APPROVEFY_DEV_ALLOWED_SHOP: preview.AUTHORIZED_PREVIEW_STORE,
      },
      argv: ["--config=shopify.app.toml", `--store=${preview.AUTHORIZED_PREVIEW_STORE}`],
      cwd: root,
    });
    assert.equal(productionToml.ok, false);
  });
});
