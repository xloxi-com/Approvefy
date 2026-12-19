/**
 * Phase 17 — customers/data_request fulfillment.
 * Builds an encrypted DSAR package and stages authenticated merchant download.
 * Never puts PII in webhook responses, public URLs, application logs, or notification bodies.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-types --
 * Dynamic Prisma model access while generated client may lag migrations.
 */

import { createHash, createHmac, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import prisma from "../db.server";
import { encryptSecretV2, decryptSecretCompat } from "./crypto.server";
import { normalizeTenantShop } from "./b2b-persistence.server";
import { parsePrivacySettings } from "./privacy-settings";
import { appendPersonalDataAccessLog } from "./personal-data-access-log.server";
import { isInternalRegistrationCustomDataKey } from "./form-customer-tags";

export type DsarCustomerRef = {
  id?: number | string;
  email?: string;
  phone?: string;
};

function pepper(): string {
  return (
    process.env.APPROVEFY_ENCRYPTION_KEY ||
    process.env.SHOPIFY_API_SECRET ||
    "approvefy-local-dsar-pepper"
  ).slice(0, 64);
}

export function hashDsarCustomerKey(shop: string, customer?: DsarCustomerRef | null): string {
  const parts = [
    normalizeTenantShop(shop),
    customer?.id != null ? String(customer.id).replace(/\D/g, "") : "",
    typeof customer?.email === "string" ? customer.email.trim().toLowerCase() : "",
  ].join("|");
  return `v1:${createHmac("sha256", pepper()).update(parts).digest("hex").slice(0, 48)}`;
}

function hashDownloadToken(token: string): string {
  return createHash("sha256").update(`dsar-dl:${token}`).digest("hex");
}

function buildCustomerMatchWhere(shop: string, customer?: DsarCustomerRef) {
  const orClauses: Array<
    | { customerId: string }
    | { email: { equals: string; mode: "insensitive" } }
  > = [];
  if (customer?.id != null) {
    const digits = String(customer.id).replace(/\D/g, "");
    if (digits) {
      orClauses.push(
        { customerId: digits },
        { customerId: `gid://shopify/Customer/${digits}` },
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

function sanitizeCustomDataForExport(customData: unknown): Record<string, unknown> {
  if (!customData || typeof customData !== "object" || Array.isArray(customData)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(customData as Record<string, unknown>)) {
    // Include auto-approval opt-out in DSAR packages (customer decision evidence).
    if (k === "_approvefyOptOutAutoApproval") {
      out[k] = v;
      continue;
    }
    if (isInternalRegistrationCustomDataKey(k)) continue;
    if (k.startsWith("_approvefy")) continue;
    out[k] = v;
  }
  return out;
}

export type DsarPackagePayload = {
  schemaVersion: 1;
  generatedAt: string;
  shop: string;
  shopifyDataRequestId: string | null;
  customerRef: {
    shopifyCustomerIdDigits: string | null;
    emailPresent: boolean;
    phonePresent: boolean;
  };
  registrations: Array<{
    id: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    reviewedAt: string | null;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    company: string | null;
    note: string | null;
    customData: Record<string, unknown>;
    shopifyCompanyId: string | null;
    shopifyCompanyLocationId: string | null;
    shopifyCompanyContactId: string | null;
    files: Array<{
      id: string;
      fieldKey: string;
      originalFilename: string;
      mimeType: string;
      byteSize: number;
      createdAt: string;
    }>;
  }>;
};

export async function buildDsarPackage(input: {
  shop: string;
  customer?: DsarCustomerRef | null;
  shopifyDataRequestId?: string | null;
  db?: PrismaClient;
}): Promise<{ package: DsarPackagePayload; matchedCount: number }> {
  const db = input.db ?? prisma;
  const shop = normalizeTenantShop(input.shop);
  const where = buildCustomerMatchWhere(shop, input.customer || undefined);
  const rows = where
    ? await db.registration.findMany({
        where,
        select: {
          id: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          reviewedAt: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          company: true,
          note: true,
          customData: true,
          shopifyCompanyId: true,
          shopifyCompanyLocationId: true,
          shopifyCompanyContactId: true,
        },
      })
    : [];

  const regIds = rows.map((r) => r.id);
  let files: Array<{
    id: string;
    registrationId: string;
    fieldKey: string;
    originalFilename: string;
    mimeType: string;
    byteSize: number;
    createdAt: Date;
  }> = [];
  if (regIds.length > 0 && (db as any).registrationFile) {
    files = await (db as any).registrationFile.findMany({
      where: { shop, registrationId: { in: regIds } },
      select: {
        id: true,
        registrationId: true,
        fieldKey: true,
        originalFilename: true,
        mimeType: true,
        byteSize: true,
        createdAt: true,
      },
    });
  }

  const filesByReg = new Map<string, typeof files>();
  for (const f of files) {
    const list = filesByReg.get(f.registrationId) || [];
    list.push(f);
    filesByReg.set(f.registrationId, list);
  }

  const digits =
    input.customer?.id != null ? String(input.customer.id).replace(/\D/g, "") || null : null;

  const toIso = (v: unknown): string => {
    if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
    if (typeof v === "string" && v.trim()) return v;
    return new Date(0).toISOString();
  };
  const toIsoOrNull = (v: unknown): string | null => {
    if (v == null) return null;
    if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
    if (typeof v === "string" && v.trim()) return v;
    return null;
  };

  const payload: DsarPackagePayload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    shop,
    shopifyDataRequestId: input.shopifyDataRequestId || null,
    customerRef: {
      shopifyCustomerIdDigits: digits,
      emailPresent: Boolean(input.customer?.email),
      phonePresent: Boolean(input.customer?.phone),
    },
    registrations: rows.map((r) => ({
      id: String(r.id),
      status: String(r.status || "unknown"),
      createdAt: toIso(r.createdAt),
      updatedAt: toIso(r.updatedAt),
      reviewedAt: toIsoOrNull(r.reviewedAt),
      firstName: String(r.firstName || ""),
      lastName: String(r.lastName || ""),
      email: String(r.email || ""),
      phone: r.phone == null ? null : String(r.phone),
      company: r.company == null ? null : String(r.company),
      note: r.note == null ? null : String(r.note),
      customData: sanitizeCustomDataForExport(r.customData),
      shopifyCompanyId: r.shopifyCompanyId == null ? null : String(r.shopifyCompanyId),
      shopifyCompanyLocationId:
        r.shopifyCompanyLocationId == null ? null : String(r.shopifyCompanyLocationId),
      shopifyCompanyContactId:
        r.shopifyCompanyContactId == null ? null : String(r.shopifyCompanyContactId),
      files: (filesByReg.get(r.id) || []).map((f) => ({
        id: String(f.id),
        fieldKey: String(f.fieldKey || ""),
        originalFilename: String(f.originalFilename || ""),
        mimeType: String(f.mimeType || "application/octet-stream"),
        byteSize: Number(f.byteSize) || 0,
        createdAt: toIso(f.createdAt),
      })),
    })),
  };

  return { package: payload, matchedCount: rows.length };
}

async function resolveShopContactEmail(
  shop: string,
): Promise<{ email: string | null; errorCode: string | null }> {
  try {
    const session = await prisma.session.findFirst({
      where: { shop, isOnline: false },
      orderBy: { expires: "desc" },
      select: { accessToken: true },
    });
    if (!session?.accessToken) return { email: null, errorCode: "NO_OFFLINE_SESSION" };
    const res = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": session.accessToken,
      },
      body: JSON.stringify({
        query: `query { shop { email contactEmail } }`,
      }),
    });
    if (!res.ok) return { email: null, errorCode: `SHOP_EMAIL_HTTP_${res.status}` };
    const json = (await res.json()) as {
      data?: { shop?: { email?: string; contactEmail?: string } };
      errors?: Array<{ message?: string }>;
    };
    const email =
      (json.data?.shop?.contactEmail || json.data?.shop?.email || "").trim() || null;
    if (!email) {
      const denied = (json.errors || []).some((e) =>
        /not approved|ACCESS_DENIED|protected/i.test(String(e.message || "")),
      );
      return { email: null, errorCode: denied ? "SHOP_EMAIL_PCD_BLOCKED" : "SHOP_EMAIL_MISSING" };
    }
    return { email, errorCode: null };
  } catch {
    return { email: null, errorCode: "SHOP_EMAIL_LOOKUP_FAILED" };
  }
}

async function sendMerchantDsarNotice(input: {
  shop: string;
  toEmail: string;
  deliveryId: string;
  matchedCount: number;
}): Promise<{ sent: boolean; errorCode: string | null }> {
  if (process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL === "1") {
    return { sent: false, errorCode: "OUTBOUND_EMAIL_DISABLED" };
  }
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  const from = (process.env.RESEND_FROM_EMAIL || "").trim();
  if (!apiKey || !from) {
    return { sent: false, errorCode: "RESEND_NOT_CONFIGURED" };
  }
  // Notification body MUST NOT include customer PII or the download token.
  const subject = `[Approvefy] Customer data request ready for ${input.shop}`;
  const text = [
    `A Shopify customer data request was received for your store (${input.shop}).`,
    ``,
    `Approvefy prepared an encrypted data package (${input.matchedCount} registration record(s) matched).`,
    `Sign in to the Approvefy admin → Settings → Legal to download it securely.`,
    `Delivery reference: ${input.deliveryId}`,
    ``,
    `This email does not contain customer personal data.`,
  ].join("\n");

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.toEmail],
        subject,
        text,
      }),
    });
    if (!res.ok) return { sent: false, errorCode: `RESEND_HTTP_${res.status}` };
    return { sent: true, errorCode: null };
  } catch {
    return { sent: false, errorCode: "RESEND_SEND_FAILED" };
  }
}

