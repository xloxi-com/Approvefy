/**
 * Mandatory Shopify GDPR Compliance Webhook Handler (shared by `/webhooks/compliance` and `/api/webhooks`).
 *
 * Official Shopify requirements verified against `Privacy law compliance` docs:
 * - Must verify `x-shopify-hmac-sha256` against raw request body using `SHOPIFY_API_SECRET`.
 * - Must NOT require an active merchant `Session` row (`shop/redact` arrives 48 hours AFTER uninstall!).
 * - Must handle `customers/data_request`, `customers/redact`, and `shop/redact` idempotently
 *   with strict tenant scoping (`shop_domain`) and cleanup of owned Storage files.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-types --
 * Dynamic Prisma model access for Phase 17 tables while generated client may lag migrations.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import prisma from "../db.server";
import { deleteSupabaseFilesFromCustomData, type StorageOwnershipDb } from "./supabase.server";
import { fulfillCustomerDataRequest } from "./gdpr-data-request.server";
import { isShopAllowedForPreview } from "./preview-shop-allowlist.server";

async function runComplianceDbWork<T>(
  db: typeof prisma,
  fn: (client: typeof prisma) => Promise<T>,
): Promise<T> {
  if (typeof db.$transaction !== "function") {
    return fn(db);
  }
  return db.$transaction(async (tx) => {
    const client = tx && typeof (tx as { registration?: { deleteMany?: unknown } }).registration?.deleteMany === "function"
      ? (tx as typeof prisma)
      : db;
    return fn(client);
  });
}

export type ComplianceTopic =
  | "customers/data_request"
  | "customers/redact"
  | "shop/redact";

export type CompliancePayload = {
  shop_id?: number | string;
  shop_domain?: string;
  customer?: {
    id?: number | string;
    email?: string;
    phone?: string;
  };
  orders_to_redact?: Array<number | string>;
};

export type ComplianceResult = {
  topic: string;
  shop: string;
  matchedRegistrations: number;
  deletedRegistrations: number;
  deletedTables: Record<string, number>;
  idempotentNoOp: boolean;
};

export function verifyShopifyWebhookHmac(
  rawBody: Buffer,
  hmacHeader: string | null,
  secret: string
): boolean {
  if (!hmacHeader || !secret) return false;
  const digest = createHmac("sha256", secret).update(rawBody).digest("base64");
  const expectedBuf = Buffer.from(digest, "utf8");
  const receivedBuf = Buffer.from(hmacHeader.trim(), "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  try {
    return timingSafeEqual(expectedBuf, receivedBuf);
  } catch {
    return false;
  }
}

function buildCustomerMatchWhere(
  shop: string,
  customer?: CompliancePayload["customer"]
) {
  const orClauses: Array<
    | { customerId: string }
    | { email: { equals: string; mode: "insensitive" } }
  > = [];
  if (customer?.id != null) {
    const digits = String(customer.id).replace(/\D/g, "");
    if (digits) {
      orClauses.push(
        { customerId: digits },
        { customerId: `gid://shopify/Customer/${digits}` }
      );
    }
  }
  if (typeof customer?.email === "string" && customer.email.trim()) {
    orClauses.push({
      email: { equals: customer.email.trim().toLowerCase(), mode: "insensitive" },
    });
  }
  if (orClauses.length === 0) return null;
  return { shop, OR: orClauses };
}

/**
 * Executes a tenant-scoped, idempotent GDPR compliance operation.
 * Injectable `db` and `deleteFiles` allow synthetic staging/unit testing without touching production.
 */
