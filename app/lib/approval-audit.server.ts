/**
 * Phase 03C: Append-only, tenant-scoped, idempotent ApprovalAuditLog persistence foundation.
 *
 * Security & Compliance invariants:
 * - Strictly tenant-scoped: every read and write requires a verified `shop`.
 * - Rejects cross-tenant `registrationId` references (verifies registration belongs to `shop`).
 * - Strips secrets, access tokens, passwords, SMTP credentials, and customer PII from `metadata`.
 * - Append-only via normal application operations (no update/overwrite API).
 * - Idempotent via `@@unique([shop, operationId, eventType])`.
 * - Supports GDPR-compatible retention and erasure (`redactApprovalAuditLogsForGdpr`).
 */

import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { normalizeTenantShop } from "./b2b-persistence.server";

export type AuditActorType = "merchant_admin" | "auto_approval" | "webhook" | "system";
export type AuditOutcome = "started" | "succeeded" | "failed" | "skipped" | "partial";

export interface AppendAuditLogInput {
  shop: string;
  registrationId?: string | null;
  operationId: string;
  eventType: string;
  previousState?: string | null;
  newState?: string | null;
  outcome: AuditOutcome;
  errorCode?: string | null;
  actorType: AuditActorType;
  actorId?: string | null;
  metadata?: Record<string, unknown> | null;
}

const FORBIDDEN_METADATA_KEY_RE =
  /token|password|secret|smtp|authorization|cookie|email|phone|ssn|tax|address|first_?name|last_?name/i;

/**
 * Recursively strips any forbidden credential or customer PII keys from audit metadata.
 */
export function sanitizeAuditMetadata(
  raw: Record<string, unknown> | null | undefined,
  depth: number = 0
): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 4) {
    return null;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_METADATA_KEY_RE.test(k)) {
      continue;
    }
    if (v === null || typeof v === "boolean" || typeof v === "number") {
      clean[k] = v;
    } else if (typeof v === "string") {
      // Truncate long free-text strings and prevent accidental bearer/token leakage
      if (/^(shpat_|shpca_|sb_secret_|eyJ[A-Za-z0-9_-]+\.)/i.test(v.trim())) {
        clean[k] = "[REDACTED]";
      } else {
        clean[k] = v.slice(0, 256);
      }
    } else if (Array.isArray(v)) {
      clean[k] = v
        .slice(0, 20)
        .filter((item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean")
        .map((item) => (typeof item === "string" ? item.slice(0, 128) : item));
    } else if (typeof v === "object") {
      const nested = sanitizeAuditMetadata(v as Record<string, unknown>, depth + 1);
      if (nested && Object.keys(nested).length > 0) {
        clean[k] = nested;
      }
    }
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

function sanitizeErrorCode(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_.:-]/g, "_")
    .slice(0, 96);
  return cleaned || null;
}

/**
 * Appends an immutable audit event with tenant validation and idempotency on `(shop, operationId, eventType)`.
 */
export async function appendApprovalAuditLog(
  input: AppendAuditLogInput,
  db: typeof prisma = prisma
): Promise<{ created: boolean; id: string }> {
  const shop = normalizeTenantShop(input.shop);
  const operationId = (input.operationId || "").trim();
  const eventType = (input.eventType || "").trim();
  if (!operationId || !eventType) {
    throw new Error("operationId and eventType are required for ApprovalAuditLog.");
  }

  // Enforce tenant ownership if a registrationId is attached (reject cross-tenant reference)
  const registrationId = input.registrationId?.trim() || null;
  if (registrationId) {
    const owned = await db.registration.findFirst({
      where: { id: registrationId, shop },
      select: { id: true },
    });
    if (!owned) {
      throw new Error("Cross-tenant or non-existent registrationId rejected for ApprovalAuditLog.");
    }
  }

  const sanitizedMeta = sanitizeAuditMetadata(input.metadata);
  const safeActorId = input.actorId?.trim() ? input.actorId.trim().slice(0, 128) : null;
  const safeErrorCode = sanitizeErrorCode(input.errorCode);

  try {
    const row = await db.approvalAuditLog.create({
      data: {
        shop,
        registrationId,
        operationId,
        eventType,
        previousState: input.previousState?.trim() || null,
        newState: input.newState?.trim() || null,
        outcome: input.outcome,
        errorCode: safeErrorCode,
        actorType: input.actorType,
        actorId: safeActorId,
        ...(sanitizedMeta ? { metadata: sanitizedMeta as Prisma.InputJsonValue } : {}),
      },
      select: { id: true },
    });
    return { created: true, id: row.id };
  } catch (err) {
    // Idempotency: unique violation on (shop, operationId, eventType) returns existing event cleanly
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: unknown }).code === "P2002"
    ) {
      const existing = await db.approvalAuditLog.findUnique({
        where: {
          shop_operationId_eventType: { shop, operationId, eventType },
        },
        select: { id: true },
      });
      if (existing) {
        return { created: false, id: existing.id };
      }
    }
    throw err;
  }
}

export async function listApprovalAuditLogsForRegistration(
  shop: string,
  registrationId: string,
  limit: number = 50,
  db: typeof prisma = prisma
) {
  const normalizedShop = normalizeTenantShop(shop);
  const clamped = Math.max(1, Math.min(200, Math.floor(limit)));
  return db.approvalAuditLog.findMany({
    where: { shop: normalizedShop, registrationId },
    orderBy: { createdAt: "desc" },
    take: clamped,
  });
}

export async function listApprovalAuditLogsForShop(
  shop: string,
  limit: number = 100,
  db: typeof prisma = prisma
) {
  const normalizedShop = normalizeTenantShop(shop);
  const clamped = Math.max(1, Math.min(500, Math.floor(limit)));
  return db.approvalAuditLog.findMany({
    where: { shop: normalizedShop },
    orderBy: { createdAt: "desc" },
    take: clamped,
  });
}

/**
 * GDPR erasure/redaction helper:
 * - For `customers/redact`: deletes audit rows linked to the redacted registration IDs for that shop.
 * - For `shop/redact`: deletes all audit rows for that shop.
 */
export async function redactApprovalAuditLogsForGdpr(
  shop: string,
  opts: { registrationIds?: string[]; deleteAllForShop?: boolean },
  db: typeof prisma = prisma
): Promise<{ deletedCount: number }> {
  const normalizedShop = normalizeTenantShop(shop);
  if (opts.deleteAllForShop) {
    const res = await db.approvalAuditLog.deleteMany({
      where: { shop: normalizedShop },
    });
    return { deletedCount: res.count };
  }
  if (!opts.registrationIds || opts.registrationIds.length === 0) {
    return { deletedCount: 0 };
  }
  const res = await db.approvalAuditLog.deleteMany({
    where: {
      shop: normalizedShop,
      registrationId: { in: opts.registrationIds },
    },
  });
  return { deletedCount: res.count };
}