export type FulfillDsarResult = {
  matchedRegistrations: number;
  deliveryId: string | null;
  /** Raw one-time token — only returned to callers that persist it for admin UI; never log. */
  downloadToken: string | null;
  status: string;
  notifyErrorCode: string | null;
  idempotentReuse: boolean;
};

/**
 * Fulfills customers/data_request: encrypt package, stage merchant download, notify without PII.
 * Always returns matched count so Shopify can be ACKed even if encrypt/persist/notify fail.
 */
export async function fulfillCustomerDataRequest(input: {
  shop: string;
  customer?: DsarCustomerRef | null;
  shopifyDataRequestId?: string | null;
  db?: PrismaClient;
  operationId?: string;
}): Promise<FulfillDsarResult> {
  const db = input.db ?? prisma;
  const shop = normalizeTenantShop(input.shop);
  const keyHash = hashDsarCustomerKey(shop, input.customer || undefined);

  let privacy = parsePrivacySettings(null);
  try {
    if (db.appSettings?.findUnique) {
      const settingsRow = await db.appSettings.findUnique({
        where: { shop },
        select: { privacySettings: true } as never,
      });
      privacy = parsePrivacySettings(
        (settingsRow as { privacySettings?: unknown } | null)?.privacySettings,
      );
    }
  } catch {
    /* defaults */
  }
  const expiresAt = new Date(Date.now() + privacy.gdprPackageRetentionDays * 24 * 60 * 60 * 1000);

  // Idempotency: reuse recent pending package for same customer key + request id.
  try {
    if ((db as any).gdprDataRequestDelivery?.findFirst) {
      const existing = await (db as any).gdprDataRequestDelivery.findFirst({
        where: {
          shop,
          customerKeyHash: keyHash,
          status: { in: ["pending", "notified"] },
          expiresAt: { gt: new Date() },
          ...(input.shopifyDataRequestId
            ? { shopifyDataRequestId: String(input.shopifyDataRequestId) }
            : {}),
        },
        orderBy: { createdAt: "desc" },
      });
      if (existing) {
        await appendPersonalDataAccessLog(
          {
            shop,
            actorType: "webhook",
            action: "gdpr_data_request",
            resourceType: "gdpr_package",
            resourceId: existing.id,
            outcome: "success",
            requestId: input.operationId || input.shopifyDataRequestId || null,
            metadata: { idempotentReuse: true, matched: existing.matchedRegistrationCount },
          },
          db as never,
        );
        return {
          matchedRegistrations: existing.matchedRegistrationCount,
          deliveryId: existing.id,
          downloadToken: null,
          status: existing.status,
          notifyErrorCode: existing.notifyErrorCode || null,
          idempotentReuse: true,
        };
      }
    }
  } catch {
    /* continue to build fresh package */
  }

  const built = await buildDsarPackage({
    shop,
    customer: input.customer,
    shopifyDataRequestId: input.shopifyDataRequestId,
    db,
  });

  let ciphertext: string | null = null;
  try {
    ciphertext = encryptSecretV2(JSON.stringify(built.package), "gdpr-dsar");
  } catch {
    await appendPersonalDataAccessLog(
      {
        shop,
        actorType: "webhook",
        action: "gdpr_data_request",
        resourceType: "gdpr_package",
        outcome: "error",
        requestId: input.operationId || input.shopifyDataRequestId || null,
        metadata: { matched: built.matchedCount, reason: "encrypt_unavailable" },
      },
      db as never,
    );
    return {
      matchedRegistrations: built.matchedCount,
      deliveryId: null,
      downloadToken: null,
      status: "encrypt_unavailable",
      notifyErrorCode: "ENCRYPT_UNAVAILABLE",
      idempotentReuse: false,
    };
  }

  const downloadToken = `dsar_${randomBytes(24).toString("base64url")}`;
  const downloadTokenHash = hashDownloadToken(downloadToken);
  const deliveryId = `gdr_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;

  let status = "pending";
  let notifyErrorCode: string | null = null;
  let notifiedAt: Date | null = null;

  try {
    const contact = await resolveShopContactEmail(shop);
    if (contact.email) {
      const sent = await sendMerchantDsarNotice({
        shop,
        toEmail: contact.email,
        deliveryId,
        matchedCount: built.matchedCount,
      });
      if (sent.sent) {
        status = "notified";
        notifiedAt = new Date();
      } else {
        notifyErrorCode = sent.errorCode || contact.errorCode;
      }
    } else {
      notifyErrorCode = contact.errorCode || "SHOP_EMAIL_MISSING";
    }
  } catch {
    notifyErrorCode = "NOTIFY_FAILED";
  }

  let persisted = false;
  try {
    if ((db as any).gdprDataRequestDelivery?.create) {
      await (db as any).gdprDataRequestDelivery.create({
        data: {
          id: deliveryId,
          shop,
          shopifyDataRequestId: input.shopifyDataRequestId
            ? String(input.shopifyDataRequestId)
            : null,
          customerKeyHash: keyHash,
          packageCiphertext: ciphertext,
          downloadTokenHash,
          status,
          matchedRegistrationCount: built.matchedCount,
          notifyErrorCode,
          notifiedAt,
          expiresAt,
        },
      });
      persisted = true;
    } else if (typeof (db as { $executeRawUnsafe?: Function }).$executeRawUnsafe === "function") {
      await (db as any).$executeRawUnsafe(
        `INSERT INTO "GdprDataRequestDelivery"
          ("id","shop","shopifyDataRequestId","customerKeyHash","packageCiphertext","downloadTokenHash",
           "status","matchedRegistrationCount","notifyErrorCode","notifiedAt","expiresAt","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW(),NOW())`,
        deliveryId,
        shop,
        input.shopifyDataRequestId ? String(input.shopifyDataRequestId) : null,
        keyHash,
        ciphertext,
        downloadTokenHash,
        status,
        built.matchedCount,
        notifyErrorCode,
        notifiedAt,
        expiresAt,
      );
      persisted = true;
    }
  } catch {
    persisted = false;
    notifyErrorCode = notifyErrorCode || "PERSIST_FAILED";
  }

  await appendPersonalDataAccessLog(
    {
      shop,
      actorType: "webhook",
      action: "gdpr_data_request",
      resourceType: "gdpr_package",
      resourceId: persisted ? deliveryId : null,
      outcome: persisted ? "success" : "error",
      requestId: input.operationId || input.shopifyDataRequestId || null,
      metadata: {
        matched: built.matchedCount,
        status: persisted ? status : "persist_unavailable",
        notifyErrorCode,
      },
    },
    db as never,
  );

  return {
    matchedRegistrations: built.matchedCount,
    deliveryId: persisted ? deliveryId : null,
    downloadToken: persisted ? downloadToken : null,
    status: persisted ? status : "persist_unavailable",
    notifyErrorCode,
    idempotentReuse: false,
  };
}

