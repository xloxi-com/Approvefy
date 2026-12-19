/**
 * Approvefy V2 — Bounded, Tenant-Safe Durable Checkout Grant Outbox Recovery Worker.
 *
 * Security & durability invariants:
 * - Processes ONLY registrations in `approvalState = "grant_sync_pending"` scoped to the target `shop`.
 * - Bounded batch size (clamped 1..25) to fit safely within serverless execution budgets.
 * - Delegates each item to `syncPendingCheckoutGrantOutbox`, which enforces:
 *   - Atomic lease locking (`claimApprovalOperationLease`) — skips concurrently active workers.
 *   - Monotonic `revocationRevision` tombstones + `compareDigest` CAS — never resurrects revoked grants.
 *   - Idempotent completion — already-verified rows are safe no-ops with ZERO duplicate notifications.
 *   - Post-commit notification semantics — never sends notifications before grant verification & DB commit.
 */

import { timingSafeEqual } from "node:crypto";
import prisma from "../db.server";
import {
  syncPendingCheckoutGrantOutbox,
  type EngineAdminGraphQL,
  type NotificationAdapter,
} from "./b2b-approval-engine.server";
import type { AuditActorType } from "./approval-audit.server";

export const DEFAULT_GRANT_RECOVERY_BATCH_SIZE = 10;
export const MAX_GRANT_RECOVERY_BATCH_SIZE = 25;

export interface GrantRecoveryItemOutcome {
  registrationId: string;
  ok: boolean;
  recovered: boolean;
  approvalState: string;
  status: string;
  errorCode?: string;
  safeError?: string;
}

export interface GrantRecoveryBatchReport {
  shop: string;
  scanned: number;
  recovered: number;
  skippedLeaseActive: number;
  skippedIneligible: number;
  failed: number;
  maxBatchSize: number;
  results: GrantRecoveryItemOutcome[];
}

export function clampGrantRecoveryBatchSize(raw?: number | null): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return DEFAULT_GRANT_RECOVERY_BATCH_SIZE;
  }
  return Math.max(1, Math.min(MAX_GRANT_RECOVERY_BATCH_SIZE, Math.floor(raw)));
}

/**
 * Verifies development-only recovery endpoint access (fail-closed outside local dev).
 */
export function verifyDevRecoveryRequestAuth(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): { ok: true } | { ok: false; status: number; error: string } {
  const devEnv = (env.APPROVEFY_DEV_ENV || "").trim().toLowerCase();
  if (devEnv !== "local") {
    return {
      ok: false,
      status: 404,
      error: "Development recovery trigger is disabled outside local development.",
    };
  }

  const expectedToken = (env.APPROVEFY_DEV_RECOVERY_TOKEN || "").trim();
  if (expectedToken.length < 16) {
    return {
      ok: false,
      status: 503,
      error: "APPROVEFY_DEV_RECOVERY_TOKEN is not configured (>= 16 chars required).",
    };
  }

  const authHeader = (request.headers.get("authorization") || "").trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const supplied = (
    bearerMatch?.[1] ||
    request.headers.get("x-approvefy-recovery-token") ||
    ""
  ).trim();

  if (!supplied) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const a = Buffer.from(expectedToken, "utf8");
  const b = Buffer.from(supplied, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}

/**
 * Runs a bounded, tenant-scoped, idempotent recovery pass over `grant_sync_pending` registrations.
 */
export async function runPendingCheckoutGrantRecoveryBatch(
  admin: EngineAdminGraphQL,
  input: {
    shop: string;
    maxBatchSize?: number;
    actorType?: AuditActorType;
    actorId?: string | null;
    sendNotification?: boolean;
    shopName?: string;
    shopEmail?: string;
    notificationAdapter?: NotificationAdapter;
    leaseDurationMs?: number;
    now?: () => Date;
    db?: typeof prisma;
  },
): Promise<GrantRecoveryBatchReport> {
  const db = input.db ?? prisma;
  const shop = input.shop.trim().toLowerCase();
  if (!shop) {
    throw new Error("Tenant shop domain is required for grant outbox recovery.");
  }
  const maxBatchSize = clampGrantRecoveryBatchSize(input.maxBatchSize);

  const pendingRows = await db.registration.findMany({
    where: {
      shop,
      approvalState: "grant_sync_pending",
    },
    orderBy: { updatedAt: "asc" },
    take: maxBatchSize,
    select: { id: true },
  });

  const report: GrantRecoveryBatchReport = {
    shop,
    scanned: pendingRows.length,
    recovered: 0,
    skippedLeaseActive: 0,
    skippedIneligible: 0,
    failed: 0,
    maxBatchSize,
    results: [],
  };

  for (const row of pendingRows) {
    const res = await syncPendingCheckoutGrantOutbox(admin, {
      shop,
      registrationId: row.id,
      actorType: input.actorType ?? "system",
      actorId: input.actorId ?? "grant-outbox-worker",
      sendNotification: input.sendNotification ?? true,
      shopName: input.shopName,
      shopEmail: input.shopEmail,
      notificationAdapter: input.notificationAdapter,
      leaseDurationMs: input.leaseDurationMs,
      now: input.now,
      db,
    });

    if (res.ok && res.recovered) {
      report.recovered += 1;
    } else if (res.errorCode === "LEASE_ACTIVE") {
      report.skippedLeaseActive += 1;
    } else if (res.errorCode === "INELIGIBLE_STATE" || (res.ok && !res.recovered)) {
      report.skippedIneligible += 1;
    } else {
      report.failed += 1;
    }

    report.results.push({
      registrationId: row.id,
      ok: res.ok,
      recovered: res.recovered,
      approvalState: res.approvalState,
      status: res.status,
      ...(res.errorCode ? { errorCode: res.errorCode } : {}),
      ...(res.safeError ? { safeError: res.safeError } : {}),
    });
  }

  return report;
}
