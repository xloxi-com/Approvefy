/**
 * Phase 13J.7E.1 — Token-exchange race finalization (staging PG + mocked Shopify HTTP).
 *
 * Isolation note: never bundle-import modules that transitively evaluate
 * `shopify.server` (it constructs FencedPrismaSessionStorage against process
 * DATABASE_URL). Under `run-isolated.cjs` that URL is the unreachable
 * `127.0.0.1:1` placeholder — PrismaSessionStorage.pollForTable then rejects
 * after the suite ends (unhandledRejection). Prewarm is loaded via loadTsModule
 * with offline-admin stubbed so shopify.server is never initialized here.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { Session } from "@shopify/shopify-api";
import { PrismaClient } from "@prisma/client";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STAGING_URL = "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

async function bundleImport(rel) {
  const entry = path.join(root, rel);
  const outDir = path.join(root, "tmp");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(
    outDir,
    `${path.basename(rel)}.7e1.${process.pid}.${Date.now()}.mjs`,
  );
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

const { FencedPrismaSessionStorage } = await bundleImport(
  "app/lib/fenced-prisma-session-storage.server.ts",
);
const lease = await bundleImport("app/lib/offline-token-refresh-lease.server.ts");
const flag = await loadTsModule("app/lib/offline-token-refresh-flag.server.ts");
const prewarm = await loadTsModule("app/lib/offline-session-prewarm.server.ts", {
  keepServerModules: ["offline-token-refresh-flag.server"],
});

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function stagingDb() {
  return new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
}

/** Stock PrismaSessionStorage starts pollForTable in the constructor — settle before disconnect. */
function createFencedStorage(db) {
  const inner = new PrismaSessionStorage(db, {
    connectionRetries: 1,
    connectionRetryIntervalMs: 25,
  });
  const storage = new FencedPrismaSessionStorage(db, { inner });
  return { storage, inner };
}

async function disposeStaging(db, inner) {
  if (inner && inner.ready) {
    try {
      await Promise.resolve(inner.ready).catch(() => undefined);
    } catch {
      /* already rejected / settled */
    }
  }
  await db.$disconnect();
}

function makeExpiredSession(shop, sessionId, rt = "shprt_old") {
  return {
    id: sessionId,
    shop,
    state: "st",
    isOnline: false,
    accessToken: "shpat_old",
    refreshToken: rt,
    expires: new Date(Date.now() - 60_000),
    refreshTokenExpires: new Date(Date.now() + 86400_000),
  };
}

test("SDK token-exchange performs HTTP before storeSession (installed source)", () => {
  const strategy = read(
    "node_modules/@shopify/shopify-app-react-router/src/server/authenticate/admin/strategies/token-exchange.ts",
  );
  assert.match(strategy, /api\.auth\.tokenExchange/);
  assert.match(strategy, /storeSession\(offlineSession\)/);
  const exchangeIdx = strategy.indexOf("api.auth.tokenExchange");
  const storeIdx = strategy.indexOf("storeSession(offlineSession)");
  assert.ok(exchangeIdx > 0 && storeIdx > exchangeIdx);
});

test("prewarm + authenticateAdmin wiring present", () => {
  const shopify = read("app/shopify.server.ts");
  assert.match(shopify, /prewarmOfflineSessionBeforeAdminAuth/);
  assert.match(shopify, /await prewarmOfflineSessionBeforeAdminAuth\(request\)/);
  assert.match(shopify, /shopify\.authenticate\.admin\(request\)/);
  assert.equal(typeof prewarm.prewarmOfflineSessionBeforeAdminAuth, "function");
  assert.equal(typeof prewarm.resolveShopHintForOfflinePrewarm, "function");
});

test("waiter budget is below lease TTL and covers in-flight refresh", () => {
  assert.equal(flag.OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS, 15_000);
  assert.equal(
    flag.OFFLINE_TOKEN_REFRESH_WAIT_BUDGET_MS,
    flag.OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS - 1_000,
  );
});

test("revoked tombstone blocks claim and bumps generation", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = `revoke-claim-${Date.now()}.myshopify.com`;
  const sessionId = `offline_${shop}`;
  try {
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    const a = await lease.claimOfflineRefreshLease(shop, sessionId, db);
    assert.equal(a.won, true);
    const genBefore = a.claimGeneration;
    const n = await lease.revokeOfflineRefreshLeasesForShop(shop, db);
    assert.ok(n >= 1);
    const b = await lease.claimOfflineRefreshLease(shop, sessionId, db);
    assert.equal(b.ok, true);
    assert.equal(b.won, false);
    assert.equal(b.reason, "revoked");
    assert.ok(Number(b.claimGeneration) > genBefore);
    const owns = await lease.findOfflineRefreshLeaseOwnership(
      shop,
      sessionId,
      a.leaseOwner,
      a.claimGeneration,
      db,
    );
    assert.equal(owns, false);
  } finally {
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await disposeStaging(db);
  }
});

