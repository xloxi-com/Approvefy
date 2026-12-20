import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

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
    assert.match(wrangler, /REPLACE_WITH_PRODUCTION_APPROVEFY_HYPERDRIVE_ID/);
    assert.match(wrangler, /"APPROVEFY_PREVIEW_BUILD": "0"/);
    const productionBlock = wrangler.slice(wrangler.indexOf('"approvefy-production"'));
    assert.doesNotMatch(productionBlock, /APPROVEFY_PREVIEW_TEST_BILLING/);
    assert.doesNotMatch(productionBlock, /APPROVEFY_PREVIEW_ALLOWED_SHOP/);
    assert.doesNotMatch(productionBlock, /1c8fe8a2a9034ada83d59e8bad200b45/);
    assert.match(read("workers/app.ts"), /assertPreviewRequestAllowed/);
    assert.match(read("workers/app.ts"), /assertCloudflareRuntimeIsolation/);
    assert.match(read("workers/app.ts"), /Hyperdrive is not configured/);
    assert.match(read("workers/app.ts"), /async scheduled\(/);
    assert.doesNotMatch(wrangler, /"crons"/);
    assert.equal(
      JSON.parse(read("package.json")).scripts["build:cloudflare:production"],
      "node scripts/build-cloudflare.cjs --production",
    );
    assert.match(read("app/shopify.server.ts"), /assertShopAllowedForPreview/);
    assert.match(read("app/lib/gdpr-compliance.server.ts"), /isShopAllowedForPreview/);
    assert.doesNotMatch(wrangler, /supabase\.co/);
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
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy-production",
        SHOPIFY_APP_URL: "https://approvefy-production.nirojannirojan68.workers.dev",
        SUPABASE_URL: "https://yxdupqvjaubmqrolppkx.supabase.co",
        APPROVEFY_PREVIEW_BUILD: "0",
      }),
      null,
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy-production",
        SHOPIFY_APP_URL: "https://approvefy-production.nirojannirojan68.workers.dev",
        SUPABASE_URL: "https://yxdupqvjaubmqrolppkx.supabase.co",
        APPROVEFY_PREVIEW_TEST_BILLING: "1",
      }),
      "production-preview-billing",
    );
    assert.equal(
      guard.cloudflareIsolationFailure({
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_WORKER_NAME: "approvefy-production",
        SHOPIFY_APP_URL: "https://approvefy-production.nirojannirojan68.workers.dev",
        SUPABASE_URL: "https://ipuvtyqtrlilycehinab.supabase.co",
      }),
      "production-preview-storage",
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
  });
});