/** Authenticated merchant admin: list staged DSAR packages (no ciphertext / no PII). */
export async function listDsarDeliveriesForShop(input: {
  shop: string;
  limit?: number;
  db?: PrismaClient;
}): Promise<
  Array<{
    id: string;
    status: string;
    matchedRegistrationCount: number;
    notifyErrorCode: string | null;
    notifiedAt: string | null;
    downloadedAt: string | null;
    expiresAt: string;
    createdAt: string;
    shopifyDataRequestId: string | null;
  }>
> {
  const db = input.db ?? prisma;
  const shop = normalizeTenantShop(input.shop);
  const limit = Math.min(100, Math.max(1, input.limit ?? 25));
  if (!(db as any).gdprDataRequestDelivery?.findMany) return [];
  const rows = await (db as any).gdprDataRequestDelivery.findMany({
    where: { shop },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      status: true,
      matchedRegistrationCount: true,
      notifyErrorCode: true,
      notifiedAt: true,
      downloadedAt: true,
      expiresAt: true,
      createdAt: true,
      shopifyDataRequestId: true,
    },
  });
  return rows.map((r: any) => ({
    id: r.id,
    status: r.status,
    matchedRegistrationCount: r.matchedRegistrationCount,
    notifyErrorCode: r.notifyErrorCode || null,
    notifiedAt: r.notifiedAt ? new Date(r.notifiedAt).toISOString() : null,
    downloadedAt: r.downloadedAt ? new Date(r.downloadedAt).toISOString() : null,
    expiresAt: new Date(r.expiresAt).toISOString(),
    createdAt: new Date(r.createdAt).toISOString(),
    shopifyDataRequestId: r.shopifyDataRequestId || null,
  }));
}