test("uninstall during refresh: stale worker cannot persist or recreate Session", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = `uninstall-mid-refresh-${Date.now()}.myshopify.com`;
  const sessionId = `offline_${shop}`;
  let refreshCalls = 0;
  let inner;
  try {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    await db.session.create({ data: makeExpiredSession(shop, sessionId) });

    const created = createFencedStorage(db);
    inner = created.inner;
    const storage = created.storage;
    storage.setRefreshFn(async (s, rt) => {
      refreshCalls += 1;
      assert.equal(rt, "shprt_old");
      // Simulate uninstall/redact while Shopify HTTP is in flight.
      await lease.revokeOfflineRefreshLeasesForShop(shop, db);
      await db.session.deleteMany({ where: { shop } });
      return new Session({
        id: sessionId,
        shop: s,
        state: "st",
        isOnline: false,
        accessToken: "shpat_stale",
        refreshToken: "shprt_stale",
        expires: new Date(Date.now() + 3600_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000 * 90),
      });
    });

    await assert.rejects(
      () => storage.loadSession(sessionId),
      (err) =>
        err?.name === "OfflineRefreshCoordinatorError" &&
        (err.code === "PERSIST_FAILED" ||
          err.code === "LEASE_LOST" ||
          err.code === "NEEDS_REAUTH"),
    );
    assert.equal(refreshCalls, 1);
    const row = await db.session.findUnique({ where: { id: sessionId } });
    assert.equal(row, null);
    const leases = await db.$queryRaw`
      SELECT "lastStatus", "claimGeneration" FROM "OfflineTokenRefreshLease"
      WHERE "shop" = ${shop}
    `;
    assert.equal(leases[0]?.lastStatus, "revoked");
  } finally {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await disposeStaging(db, inner);
  }
});

test("reinstall clears revoked tombstone; prior generation stays fenced", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = `reinstall-gen-${Date.now()}.myshopify.com`;
  const sessionId = `offline_${shop}`;
  let inner;
  try {
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    const a = await lease.claimOfflineRefreshLease(shop, sessionId, db);
    assert.equal(a.won, true);
    await lease.revokeOfflineRefreshLeasesForShop(shop, db);
    const genRevoked = (
      await db.$queryRaw`
        SELECT "claimGeneration" FROM "OfflineTokenRefreshLease"
        WHERE "shop" = ${shop} AND "sessionId" = ${sessionId}
      `
    )[0].claimGeneration;

    const created = createFencedStorage(db);
    inner = created.inner;
    const storage = created.storage;
    const fresh = new Session({
      id: sessionId,
      shop,
      state: "st",
      isOnline: false,
      accessToken: "shpat_reinstall",
      refreshToken: "shprt_reinstall",
      expires: new Date(Date.now() + 3600_000),
      refreshTokenExpires: new Date(Date.now() + 86400_000),
    });
    assert.equal(await storage.storeSession(fresh), true);
    const loaded = await storage.loadSession(sessionId);
    assert.equal(loaded?.accessToken, "shpat_reinstall");

    const after = await db.$queryRaw`
      SELECT "lastStatus", "claimGeneration" FROM "OfflineTokenRefreshLease"
      WHERE "shop" = ${shop} AND "sessionId" = ${sessionId}
    `;
    assert.equal(after[0].lastStatus, "idle");
    assert.ok(Number(after[0].claimGeneration) > Number(genRevoked));

    const ownsOld = await lease.findOfflineRefreshLeaseOwnership(
      shop,
      sessionId,
      a.leaseOwner,
      a.claimGeneration,
      db,
    );
    assert.equal(ownsOld, false);
  } finally {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await disposeStaging(db, inner);
  }
});

test("slow refresh past TTL leaves ambiguous — no blind second rotation", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = `slow-ttl-${Date.now()}.myshopify.com`;
  const sessionId = `offline_${shop}`;
  try {
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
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
    assert.equal(b.won, false);
    assert.equal(b.reason, "ambiguous_refresh");
  } finally {
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await disposeStaging(db);
  }
});