export async function processComplianceWebhook(
  topic: string,
  payload: CompliancePayload,
  deps?: {
    db?: typeof prisma;
    deleteFiles?: (
      customData: Record<string, unknown> | null,
      opts: { shop: string; registrationId?: string | null; db?: StorageOwnershipDb },
    ) => Promise<unknown>;
  }
): Promise<ComplianceResult> {
  const db = deps?.db ?? prisma;
  const deleteFiles = deps?.deleteFiles ?? deleteSupabaseFilesFromCustomData;
  const shop = typeof payload.shop_domain === "string" ? payload.shop_domain.trim().toLowerCase() : "";

  if (!shop) {
    throw new Error("Missing shop_domain in compliance webhook payload.");
  }

  const normalizedTopic = topic.trim().toLowerCase();

  if (normalizedTopic === "customers/data_request") {
    // Shopify requires: find stored personal data and send it to the store owner
    // (not in the webhook body). Phase 17 stages an encrypted package for authenticated
    // merchant download and sends a PII-free notification when possible.
    const dataRequestId =
      payload &&
      typeof (payload as { data_request?: { id?: number | string } }).data_request === "object"
        ? String(
            (payload as { data_request?: { id?: number | string } }).data_request?.id ?? "",
          ).trim() || null
        : null;
    const fulfilled = await fulfillCustomerDataRequest({
      shop,
      customer: payload.customer,
      shopifyDataRequestId: dataRequestId,
      db,
      operationId: dataRequestId ? `dsar_${dataRequestId}` : undefined,
    });
    return {
      topic: normalizedTopic,
      shop,
      matchedRegistrations: fulfilled.matchedRegistrations,
      deletedRegistrations: 0,
      deletedTables: {
        GdprDataRequestDelivery: fulfilled.deliveryId ? 1 : 0,
      },
      idempotentNoOp: fulfilled.idempotentReuse || fulfilled.matchedRegistrations === 0,
    };
  }

  if (normalizedTopic === "customers/redact") {
    const where = buildCustomerMatchWhere(shop, payload.customer);
    if (!where) {
      return {
        topic: normalizedTopic,
        shop,
        matchedRegistrations: 0,
        deletedRegistrations: 0,
        deletedTables: {},
        idempotentNoOp: true,
      };
    }

    const rows = await db.registration.findMany({
      where,
      select: { id: true, customData: true },
    });
    if (rows.length === 0) {
      return {
        topic: normalizedTopic,
        shop,
        matchedRegistrations: 0,
        deletedRegistrations: 0,
        deletedTables: {},
        idempotentNoOp: true,
      };
    }

    const rowIds = rows.map((r) => r.id);

    await Promise.all(
      rows.map(async (row) => {
        if (row.customData && typeof row.customData === "object" && !Array.isArray(row.customData)) {
          await deleteFiles(row.customData as Record<string, unknown>, {
            shop,
            registrationId: row.id,
            db,
          }).catch(() => {});
        }
      })
    );

    // Phase 03C: clean up RegistrationFile (before Registration due to ON DELETE RESTRICT) & ApprovalAuditLog
    let deletedFileMeta = 0;
    if (db.registrationFile) {
      const fileRows = await db.registrationFile.findMany({
        where: { shop, registrationId: { in: rowIds } },
        select: { id: true, registrationId: true, bucket: true, objectPath: true },
      });
      await Promise.all(
        fileRows.map((f) =>
          deleteFiles(
            { _file: `storage://${f.bucket}/${f.objectPath}` },
            { shop, registrationId: f.registrationId, db },
          ).catch(() => {})
        )
      );
      deletedFileMeta = fileRows.length;
    }

    const erased = await runComplianceDbWork(db, async (client) => {
      let deletedAuditLogs = 0;
      if (client.approvalAuditLog) {
        const delLogs = await client.approvalAuditLog.deleteMany({
          where: { shop, registrationId: { in: rowIds } },
        });
        deletedAuditLogs = delLogs.count;
      }

      let deletedUploadIntents = 0;
      if (client.registrationUploadIntent) {
        const delIntents = await client.registrationUploadIntent.deleteMany({
          where: { shop, claimRegistrationId: { in: rowIds } },
        });
        deletedUploadIntents = delIntents.count;
      }

      // FlowOutbox uses ON DELETE RESTRICT; remove those rows before Registration.
      if (client.flowOutbox) {
        await client.flowOutbox.deleteMany({
          where: { shop, registrationId: { in: rowIds } },
        });
      }

      if (client.registrationFile && deletedFileMeta > 0) {
        const delFiles = await client.registrationFile.deleteMany({
          where: { shop, registrationId: { in: rowIds } },
        });
        deletedFileMeta = delFiles.count;
      }

      const deleted = await client.registration.deleteMany({
        where: { shop, id: { in: rowIds } },
      });
      const remaining = await client.registration.count({
        where: { shop, id: { in: rowIds } },
      });
      if (remaining > 0) {
        throw new Error("GDPR customer redaction could not delete every matched registration.");
      }
      return { deleted, deletedAuditLogs, deletedUploadIntents, deletedFileMeta };
    });
    const deleted = erased.deleted;
    deletedFileMeta = erased.deletedFileMeta;
    const deletedAuditLogs = erased.deletedAuditLogs;
    const deletedUploadIntents = erased.deletedUploadIntents;

    try {
      const { appendPersonalDataAccessLog } = await import("./personal-data-access-log.server");
      await appendPersonalDataAccessLog(
        {
          shop,
          actorType: "webhook",
          action: "gdpr_redact",
          resourceType: "registration",
          resourceId: rowIds[0] || null,
          outcome: "success",
          metadata: {
            matched: rows.length,
            deletedRegistrations: deleted.count,
            deletedFiles: deletedFileMeta,
          },
        },
        db,
      );
    } catch {
      /* access log best-effort */
    }

    return {
      topic: normalizedTopic,
      shop,
      matchedRegistrations: rows.length,
      deletedRegistrations: deleted.count,
      deletedTables: {
        Registration: deleted.count,
        RegistrationFile: deletedFileMeta,
        ApprovalAuditLog: deletedAuditLogs,
        RegistrationUploadIntent: deletedUploadIntents,
      },
      idempotentNoOp: false,
    };
  }

  if (normalizedTopic === "shop/redact") {
    const regs = await db.registration.findMany({
      where: { shop },
      select: { id: true, customData: true },
    });

    await Promise.all(
      regs.map(async (row) => {
        if (row.customData && typeof row.customData === "object" && !Array.isArray(row.customData)) {
          await deleteFiles(row.customData as Record<string, unknown>, {
            shop,
            registrationId: row.id,
            db,
          }).catch(() => {});
        }
      })
    );

    // Clean up Storage objects referenced by RegistrationFile before transactional DB erasure
    if (db.registrationFile) {
      const fileRows = await db.registrationFile.findMany({
        where: { shop },
        select: { registrationId: true, bucket: true, objectPath: true },
      });
      await Promise.all(
        fileRows.map((f) =>
          deleteFiles(
            { _file: `storage://${f.bucket}/${f.objectPath}` },
            { shop, registrationId: f.registrationId, db },
          ).catch(() => {})
        )
      );
    }

    // FlowOutbox references Registration via composite FK (ON DELETE RESTRICT).
    // Delete outbox rows in the same transaction as Registration.
    let delFlowOutbox = 0;

    // FormConfigRevision CASCADE-deletes with FormConfig; also delete explicitly first for
    // older clients / clearer GDPR accounting before FormConfig rows are removed.
    let delFormRevisions = 0;
    try {
      if (db.formConfigRevision) {
        const r = await db.formConfigRevision.deleteMany({ where: { shop } });
        delFormRevisions = r.count;
      }
    } catch {
      delFormRevisions = 0;
    }

    // RateLimitBucket: ephemeral HMAC keys (still treat as shop-scoped pseudonymous data).
    let delRateBuckets = 0;
    try {
      const { deleteRateLimitBucketsForShop } = await import("./rate-limit-durable.server");
      delRateBuckets = await deleteRateLimitBucketsForShop(shop, db);
    } catch {
      delRateBuckets = 0;
    }

    // RegistrationAnalyticsSession: ephemeral consented form sessions (no PII; still shop-scoped).
    let delAnalyticsSessions = 0;
    try {
      const { deleteAnalyticsSessionsForShop } = await import(
        "./registration-analytics-session.server"
      );
      delAnalyticsSessions = await deleteAnalyticsSessionsForShop(shop, db as never);
    } catch {
      delAnalyticsSessions = 0;
    }

    // Phase 13H.2 — delete temporary upload objects + intent rows (retain refs until Storage delete attempted).
    let delUploadIntents = 0;
    try {
      if (db.registrationUploadIntent) {
        const { deleteStorageObject } = await import("./supabase.server");
        const intents = await db.registrationUploadIntent.findMany({
          where: { shop },
          select: { id: true, bucket: true, objectPath: true, state: true, tokenValidUntil: true },
        });
        for (const intent of intents) {
          // Attempt Storage delete even if signed token may still be valid — rotate/redact must not leave docs.
          await deleteStorageObject(intent.bucket, intent.objectPath).catch(() => {});
        }
        const del = await db.registrationUploadIntent.deleteMany({ where: { shop } });
        delUploadIntents = del.count;
      }
    } catch {
      delUploadIntents = 0;
    }

    // Phase 13J.7E.1 — tombstone offline refresh leases (generation bump) before
    // Session delete so stale workers cannot reclaim via generation reuse.
    let delOfflineRefreshLeases = 0;
    try {
      const { revokeOfflineRefreshLeasesForShop } = await import(
        "./offline-token-refresh-lease.server"
      );
      delOfflineRefreshLeases = await revokeOfflineRefreshLeasesForShop(shop, db);
    } catch {
      delOfflineRefreshLeases = 0;
    }

    // Phase 17/18 — wipe PCD access logs, encrypted DSAR packages, merchant agreement acceptances.
    let delAccessLogs = 0;
    let delDsarPackages = 0;
    let delAgreementAcceptances = 0;
    try {
      if ((db as { personalDataAccessLog?: { deleteMany: Function } }).personalDataAccessLog) {
        const r = await (db as any).personalDataAccessLog.deleteMany({ where: { shop } });
        delAccessLogs = r.count;
      } else {
        const r = await db.$executeRawUnsafe(
          `DELETE FROM "PersonalDataAccessLog" WHERE "shop" = $1`,
          shop,
        );
        delAccessLogs = typeof r === "number" ? r : 0;
      }
    } catch {
      delAccessLogs = 0;
    }
    try {
      if ((db as { gdprDataRequestDelivery?: { deleteMany: Function } }).gdprDataRequestDelivery) {
        const r = await (db as any).gdprDataRequestDelivery.deleteMany({ where: { shop } });
        delDsarPackages = r.count;
      } else {
        const r = await db.$executeRawUnsafe(
          `DELETE FROM "GdprDataRequestDelivery" WHERE "shop" = $1`,
          shop,
        );
        delDsarPackages = typeof r === "number" ? r : 0;
      }
    } catch {
      delDsarPackages = 0;
    }
    try {
      if ((db as { merchantAgreementAcceptance?: { deleteMany: Function } }).merchantAgreementAcceptance) {
        const r = await (db as any).merchantAgreementAcceptance.deleteMany({ where: { shop } });
        delAgreementAcceptances = r.count;
      } else if (typeof (db as { $executeRawUnsafe?: Function }).$executeRawUnsafe === "function") {
        const r = await (db as any).$executeRawUnsafe(
          `DELETE FROM "MerchantAgreementAcceptance" WHERE "shop" = $1`,
          shop,
        );
        delAgreementAcceptances = typeof r === "number" ? r : 0;
      }
    } catch {
      delAgreementAcceptances = 0;
    }

    // Delete FlowOutbox and RegistrationFile BEFORE Registration inside the transaction
    // to satisfy ON DELETE RESTRICT.
    const shopErase = await runComplianceDbWork(db, async (client) => {
      let flowCount = 0;
      const outboxMod = await import("./shopify-flow-outbox.server");
      if (
        typeof outboxMod.deleteFlowOutboxForShop === "function" &&
        typeof (client as { $executeRaw?: unknown }).$executeRaw === "function"
      ) {
        flowCount = await outboxMod.deleteFlowOutboxForShop(shop, client);
      } else if (client.flowOutbox) {
        const del = await client.flowOutbox.deleteMany({ where: { shop } });
        flowCount = del.count;
      }
      const fileMeta = client.registrationFile
        ? await client.registrationFile.deleteMany({ where: { shop } })
        : { count: 0 };
      const audit = client.approvalAuditLog
        ? await client.approvalAuditLog.deleteMany({ where: { shop } })
        : { count: 0 };
      const reg = await client.registration.deleteMany({ where: { shop } });
      const form = await client.formConfig.deleteMany({ where: { shop } });
      const settings = await client.appSettings.deleteMany({ where: { shop } });
      const b2b = await client.b2BSettings.deleteMany({ where: { shop } });
      const smtp = await client.smtpSettings.deleteMany({ where: { shop } });
      const emailDelivery = client.emailDeliverySettings
        ? await client.emailDeliverySettings.deleteMany({ where: { shop } })
        : { count: 0 };
      const emailEvents = client.emailSendEvent
        ? await client.emailSendEvent.deleteMany({ where: { shop } })
        : { count: 0 };
      const emailUsage = client.emailUsageCounter
        ? await client.emailUsageCounter.deleteMany({ where: { shop, scope: "shop" } })
        : { count: 0 };
      const tpl = await client.emailTemplate.deleteMany({ where: { shop } });
      const sess = await client.session.deleteMany({ where: { shop } });
      return { flowCount, fileMeta, audit, reg, form, settings, b2b, smtp, emailDelivery, emailEvents, emailUsage, tpl, sess };
    });
    delFlowOutbox = shopErase.flowCount;
    const delFileMeta = shopErase.fileMeta;
    const delAudit = shopErase.audit;
    const delReg = shopErase.reg;
    const delForm = shopErase.form;
    const delSettings = shopErase.settings;
    const delB2b = shopErase.b2b;
    const delSmtp = shopErase.smtp;
    const delTpl = shopErase.tpl;
    const delSess = shopErase.sess;

    const totalDeleted =
      delFlowOutbox +
      delFormRevisions +
      delRateBuckets +
      delAnalyticsSessions +
      delUploadIntents +
      delOfflineRefreshLeases +
      delAccessLogs +
      delDsarPackages +
      delAgreementAcceptances +
      delFileMeta.count +
      delAudit.count +
      delReg.count +
      delForm.count +
      delSettings.count +
      delB2b.count +
      delSmtp.count +
      delTpl.count +
      delSess.count;

    return {
      topic: normalizedTopic,
      shop,
      matchedRegistrations: regs.length,
      deletedRegistrations: delReg.count,
      deletedTables: {
        FlowOutbox: delFlowOutbox,
        FormConfigRevision: delFormRevisions,
        RateLimitBucket: delRateBuckets,
        RegistrationAnalyticsSession: delAnalyticsSessions,
        RegistrationUploadIntent: delUploadIntents,
        OfflineTokenRefreshLease: delOfflineRefreshLeases,
        PersonalDataAccessLog: delAccessLogs,
        GdprDataRequestDelivery: delDsarPackages,
        MerchantAgreementAcceptance: delAgreementAcceptances,
        RegistrationFile: delFileMeta.count,
        ApprovalAuditLog: delAudit.count,
        Registration: delReg.count,
        FormConfig: delForm.count,
        AppSettings: delSettings.count,
        B2BSettings: delB2b.count,
        SmtpSettings: delSmtp.count,
        EmailTemplate: delTpl.count,
        Session: delSess.count,
      },
      idempotentNoOp: totalDeleted === 0,
    };
  }

  return {
    topic: normalizedTopic,
    shop,
    matchedRegistrations: 0,
    deletedRegistrations: 0,
    deletedTables: {},
    idempotentNoOp: true,
  };
}

