/**
 * Mandatory Shopify GDPR Compliance Webhook Handler — 26-Migration Production Hotfix Edition.
 *
 * Security & Compliance invariants:
 * - Verifies `x-shopify-hmac-sha256` against raw request body using `SHOPIFY_API_SECRET`.
 * - Does NOT require an active `Session` row (`shop/redact` arrives 48h AFTER uninstall).
 * - Strictly tenant-scoped (`shop_domain`) and idempotent.
 * - Operates ONLY on existing 26-migration production tables (Registration, Session,
 *   AppSettings, FormConfig, SmtpSettings, EmailTemplate) + owned Storage cleanup.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import prisma from "../db.server";
import { deleteSupabaseFilesFromCustomData } from "./supabase.server";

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

export async function processComplianceWebhook(
  topic: string,
  payload: CompliancePayload,
  deps?: {
    db?: typeof prisma;
    deleteFiles?: (customData: Record<string, unknown> | null) => Promise<void>;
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
    const where = buildCustomerMatchWhere(shop, payload.customer);
    const matched = where ? await db.registration.count({ where }) : 0;
    return {
      topic: normalizedTopic,
      shop,
      matchedRegistrations: matched,
      deletedRegistrations: 0,
      deletedTables: {},
      idempotentNoOp: matched === 0,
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
          await deleteFiles(row.customData as Record<string, unknown>).catch(() => {});
        }
      })
    );

    const deleted = await db.registration.deleteMany({
      where: { shop, id: { in: rowIds } },
    });

    return {
      topic: normalizedTopic,
      shop,
      matchedRegistrations: rows.length,
      deletedRegistrations: deleted.count,
      deletedTables: {
        Registration: deleted.count,
      },
      idempotentNoOp: false,
    };
  }

  if (normalizedTopic === "shop/redact") {
    const regRows = await db.registration.findMany({
      where: { shop },
      select: { id: true, customData: true },
    });

    await Promise.all(
      regRows.map(async (row) => {
        if (row.customData && typeof row.customData === "object" && !Array.isArray(row.customData)) {
          await deleteFiles(row.customData as Record<string, unknown>).catch(() => {});
        }
      })
    );

    const [delReg, delForm, delEmail, delSmtp, delSettings, delSession] = await Promise.all([
      db.registration.deleteMany({ where: { shop } }),
      db.formConfig.deleteMany({ where: { shop } }),
      db.emailTemplate.deleteMany({ where: { shop } }),
      db.smtpSettings.deleteMany({ where: { shop } }),
      db.appSettings.deleteMany({ where: { shop } }),
      db.session.deleteMany({ where: { shop } }),
    ]);

    const totalDeleted =
      delReg.count +
      delForm.count +
      delEmail.count +
      delSmtp.count +
      delSettings.count +
      delSession.count;

    return {
      topic: normalizedTopic,
      shop,
      matchedRegistrations: regRows.length,
      deletedRegistrations: delReg.count,
      deletedTables: {
        Registration: delReg.count,
        FormConfig: delForm.count,
        EmailTemplate: delEmail.count,
        SmtpSettings: delSmtp.count,
        AppSettings: delSettings.count,
        Session: delSession.count,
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
 * Raw-body HMAC verification and dispatch for mandatory Shopify compliance webhooks.
 */
export async function handleComplianceWebhookRequest(
  request: Request,
  opts?: { secret?: string }
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  const secret = (opts?.secret ?? process.env.SHOPIFY_API_SECRET ?? "").trim();
  const hmacHeader = request.headers.get("x-shopify-hmac-sha256");
  const topicHeader = request.headers.get("x-shopify-topic") || "";
  const shopHeader = request.headers.get("x-shopify-shop-domain") || "";

  const rawBuf = Buffer.from(await request.arrayBuffer());
  if (!verifyShopifyWebhookHmac(rawBuf, hmacHeader, secret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  let payload: CompliancePayload;
  try {
    payload = JSON.parse(rawBuf.toString("utf8")) as CompliancePayload;
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  if (!payload.shop_domain && shopHeader) {
    payload.shop_domain = shopHeader;
  }

  try {
    await processComplianceWebhook(topicHeader, payload);
  } catch (err) {
    console.error("[Approvefy GDPR] Compliance webhook processing error:", err instanceof Error ? err.message : "unknown");
    return new Response("Internal Server Error", { status: 500 });
  }

  return new Response(null, { status: 200 });
}
