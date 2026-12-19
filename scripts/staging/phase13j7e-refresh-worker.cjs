#!/usr/bin/env node
"use strict";

/**
 * Independent process worker for Phase 13J.7E multi-process refresh contention.
 * Exercises the same lease SQL + CAS Session persist as the app coordinator.
 * Mock Shopify refresh is file-backed single-use RT rotation (no live Shopify).
 */

const fs = require("node:fs");
const crypto = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : "";
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function withFileLock(filePath, fn) {
  const lockPath = `${filePath}.lock`;
  const started = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      try {
        return fn();
      } finally {
        fs.closeSync(fd);
        fs.unlinkSync(lockPath);
      }
    } catch {
      if (Date.now() - started > 5000) throw new Error("mock_lock_timeout");
      const waitUntil = Date.now() + 20;
      while (Date.now() < waitUntil) {
        /* spin */
      }
    }
  }
}

function mockRefresh(mockStatePath, shop, refreshToken) {
  return withFileLock(mockStatePath, () => {
    const state = JSON.parse(fs.readFileSync(mockStatePath, "utf8"));
    state.attempts = (state.attempts || 0) + 1;
    const entry = state.tokens[refreshToken];
    if (!entry || entry.used) {
      state.rejected = (state.rejected || 0) + 1;
      fs.writeFileSync(mockStatePath, JSON.stringify(state));
      const err = new Error("invalid_subject_token");
      err.response = { code: 400, body: { error: "invalid_subject_token" } };
      throw err;
    }
    entry.used = true;
    state.externalRefreshCalls = (state.externalRefreshCalls || 0) + 1;
    const nextRt = entry.next;
    const nextAt = entry.nextAccessToken;
    state.tokens[nextRt] = { used: false, next: null, nextAccessToken: null };
    fs.writeFileSync(mockStatePath, JSON.stringify(state));
    return {
      shop,
      accessToken: nextAt,
      refreshToken: nextRt,
      expires: new Date(Date.now() + 60 * 60 * 1000),
      refreshTokenExpires: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    };
  });
}

async function claimLease(db, shop, sessionId, owner) {
  const ttlMs = 15000;
  await db.$executeRaw`
    INSERT INTO "OfflineTokenRefreshLease" (
      "id", "shop", "sessionId", "claimGeneration", "refreshStarted",
      "lastStatus", "createdAt", "updatedAt"
    ) VALUES (
      ${"olt_" + crypto.randomBytes(8).toString("hex")},
      ${shop}, ${sessionId}, 0, false, 'idle', NOW(), NOW()
    )
    ON CONFLICT ("shop", "sessionId") DO NOTHING
  `;

  const rows = await db.$queryRaw`
    UPDATE "OfflineTokenRefreshLease"
    SET
      "leaseOwner" = ${owner},
      "leaseExpiresAt" = (NOW() AT TIME ZONE 'utc') + (${ttlMs}::text || ' milliseconds')::interval,
      "claimGeneration" = "claimGeneration" + 1,
      "refreshStarted" = false,
      "lastStatus" = 'held',
      "lastErrorCode" = NULL,
      "updatedAt" = NOW()
    WHERE "shop" = ${shop}
      AND "sessionId" = ${sessionId}
      AND (
        "leaseExpiresAt" IS NULL
        OR (
          "leaseExpiresAt" < (NOW() AT TIME ZONE 'utc')
          AND "refreshStarted" = false
        )
      )
    RETURNING "claimGeneration"
  `;
  if (!rows.length) return { won: false };
  return { won: true, claimGeneration: Number(rows[0].claimGeneration), leaseOwner: owner };
}

