import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const {
  stripJsoncComments,
  validateProductionWranglerConfig,
} = require("../../scripts/validate-cloudflare-production-config.cjs");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("Cloudflare dual-runtime compatibility", () => {
  test("default Vercel build path and Shopify identity stay unchanged", () => {
    const pkg = JSON.parse(read("package.json"));
    const shopifyToml = read("shopify.app.toml");
    const schema = read("prisma/schema.prisma");

    assert.equal(pkg.scripts.build, "node scripts/prisma-generate-safe.cjs --force && react-router build");
    assert.equal(pkg.scripts["vercel-build"], "prisma generate && react-router build");
    assert.equal(pkg.scripts["build:cloudflare"], "node scripts/build-cloudflare.cjs");
    assert.match(pkg.dependencies["@prisma/client"], /6\.19/);
    assert.match(pkg.dependencies["@prisma/adapter-pg"], /6\.19/);
    assert.match(schema, /provider = "prisma-client-js"/);
    assert.doesNotMatch(schema, /engineType/);
    assert.match(shopifyToml, /application_url = "https:\/\/approvefy\.vercel\.app\/app"/);
    assert.match(shopifyToml, /https:\/\/approvefy\.vercel\.app\/auth\/callback/);
  });

  test("Cloudflare build is gated and keeps Vite 6 compatible plugin wiring", () => {
    const vite = read("vite.config.ts");
    const rr = read("react-router.config.ts");
    const wrangler = read("wrangler.jsonc");

    assert.match(vite, /APPROVEFY_RUNTIME === "cloudflare"/);
    assert.match(vite, /cloudflare\(\{ viteEnvironment: \{ name: "ssr" \} \}\)/);
    assert.match(vite, /entry\.server\.workers\.tsx/);
    assert.match(vite, /node_modules\/\.prisma\/client\/wasm\.js/);
    assert.match(vite, /sharp-workers-stub/);
    assert.match(read("app/lib/sharp-workers-stub.ts"), /unavailable on Cloudflare Workers/);
    assert.match(read("app/lib/shopify-cf-adapter.server.ts"), /cfWorkerAdapterInitialized/);
    assert.match(rr, /vercelPreset\(\)/);
    assert.match(rr, /v8_viteEnvironmentApi: true/);
    assert.match(wrangler, /"name": "approvefy-preview"/);
    assert.match(
      wrangler,
      /"id": "(REPLACE_WITH_ISOLATED_APPROVEFY_HYPERDRIVE_ID|1c8fe8a2a9034ada83d59e8bad200b45)"/,
    );
    assert.doesNotMatch(
      wrangler,
      /cfdf18cb05494c38923bc02fe9a1a7b1|d74bcb0f876e4b4681ba76aa2b7d76bb|34d11ff9c545410f938cd4fd63eddb15/,
    );
    assert.doesNotMatch(wrangler, /"secrets"/);
    assert.match(read("docs/cloudflare-isolated-preview-plan.md"), /SHOPIFY_API_SECRET/);
    assert.match(wrangler, /127\.0\.0\.1:55433\/approvefy_v2_staging/);
    assert.match(wrangler, /APPROVEFY_PREVIEW_ALLOWED_SHOP/);
    assert.match(wrangler, /test-kqnmlfaz\.myshopify\.com/);
    assert.match(wrangler, /APPROVEFY_DURABLE_RATE_LIMIT/);
    assert.match(wrangler, /"name": "approvefy-production"/);
    assert.match(wrangler, /"APPROVEFY_PREVIEW_BUILD": "0"/);
    const productionBlock = wrangler.slice(wrangler.indexOf('"approvefy-production"'));
    assert.match(productionBlock, /"id": "34c1e8a0cceb4244bac22898f8407995"/);
    assert.match(
      productionBlock,
      /"SHOPIFY_APP_URL": "https:\/\/approvefy-production\.nirojannirojan68\.workers\.dev"/,
    );
    assert.doesNotMatch(stripJsoncComments(productionBlock), /"routes?"\s*:|custom_domain/);
    assert.doesNotMatch(wrangler, /approvefy-app\.xloxi\.com/);
    assert.doesNotMatch(wrangler, /REPLACE_WITH_PRODUCTION_APPROVEFY_HYPERDRIVE_ID|REPLACE_WITH_OWNER_SELECTED_PRODUCTION_HOSTNAME/);
    assert.doesNotMatch(
      wrangler.slice(0, wrangler.indexOf('"env"')),
      /approvefy-production\.nirojannirojan68\.workers\.dev|34c1e8a0cceb4244bac22898f8407995/,
    );
    assert.match(productionBlock, /"workers_dev": true/);
    assert.match(productionBlock, /"preview_urls": false/);
    assert.doesNotMatch(productionBlock, /APPROVEFY_PREVIEW_TEST_BILLING/);
    assert.doesNotMatch(productionBlock, /APPROVEFY_PREVIEW_ALLOWED_SHOP/);
    assert.doesNotMatch(productionBlock, /1c8fe8a2a9034ada83d59e8bad200b45/);
    assert.match(productionBlock, /caching-disabled/);
    assert.match(read("workers/app.ts"), /assertPreviewRequestAllowed/);
    assert.match(read("workers/app.ts"), /assertCloudflareRuntimeIsolation/);
    assert.match(read("workers/app.ts"), /Hyperdrive is not configured/);
    assert.match(read("workers/app.ts"), /Production Hyperdrive binding is invalid/);
    assert.match(read("scripts/validate-cloudflare-production-config.cjs"), /workers_dev must be true/);
    assert.equal(
      JSON.parse(read("package.json")).scripts["validate:cloudflare:production"],
      "node scripts/validate-cloudflare-production-config.cjs",
    );
    assert.match(read("workers/app.ts"), /async scheduled\(/);
    assert.doesNotMatch(wrangler, /"crons"/);
    assert.equal(
      JSON.parse(read("package.json")).scripts["build:cloudflare:production"],
      "node scripts/build-cloudflare.cjs --production",
    );
    assert.match(read("app/shopify.server.ts"), /assertShopAllowedForPreview/);
    assert.match(read("app/lib/gdpr-compliance.server.ts"), /isShopAllowedForPreview/);
    assert.doesNotMatch(stripJsoncComments(wrangler), /supabase\.co/);
    assert.equal(fs.existsSync(path.join(repoRoot, "app/entry.server.tsx")), true);
    assert.equal(fs.existsSync(path.join(repoRoot, "app/entry.server.workers.tsx")), true);
    assert.match(read("app/entry.server.tsx"), /@vercel\/react-router\/entry\.server/);
    assert.match(read("app/entry.server.workers.tsx"), /renderToReadableStream/);
    assert.match(read("app/shopify.server.ts"), /adapters\/node/);
    assert.match(read("app/lib/shopify-cf-adapter.server.ts"), /adapters\/cf-worker/);
  });

  test("Prisma Workers path is request-scoped and Vercel keeps the native singleton", () => {
    const db = read("app/db.server.ts");
    assert.match(db, /createRequestScopedPrismaClient/);
    assert.match(db, /PrismaPg/);
    assert.match(db, /prismaClientSingleton/);
    assert.match(db, /getRequestScopedPrisma/);
    assert.match(read("workers/app.ts"), /prisma\.\$disconnect/);
    assert.match(read("workers/app.ts"), /HYPERDRIVE/);
    assert.match(read("app/lib/request-inflight.server.ts"), /isCloudflareWorkersRuntime/);
    assert.match(read("app/lib/request-inflight.server.ts"), /getWorkersRequestStore/);
    assert.match(read("app/db.server.ts"), /max: 1/);
    assert.match(read("app/shopify.server.ts"), /createShopifySessionStorage/);
    assert.match(
      read("app/lib/shopify-session-storage.server.ts"),
      /RequestScopedShopifySessionStorage/,
    );
    assert.match(
      read("app/lib/shopify-session-storage.server.ts"),
      /isCloudflareWorkersRuntime/,
    );
  });

  test("Sharp, theme CLI, bundled assets, and waitUntil shims are present", () => {
    assert.match(read("app/lib/email-v2/logo.server.ts"), /isCloudflareWorkersRuntime/);
    assert.match(read("app/lib/email-v2/logo.server.ts"), /SVG logo conversion is unavailable on Cloudflare Workers/);
    assert.match(read("workers/app.ts"), /pendingTasks/);
    assert.match(read("workers/app.ts"), /TransformStream/);
    assert.match(read("app/lib/smtp.server.ts"), /assertSafePublicSmtpHost/);
    assert.match(read("app/lib/smtp.server.ts"), /requireTLS/);
    assert.match(read("app/lib/theme-cli-push.server.ts"), /detectServerlessRuntime/);
    assert.match(read("app/lib/theme-registration-template.server.ts"), /WORKERS_REGISTRATION_PAGE_TEMPLATE/);
    assert.match(read("app/lib/storefront-registration-base-css.server.ts"), /WORKERS_STOREFRONT_REGISTRATION_CSS/);
    assert.match(read("app/lib/privacy-policy-links.ts"), /WORKERS_LEGAL_PUBLICATION_FILES/);
    assert.match(read("app/lib/background-task.server.ts"), /waitUntil/);
    assert.match(read("app/lib/supabase.server.ts"), /isCloudflareWorkersRuntime/);
    assert.match(read("app/lib/upload-intent.server.ts"), /isCloudflareWorkersRuntime/);
    assert.match(read("app/lib/email-branding-logo.server.ts"), /isCloudflareWorkersRuntime/);
    assert.equal(
      fs.existsSync(path.join(repoRoot, "app/lib/workers-bundled-assets.generated.ts")),
      true,
    );
  });

  test("runtime helpers detect Cloudflare without treating Vercel as Workers", async () => {
    const runtime = await loadTsModule("app/lib/runtime.server.ts", {
      keepServerModules: ["runtime.server"],
    });
    assert.equal(runtime.isCloudflareWorkersRuntime({}), false);
    assert.equal(runtime.isCloudflareWorkersRuntime({ APPROVEFY_RUNTIME: "cloudflare" }), true);
    assert.equal(runtime.isServerlessRuntime({ VERCEL: "1" }), true);
    assert.equal(runtime.isServerlessRuntime({ APPROVEFY_RUNTIME: "cloudflare" }), true);
    assert.equal(runtime.isServerlessRuntime({}), false);
  });

  test("Hyperdrive env copy never logs and keeps Shopify URL identity", async () => {
    const envMod = await loadTsModule("app/lib/cloudflare-env.server.ts", {
      keepServerModules: ["cloudflare-env.server"],
    });
    const previousRuntime = process.env.APPROVEFY_RUNTIME;
    const previousDb = process.env.DATABASE_URL;
    const previousShop = process.env.SHOPIFY_APP_URL;
    try {
      envMod.applyCloudflareEnv({
        HYPERDRIVE: { connectionString: "postgresql://example.invalid/isolated" },
        SHOPIFY_APP_URL: "https://approvefy.vercel.app",
        SHOPIFY_API_SECRET: "test-secret-value-not-real",
      });
      assert.equal(process.env.APPROVEFY_RUNTIME, "cloudflare");
      assert.equal(process.env.DATABASE_URL, "postgresql://example.invalid/isolated");
      assert.equal(process.env.SHOPIFY_APP_URL, "https://approvefy.vercel.app");
      assert.equal(
        envMod.resolveWorkersDatabaseUrl({
          HYPERDRIVE: { connectionString: "postgresql://hyperdrive.invalid/db" },
        }),
        "postgresql://hyperdrive.invalid/db",
      );
    } finally {
      if (previousRuntime === undefined) delete process.env.APPROVEFY_RUNTIME;
      else process.env.APPROVEFY_RUNTIME = previousRuntime;
      if (previousDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDb;
      if (previousShop === undefined) delete process.env.SHOPIFY_APP_URL;
      else process.env.SHOPIFY_APP_URL = previousShop;
    }
  });

  test("Cloudflare production isolation rejects preview billing, allowlists, and Storage", async () => {
    const guard = await loadTsModule("app/lib/cloudflare-production-guard.server.ts", {
      keepServerModules: ["cloudflare-production-guard.server"],
    });
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy-preview",
        SHOPIFY_APP_URL: "https://approvefy-preview.nirojannirojan68.workers.dev",
        SUPABASE_URL: "https://ipuvtyqtrlilycehinab.supabase.co",
        APPROVEFY_PREVIEW_TEST_BILLING: "1",
      }),
      null,
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy-preview",
        SHOPIFY_APP_URL: "https://approvefy-preview.nirojannirojan68.workers.dev",
        SUPABASE_URL: "https://yxdupqvjaubmqrolppkx.supabase.co",
      }),
      "preview-production-storage",
    );
    const productionFixture = {
      APPROVEFY_RUNTIME: "cloudflare",
      APPROVEFY_WORKER_NAME: "approvefy-production",
      SHOPIFY_APP_URL: "https://production-worker.example.invalid",
      SHOPIFY_API_KEY: "d915bdc3b1b08393f68636970989c5e8",
      SUPABASE_URL: "https://yxdupqvjaubmqrolppkx.supabase.co",
      APPROVEFY_PREVIEW_BUILD: "0",
    };
    assert.equal(guard.cloudflareIsolationFailure(productionFixture), null);
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        APPROVEFY_PREVIEW_TEST_BILLING: "1",
      }),
      "production-preview-billing",
    );
    for (const [name, value] of [
      ["SKIP_APP_SUBSCRIPTION_REQUIREMENT", "1"],
      ["MERCHANT_PLAN_OVERRIDE", "premium"],
      ["SHOPIFY_APP_SUBSCRIPTION_TEST", "true"],
    ]) {
      assert.equal(
        guard.cloudflareIsolationFailure({ ...productionFixture, [name]: value }),
        "production-billing-override",
        name,
      );
    }
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        SUPABASE_URL: "https://ipuvtyqtrlilycehinab.supabase.co",
      }),
      "production-preview-storage",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        SHOPIFY_APP_URL: "https://REPLACE_WITH_OWNER_SELECTED_PRODUCTION_HOSTNAME",
      }),
      "production-placeholder-hostname",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        SHOPIFY_APP_URL: "https://approvefy-production.nirojannirojan68.workers.dev",
      }),
      null,
    );
    for (const otherWorkersDev of [
      "https://approvefy.nirojannirojan68.workers.dev",
      "https://approvefy-production.attacker.workers.dev",
      "https://evil.approvefy-production.nirojannirojan68.workers.dev",
      "https://approvefy-production.nirojannirojan68.workers.dev:8443",
      "https://workers.dev",
    ]) {
      assert.equal(
        guard.cloudflareIsolationFailure({
          ...productionFixture,
          SHOPIFY_APP_URL: otherWorkersDev,
        }),
        "production-workers-dev-hostname",
        otherWorkersDev,
      );
    }
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        SHOPIFY_API_KEY: "d45d785991a477fcd9ce2bdca1d1d691",
      }),
      "production-preview-shopify-identity",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        DATABASE_URL: "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging",
      }),
      "production-preview-database",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy-preview",
        SHOPIFY_APP_URL: "https://approvefy-preview.nirojannirojan68.workers.dev",
        SHOPIFY_API_KEY: "d915bdc3b1b08393f68636970989c5e8",
        SUPABASE_URL: "https://ipuvtyqtrlilycehinab.supabase.co",
      }),
      "preview-production-shopify-identity",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy",
        SHOPIFY_APP_URL: "https://approvefy.nirojannirojan68.workers.dev",
        SUPABASE_URL: "https://yxdupqvjaubmqrolppkx.supabase.co",
      }),
      "production-worker-name",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy-preview",
        SHOPIFY_APP_URL: "https://approvefy-preview.nirojannirojan68.workers.dev",
      }),
      "preview-missing-storage",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        VERCEL: "1",
        APPROVEFY_RUNTIME: "",
        SHOPIFY_APP_URL: "https://approvefy.vercel.app",
        SHOPIFY_API_KEY: "d915bdc3b1b08393f68636970989c5e8",
      }),
      null,
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        SHOPIFY_APP_URL: "",
      }),
      "production-missing-hostname",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        ...productionFixture,
        SHOPIFY_API_KEY: "",
      }),
      "production-missing-shopify-identity",
    );
  });

  test("Wrangler host scan ignores comments and production validator fails closed", () => {
    const wrangler = read("wrangler.jsonc");
    const commentOnly = wrangler.replace(
      "// approvefy-production-db: production Supabase direct Postgres origin on port",
      "// Origin: db.example-ref.supabase.co:5432 (direct, not pooler 6543).",
    );
    const embeddedHost = `${stripJsoncComments(wrangler)}\n{"SUPABASE_URL":"https://example-ref.supabase.co"}`;
    assert.notEqual(commentOnly, wrangler);
    assert.equal(/supabase\.co/.test(commentOnly), true);
    assert.doesNotMatch(stripJsoncComments(commentOnly), /supabase\.co/);
    assert.match(stripJsoncComments(embeddedHost), /supabase\.co/);
    assert.equal(validateProductionWranglerConfig(wrangler), null);
    assert.equal(validateProductionWranglerConfig(commentOnly), null);
    assert.equal(
      validateProductionWranglerConfig(embeddedHost),
      "wrangler.jsonc must not embed Supabase hostnames in configuration values.",
    );

    const validSynthetic = `{
      "name": "approvefy-preview",
      "env": {
        "production": {
          "name": "approvefy-production",
          "workers_dev": true,
          "preview_urls": false,
          "vars": {
            "SHOPIFY_APP_URL": "https://approvefy-production.nirojannirojan68.workers.dev",
            "APPROVEFY_WORKER_NAME": "approvefy-production",
            "APPROVEFY_PREVIEW_BUILD": "0"
          },
          "hyperdrive": [
            {
              "binding": "HYPERDRIVE",
              // Create with --caching-disabled --sslmode require.
              "id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
            }
          ]
        }
      }
    }`;
    assert.equal(validateProductionWranglerConfig(validSynthetic), null);
    const wrongHostMessage =
      "approvefy-production SHOPIFY_APP_URL must be https://approvefy-production.nirojannirojan68.workers.dev.";
    for (const wrongHost of [
      "https://approvefy-app.xloxi.com",
      "https://approvefy.nirojannirojan68.workers.dev",
      "https://approvefy-production.attacker.workers.dev",
    ]) {
      assert.equal(
        validateProductionWranglerConfig(
          validSynthetic.replace("https://approvefy-production.nirojannirojan68.workers.dev", wrongHost),
        ),
        wrongHostMessage,
        wrongHost,
      );
    }
    const routesMessage =
      "approvefy-production must not declare routes or custom domains while it serves on workers.dev.";
    assert.equal(
      validateProductionWranglerConfig(
        validSynthetic.replace(
          '"preview_urls": false,',
          '"preview_urls": false, "routes": [{ "pattern": "approvefy-app.xloxi.com", "custom_domain": true }],',
        ),
      ),
      routesMessage,
    );
    assert.equal(
      validateProductionWranglerConfig(
        validSynthetic.replace(
          '"preview_urls": false,',
          '"preview_urls": false, "route": "approvefy-production.nirojannirojan68.workers.dev/*",',
        ),
      ),
      routesMessage,
    );
    assert.equal(
      validateProductionWranglerConfig(
        validSynthetic.replace(
          "https://approvefy-production.nirojannirojan68.workers.dev",
          "https://approvefy-production.nirojannirojan68.workers.dev/",
        ),
      ),
      "approvefy-production SHOPIFY_APP_URL must be a bare https origin without a path or trailing slash.",
    );
    assert.equal(
      validateProductionWranglerConfig(
        validSynthetic.replace(
          "https://approvefy-production.nirojannirojan68.workers.dev",
          "https://approvefy-preview.nirojannirojan68.workers.dev",
        ),
      ),
      "approvefy-production hostname is missing, unresolved, or invalid. Keep the owner-selected hostname placeholder until the owner chooses it.",
    );
    assert.equal(
      validateProductionWranglerConfig(
        validSynthetic.replace(
          "https://approvefy-production.nirojannirojan68.workers.dev",
          "https://REPLACE_WITH_OWNER_SELECTED_PRODUCTION_HOSTNAME",
        ),
      ),
      "approvefy-production hostname is missing, unresolved, or invalid. Keep the owner-selected hostname placeholder until the owner chooses it.",
    );
    assert.equal(
      validateProductionWranglerConfig(
        validSynthetic.replace(
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "REPLACE_WITH_PRODUCTION_APPROVEFY_HYPERDRIVE_ID",
        ),
      ),
      "approvefy-production Hyperdrive binding is missing or invalid.",
    );
    assert.equal(
      validateProductionWranglerConfig(
        validSynthetic.replace('"workers_dev": true', '"workers_dev": false'),
      ),
      "approvefy-production workers_dev must be true.",
    );
    assert.equal(
      validateProductionWranglerConfig(validSynthetic.replace('"workers_dev": true,', "")),
      "approvefy-production workers_dev must be true.",
    );
    for (const flag of [
      "SKIP_APP_SUBSCRIPTION_REQUIREMENT",
      "MERCHANT_PLAN_OVERRIDE",
      "SHOPIFY_APP_SUBSCRIPTION_TEST",
    ]) {
      assert.equal(
        validateProductionWranglerConfig(
          validSynthetic.replace('"APPROVEFY_PREVIEW_BUILD": "0"', `"APPROVEFY_PREVIEW_BUILD": "0", "${flag}": "1"`),
        ),
        "approvefy-production cannot set billing or plan override flags.",
        flag,
      );
    }
  });
});
