/**
 * Distributed offline token refresh leases (Phase 13J.7E).
 *
 * Short PostgreSQL claim/release only — never hold a DB transaction across
 * Shopify HTTP. Stores no access/refresh tokens.
 *
 * Uses raw SQL so the coordinator works even before Prisma Client regen
 * (preview processes may lock query-engine DLL on Windows).
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import prisma from "../db.server";
import {
  OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS,
  isOfflineRefreshCoordinatorEnabled,
} from "./offline-token-refresh-flag.server";

export type LeaseStatus =
  | "idle"
  | "held"
  | "refreshed"
  | "failed"
  | "ambiguous"
  | "needs_reauth"
  /** Uninstall / shop redact tombstone — blocks stale recreate until cleared for reinstall. */
  | "revoked";

export type ClaimResult =
  | {
      ok: true;
      won: true;
      leaseOwner: string;
      claimGeneration: number;
    }
  | {
      ok: true;
      won: false;
      reason: "held_by_other" | "ambiguous_refresh" | "needs_reauth" | "revoked";
      claimGeneration?: number;
      lastStatus?: string;
    }
  | { ok: false; error: string; code: "SCHEMA_MISSING" | "FLAG_OFF" | "DB_ERROR" };

function newLeaseOwner(): string {
  return `olf_${process.pid}_${Date.now().toString(36)}_${randomBytes(8).toString("hex")}`;
}

function cuidLike(): string {
  return `olt_${Date.now().toString(36)}_${randomBytes(10).toString("hex")}`;
}

export async function assertOfflineRefreshLeaseSchemaReady(
  db: PrismaClient = prisma,
): Promise<{ ok: true } | { ok: false; code: "SCHEMA_MISSING"; error: string }> {
  try {
    await db.$queryRaw`SELECT 1 FROM "OfflineTokenRefreshLease" LIMIT 0`;
    return { ok: true };
  } catch {
    return {
      ok: false,
      code: "SCHEMA_MISSING",
      error:
        "APPROVEFY_OFFLINE_REFRESH_COORDINATOR is enabled but OfflineTokenRefreshLease is missing. Apply the additive staging migration before enabling.",
    };
  }
}

export async function ensureOfflineRefreshLeaseRow(
  shop: string,
  sessionId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  const normalizedShop = shop.trim().toLowerCase();
  const id = cuidLike();
  await db.$executeRaw`
    INSERT INTO "OfflineTokenRefreshLease" (
      "id", "shop", "sessionId", "claimGeneration", "refreshStarted",
      "lastStatus", "createdAt", "updatedAt"
    ) VALUES (
      ${id}, ${normalizedShop}, ${sessionId}, 0, false,
      'idle', NOW(), NOW()
    )
    ON CONFLICT ("shop", "sessionId") DO NOTHING
  `;
}

/**
 * Atomically claim a refresh lease. Expired leases with refreshStarted=true are
 * NOT reclaimable for another token rotation (ambiguous external completion).
 */
