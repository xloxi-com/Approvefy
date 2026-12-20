import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

describe("Cloudflare preview shop allowlist", () => {
  test("preview Worker defaults to the authorized test store", async () => {
    const mod = await loadTsModule("app/lib/preview-shop-allowlist.server.ts", {
      keepServerModules: ["preview-shop-allowlist.server"],
    });

    const previewEnv = {
      APPROVEFY_RUNTIME: "cloudflare",
      SHOPIFY_APP_URL: "https://approvefy-preview.nirojannirojan68.workers.dev",
    };
    assert.equal(mod.getPreviewAllowedShop(previewEnv), "test-kqnmlfaz.myshopify.com");
    assert.equal(
      mod.isShopAllowedForPreview("test-kqnmlfaz.myshopify.com", previewEnv),
      true,
    );
    assert.equal(
      mod.isShopAllowedForPreview("offrefy-qzj4kjnw.myshopify.com", previewEnv),
      false,
    );
  });

  test("production Vercel remains unrestricted without the preview allowlist var", async () => {
    const mod = await loadTsModule("app/lib/preview-shop-allowlist.server.ts", {
      keepServerModules: ["preview-shop-allowlist.server"],
    });
    const productionEnv = {
      SHOPIFY_APP_URL: "https://approvefy.vercel.app",
      NODE_ENV: "production",
    };
    assert.equal(mod.getPreviewAllowedShop(productionEnv), null);
    assert.equal(
      mod.isShopAllowedForPreview("any-merchant.myshopify.com", productionEnv),
      true,
    );
  });

  test("webhook paths skip the early shop reject so HMAC can run first", async () => {
    const mod = await loadTsModule("app/lib/preview-shop-allowlist.server.ts", {
      keepServerModules: ["preview-shop-allowlist.server"],
    });
    assert.equal(mod.isShopifyWebhookPath("/api/webhooks"), true);
    assert.equal(mod.isShopifyWebhookPath("/webhooks/app/uninstalled"), true);
    assert.equal(mod.isShopifyWebhookPath("/auth/login"), false);

    const request = new Request(
      "https://approvefy-preview.nirojannirojan68.workers.dev/api/webhooks?shop=offrefy-qzj4kjnw.myshopify.com",
      { method: "POST" },
    );
    assert.doesNotThrow(() =>
      mod.assertPreviewRequestAllowed(request, {
        APPROVEFY_PREVIEW_ALLOWED_SHOP: "test-kqnmlfaz.myshopify.com",
      }),
    );
  });

  test("OAuth login for an unauthorized shop is rejected", async () => {
    const mod = await loadTsModule("app/lib/preview-shop-allowlist.server.ts", {
      keepServerModules: ["preview-shop-allowlist.server"],
    });
    const request = new Request(
      "https://approvefy-preview.nirojannirojan68.workers.dev/auth/login?shop=offrefy-qzj4kjnw.myshopify.com",
    );
    assert.throws(
      () =>
        mod.assertPreviewRequestAllowed(request, {
          APPROVEFY_PREVIEW_ALLOWED_SHOP: "test-kqnmlfaz.myshopify.com",
        }),
      (error) => error instanceof Response && error.status === 403,
    );
  });

  test("write scopes imply the matching read scope", async () => {
    const scopes = await loadTsModule("app/lib/app-scopes.server.ts", {
      keepServerModules: ["app-scopes.server"],
    });
    assert.equal(
      scopes.sessionHasAccessScope("write_customers,write_themes", "read_customers"),
      true,
    );
    assert.equal(
      scopes.sessionHasAccessScope("write_customers", "read_themes"),
      false,
    );
    assert.equal(scopes.sessionHasAccessScope("read_themes", "write_themes"), false);
  });
});