/**
 * Shared HTTP POST handler for mandatory Shopify compliance webhooks.
 * Verifies raw-body HMAC-SHA256 strictly, works post-uninstall (no Session check),
 * and returns 200 on idempotent completion or 401 on invalid HMAC.
 */
export async function handleShopifyComplianceRequest(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const secret = process.env.SHOPIFY_API_SECRET?.trim();
  if (!secret) {
    return new Response("Unauthorized", { status: 401 });
  }

  const rawBody = Buffer.from(await request.arrayBuffer());
  const hmacHeader = request.headers.get("x-shopify-hmac-sha256");
  if (!verifyShopifyWebhookHmac(rawBody, hmacHeader, secret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const topic = (request.headers.get("x-shopify-topic") || "").trim();
  let payload: CompliancePayload;
  try {
    payload = JSON.parse(rawBody.toString("utf8")) as CompliancePayload;
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  if (typeof payload.shop_domain !== "string" || !payload.shop_domain.trim()) {
    return new Response("Bad Request", { status: 400 });
  }

  // HMAC already verified. Isolated preview acknowledges Shopify's delivery
  // without processing unauthorized shops, so compliance retries stay healthy
  // and no merchant or preview data is mutated for those shops.
  if (!isShopAllowedForPreview(payload.shop_domain)) {
    return new Response("OK", { status: 200 });
  }

  try {
    await processComplianceWebhook(topic, payload);
    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error(
      "[Approvefy GDPR] Compliance webhook processing error:",
      err instanceof Error ? err.message : "unknown"
    );
    return new Response("Internal Server Error", { status: 500 });
  }
}