export async function claimOfflineRefreshLease(
  shop: string,
  sessionId: string,
  db: PrismaClient = prisma,
): Promise<ClaimResult> {
  if (!isOfflineRefreshCoordinatorEnabled()) {
    return { ok: false, code: "FLAG_OFF", error: "Coordinator flag disabled" };
  }
  const schema = await assertOfflineRefreshLeaseSchemaReady(db);
  if (!schema.ok) return schema;

  const normalizedShop = shop.trim().toLowerCase();
  await ensureOfflineRefreshLeaseRow(normalizedShop, sessionId, db);

  const owner = newLeaseOwner();
  const ttlMs = OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS;

  try {
    // Refuse claim on uninstall/redact tombstones (stale workers must not refresh).
    const prior = await db.$queryRaw<Array<{ lastStatus: string; claimGeneration: number }>>`
      SELECT "lastStatus", "claimGeneration" FROM "OfflineTokenRefreshLease"
      WHERE "shop" = ${normalizedShop} AND "sessionId" = ${sessionId}
      LIMIT 1
    `;
    if (prior[0]?.lastStatus === "revoked") {
      return {
        ok: true,
        won: false,
        reason: "revoked",
        claimGeneration: Number(prior[0].claimGeneration),
        lastStatus: "revoked",
      };
    }

    const rows = await db.$queryRaw<
      Array<{ claimGeneration: number; refreshStarted: boolean; lastStatus: string }>
    >`
      UPDATE "OfflineTokenRefreshLease"
      SET
        "leaseOwner" = ${owner},
        "leaseExpiresAt" = (NOW() AT TIME ZONE 'utc') + (${ttlMs}::text || ' milliseconds')::interval,
        "claimGeneration" = "claimGeneration" + 1,
        "refreshStarted" = false,
        "lastStatus" = 'held',
        "lastErrorCode" = NULL,
        "updatedAt" = NOW()
      WHERE "shop" = ${normalizedShop}
        AND "sessionId" = ${sessionId}
        AND "lastStatus" <> 'revoked'
        AND (
          "leaseExpiresAt" IS NULL
          OR (
            "leaseExpiresAt" < (NOW() AT TIME ZONE 'utc')
            AND "refreshStarted" = false
          )
        )
      RETURNING "claimGeneration", "refreshStarted", "lastStatus"
    `;

    if (rows.length === 1) {
      return {
        ok: true,
        won: true,
        leaseOwner: owner,
        claimGeneration: Number(rows[0].claimGeneration),
      };
    }

    const current = await db.$queryRaw<
      Array<{
        leaseExpiresAt: Date | null;
        refreshStarted: boolean;
        lastStatus: string;
        claimGeneration: number;
      }>
    >`
      SELECT "leaseExpiresAt", "refreshStarted", "lastStatus", "claimGeneration"
      FROM "OfflineTokenRefreshLease"
      WHERE "shop" = ${normalizedShop} AND "sessionId" = ${sessionId}
      LIMIT 1
    `;

    const row = current[0];
    if (row?.lastStatus === "needs_reauth" || row?.lastStatus === "ambiguous") {
      return {
        ok: true,
        won: false,
        reason:
          row.lastStatus === "needs_reauth" ? "needs_reauth" : "ambiguous_refresh",
        claimGeneration: Number(row.claimGeneration),
        lastStatus: row.lastStatus,
      };
    }

    if (
      row?.refreshStarted &&
      row.leaseExpiresAt &&
      new Date(row.leaseExpiresAt).getTime() < Date.now()
    ) {
      await db.$executeRaw`
        UPDATE "OfflineTokenRefreshLease"
        SET "lastStatus" = 'ambiguous',
            "lastErrorCode" = 'LEASE_EXPIRED_AFTER_DISPATCH',
            "updatedAt" = NOW()
        WHERE "shop" = ${normalizedShop} AND "sessionId" = ${sessionId}
      `;
      return {
        ok: true,
        won: false,
        reason: "ambiguous_refresh",
        claimGeneration: Number(row.claimGeneration),
        lastStatus: "ambiguous",
      };
    }

    return {
      ok: true,
      won: false,
      reason: "held_by_other",
      claimGeneration: row ? Number(row.claimGeneration) : undefined,
      lastStatus: row?.lastStatus,
    };
  } catch (err) {
    return {
      ok: false,
      code: "DB_ERROR",
      error: err instanceof Error ? err.message : "lease_claim_failed",
    };
  }
}

export async function markOfflineRefreshDispatchStarted(
  shop: string,
  sessionId: string,
  leaseOwner: string,
  claimGeneration: number,
  db: PrismaClient = prisma,
): Promise<boolean> {
  const normalizedShop = shop.trim().toLowerCase();
  const result = await db.$executeRaw`
    UPDATE "OfflineTokenRefreshLease"
    SET "refreshStarted" = true,
        "lastStatus" = 'held',
        "updatedAt" = NOW()
    WHERE "shop" = ${normalizedShop}
      AND "sessionId" = ${sessionId}
      AND "leaseOwner" = ${leaseOwner}
      AND "claimGeneration" = ${claimGeneration}
      AND "lastStatus" <> 'revoked'
  `;
  return typeof result === "number" && result === 1;
}

export async function completeOfflineRefreshLease(
  shop: string,
  sessionId: string,
  leaseOwner: string,
  claimGeneration: number,
  status: LeaseStatus,
  lastErrorCode: string | null = null,
  db: PrismaClient = prisma,
): Promise<void> {
  const normalizedShop = shop.trim().toLowerCase();
  // Never overwrite an uninstall/redact tombstone with a stale worker completion.
  await db.$executeRaw`
    UPDATE "OfflineTokenRefreshLease"
    SET
      "leaseOwner" = NULL,
      "leaseExpiresAt" = NULL,
      "refreshStarted" = false,
      "lastStatus" = ${status},
      "lastErrorCode" = ${lastErrorCode},
      "updatedAt" = NOW()
    WHERE "shop" = ${normalizedShop}
      AND "sessionId" = ${sessionId}
      AND "leaseOwner" = ${leaseOwner}
      AND "claimGeneration" = ${claimGeneration}
      AND "lastStatus" <> 'revoked'
  `;
}