/**
 * Authenticated merchant admin download by delivery id (session-bound; no email token required).
 * Marks package downloaded once redeemed.
 */
export async function downloadDsarPackageForMerchant(input: {
  shop: string;
  deliveryId: string;
  actorId?: string | null;
  db?: PrismaClient;
}): Promise<{ ok: boolean; json?: string; errorCode?: string }> {
  const db = input.db ?? prisma;
  const shop = normalizeTenantShop(input.shop);
  const deliveryId = String(input.deliveryId || "").trim();
  if (!deliveryId) return { ok: false, errorCode: "MISSING_ID" };

  let row: any = null;
  if ((db as any).gdprDataRequestDelivery?.findFirst) {
    row = await (db as any).gdprDataRequestDelivery.findFirst({
      where: { shop, id: deliveryId },
    });
  }
  if (!row) {
    await appendPersonalDataAccessLog(
      {
        shop,
        actorType: "merchant_admin",
        actorId: input.actorId,
        action: "gdpr_package_download",
        resourceType: "gdpr_package",
        resourceId: deliveryId,
        outcome: "denied",
        metadata: { reason: "not_found" },
      },
      db as never,
    );
    return { ok: false, errorCode: "NOT_FOUND" };
  }
  if (new Date(row.expiresAt).getTime() < Date.now()) {
    return { ok: false, errorCode: "EXPIRED" };
  }

  let plain: string;
  try {
    const decrypted = decryptSecretCompat(row.packageCiphertext, "gdpr-dsar");
    if (!decrypted) return { ok: false, errorCode: "DECRYPT_FAILED" };
    plain = decrypted;
  } catch {
    return { ok: false, errorCode: "DECRYPT_FAILED" };
  }

  if ((db as any).gdprDataRequestDelivery?.update) {
    await (db as any).gdprDataRequestDelivery.update({
      where: { id: row.id },
      data: { status: "downloaded", downloadedAt: new Date() },
    });
  }

  await appendPersonalDataAccessLog(
    {
      shop,
      actorType: "merchant_admin",
      actorId: input.actorId,
      action: "gdpr_package_download",
      resourceType: "gdpr_package",
      resourceId: row.id,
      outcome: "success",
      metadata: { matched: row.matchedRegistrationCount, via: "admin_session" },
    },
    db as never,
  );

  return { ok: true, json: plain };
}

