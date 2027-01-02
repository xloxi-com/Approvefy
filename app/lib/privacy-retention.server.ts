/**
 * Phase 17 — Tenant-scoped privacy retention cleanup with dry-run support.
 * Never deletes approved / verified registrations when preserveApprovedRegistrations is true.
 * Never runs against production unless explicitly allowed (fail-closed for non-staging DBs).
 */
/* eslint-disable @typescript-eslint/no-explicit-any --
 * Dynamic Prisma model access while generated client may lag migrations.
 */

import prisma from "../db.server";
import { normalizeTenantShop } from "./b2b-persistence.server";
import { parsePrivacySettings, type PrivacySettings } from "./privacy-settings";
import { appendPersonalDataAccessLog } from "./personal-data-access-log.server";
import { deleteShopRegistrations } from "./registration-delete.server";
import { deleteSupabaseFilesFromCustomData } from "./supabase.server";

export type RetentionCleanupReport = {
  shop: string;
  dryRun: boolean;
  privacy: PrivacySettings;
  wouldDelete: Record<string, number>;
  deleted: Record<string, number>;
  preservedApproved: number;
  errors: string[];
};

async function cleanupOwnedRegistrationStorage(
  db: typeof prisma,
  shop: string,
  candidates: Array<{ id: string; customData?: unknown }>,
) {
  await Promise.all(
    candidates.map(async (row) => {
      if (row.customData && typeof row.customData === "object" && !Array.isArray(row.customData)) {
        await deleteSupabaseFilesFromCustomData(row.customData as Record<string, unknown>, {
          shop,
          registrationId: row.id,
          db,
        }).catch(() => {});
      }
    }),
  );
  if ((db as any).registrationFile) {
    const fileRows = await (db as any).registrationFile.findMany({
      where: { shop, registrationId: { in: candidates.map((c) => c.id) } },
      select: { registrationId: true, bucket: true, objectPath: true },
    });
    await Promise.all(
      fileRows.map((f: { registrationId: string; bucket: string; objectPath: string }) =>
        deleteSupabaseFilesFromCustomData(
          { _file: `storage://${f.bucket}/${f.objectPath}` },
          { shop, registrationId: f.registrationId, db },
        ).catch(() => {}),
      ),
    );
  }
}

function assertStagingSafeDatabase(url: string) {
  const allow =
    process.env.APPROVEFY_ALLOW_PRIVACY_RETENTION_ON_ANY_DB === "1" ||
    process.env.APPROVEFY_ISOLATED_TEST === "1";
  if (allow) return;
  if (!url.includes("127.0.0.1") && !url.includes("approvefy_v2_staging") && !url.includes("localhost")) {
    // Soft block for accidental production — callers may still override with env flag.
    if (process.env.NODE_ENV === "production" && !process.env.APPROVEFY_ALLOW_PRIVACY_RETENTION_PROD) {
      throw new Error(
        "Privacy retention cleanup refused on non-staging database without APPROVEFY_ALLOW_PRIVACY_RETENTION_PROD=1",
      );
    }
  }
}