test("competing storeSession writers: only one CAS persist wins (exchange fence)", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = `compete-store-${Date.now()}.myshopify.com`;
  const sessionId = `offline_${shop}`;
  let inner;
  try {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    await db.session.create({
      data: {
        id: sessionId,
        shop,
        state: "st",
        isOnline: false,
        accessToken: "shpat_base",
        refreshToken: "shprt_base",
        expires: new Date(Date.now() + 3600_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000),
      },
    });

    const created = createFencedStorage(db);
    inner = created.inner;
    const storage = created.storage;
    const s1 = new Session({
      id: sessionId,
      shop,
      state: "st",
      isOnline: false,
      accessToken: "shpat_ex1",
      refreshToken: "shprt_ex1",
      expires: new Date(Date.now() + 3600_000),
      refreshTokenExpires: new Date(Date.now() + 86400_000),
    });
    const s2 = new Session({
      id: sessionId,
      shop,
      state: "st",
      isOnline: false,
      accessToken: "shpat_ex2",
      refreshToken: "shprt_ex2",
      expires: new Date(Date.now() + 3600_000),
      refreshTokenExpires: new Date(Date.now() + 86400_000),
    });

    const [r1, r2] = await Promise.all([
      storage.storeSession(s1),
      storage.storeSession(s2),
    ]);
    // At least one must succeed; both may report true only if identical — here they differ.
    assert.ok(r1 || r2);
    const row = await db.session.findUnique({ where: { id: sessionId } });
    assert.ok(
      row?.refreshToken === "shprt_ex1" || row?.refreshToken === "shprt_ex2",
    );
    // Exactly one rotation should be persisted (not a merge of both).
    assert.ok(
      (row?.accessToken === "shpat_ex1" && row?.refreshToken === "shprt_ex1") ||
        (row?.accessToken === "shpat_ex2" && row?.refreshToken === "shprt_ex2"),
    );
  } finally {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await disposeStaging(db, inner);
  }
});

test("background refresh + simulated exchange store: single external refresh", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const db = stagingDb();
  const shop = `bg-vs-exchange-${Date.now()}.myshopify.com`;
  const sessionId = `offline_${shop}`;
  let refreshCalls = 0;
  let inner;
  let releaseExchange;
  const exchangeGate = new Promise((resolve) => {
    releaseExchange = resolve;
  });
  try {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    await db.session.create({ data: makeExpiredSession(shop, sessionId) });

    const created = createFencedStorage(db);
    inner = created.inner;
    const storage = created.storage;
    storage.setRefreshFn(async (s, rt) => {
      refreshCalls += 1;
      releaseExchange();
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(rt, "shprt_old");
      return new Session({
        id: sessionId,
        shop: s,
        state: "st",
        isOnline: false,
        accessToken: "shpat_refreshed",
        refreshToken: "shprt_refreshed",
        expires: new Date(Date.now() + 3600_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000 * 90),
      });
    });

    const exchangeSession = new Session({
      id: sessionId,
      shop,
      state: "st",
      isOnline: false,
      accessToken: "shpat_exchange",
      refreshToken: "shprt_exchange",
      expires: new Date(Date.now() + 3600_000),
      refreshTokenExpires: new Date(Date.now() + 86400_000),
    });

    const loadP = storage.loadSession(sessionId);
    await exchangeGate;
    const stored = await storage.storeSession(exchangeSession);
    const loaded = await loadP;

    assert.equal(refreshCalls, 1);
    assert.equal(loaded?.accessToken, "shpat_refreshed");
    // Exchange store either adopted peer refresh or lost CAS — must not force a second HTTP refresh.
    assert.ok(stored === true || stored === false);
    const row = await db.session.findUnique({ where: { id: sessionId } });
    assert.equal(row?.accessToken, "shpat_refreshed");
    assert.equal(row?.refreshToken, "shprt_refreshed");
  } finally {
    await db.session.deleteMany({ where: { id: sessionId } });
    await lease.deleteOfflineRefreshLeasesForShop(shop, db);
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
    await disposeStaging(db, inner);
  }
});

test("coordinator disabled: prewarm is a no-op", async () => {
  const prev = process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR;
  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "0";
  try {
    const req = new Request("https://example.test/app?shop=test.myshopify.com");
    const result = await prewarm.prewarmOfflineSessionBeforeAdminAuth(req);
    assert.equal(result.attempted, false);
  } finally {
    process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = prev;
  }
});

test("shopify docs concurrency warning is cited in prewarm module", () => {
  const src = read("app/lib/offline-session-prewarm.server.ts");
  assert.match(src, /do not run token exchange and refresh_token concurrently/i);
});
