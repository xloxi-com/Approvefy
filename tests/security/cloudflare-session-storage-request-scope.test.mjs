/**
 * Cloudflare Workers session storage must not bind PrismaSessionStorage.ready
 * to a previous request's disconnected Prisma client.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STAGING_URL = "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

async function bundleEntry(rel, outfile) {
  await esbuild.build({
    entryPoints: [path.join(repoRoot, rel)],
    bundle: true,
    outfile,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
    packages: "external",
  });
}

describe("Cloudflare request-scoped Shopify session storage", () => {
  test("Workers session storage is created per request, not at module load", () => {
    const factory = read("app/lib/shopify-session-storage.server.ts");
    const shopify = read("app/shopify.server.ts");
    assert.match(shopify, /sessionStorage:\s*createShopifySessionStorage\(\)/);
    assert.match(factory, /getWorkersRequestStore/);
    assert.match(factory, /store\.sessionStorage/);
    assert.match(factory, /if \(isCloudflareWorkersRuntime\(\)\)/);
    assert.match(factory, /return new RequestScopedShopifySessionStorage\(\)/);
  });

  test("authenticated session loads survive a previous request Prisma disconnect", async () => {
    const outfile = path.join(
      repoRoot,
      "tmp",
      `cf-session-storage.${process.pid}.${Date.now()}.mjs`,
    );
    fs.mkdirSync(path.dirname(outfile), { recursive: true });
    const entry = path.join(repoRoot, "tmp", `cf-session-storage-entry.${process.pid}.ts`);
    fs.writeFileSync(
      entry,
      [
        'export { createRequestScopedPrismaClient } from "../app/db.server";',
        'export { workersRequestAls } from "../app/lib/request-context.server";',
        'export { createShopifySessionStorage } from "../app/lib/shopify-session-storage.server";',
        "",
      ].join("\n"),
    );

    const previousRuntime = process.env.APPROVEFY_RUNTIME;
    process.env.APPROVEFY_RUNTIME = "cloudflare";
    try {
      await bundleEntry(path.relative(repoRoot, entry).replaceAll("\\", "/"), outfile);
      const mod = await import(pathToFileURL(outfile).href);
      const storage = mod.createShopifySessionStorage();

      async function withRequest(fn) {
        const prisma = mod.createRequestScopedPrismaClient(STAGING_URL);
        const store = { prisma, pendingTasks: [] };
        try {
          return await mod.workersRequestAls.run(store, fn);
        } finally {
          await prisma.$disconnect().catch(() => undefined);
        }
      }

      const first = await withRequest(async () => {
        const ready = await storage.isReady();
        const loaded = await storage.loadSession("offline_cf_session_scope.myshopify.com");
        return { ready, found: Boolean(loaded) };
      });
      assert.equal(first.ready, true);

      const second = await withRequest(async () => {
        const ready = await storage.isReady();
        const loaded = await storage.loadSession("offline_cf_session_scope.myshopify.com");
        return { ready, found: Boolean(loaded) };
      });
      assert.equal(second.ready, true);
      assert.equal(second.found, false);
    } finally {
      if (previousRuntime === undefined) delete process.env.APPROVEFY_RUNTIME;
      else process.env.APPROVEFY_RUNTIME = previousRuntime;
      for (const file of [outfile, entry]) {
        try {
          fs.unlinkSync(file);
        } catch {
          /* ignore */
        }
      }
    }
  });
});