export async function redeemDsarDownloadToken(input: {
  shop: string;
  token: string;
  actorId?: string | null;
  db?: PrismaClient;
}): Promise<{ ok: boolean; json?: string; errorCode?: string }> {
  const db = input.db ?? prisma;
  const shop = normalizeTenantShop(input.shop);
  const token = String(input.token || "").trim();
  if (!token) return { ok: false, errorCode: "MISSING_TOKEN" };
  const tokenHash = hashDownloadToken(token);

  let row: any = null;
  if ((db as any).gdprDataRequestDelivery?.findFirst) {
    row = await (db as any).gdprDataRequestDelivery.findFirst({
      where: { shop, downloadTokenHash: tokenHash },
    });
  }

  if (!row) {
    await appendPersonalDataAccessLog({
      shop,
      actorType: "merchant_admin",
      actorId: input.actorId,
      action: "gdpr_package_download",
      resourceType: "gdpr_package",
      outcome: "denied",
      metadata: { reason: "not_found" },
    }, db);
    return { ok: false, errorCode: "NOT_FOUND" };
  }
  if (new Date(row.expiresAt).getTime() < Date.now()) {
    return { ok: false, errorCode: "EXPIRED" };
  }
  if (row.status === "downloaded") {
    return { ok: false, errorCode: "ALREADY_DOWNLOADED" };
  }

  let plain: string;
  try {
    const decrypted = decryptSecretCompat(row.packageCiphertext, "gdpr-dsar");
    if (!decrypted) return { ok: false, errorCode: "DECRYPT_FAILED" };
    plain = decrypted;
  } catch {
    return { ok: false, errorCode: "DECRYPT_FAILED" };
  }

  if ((db as any).gdprDataRequestDelivery?.update) {
    await (db as any).gdprDataRequestDelivery.update({
      where: { id: row.id },
      data: { status: "downloaded", downloadedAt: new Date() },
    });
  }

  await appendPersonalDataAccessLog({
    shop,
    actorType: "merchant_admin",
    actorId: input.actorId,
    action: "gdpr_package_download",
    resourceType: "gdpr_package",
    resourceId: row.id,
    outcome: "success",
    metadata: { matched: row.matchedRegistrationCount, via: "token" },
  }, db);

  return { ok: true, json: plain };
}
