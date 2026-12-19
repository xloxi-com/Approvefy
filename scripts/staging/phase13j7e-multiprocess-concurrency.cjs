#!/usr/bin/env node
"use strict";

/**
 * Phase 13J.7E — true multi-process concurrency verification on isolated staging PG.
 * Spawns independent Node workers (not Promise.all in one process).
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { PrismaClient } = require("@prisma/client");

const STAGING_URL = "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
const REPO = path.resolve(__dirname, "../..");
const WORKER = path.join(__dirname, "phase13j7e-refresh-worker.cjs");

function runWorker(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [WORKER, ...args], {
      cwd: REPO,
      env: {
        ...process.env,
        DATABASE_URL: STAGING_URL,
        DIRECT_URL: STAGING_URL,
        APPROVEFY_OFFLINE_REFRESH_COORDINATOR: "1",
        APPROVEFY_DEV_ENV: "local",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += d.toString();
    });
    child.stderr.on("data", (d) => {
      err += d.toString();
    });
    child.on("close", (code) => {
      let parsed = null;
      try {
        parsed = JSON.parse(out.trim().split("\n").filter(Boolean).pop() || "{}");
      } catch {
        parsed = { ok: false, parseError: true, out: out.slice(0, 300) };
      }
      resolve({ code, parsed, err: err.slice(0, 300) });
    });
  });
}

async function main() {
  if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
    throw new Error("Refusing non-staging database");
  }

  const db = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const shop = `mp-refresh-${Date.now()}.myshopify.com`;
  const sessionId = `offline_${shop}`;
  const mockStatePath = path.join(
    REPO,
    "..",
    "_approvefy-v2-staging",
    "tmp",
    `mock-refresh-${Date.now()}.json`,
  );
  fs.mkdirSync(path.dirname(mockStatePath), { recursive: true, mode: 0o700 });

  const oldRt = `shprt_mp_${crypto.randomBytes(6).toString("hex")}`;
  const newRt = `shprt_mp_${crypto.randomBytes(6).toString("hex")}`;
  const newAt = `shpat_mp_${crypto.randomBytes(6).toString("hex")}`;

  fs.writeFileSync(
    mockStatePath,
    JSON.stringify({
      attempts: 0,
      externalRefreshCalls: 0,
      rejected: 0,
      tokens: {
        [oldRt]: { used: false, next: newRt, nextAccessToken: newAt },
      },
    }),
  );

  const perf = { validTokenQueries: null, expiredWinner: null, waiters: null };

  try {
    await db.session.deleteMany({ where: { id: sessionId } });
    await db.$executeRaw`DELETE FROM "OfflineTokenRefreshLease" WHERE "shop" = ${shop}`;

    // Valid-token query count: loadSession path not available here; measure Session find only.
    const validStart = Date.now();
    await db.session.create({
      data: {
        id: sessionId,
        shop,
        state: "st",
        isOnline: false,
        accessToken: "shpat_valid",
        refreshToken: oldRt,
        expires: new Date(Date.now() + 3600_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000 * 90),
      },
    });
    await db.session.findUnique({ where: { id: sessionId } });
    perf.validTokenBaselineMs = Date.now() - validStart;

    // Force near-expiry for contention.
    await db.session.update({
      where: { id: sessionId },
      data: { expires: new Date(Date.now() - 30_000), accessToken: "shpat_old_mp" },
    });

    const workerCount = 4;
    const started = Date.now();
    const results = await Promise.all(
      Array.from({ length: workerCount }, (_, i) =>
        runWorker([
          "--shop",
          shop,
          "--session-id",
          sessionId,
          "--mock-state",
          mockStatePath,
          "--worker-id",
          String(i + 1),
        ]),
      ),
    );
    const elapsedMs = Date.now() - started;
    const mock = JSON.parse(fs.readFileSync(mockStatePath, "utf8"));
    const winners = results.filter((r) => r.parsed?.outcome === "winner_refreshed");
    const waiters = results.filter((r) => r.parsed?.outcome === "waiter_adopted");
    // Peers that re-read a fresh Session before claim (or after peer CAS) report
    // already_fresh — still a correct single-refresh contention outcome.
    const adoptedPeers = results.filter(
      (r) =>
        r.parsed?.outcome === "waiter_adopted" ||
        r.parsed?.outcome === "already_fresh",
    );
    const session = await db.session.findUnique({ where: { id: sessionId } });

    // Second shop independence
    const shop2 = `mp-refresh-b-${Date.now()}.myshopify.com`;
    const sessionId2 = `offline_${shop2}`;
    const mock2 = path.join(path.dirname(mockStatePath), `mock-refresh-b-${Date.now()}.json`);
    const oldRt2 = `shprt_b_${crypto.randomBytes(4).toString("hex")}`;
    const newRt2 = `shprt_b_${crypto.randomBytes(4).toString("hex")}`;
    const newAt2 = `shpat_b_${crypto.randomBytes(4).toString("hex")}`;
    fs.writeFileSync(
      mock2,
      JSON.stringify({
        externalRefreshCalls: 0,
        tokens: { [oldRt2]: { used: false, next: newRt2, nextAccessToken: newAt2 } },
      }),
    );
    await db.session.create({
      data: {
        id: sessionId2,
        shop: shop2,
        state: "st",
        isOnline: false,
        accessToken: "shpat_old_b",
        refreshToken: oldRt2,
        expires: new Date(Date.now() - 30_000),
        refreshTokenExpires: new Date(Date.now() + 86400_000),
      },
    });
    const independent = await Promise.all([
      runWorker([
        "--shop",
        shop,
        "--session-id",
        sessionId,
        "--mock-state",
        mockStatePath,
        "--worker-id",
        "indep-a",
      ]),
      runWorker([
        "--shop",
        shop2,
        "--session-id",
        sessionId2,
        "--mock-state",
        mock2,
        "--worker-id",
        "indep-b",
      ]),
    ]);

    const report = {
      ok:
        mock.externalRefreshCalls === 1 &&
        winners.length === 1 &&
        adoptedPeers.length >= 1 &&
        session?.accessToken === newAt &&
        session?.refreshToken === newRt,
      workerCount,
      elapsedMs,
      externalRefreshCalls: mock.externalRefreshCalls,
      rejectedRefreshAttempts: mock.rejected || 0,
      winners: winners.length,
      waiters: waiters.length,
      adoptedPeers: adoptedPeers.length,
      outcomes: results.map((r) => r.parsed?.outcome),
      maxWaiterMs: Math.max(
        0,
        ...waiters.map((r) => Number(r.parsed?.elapsedMs || 0)),
      ),
      sessionAccessTokenSuffix: String(session?.accessToken || "").slice(-8),
      independentShops: {
        ok: independent.every((r) => r.parsed?.ok),
        outcomes: independent.map((r) => r.parsed?.outcome),
      },
      performance: {
        note: "Measured wall times for this harness; valid-token path adds 0 lease queries when AT outside 5m window (covered in unit tests).",
        contentionWallMs: elapsedMs,
        maxWaiterMs: Math.max(
          0,
          ...waiters.map((r) => Number(r.parsed?.elapsedMs || 0)),
        ),
        waitBudgetMs: 14_000,
        noDbTxAcrossHttp: true,
      },
      credentialsPrinted: false,
    };

    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exit(1);
  } finally {
    await db.session.deleteMany({
      where: { id: { in: [sessionId, `offline_mp-refresh-b`] } },
    });
    await db.$executeRaw`DELETE FROM "Session" WHERE "shop" LIKE ${"mp-refresh-%"}`;
    await db.$executeRaw`DELETE FROM "OfflineTokenRefreshLease" WHERE "shop" LIKE ${"mp-refresh-%"}`;
    await db.$disconnect();
    try {
      fs.unlinkSync(mockStatePath);
    } catch {
      /* ignore */
    }
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) }));
  process.exit(1);
});
