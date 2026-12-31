/**
 * Isolated preview App Proxy routing contracts.
 * Production default remains /apps/customer-approval.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const {
  PRODUCTION_APP_PROXY_BASE,
  PREVIEW_APP_PROXY_BASE,
  normalizeAppProxyBase,
  resolveAppProxyBaseFromRequest,
  appProxyLeafPath,
} = await loadTsModule("app/lib/app-proxy-path.server.ts");

describe("App Proxy path resolution", () => {
  test("production default remains /apps/customer-approval", () => {
    assert.equal(PRODUCTION_APP_PROXY_BASE, "/apps/customer-approval");
    assert.equal(normalizeAppProxyBase(""), "/apps/customer-approval");
    assert.equal(normalizeAppProxyBase(null), "/apps/customer-approval");
    assert.equal(normalizeAppProxyBase("/apps/customer-approval"), "/apps/customer-approval");
  });

  test("preview and merchant-customized prefixes are accepted", () => {
    assert.equal(PREVIEW_APP_PROXY_BASE, "/apps/customer-approval-preview");
    assert.equal(
      normalizeAppProxyBase("/apps/customer-approval-preview"),
      "/apps/customer-approval-preview",
    );
    assert.equal(normalizeAppProxyBase("apps/custom-proxy"), "/apps/custom-proxy");
    assert.equal(normalizeAppProxyBase("/tools/legacy-proxy"), "/tools/legacy-proxy");
  });

  test("unsafe proxy bases fall back to the production default", () => {
    assert.equal(normalizeAppProxyBase("https://approvefy-preview.nirojannirojan68.workers.dev/api"), PRODUCTION_APP_PROXY_BASE);
    assert.equal(normalizeAppProxyBase("/apps/customer-approval/../admin"), PRODUCTION_APP_PROXY_BASE);
    assert.equal(normalizeAppProxyBase("/apps/customer-approval?x=1"), PRODUCTION_APP_PROXY_BASE);
    assert.equal(appProxyLeafPath("/apps/customer-approval-preview", "register"), "/apps/customer-approval-preview/register");
  });

  test("authenticated request path_prefix is honored", () => {
    const previewReq = new Request(
      "https://approvefy-preview.nirojannirojan68.workers.dev/api/upload-authorize?path_prefix=/apps/customer-approval-preview&shop=test-kqnmlfaz.myshopify.com",
    );
    assert.equal(resolveAppProxyBaseFromRequest(previewReq), "/apps/customer-approval-preview");
    const missing = new Request("https://approvefy.vercel.app/api/upload-authorize");
    assert.equal(resolveAppProxyBaseFromRequest(missing), PRODUCTION_APP_PROXY_BASE);
  });
});

describe("Production and preview Shopify proxy configuration", () => {
  test("production TOMLs keep /apps/customer-approval and Vercel", () => {
    for (const rel of [
      "shopify.app.toml",
      "shopify.app.approvefy.toml",
      "shopify.app.customer-b2b.toml",
    ]) {
      const toml = read(rel);
      assert.match(toml, /subpath\s*=\s*"customer-approval"/);
      assert.match(toml, /prefix\s*=\s*"apps"/);
      assert.doesNotMatch(toml, /customer-approval-preview/);
      assert.match(toml, /approvefy(?:-app)?\.vercel\.app/);
    }
  });

  test("preview TOMLs use the dedicated preview proxy path and Worker destination", () => {
    for (const rel of [
      "tests/fixtures/shopify-preview/shopify.app.toml",
      "tmp/shopify-preview-config/shopify.app.toml",
      "tmp/shopify-preview-app/approvefy-preview/shopify.app.toml",
    ]) {
      const toml = read(rel);
      assert.match(toml, /client_id\s*=\s*"d45d785991a477fcd9ce2bdca1d1d691"/);
      assert.match(toml, /subpath\s*=\s*"customer-approval-preview"/);
      assert.match(
        toml,
        /url\s*=\s*"https:\/\/approvefy-preview\.nirojannirojan68\.workers\.dev\/api"/,
      );
      assert.match(toml, /automatically_update_urls_on_dev\s*=\s*false/);
    }
  });
});

describe("Storefront sources resolve a shared proxy base", () => {
  test("source scripts no longer hardcode request URLs", () => {
    const files = [
      "extensions-src/registration-form/registration-form.js",
      "extensions-src/registration-form/guest-checkout-guard.js",
      "extensions-src/registration-form/registration-form-upload.js",
    ];
    for (const rel of files) {
      const src = read(rel);
      assert.match(src, /approvefyResolveAppProxyBase/);
      assert.match(src, /__APPROVEFY_APP_PROXY_BASE__/);
      assert.doesNotMatch(src, /fetch\(['"`]\/apps\/customer-approval/);
      assert.doesNotMatch(src, /['"`]\/apps\/customer-approval\/(?:config|register|check-phone|analytics-session|upload-)/);
      assert.doesNotMatch(src, /workers\.dev/);
    }
  });

  test("Liquid injects a validated proxy base and keeps the production default", () => {
    const snippet = read("extensions/registration-form/snippets/approvefy-proxy-base.liquid");
    const embed = read("extensions/registration-form/snippets/registration-form-embed.liquid");
    const form = read("extensions/registration-form/blocks/registration-form.liquid");
    const previewSnippet = read("tests/fixtures/shopify-preview/approvefy-proxy-base.liquid");
    assert.match(snippet, /assign approvefy_proxy_base = '\/apps\/customer-approval'/);
    assert.match(previewSnippet, /assign approvefy_proxy_base = '\/apps\/customer-approval-preview'/);
    assert.match(previewSnippet, /unless approvefy_proxy_candidate == '\/apps\/customer-approval'/);
    assert.match(embed, /__APPROVEFY_APP_PROXY_BASE__/);
    assert.match(embed, /approvefy_proxy_base \| append: '\/config\?shop='/);
    assert.match(form, /__APPROVEFY_APP_PROXY_BASE__/);
    assert.doesNotMatch(embed, /workers\.dev/);
  });

  test("block proxy_base does not clobber app-embed custom proxy and superseded head prefetch cannot leak unhandled rejection", () => {
    const embed =
      read("extensions/registration-form/snippets/registration-form-embed.liquid") +
      read("extensions-src/registration-form/storefront-boot.js");
    const form = read("extensions/registration-form/blocks/registration-form.liquid");
    const guard = read("extensions-src/registration-form/guest-checkout-guard.js");
    assert.match(
      form,
      /if\(\{\{ approvefy_block_proxy_raw \| json \}\}\|\|!window\.__APPROVEFY_APP_PROXY_BASE__\)/,
    );
    assert.match(
      form,
      /if\(\{\{ approvefy_block_proxy_raw \| json \}\}\)window\.__APPROVEFY_APP_PROXY_BASE__=\{\{ approvefy_proxy_base \| json \}\}/,
    );
    assert.match(
      embed,
      /window\.__approvefyConfigPromise\.catch\(function\(\)\{\}\)/,
    );
    assert.match(guard, /if \(!r\.ok\) \{\s*throw new Error\('Guard config HTTP ' \+ r\.status\);/);
  });

  test("upload authorize returns a path_prefix-aware local PUT path", () => {
    const authorize = read("app/routes/api.upload-authorize.tsx");
    const intent = read("app/lib/upload-intent.server.ts");
    assert.match(authorize, /authenticateUploadAppProxy/);
    assert.match(authorize, /resolveAppProxyBaseFromRequest/);
    assert.match(intent, /appProxyLeafPath/);
    assert.doesNotMatch(intent, /uploadPath: `\/apps\/customer-approval\/upload-put`/);
  });

  test("unit loader keeps the real App Proxy helper for upload-intent", async () => {
    const loader = read("tests/lib/load-ts.mjs");
    assert.match(loader, /app-proxy-path\.server/);
    const upload = await loadTsModule("app/lib/upload-intent.server.ts", {
      keepServerModules: ["security.server", "rate-limit-durable.server"],
    });
    assert.equal(typeof upload.authorizeDirectUpload, "function");
    const helper = await loadTsModule("app/lib/app-proxy-path.server.ts");
    assert.equal(typeof helper.normalizeAppProxyBase, "function");
    assert.equal(
      helper.normalizeAppProxyBase("/apps/customer-approval-preview"),
      "/apps/customer-approval-preview",
    );
  });
});

describe("Isolated preview runner uses store-specific CLI URL overrides", () => {
  test("staging-dev enables chosen-store URL updates and keeps production configs unchanged", () => {
    const staging = read("shopify.app.staging-dev.toml");
    const runner = read("scripts/staging/run-shopify-dev-isolated.cjs");
    const restore = read("scripts/staging/restore-staging-toml.cjs");
    const prod = read("shopify.app.toml");
    const hostedPreview = read("tests/fixtures/shopify-preview/shopify.app.toml");

    assert.match(staging, /client_id = "d45d785991a477fcd9ce2bdca1d1d691"/);
    assert.doesNotMatch(staging, /d915bdc3b1b08393f68636970989c5e8/);
    assert.match(staging, /automatically_update_urls_on_dev = true/);
    assert.match(staging, /dev_store_url = "test-kqnmlfaz\.myshopify\.com"/);
    assert.match(staging, /uri = "\/webhooks\/app\/uninstalled"/);
    assert.match(staging, /subpath = "customer-approval-preview"/);
    assert.doesNotMatch(staging, /approvefy\.vercel\.app/);

    assert.match(runner, /automatically_update_urls_on_dev = true/);
    assert.match(runner, /verifyInstalledShopifyCliStoreIsolation/);
    assert.match(runner, /--no-update/);
    assert.match(runner, /hashProtectedShopifyConfigs/);
    assert.match(runner, /assertProtectedConfigsUnchanged/);
    assert.match(runner, /local preview changed production or hosted Preview Shopify config/);
    assert.match(restore, /automatically_update_urls_on_dev = true/);

    assert.match(prod, /application_url = "https:\/\/approvefy\.vercel\.app\/app"/);
    assert.match(hostedPreview, /client_id = "d45d785991a477fcd9ce2bdca1d1d691"/);
    assert.match(hostedPreview, /automatically_update_urls_on_dev = false/);
    assert.match(hostedPreview, /subpath = "customer-approval-preview"/);
  });
});

describe("App Proxy authentication remains required", () => {
  test("registration and config routes still authenticate Shopify app proxy requests", () => {
    assert.match(read("app/routes/api.register.tsx"), /authenticate\.public\.appProxy/);
    assert.match(read("app/routes/api.config.tsx"), /authenticate\.public\.appProxy/);
    assert.match(read("app/routes/api.check-phone.tsx"), /authenticate\.public\.appProxy/);
    assert.match(read("app/lib/upload-proxy-api.server.ts"), /authenticate\.public\.appProxy/);
  });
});