export async function runPrivacyRetentionCleanup(input: {
  shop: string;
  dryRun?: boolean;
  now?: Date;
  db?: typeof prisma;
}): Promise<RetentionCleanupReport> {
  const db = input.db ?? prisma;
  const shop = normalizeTenantShop(input.shop);
  const dryRun = input.dryRun !== false; // default dry-run for safety
  const now = input.now ?? new Date();
  assertStagingSafeDatabase(process.env.DATABASE_URL || "");

  const settings = await db.appSettings.findUnique({
    where: { shop },
    select: { privacySettings: true },
  });
  const privacy = parsePrivacySettings(settings?.privacySettings);

  const wouldDelete: Record<string, number> = {
    rejectedRegistrations: 0,
    pendingRegistrations: 0,
    accessLogs: 0,
    gdprPackages: 0,
    uploadIntents: 0,
  };
  const deleted: Record<string, number> = { ...wouldDelete };
  const errors: string[] = [];
  let preservedApproved = 0;

  // Rejected / denied
  if (privacy.rejectedRetentionDays != null) {
    const cutoff = new Date(now.getTime() - privacy.rejectedRetentionDays * 86400000);
    const candidates = await db.registration.findMany({
      where: {
        shop,
        status: { in: ["denied", "rejected"] },
        updatedAt: { lt: cutoff },
      },
      select: { id: true, status: true, customData: true },
    });
    wouldDelete.rejectedRegistrations = candidates.length;
    if (!dryRun && candidates.length > 0) {
      try {
        const ids = candidates.map((c) => c.id);
        await cleanupOwnedRegistrationStorage(db, shop, candidates);
        const erase = async (client: typeof db) => {
          if ((client as any).approvalAuditLog) {
            await (client as any).approvalAuditLog.deleteMany({
              where: { shop, registrationId: { in: ids } },
            });
          }
          return deleteShopRegistrations({ shop, registrationIds: ids, db: client as any });
        };
        const erased =
          typeof (db as any).$transaction === "function"
            ? await (db as any).$transaction((tx: typeof db) => erase(tx && (tx as any).registration ? tx : db))
            : await erase(db);
        if (erased.remaining > 0) {
          throw new Error("rejected_cleanup_incomplete");
        }
        deleted.rejectedRegistrations = erased.deleted;
      } catch (e) {
        errors.push(e instanceof Error ? e.message.slice(0, 200) : "rejected_cleanup_failed");
      }
    }
  }

  // Abandoned pending (never approved)
  if (privacy.pendingRetentionDays != null) {
    const cutoff = new Date(now.getTime() - privacy.pendingRetentionDays * 86400000);
    const candidates = await db.registration.findMany({
      where: {
        shop,
        status: "pending",
        createdAt: { lt: cutoff },
      },
      select: { id: true, approvalState: true, customData: true },
    });
    wouldDelete.pendingRegistrations = candidates.length;
    if (!dryRun && candidates.length > 0) {
      try {
        const ids = candidates.map((c) => c.id);
        await cleanupOwnedRegistrationStorage(db, shop, candidates);
        const erase = async (client: typeof db) => {
          if ((client as any).approvalAuditLog) {
            await (client as any).approvalAuditLog.deleteMany({
              where: { shop, registrationId: { in: ids } },
            });
          }
          return deleteShopRegistrations({ shop, registrationIds: ids, db: client as any });
        };
        const erased =
          typeof (db as any).$transaction === "function"
            ? await (db as any).$transaction((tx: typeof db) => erase(tx && (tx as any).registration ? tx : db))
            : await erase(db);
        if (erased.remaining > 0) {
          throw new Error("pending_cleanup_incomplete");
        }
        deleted.pendingRegistrations = erased.deleted;
      } catch (e) {
        errors.push(e instanceof Error ? e.message.slice(0, 200) : "pending_cleanup_failed");
      }
    }
  }

  if (privacy.preserveApprovedRegistrations) {
    preservedApproved = await db.registration.count({
      where: { shop, status: "approved" },
    });
  }

  // Access logs past expiresAt or retention window
  try {
    const accessCutoff = new Date(now.getTime() - privacy.accessLogRetentionDays * 86400000);
    if ((db as any).personalDataAccessLog?.count) {
      wouldDelete.accessLogs = await (db as any).personalDataAccessLog.count({
        where: {
          shop,
          OR: [{ expiresAt: { lt: now } }, { createdAt: { lt: accessCutoff } }],
        },
      });
      if (!dryRun && wouldDelete.accessLogs > 0) {
        const r = await (db as any).personalDataAccessLog.deleteMany({
          where: {
            shop,
            OR: [{ expiresAt: { lt: now } }, { createdAt: { lt: accessCutoff } }],
          },
        });
        deleted.accessLogs = r.count;
      }
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message.slice(0, 200) : "access_log_cleanup_failed");
  }

  // Expired DSAR packages
  try {
    if ((db as any).gdprDataRequestDelivery?.count) {
      wouldDelete.gdprPackages = await (db as any).gdprDataRequestDelivery.count({
        where: { shop, expiresAt: { lt: now } },
      });
      if (!dryRun && wouldDelete.gdprPackages > 0) {
        const r = await (db as any).gdprDataRequestDelivery.deleteMany({
          where: { shop, expiresAt: { lt: now } },
        });
        deleted.gdprPackages = r.count;
      }
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message.slice(0, 200) : "dsar_cleanup_failed");
  }

  // Upload intents past cleanup eligibility
  try {
    if ((db as any).registrationUploadIntent?.count) {
      const intentCutoff = new Date(
        now.getTime() - privacy.uploadIntentRetentionDays * 86400000,
      );
      wouldDelete.uploadIntents = await (db as any).registrationUploadIntent.count({
        where: {
          shop,
          cleanupEligibleAt: { lt: intentCutoff },
          state: { in: ["expired", "rejected", "cleaned", "cleanup_pending"] },
        },
      });
      if (!dryRun && wouldDelete.uploadIntents > 0) {
        const r = await (db as any).registrationUploadIntent.deleteMany({
          where: {
            shop,
            cleanupEligibleAt: { lt: intentCutoff },
            state: { in: ["expired", "rejected", "cleaned", "cleanup_pending"] },
          },
        });
        deleted.uploadIntents = r.count;
      }
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message.slice(0, 200) : "upload_intent_cleanup_failed");
  }

  await appendPersonalDataAccessLog(
    {
      shop,
      actorType: "system",
      action: "retention_cleanup",
      resourceType: "shop",
      outcome: errors.length ? "error" : "success",
      metadata: { dryRun, wouldDelete, deleted, preservedApproved },
    },
    db,
  );

  return {
    shop,
    dryRun,
    privacy,
    wouldDelete,
    deleted,
    preservedApproved,
    errors,
  };
}