async function main() {
  const shop = arg("--shop").toLowerCase();
  const sessionId = arg("--session-id");
  const mockStatePath = arg("--mock-state");
  const workerId = arg("--worker-id") || String(process.pid);
  if (!shop || !sessionId || !mockStatePath) {
    console.log(JSON.stringify({ ok: false, error: "missing_args" }));
    process.exit(2);
  }

  process.env.APPROVEFY_OFFLINE_REFRESH_COORDINATOR = "1";
  const dbUrl =
    process.env.DATABASE_URL ||
    "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
  if (!dbUrl.includes("127.0.0.1") || !dbUrl.includes("approvefy_v2_staging")) {
    console.log(JSON.stringify({ ok: false, error: "non_staging_db" }));
    process.exit(2);
  }

  const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const owner = `worker_${workerId}_${crypto.randomBytes(4).toString("hex")}`;
  const started = Date.now();
  let outcome = "unknown";

  try {
    const row = await db.session.findUnique({ where: { id: sessionId } });
    if (!row || row.isOnline) {
      outcome = "missing_session";
      console.log(JSON.stringify({ ok: false, workerId, outcome }));
      process.exit(1);
    }

    const expiresMs = row.expires ? new Date(row.expires).getTime() : 0;
    const nearExpiry = expiresMs - Date.now() <= 5 * 60 * 1000;
    if (!nearExpiry) {
      outcome = "already_fresh";
      console.log(
        JSON.stringify({
          ok: true,
          workerId,
          outcome,
          accessTokenSuffix: String(row.accessToken || "").slice(-8),
        }),
      );
      return;
    }

    const claim = await claimLease(db, shop, sessionId, owner);
    if (!claim.won) {
      // Wait for peer
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        const cur = await db.session.findUnique({ where: { id: sessionId } });
        if (cur && cur.expires && new Date(cur.expires).getTime() - Date.now() > 5 * 60 * 1000) {
          outcome = "waiter_adopted";
          console.log(
            JSON.stringify({
              ok: true,
              workerId,
              outcome,
              accessTokenSuffix: String(cur.accessToken || "").slice(-8),
              elapsedMs: Date.now() - started,
            }),
          );
          return;
        }
        await sleep(200);
      }
      outcome = "waiter_timeout";
      console.log(JSON.stringify({ ok: false, workerId, outcome }));
      process.exit(1);
    }

    // Re-read after claim — peer may have finished while we waited for the lease.
    const latest = await db.session.findUnique({ where: { id: sessionId } });
    if (
      latest &&
      latest.expires &&
      new Date(latest.expires).getTime() - Date.now() > 5 * 60 * 1000
    ) {
      await db.$executeRaw`
        UPDATE "OfflineTokenRefreshLease"
        SET "leaseOwner" = NULL,
            "leaseExpiresAt" = NULL,
            "refreshStarted" = false,
            "lastStatus" = 'refreshed',
            "updatedAt" = NOW()
        WHERE "shop" = ${shop}
          AND "sessionId" = ${sessionId}
          AND "leaseOwner" = ${owner}
          AND "claimGeneration" = ${claim.claimGeneration}
      `;
      outcome = "winner_released_peer_fresh";
      console.log(
        JSON.stringify({
          ok: true,
          workerId,
          outcome,
          accessTokenSuffix: String(latest.accessToken || "").slice(-8),
          elapsedMs: Date.now() - started,
        }),
      );
      return;
    }

    await db.$executeRaw`
      UPDATE "OfflineTokenRefreshLease"
      SET "refreshStarted" = true, "updatedAt" = NOW()
      WHERE "shop" = ${shop}
        AND "sessionId" = ${sessionId}
        AND "leaseOwner" = ${owner}
        AND "claimGeneration" = ${claim.claimGeneration}
    `;

    const preRt = latest?.refreshToken || row.refreshToken;
    const refreshed = mockRefresh(mockStatePath, shop, preRt);

    const updated = await db.$executeRaw`
      UPDATE "Session"
      SET
        "accessToken" = ${refreshed.accessToken},
        "expires" = ${refreshed.expires},
        "refreshToken" = ${refreshed.refreshToken},
        "refreshTokenExpires" = ${refreshed.refreshTokenExpires}
      WHERE "id" = ${sessionId}
        AND "isOnline" = false
        AND "refreshToken" = ${preRt}
    `;

    await db.$executeRaw`
      UPDATE "OfflineTokenRefreshLease"
      SET "leaseOwner" = NULL,
          "leaseExpiresAt" = NULL,
          "refreshStarted" = false,
          "lastStatus" = 'refreshed',
          "updatedAt" = NOW()
      WHERE "shop" = ${shop}
        AND "sessionId" = ${sessionId}
        AND "leaseOwner" = ${owner}
        AND "claimGeneration" = ${claim.claimGeneration}
    `;

    outcome = updated === 1 ? "winner_refreshed" : "winner_cas_miss";
    console.log(
      JSON.stringify({
        ok: updated === 1,
        workerId,
        outcome,
        accessTokenSuffix: String(refreshed.accessToken || "").slice(-8),
        elapsedMs: Date.now() - started,
      }),
    );
    process.exit(updated === 1 ? 0 : 1);
  } catch (err) {
    console.log(
      JSON.stringify({
        ok: false,
        workerId,
        outcome: "error",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    process.exit(1);
  } finally {
    await db.$disconnect();
  }
}

main();
