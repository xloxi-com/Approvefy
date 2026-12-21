/**
 * Storefront App Proxy resolution for isolated Preview and production.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  PRODUCTION_APP_PROXY_BASE,
  PREVIEW_APP_PROXY_BASE,
  resolveLiquidAppProxyBase,
  resolveStorefrontAppProxyBase,
  storefrontAppProxyUrl,
} from "../../scripts/storefront-app-proxy-base.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const PREVIEW_LIQUID = [
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/snippets/approvefy-proxy-base.liquid",
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/snippets/registration-form-embed.liquid",
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/blocks/registration-form.liquid",
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/blocks/app-embed.liquid",
];

const PREVIEW_JS = [
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/assets/registration-form.js",
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/assets/guest-checkout-guard.js",
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/assets/registration-form-upload.js",
];
const PREVIEW_I18N =
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form/assets/registration-form-i18n.js";

const ENDPOINTS = [
  "config",
  "register",
  "check-phone",
  "analytics-session",
  "upload-authorize",
  "upload-attempt",
  "upload-put",
  "upload-cancel",
  "upload-verify",
];

describe("Preview Liquid proxy defaults", () => {
  test("blank Theme Editor settings use the dedicated Preview path", () => {
    assert.equal(
      resolveLiquidAppProxyBase({ env: "preview", proxyBase: "" }),
      PREVIEW_APP_PROXY_BASE,
    );
  });

  test("the dedicated Preview setting is accepted", () => {
    assert.equal(
      resolveLiquidAppProxyBase({
        env: "preview",
        proxyBase: PREVIEW_APP_PROXY_BASE,
      }),
      PREVIEW_APP_PROXY_BASE,
    );
  });

  test("an old production Theme Editor setting cannot route Preview into production", () => {
    assert.equal(
      resolveLiquidAppProxyBase({
        env: "preview",
        proxyBase: PRODUCTION_APP_PROXY_BASE,
      }),
      PREVIEW_APP_PROXY_BASE,
    );
  });

  test("a full storefront URL is rejected", () => {
    assert.equal(
      resolveLiquidAppProxyBase({
        env: "preview",
        proxyBase:
          "https://test-kqnmlfaz.myshopify.com/apps/customer-approval-preview",
      }),
      PREVIEW_APP_PROXY_BASE,
    );
  });

  test("a valid merchant-customized Preview path is preserved", () => {
    assert.equal(
      resolveLiquidAppProxyBase({
        env: "preview",
        proxyBase: "/apps/merchant-preview",
      }),
      "/apps/merchant-preview",
    );
  });
});

describe("Preview JavaScript proxy resolution", () => {
  test("missing global injection uses the Preview fallback", () => {
    assert.equal(
      resolveStorefrontAppProxyBase({ env: "preview", base: "", fallback: "" }),
      PREVIEW_APP_PROXY_BASE,
    );
  });

  test("delayed initialization still resolves from the injected Preview base", () => {
    assert.equal(
      resolveStorefrontAppProxyBase({
        env: "preview",
        base: PREVIEW_APP_PROXY_BASE,
        fallback: PREVIEW_APP_PROXY_BASE,
      }),
      PREVIEW_APP_PROXY_BASE,
    );
  });

  test("conflicting production injection is rewritten to the Preview fallback", () => {
    assert.equal(
      resolveStorefrontAppProxyBase({
        env: "preview",
        base: PRODUCTION_APP_PROXY_BASE,
        fallback: PREVIEW_APP_PROXY_BASE,
      }),
      PREVIEW_APP_PROXY_BASE,
    );
  });

  test("invalid and external URLs fail closed to the Preview path", () => {
    for (const value of [
      "https://evil.example/apps/customer-approval",
      "//evil.example/apps/x",
      "/apps/customer-approval?x=1",
      "/apps/../admin",
    ]) {
      assert.equal(
        resolveStorefrontAppProxyBase({
          env: "preview",
          base: value,
          fallback: PREVIEW_APP_PROXY_BASE,
        }),
        PREVIEW_APP_PROXY_BASE,
      );
    }
  });

  test("config, register, upload, and status endpoints share the Preview base", () => {
    const base = resolveStorefrontAppProxyBase({
      env: "preview",
      base: "",
      fallback: "",
    });
    for (const leaf of ENDPOINTS) {
      const url = storefrontAppProxyUrl(base, leaf, "?shop=test-kqnmlfaz.myshopify.com");
      assert.equal(
        url.startsWith(`${PREVIEW_APP_PROXY_BASE}/${leaf}`),
        true,
        url,
      );
      assert.equal(url.includes(`${PRODUCTION_APP_PROXY_BASE}/`), false, url);
      assert.equal(url.startsWith("/"), true);
    }
  });
});

describe("Production proxy behavior", () => {
  test("production default remains /apps/customer-approval", () => {
    assert.equal(
      resolveLiquidAppProxyBase({ env: "production", proxyBase: "" }),
      PRODUCTION_APP_PROXY_BASE,
    );
    assert.equal(
      resolveStorefrontAppProxyBase({
        env: "production",
        base: "",
        fallback: "",
      }),
      PRODUCTION_APP_PROXY_BASE,
    );
  });

  test("production keeps a valid merchant-customized path", () => {
    assert.equal(
      resolveLiquidAppProxyBase({
        env: "production",
        proxyBase: "/apps/merchant-proxy",
      }),
      "/apps/merchant-proxy",
    );
  });
});

describe("Preview package and production sources", () => {
  test("Preview Liquid defaults and placeholders stay on the dedicated path", () => {
    for (const rel of PREVIEW_LIQUID) {
      const body = read(rel);
      assert.match(body, /\/apps\/customer-approval-preview/);
      assert.doesNotMatch(body, /placeholder": "\/apps\/customer-approval"/);
    }
    assert.match(
      read(PREVIEW_LIQUID[0]),
      /unless approvefy_proxy_candidate == '\/apps\/customer-approval'/,
    );
    assert.match(
      read(PREVIEW_LIQUID[1]),
      /__APPROVEFY_APP_PROXY_FALLBACK__\s*=\s*['"]\/apps\/customer-approval-preview['"]/,
    );
  });

  test("Preview generated assets never fall back to the production path", () => {
    for (const rel of PREVIEW_JS) {
      const body = read(rel);
      assert.match(body, /\/apps\/customer-approval-preview/);
      assert.doesNotMatch(body, /var [A-Za-z]+=\"\/apps\/customer-approval\"/);
      assert.doesNotMatch(body, /fallback=\"\/apps\/customer-approval\"/);
    }
    const i18n = read(PREVIEW_I18N);
    assert.match(i18n, /__approvefyStorefrontI18n|FIELD_LABEL_DE|translations/);
    assert.doesNotMatch(i18n, /\/apps\/customer-approval[^-]/);
  });

  test("production Liquid and sources keep the production default", () => {
    assert.match(
      read("extensions/registration-form/snippets/approvefy-proxy-base.liquid"),
      /assign approvefy_proxy_base = '\/apps\/customer-approval'/,
    );
    assert.match(
      read("extensions-src/registration-form/registration-form.js"),
      /var fallback = '\/apps\/customer-approval'/,
    );
    assert.doesNotMatch(
      read("shopify.app.toml"),
      /customer-approval-preview/,
    );
  });

  test("storefront API routes still require Shopify App Proxy authentication", () => {
    for (const rel of [
      "app/routes/api.register.tsx",
      "app/routes/api.config.tsx",
      "app/routes/api.check-phone.tsx",
      "app/routes/api.upload-authorize.tsx",
    ]) {
      assert.match(read(rel), /authenticate\.public\.appProxy|authenticateUploadAppProxy/);
    }
  });
});