export async function releaseOfflineRefreshLeaseIfOwned(
  shop: string,
  sessionId: string,
  leaseOwner: string,
  claimGeneration: number,
  status: LeaseStatus = "failed",
  lastErrorCode: string | null = null,
  db: PrismaClient = prisma,
): Promise<void> {
  await completeOfflineRefreshLease(
    shop,
    sessionId,
    leaseOwner,
    claimGeneration,
    status,
    lastErrorCode,
    db,
  );
}

/**
 * Uninstall / shop-redact fencing: tombstone leases (bump generation) instead of
 * deleting them, so a stale worker cannot recreate authorization by inserting a
 * fresh lease row at generation 0.
 */
export async function revokeOfflineRefreshLeasesForShop(
  shop: string,
  db: PrismaClient = prisma,
): Promise<number> {
  const normalizedShop = shop.trim().toLowerCase();
  try {
    const result = await db.$executeRaw`
      UPDATE "OfflineTokenRefreshLease"
      SET
        "leaseOwner" = NULL,
        "leaseExpiresAt" = NULL,
        "refreshStarted" = false,
        "lastStatus" = 'revoked',
        "lastErrorCode" = 'SHOP_REVOKED',
        "claimGeneration" = "claimGeneration" + 1,
        "updatedAt" = NOW()
      WHERE "shop" = ${normalizedShop}
        AND "lastStatus" <> 'revoked'
    `;
    return typeof result === "number" ? result : 0;
  } catch {
    return 0;
  }
}

/**
 * Hard-delete lease rows (test cleanup / opportunistic). Production uninstall
 * and shop/redact must use revokeOfflineRefreshLeasesForShop instead.
 */
export async function deleteOfflineRefreshLeasesForShop(
  shop: string,
  db: PrismaClient = prisma,
): Promise<number> {
  const normalizedShop = shop.trim().toLowerCase();
  try {
    const result = await db.$executeRaw`
      DELETE FROM "OfflineTokenRefreshLease" WHERE "shop" = ${normalizedShop}
    `;
    return typeof result === "number" ? result : 0;
  } catch {
    return 0;
  }
}

/**
 * Clear a revoked tombstone for a legitimate reinstall / first persist after exchange.
 * Bumps generation so pre-revoke workers remain fenced out.
 */
export async function clearRevokedOfflineRefreshLeaseForInstall(
  shop: string,
  sessionId: string,
  db: PrismaClient = prisma,
): Promise<boolean> {
  const normalizedShop = shop.trim().toLowerCase();
  await ensureOfflineRefreshLeaseRow(normalizedShop, sessionId, db);
  const result = await db.$executeRaw`
    UPDATE "OfflineTokenRefreshLease"
    SET
      "leaseOwner" = NULL,
      "leaseExpiresAt" = NULL,
      "refreshStarted" = false,
      "lastStatus" = 'idle',
      "lastErrorCode" = NULL,
      "claimGeneration" = "claimGeneration" + 1,
      "updatedAt" = NOW()
    WHERE "shop" = ${normalizedShop}
      AND "sessionId" = ${sessionId}
      AND "lastStatus" = 'revoked'
  `;
  return typeof result === "number" && result === 1;
}

export async function opportunisticCleanupIdleOfflineRefreshLeases(
  db: PrismaClient = prisma,
  retentionDays = 30,
): Promise<number> {
  try {
    if (Math.random() > 0.02) return 0;
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const result = await db.$executeRaw`
      DELETE FROM "OfflineTokenRefreshLease"
      WHERE "lastStatus" IN ('idle', 'refreshed')
        AND "leaseOwner" IS NULL
        AND "updatedAt" < ${cutoff}
    `;
    return typeof result === "number" ? result : 0;
  } catch {
    return 0;
  }
}

export async function findOfflineRefreshLeaseOwnership(
  shop: string,
  sessionId: string,
  leaseOwner: string,
  claimGeneration: number,
  db: PrismaClient = prisma,
): Promise<boolean> {
  const normalizedShop = shop.trim().toLowerCase();
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "OfflineTokenRefreshLease"
    WHERE "shop" = ${normalizedShop}
      AND "sessionId" = ${sessionId}
      AND "leaseOwner" = ${leaseOwner}
      AND "claimGeneration" = ${claimGeneration}
      AND "lastStatus" <> 'revoked'
    LIMIT 1
  `;
  return rows.length === 1;
}
