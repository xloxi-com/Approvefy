/**
 * Phase 13J.7E — Distributed offline refresh coordinator (unit + staging PG).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { Session } from "@shopify/shopify-api";
import { PrismaClient } from "@prisma/client";
import { loadTsModule } from "../lib/load-ts.mjs";
import { resolvePgToolBinary } from "../../scripts/db-backup/backup-guard.cjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STAGING_URL = "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

async function loadFencedStorageModule() {
  const entry = path.join(root, "app/lib/fenced-prisma-session-storage.server.ts");
  const outDir = path.join(root, "tmp");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `fenced-prisma-session-storage.test.${process.pid}.mjs`);
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    outfile: file,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
    packages: "external",
  });
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    try {
      fs.unlinkSync(file);
    } catch {
      /* ignore */
    }
  }
}

const { isOfflineRefreshCoordinatorEnabled } = await loadTsModule(
  "app/lib/offline-token-refresh-flag.server.ts",
);

async function loadLeaseModule() {
  const entry = path.join(root, "app/lib/offline-token-refresh-lease.server.ts");
  const outDir = path.join(root, "tmp");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `offline-token-refresh-lease.test.${process.pid}.mjs`);
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    outfile: file,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
    packages: "external",
  });
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    try {
      fs.unlinkSync(file);
    } catch {
      /* ignore */
    }
  }
}

const { FencedPrismaSessionStorage } = await loadFencedStorageModule();
const lease = await loadLeaseModule();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function stagingDb() {
  return new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
}

test("flag defaults disabled", () => {
  assert.equal(isOfflineRefreshCoordinatorEnabled({}), false);
  assert.equal(
    isOfflineRefreshCoordinatorEnabled({ APPROVEFY_OFFLINE_REFRESH_COORDINATOR: "0" }),
    false,
  );
  assert.equal(
    isOfflineRefreshCoordinatorEnabled({ APPROVEFY_OFFLINE_REFRESH_COORDINATOR: "1" }),
    true,
  );
});

test("migration SQL has no credentials columns and additive constraints", () => {
  const sql = read(
    "prisma/migrations/20261207023000_phase13j7e_offline_token_refresh_lease/migration.sql",
  );
  assert.match(sql, /OfflineTokenRefreshLease/);
  assert.match(sql, /claimGeneration/);
  assert.match(sql, /refreshStarted/);
  assert.doesNotMatch(sql, /"accessToken"/);
  assert.doesNotMatch(sql, /"refreshToken"/);
  assert.doesNotMatch(sql, /DROP TABLE "Session"/i);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
});

test("disabled flag delegates store/load without coordinator", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "0";
  const db = stagingDb();
  try {
    const storage = new FencedPrismaSessionStorage(db);
    const id = `offline_flagoff_test_${Date.now()}.myshopify.com`;
    const session = new Session({
      id,
      shop: "flagoff-test.myshopify.com",
      state: "state",
      isOnline: false,
      accessToken: "shpat_flagoff_at",
      refreshToken: "shprt_flagoff_rt",
      expires: new Date(Date.now() + 3600_000),
    });
    assert.equal(await storage.storeSession(session), true);
    const loaded = await storage.loadSession(id);
    assert.ok(loaded);
    assert.equal(loaded.accessToken, "shpat_flagoff_at");
    await db.session.deleteMany({ where: { id } });
  } finally {
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await db.$disconnect();
  }
});

test("enabled + missing schema fails closed", async () => {
  const fakeDb = {
    $queryRaw: async () => {
      throw new Error("relation does not exist");
    },
  };
  const schema = await lease.assertOfflineRefreshLeaseSchemaReady(fakeDb);
  assert.equal(schema.ok, false);
  assert.equal(schema.code, "SCHEMA_MISSING");
});

test("lease claim exclusivity on staging PG", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = "lease-claim-test.myshopify.com";
  const sessionId = `offline_${shop}`;
  try {
    const a = await lease.claimOfflineRefreshLease(shop, sessionId, db);
    const b = await lease.claimOfflineRefreshLease(shop, sessionId, db);
    assert.equal(a.ok, true);
    assert.equal(a.won, true);
    assert.equal(b.ok, true);
    assert.equal(b.won, false);
    assert.equal(b.reason, "held_by_other");
    await lease.completeOfflineRefreshLease(
      shop,
      sessionId,
      a.leaseOwner,
      a.claimGeneration,
      "refreshed",
      null,
      db,
    );
  } finally {
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await db.$disconnect();
  }
});

test("expired lease with refreshStarted is not reclaimable", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = "ambiguous-lease-test.myshopify.com";
  const sessionId = `offline_${shop}`;
  try {
    const a = await lease.claimOfflineRefreshLease(shop, sessionId, db);
    assert.equal(a.won, true);
    await lease.markOfflineRefreshDispatchStarted(
      shop,
      sessionId,
      a.leaseOwner,
      a.claimGeneration,
      db,
    );
    await db.$executeRaw`
      UPDATE "OfflineTokenRefreshLease"
      SET "leaseExpiresAt" = (NOW() AT TIME ZONE 'utc') - INTERVAL '1 second'
      WHERE "shop" = ${shop} AND "sessionId" = ${sessionId}
    `;
    const b = await lease.claimOfflineRefreshLease(shop, sessionId, db);
    assert.equal(b.ok, true);
    assert.equal(b.won, false);
    assert.equal(b.reason, "ambiguous_refresh");
  } finally {
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await db.$disconnect();
  }
});

test("fenced loadSession refreshes once under lease with mocked Shopify", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  process.env.SHOPIFY_API_KEY = process.env.SHOPIFY_API_KEY || "test-key";
  process.env.SHOPIFY_API_SECRET = process.env.SHOPIFY_API_SECRET || "test-secret-0123456789";
  const db = stagingDb();
  const shop = "fenced-load-test.myshopify.com";
  const sessionId = `offline_${shop}`;
  let refreshCalls = 0;
  try {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    await db.session.create({
      data: {
        id: sessionId,
        shop,
        state: "st",
        isOnline: false,
        accessToken: "shpat_old",
        refreshToken: "shprt_old",
        expires: new Date(Date.now() - 60_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000),
      },
    });

    const storage = new FencedPrismaSessionStorage(db);
    storage.setRefreshFn(async (s, rt) => {
      refreshCalls += 1;
      assert.equal(rt, "shprt_old");
      return new Session({
        id: sessionId,
        shop: s,
        state: "st",
        isOnline: false,
        accessToken: "shpat_new",
        refreshToken: "shprt_new",
        expires: new Date(Date.now() + 3600_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000 * 90),
      });
    });

    const [a, b] = await Promise.all([
      storage.loadSession(sessionId),
      storage.loadSession(sessionId),
    ]);
    assert.equal(refreshCalls, 1);
    assert.equal(a?.accessToken, "shpat_new");
    assert.equal(b?.accessToken, "shpat_new");
    const row = await db.session.findUnique({ where: { id: sessionId } });
    assert.equal(row?.refreshToken, "shprt_new");
  } finally {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await db.$disconnect();
  }
});

test("valid-token loadSession performs zero lease touches", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = "valid-token-qcount.myshopify.com";
  const sessionId = `offline_${shop}`;
  try {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    await db.session.create({
      data: {
        id: sessionId,
        shop,
        state: "st",
        isOnline: false,
        accessToken: "shpat_valid",
        refreshToken: "shprt_valid",
        expires: new Date(Date.now() + 3600_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000),
      },
    });
    const storage = new FencedPrismaSessionStorage(db);
    let refreshCalls = 0;
    storage.setRefreshFn(async () => {
      refreshCalls += 1;
      throw new Error("should_not_refresh");
    });
    const loaded = await storage.loadSession(sessionId);
    assert.equal(loaded?.accessToken, "shpat_valid");
    assert.equal(refreshCalls, 0);
    const leases = await db.$queryRaw`
      SELECT COUNT(*)::int AS c FROM "OfflineTokenRefreshLease" WHERE "shop" = ${shop}
    `;
    assert.equal(Number(leases[0].c), 0);
  } finally {
    await db.session.deleteMany({ where: { id: sessionId } });
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await db.$disconnect();
  }
});

test("shopify.server wires FencedPrismaSessionStorage", () => {
  const src = read("app/shopify.server.ts");
  const factory = read("app/lib/shopify-session-storage.server.ts");
  assert.match(src, /createShopifySessionStorage/);
  assert.match(factory, /FencedPrismaSessionStorage/);
  assert.doesNotMatch(src, /sessionStorage:\s*new PrismaSessionStorage/);
});

test("uninstall and GDPR tombstone offline refresh leases", () => {
  const uninstall = read("app/routes/webhooks.app.uninstalled.tsx");
  assert.match(uninstall, /revokeOfflineRefreshLeasesForShop/);
  const gdpr = read("app/lib/gdpr-compliance.server.ts");
  assert.match(gdpr, /revokeOfflineRefreshLeasesForShop/);
  assert.match(gdpr, /OfflineTokenRefreshLease/);
});

test("shopify.server prewarms offline session before authenticate.admin", () => {
  const src = read("app/shopify.server.ts");
  assert.match(src, /prewarmOfflineSessionBeforeAdminAuth/);
  assert.match(src, /shopify\.authenticate\.admin/);
});

test("waiter budget stays below lease TTL", async () => {
  const flag = await loadTsModule("app/lib/offline-token-refresh-flag.server.ts");
  assert.ok(
    flag.OFFLINE_TOKEN_REFRESH_WAIT_BUDGET_MS <
      flag.OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS,
  );
  assert.ok(flag.OFFLINE_TOKEN_REFRESH_WAIT_BUDGET_MS >= 10_000);
});

test("credential redaction preserved on diagnostic route", () => {
  const diag = read("app/lib/dev-offline-admin-graphql.server.ts");
  assert.match(diag, /redactDevOfflineAdminGraphqlPayload/);
  assert.match(diag, /Arbitrary GraphQL documents are rejected/);
});

test("staging migration count is 36", () => {
  const psql = resolvePgToolBinary("psql").binaryPath;
  const r = spawnSync(
    psql,
    [
      "-h",
      "127.0.0.1",
      "-p",
      "55433",
      "-U",
      "postgres",
      "-d",
      "approvefy_v2_staging",
      "-t",
      "-A",
      "-c",
      "SELECT COUNT(*)::text FROM _prisma_migrations",
    ],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "36");
});
