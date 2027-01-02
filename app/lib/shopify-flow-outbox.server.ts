/**
 * Durable Shopify FlowOutbox persistence + drain worker (Phase 04C).
 *
 * - Persist outbox rows in the same DB transaction as local status transitions.
 * - Never call Shopify inside an open DB transaction.
 * - Claim with SKIP LOCKED + claimGeneration fencing.
 * - Ambiguous external acceptance is never auto-resent.
 *
 * Uses parameterized SQL so the worker functions before/without a regenerated
 * Prisma client while `shopify app dev` holds the query-engine DLL lock.
 */

import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { scheduleBackgroundTask } from "./background-task.server";
import {
  appendApprovalAuditLog,
  type AuditActorType,
} from "./approval-audit.server";
import { normalizeTenantShop } from "./b2b-persistence.server";
import {
  FLOW_TRIGGER_HANDLES,
  buildFlowEventId,
  buildFlowTriggerPayload,
  flowDeliveredEventType,
  flowFailedEventType,
  flowQueuedEventType,
  isPermanentFlowDeliveryError,
  isTransientFlowDeliveryError,
  type FlowApprovalMethod,
  type FlowRegistrationStatus,
  type FlowTriggerKind,
  type FlowTriggerPayload,
} from "./shopify-flow-triggers";
import { sendFlowTriggerReceive } from "./shopify-flow-delivery.server";
import { unauthenticated } from "../shopify.server";

export const FLOW_OUTBOX_MAX_ATTEMPTS = 5;
export const FLOW_OUTBOX_BATCH_SIZE = 20;
export const FLOW_OUTBOX_WORKER_CONCURRENCY = 2;
export const FLOW_OUTBOX_LEASE_MS = 45_000;

/** Retry delays after attempt 1..4 failures (ms). Attempt 5 exhausted → failed. */
export const FLOW_OUTBOX_RETRY_DELAYS_MS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
] as const;

export const FLOW_RETENTION_DELIVERED_DAYS = 30;
export const FLOW_RETENTION_FAILED_DAYS = 90;
export const FLOW_RETENTION_AMBIGUOUS_DAYS = 90;

export type FlowOutboxStatus =
  | "queued"
  | "sending"
  | "delivered"
  | "failed"
  | "ambiguous"
  | "cancelled";

type DbClient = typeof prisma;
type TxClient = Prisma.TransactionClient;

export type FlowTransitionPersistInput = {
  shop: string;
  registrationId: string;
  kind: FlowTriggerKind;
  fromStatus: string | null;
  toStatus: FlowRegistrationStatus;
  approvalMethod: FlowApprovalMethod;
  customerGidOrId?: string | null;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  customData?: unknown;
  actorType?: AuditActorType;
  actorId?: string | null;
  /** Extra Registration columns to set in the same UPDATE (e.g. reviewedAt). */
  extraSetSql?: Prisma.Sql;
  extraSetValues?: Record<string, unknown>;
  /** Allowed current statuses for CAS (default: [fromStatus] or any if from null). */
  expectedStatuses?: string[];
  db?: DbClient;
};

export type FlowTransitionPersistResult =
  | {
      ok: true;
      transitioned: true;
      eventId: string;
      lifecycleSeq: number;
      outboxId: string;
    }
  | { ok: true; transitioned: false; reason: string }
  | { ok: false; error: string };

function sanitizeError(message: string): string {
  return String(message || "")
    .replace(/shpat_[a-zA-Z0-9]+/gi, "[REDACTED]")
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[REDACTED]")
    .slice(0, 400);
}

export function buildFlowTransitionKey(
  fromStatus: string | null | undefined,
  toStatus: string,
): string {
  const from = (fromStatus || "none").trim().toLowerCase() || "none";
  const to = (toStatus || "").trim().toLowerCase() || "unknown";
  return `${from}_${to}`;
}

function retryDelayMs(attemptAfterFailure: number): number {
  const idx = Math.max(0, Math.min(FLOW_OUTBOX_RETRY_DELAYS_MS.length - 1, attemptAfterFailure - 1));
  const base = FLOW_OUTBOX_RETRY_DELAYS_MS[idx];
  const jitter = Math.floor(Math.random() * Math.min(5_000, base * 0.1));
  return base + jitter;
}

async function loadFormContext(
  shop: string,
  customData: unknown,
  db: DbClient | TxClient,
): Promise<{ formId: string | null; formName: string | null; formType: string | null }> {
  const shopNorm = normalizeTenantShop(shop);
  let formId: string | null = null;
  if (customData && typeof customData === "object" && !Array.isArray(customData)) {
    const o = customData as Record<string, unknown>;
    if (typeof o.formId === "string" && o.formId.trim()) formId = o.formId.trim();
    else if (typeof o.form_id === "string" && o.form_id.trim()) formId = o.form_id.trim();
  }
  if (formId) {
    const rows = await db.$queryRaw<Array<{ id: string; name: string; formType: string }>>`
      SELECT id, name, "formType" FROM "FormConfig"
      WHERE id = ${formId} AND shop = ${shopNorm}
      LIMIT 1
    `;
    if (rows[0]) {
      return { formId: rows[0].id, formName: rows[0].name, formType: rows[0].formType };
    }
  }
  const fallback = await db.$queryRaw<Array<{ id: string; name: string; formType: string }>>`
    SELECT id, name, "formType" FROM "FormConfig"
    WHERE shop = ${shopNorm} AND enabled = true
    ORDER BY "isDefault" DESC, "createdAt" ASC
    LIMIT 1
  `;
  return {
    formId: fallback[0]?.id ?? null,
    formName: fallback[0]?.name ?? null,
    formType: fallback[0]?.formType ?? null,
  };
}

export async function resolveFlowFormContext(
  shop: string,
  customData: unknown,
  db: DbClient | TxClient = prisma,
  explicit?: { formId?: string | null; formName?: string | null; formType?: string | null },
): Promise<{ formId: string | null; formName: string | null; formType: string | null }> {
  if (explicit && (explicit.formId || explicit.formName || explicit.formType)) {
    return {
      formId: explicit.formId ?? null,
      formName: explicit.formName ?? null,
      formType: explicit.formType ?? null,
    };
  }
  return loadFormContext(shop, customData, db);
}

export async function insertSubmittedFlowOutboxInTx(
  tx: TxClient,
  args: {
    shop: string;
    registrationId: string;
    form: { formId: string | null; formName: string | null; formType: string | null };
  },
): Promise<{ eventId: string; lifecycleSeq: number }> {
  const shop = normalizeTenantShop(args.shop);
  await tx.$executeRaw`
    UPDATE "Registration"
    SET "flowLifecycleSeq" = 1
    WHERE id = ${args.registrationId} AND shop = ${shop}
  `;

  const lifecycleSeq = 1;
  const eventId = buildFlowEventId("submitted", args.registrationId, lifecycleSeq);
  const built = buildFlowTriggerPayload("submitted", {
    registrationId: args.registrationId,
    formId: args.form.formId,
    formName: args.form.formName,
    formType: args.form.formType,
    registrationStatus: "pending",
    approvalMethod: "storefront_registration",
    eventId,
  });
  if (!built.ok) {
    throw new Error(built.error);
  }

  const outboxId = randomUUID();
  await tx.$executeRaw`
    INSERT INTO "FlowOutbox" (
      id, shop, "registrationId", "eventId", kind, "transitionKey", "lifecycleSeq",
      handle, payload, status, attempts, "maxAttempts", "nextAttemptAt",
      "claimGeneration", "dispatchStarted", "payloadScrubbed", "createdAt", "updatedAt"
    ) VALUES (
      ${outboxId}, ${shop}, ${args.registrationId}, ${eventId}, ${"submitted"}, ${"none_pending"}, ${lifecycleSeq},
      ${built.handle}, ${JSON.stringify(built.payload)}::jsonb, ${"queued"}, 0, ${FLOW_OUTBOX_MAX_ATTEMPTS}, NOW(),
      0, false, false, NOW(), NOW()
    )
  `;

  await appendApprovalAuditLog(
    {
      shop,
      registrationId: args.registrationId,
      operationId: eventId,
      eventType: flowQueuedEventType("submitted"),
      previousState: null,
      newState: "pending",
      outcome: "started",
      actorType: "system",
      metadata: { handle: built.handle, outboxId, lifecycleSeq, durable: true },
    },
    tx as unknown as typeof prisma,
  ).catch(() => {});

  return { eventId, lifecycleSeq };
}

/**
 * Create registration + submitted outbox row atomically.
 */
export async function createRegistrationWithSubmittedFlowEvent(args: {
  shop: string;
  data: {
    customerId?: string | null;
    email: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
    company?: string | null;
    passwordHash?: string | null;
    customData?: unknown;
    note?: string | null;
  };
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  db?: DbClient;
}): Promise<{ registration: { id: string }; eventId: string; lifecycleSeq: number } | null> {
  const db = args.db ?? prisma;
  const shop = normalizeTenantShop(args.shop);
  const form = await resolveFlowFormContext(shop, args.data.customData, db, {
    formId: args.formId,
    formName: args.formName,
    formType: args.formType,
  });

  try {
    return await db.$transaction(async (tx) => {
      // Prisma create for Registration id; raw SQL for seq=1 + outbox atomicity.
      const created = await tx.registration.create({
        data: {
          shop,
          customerId: args.data.customerId || undefined,
          email: args.data.email,
          firstName: args.data.firstName,
          lastName: args.data.lastName,
          phone: args.data.phone || null,
          company: args.data.company || null,
          passwordHash: args.data.passwordHash || null,
          customData:
            args.data.customData === undefined
              ? undefined
              : (args.data.customData as Prisma.InputJsonValue),
          note: args.data.note || null,
          status: "pending",
        } as Prisma.RegistrationCreateInput & { flowLifecycleSeq?: number },
        select: { id: true },
      });

      const { eventId, lifecycleSeq } = await insertSubmittedFlowOutboxInTx(tx, {
        shop,
        registrationId: created.id,
        form,
      });

      return { registration: { id: created.id }, eventId, lifecycleSeq };
    });
  } catch (e) {
    console.error(
      "[FlowOutbox] createRegistrationWithSubmittedFlowEvent failed:",
      sanitizeError(e instanceof Error ? e.message : String(e)),
    );
    return null;
  }
}

/**
 * CAS status transition + FlowOutbox insert in one transaction.
 */
export async function transitionRegistrationWithFlowEvent(
  input: FlowTransitionPersistInput,
): Promise<FlowTransitionPersistResult> {
  const db = input.db ?? prisma;
  const shop = normalizeTenantShop(input.shop);
  const registrationId = input.registrationId.trim();
  if (!registrationId) return { ok: false, error: "registrationId required" };

  const expected =
    input.expectedStatuses ??
    (input.fromStatus ? [input.fromStatus] : ["pending", "approved", "denied"]);

  const form =
    input.formId || input.formName || input.formType
      ? {
          formId: input.formId ?? null,
          formName: input.formName ?? null,
          formType: input.formType ?? null,
        }
      : await loadFormContext(shop, input.customData, db);

  try {
    const result = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ id: string; status: string; flowLifecycleSeq: number; customerId: string | null }>
      >`
        UPDATE "Registration"
        SET
          status = ${input.toStatus},
          "flowLifecycleSeq" = "flowLifecycleSeq" + 1,
          "updatedAt" = NOW(),
          "reviewedAt" = CASE
            WHEN ${input.toStatus} IN ('approved', 'denied') THEN NOW()
            ELSE "reviewedAt"
          END
        WHERE id = ${registrationId}
          AND shop = ${shop}
          AND status = ANY(${expected}::text[])
        RETURNING id, status, "flowLifecycleSeq", "customerId"
      `;

      const row = rows[0];
      if (!row) {
        return { transitioned: false as const, reason: "cas_miss" };
      }

      const lifecycleSeq = Number(row.flowLifecycleSeq);
      const eventId = buildFlowEventId(input.kind, registrationId, lifecycleSeq);
      const transitionKey = buildFlowTransitionKey(input.fromStatus, input.toStatus);
      const customerRef =
        input.kind === "approved"
          ? input.customerGidOrId ?? row.customerId
          : input.customerGidOrId;

      const built = buildFlowTriggerPayload(input.kind, {
        registrationId,
        formId: form.formId,
        formName: form.formName,
        formType: form.formType,
        registrationStatus: input.toStatus,
        previousStatus: input.fromStatus,
        approvalMethod: input.approvalMethod,
        eventId,
        customerGidOrId: customerRef,
      });

      if (!built.ok) {
        // Status already changed — record cancelled outbox intent? Roll back by throwing.
        throw new Error(built.error);
      }

      const outboxId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO "FlowOutbox" (
          id, shop, "registrationId", "eventId", kind, "transitionKey", "lifecycleSeq",
          handle, payload, status, attempts, "maxAttempts", "nextAttemptAt",
          "claimGeneration", "dispatchStarted", "payloadScrubbed", "createdAt", "updatedAt"
        ) VALUES (
          ${outboxId}, ${shop}, ${registrationId}, ${eventId}, ${input.kind}, ${transitionKey}, ${lifecycleSeq},
          ${built.handle}, ${JSON.stringify(built.payload)}::jsonb, ${"queued"}, 0, ${FLOW_OUTBOX_MAX_ATTEMPTS}, NOW(),
          0, false, false, NOW(), NOW()
        )
      `;

      await appendApprovalAuditLog(
        {
          shop,
          registrationId,
          operationId: eventId,
          eventType: flowQueuedEventType(input.kind),
          previousState: input.fromStatus,
          newState: input.toStatus,
          outcome: "started",
          actorType: input.actorType ?? "system",
          actorId: input.actorId ?? null,
          metadata: {
            handle: built.handle,
            outboxId,
            lifecycleSeq,
            transitionKey,
            durable: true,
            approvalMethod: input.approvalMethod,
          },
        },
        tx as unknown as typeof prisma,
      ).catch(() => {});

      return {
        transitioned: true as const,
        eventId,
        lifecycleSeq,
        outboxId,
      };
    });

    if (!result.transitioned) {
      return { ok: true, transitioned: false, reason: result.reason };
    }
    return {
      ok: true,
      transitioned: true,
      eventId: result.eventId,
      lifecycleSeq: result.lifecycleSeq,
      outboxId: result.outboxId,
    };
  } catch (e) {
    return {
      ok: false,
      error: sanitizeError(e instanceof Error ? e.message : String(e)),
    };
  }
}

/**
 * Persist a Flow outbox row for a registration that already transitioned in-process
 * (e.g. complex approve paths that updated status earlier in the same request).
 * Increments lifecycleSeq only when inserting; uses CAS on current status === toStatus.
 */
export async function enqueueFlowOutboxForCurrentStatus(args: {
  shop: string;
  registrationId: string;
  kind: FlowTriggerKind;
  fromStatus: string | null;
  toStatus: FlowRegistrationStatus;
  approvalMethod: FlowApprovalMethod;
  customerGidOrId?: string | null;
  customData?: unknown;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  actorType?: AuditActorType;
  actorId?: string | null;
  db?: DbClient;
}): Promise<FlowTransitionPersistResult> {
  const db = args.db ?? prisma;
  const shop = normalizeTenantShop(args.shop);
  const registrationId = args.registrationId.trim();
  const form =
    args.formId || args.formName || args.formType
      ? {
          formId: args.formId ?? null,
          formName: args.formName ?? null,
          formType: args.formType ?? null,
        }
      : await loadFormContext(shop, args.customData, db);

  try {
    const result = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ id: string; status: string; flowLifecycleSeq: number; customerId: string | null }>
      >`
        UPDATE "Registration"
        SET "flowLifecycleSeq" = "flowLifecycleSeq" + 1, "updatedAt" = NOW()
        WHERE id = ${registrationId}
          AND shop = ${shop}
          AND status = ${args.toStatus}
        RETURNING id, status, "flowLifecycleSeq", "customerId"
      `;
      const row = rows[0];
      if (!row) return { transitioned: false as const, reason: "status_mismatch" };

      const lifecycleSeq = Number(row.flowLifecycleSeq);
      const eventId = buildFlowEventId(args.kind, registrationId, lifecycleSeq);
      const transitionKey = buildFlowTransitionKey(args.fromStatus, args.toStatus);
      const customerRef =
        args.kind === "approved" ? args.customerGidOrId ?? row.customerId : args.customerGidOrId;

      const built = buildFlowTriggerPayload(args.kind, {
        registrationId,
        formId: form.formId,
        formName: form.formName,
        formType: form.formType,
        registrationStatus: args.toStatus,
        previousStatus: args.fromStatus,
        approvalMethod: args.approvalMethod,
        eventId,
        customerGidOrId: customerRef,
      });
      if (!built.ok) throw new Error(built.error);

      const outboxId = randomUUID();
      try {
        await tx.$executeRaw`
          INSERT INTO "FlowOutbox" (
            id, shop, "registrationId", "eventId", kind, "transitionKey", "lifecycleSeq",
            handle, payload, status, attempts, "maxAttempts", "nextAttemptAt",
            "claimGeneration", "dispatchStarted", "payloadScrubbed", "createdAt", "updatedAt"
          ) VALUES (
            ${outboxId}, ${shop}, ${registrationId}, ${eventId}, ${args.kind}, ${transitionKey}, ${lifecycleSeq},
            ${built.handle}, ${JSON.stringify(built.payload)}::jsonb, ${"queued"}, 0, ${FLOW_OUTBOX_MAX_ATTEMPTS}, NOW(),
            0, false, false, NOW(), NOW()
          )
        `;
      } catch (insErr) {
        // Unique violation → concurrent duplicate
        const msg = insErr instanceof Error ? insErr.message : String(insErr);
        if (/unique|duplicate/i.test(msg)) {
          return { transitioned: false as const, reason: "duplicate_event" };
        }
        throw insErr;
      }

      await appendApprovalAuditLog(
        {
          shop,
          registrationId,
          operationId: eventId,
          eventType: flowQueuedEventType(args.kind),
          previousState: args.fromStatus,
          newState: args.toStatus,
          outcome: "started",
          actorType: args.actorType ?? "system",
          actorId: args.actorId ?? null,
          metadata: { handle: built.handle, outboxId, lifecycleSeq, durable: true },
        },
        tx as unknown as typeof prisma,
      ).catch(() => {});

      return { transitioned: true as const, eventId, lifecycleSeq, outboxId };
    });

    if (!result.transitioned) {
      return { ok: true, transitioned: false, reason: result.reason };
    }
    return {
      ok: true,
      transitioned: true,
      eventId: result.eventId,
      lifecycleSeq: result.lifecycleSeq,
      outboxId: result.outboxId,
    };
  } catch (e) {
    return { ok: false, error: sanitizeError(e instanceof Error ? e.message : String(e)) };
  }
}

type ClaimedOutboxRow = {
  id: string;
  shop: string;
  registrationId: string;
  eventId: string;
  kind: FlowTriggerKind;
  lifecycleSeq: number;
  handle: string;
  payload: FlowTriggerPayload;
  attempts: number;
  maxAttempts: number;
  claimGeneration: number;
};

/**
 * Claim due outbox rows with SKIP LOCKED + fencing token.
 */
export async function claimDueFlowOutboxEvents(args?: {
  shop?: string | null;
  limit?: number;
  leaseOwner?: string;
  leaseMs?: number;
  db?: DbClient;
}): Promise<ClaimedOutboxRow[]> {
  const db = args?.db ?? prisma;
  const limit = Math.max(1, Math.min(FLOW_OUTBOX_BATCH_SIZE, args?.limit ?? FLOW_OUTBOX_BATCH_SIZE));
  const leaseOwner = args?.leaseOwner || `flow-drain-${randomUUID().slice(0, 8)}`;
  const leaseMs = args?.leaseMs ?? FLOW_OUTBOX_LEASE_MS;
  const shop = args?.shop ? normalizeTenantShop(args.shop) : null;

  // Reclaim expired sending leases that never started dispatch → queued
  if (shop) {
    await db.$executeRaw`
      UPDATE "FlowOutbox"
      SET status = 'queued', "leaseOwner" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW()
      WHERE shop = ${shop}
        AND status = 'sending'
        AND "dispatchStarted" = false
        AND "leaseExpiresAt" IS NOT NULL
        AND "leaseExpiresAt" < NOW()
    `;
    // Expired lease after dispatch started → ambiguous (do not auto-resend)
    await db.$executeRaw`
      UPDATE "FlowOutbox"
      SET status = 'ambiguous',
          "lastErrorCode" = 'LEASE_EXPIRED_AFTER_DISPATCH',
          "lastError" = 'Lease expired after Shopify dispatch may have started',
          "leaseOwner" = NULL,
          "leaseExpiresAt" = NULL,
          "updatedAt" = NOW()
      WHERE shop = ${shop}
        AND status = 'sending'
        AND "dispatchStarted" = true
        AND "leaseExpiresAt" IS NOT NULL
        AND "leaseExpiresAt" < NOW()
    `;
  } else {
    await db.$executeRaw`
      UPDATE "FlowOutbox"
      SET status = 'queued', "leaseOwner" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW()
      WHERE status = 'sending'
        AND "dispatchStarted" = false
        AND "leaseExpiresAt" IS NOT NULL
        AND "leaseExpiresAt" < NOW()
    `;
    await db.$executeRaw`
      UPDATE "FlowOutbox"
      SET status = 'ambiguous',
          "lastErrorCode" = 'LEASE_EXPIRED_AFTER_DISPATCH',
          "lastError" = 'Lease expired after Shopify dispatch may have started',
          "leaseOwner" = NULL,
          "leaseExpiresAt" = NULL,
          "updatedAt" = NOW()
      WHERE status = 'sending'
        AND "dispatchStarted" = true
        AND "leaseExpiresAt" IS NOT NULL
        AND "leaseExpiresAt" < NOW()
    `;
  }

  const claimed = shop
    ? await db.$queryRaw<ClaimedOutboxRow[]>`
        WITH due AS (
          SELECT id FROM "FlowOutbox"
          WHERE shop = ${shop}
            AND status IN ('queued')
            AND "nextAttemptAt" <= NOW()
            AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < NOW())
          ORDER BY "registrationId" ASC, "lifecycleSeq" ASC, "nextAttemptAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT ${limit}
        )
        UPDATE "FlowOutbox" o
        SET
          status = 'sending',
          "leaseOwner" = ${leaseOwner},
          "leaseExpiresAt" = NOW() + make_interval(secs => ${leaseMs} / 1000.0),
          "claimGeneration" = o."claimGeneration" + 1,
          "dispatchStarted" = false,
          attempts = o.attempts + 1,
          "updatedAt" = NOW()
        FROM due
        WHERE o.id = due.id
        RETURNING
          o.id, o.shop, o."registrationId", o."eventId", o.kind, o."lifecycleSeq",
          o.handle, o.payload, o.attempts, o."maxAttempts", o."claimGeneration"
      `
    : await db.$queryRaw<ClaimedOutboxRow[]>`
        WITH due AS (
          SELECT id FROM "FlowOutbox"
          WHERE status IN ('queued')
            AND "nextAttemptAt" <= NOW()
            AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < NOW())
          ORDER BY shop ASC, "registrationId" ASC, "lifecycleSeq" ASC, "nextAttemptAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT ${limit}
        )
        UPDATE "FlowOutbox" o
        SET
          status = 'sending',
          "leaseOwner" = ${leaseOwner},
          "leaseExpiresAt" = NOW() + make_interval(secs => ${leaseMs} / 1000.0),
          "claimGeneration" = o."claimGeneration" + 1,
          "dispatchStarted" = false,
          attempts = o.attempts + 1,
          "updatedAt" = NOW()
        FROM due
        WHERE o.id = due.id
        RETURNING
          o.id, o.shop, o."registrationId", o."eventId", o.kind, o."lifecycleSeq",
          o.handle, o.payload, o.attempts, o."maxAttempts", o."claimGeneration"
      `;

  return (claimed || []).map((r) => ({
    ...r,
    kind: r.kind as FlowTriggerKind,
    payload:
      typeof r.payload === "string"
        ? (JSON.parse(r.payload) as FlowTriggerPayload)
        : (r.payload as FlowTriggerPayload),
  }));
}

async function markDispatchStarted(
  id: string,
  claimGeneration: number,
  db: DbClient,
): Promise<boolean> {
  const updated = await db.$executeRaw`
    UPDATE "FlowOutbox"
    SET "dispatchStarted" = true, "updatedAt" = NOW()
    WHERE id = ${id}
      AND status = 'sending'
      AND "claimGeneration" = ${claimGeneration}
  `;
  return Number(updated) > 0;
}

async function completeDelivered(
  row: ClaimedOutboxRow,
  db: DbClient,
): Promise<void> {
  const n = await db.$executeRaw`
    UPDATE "FlowOutbox"
    SET
      status = 'delivered',
      "deliveredAt" = NOW(),
      "leaseOwner" = NULL,
      "leaseExpiresAt" = NULL,
      "lastError" = NULL,
      "lastErrorCode" = NULL,
      "updatedAt" = NOW()
    WHERE id = ${row.id}
      AND "claimGeneration" = ${row.claimGeneration}
  `;
  if (Number(n) === 0) return; // stale fence
  await appendApprovalAuditLog({
    shop: row.shop,
    registrationId: row.registrationId,
    operationId: row.eventId,
    eventType: flowDeliveredEventType(row.kind),
    outcome: "succeeded",
    actorType: "system",
    metadata: { outboxId: row.id, claimGeneration: row.claimGeneration, durable: true },
  }).catch(() => {});
}

async function completeAmbiguous(
  row: ClaimedOutboxRow,
  error: string,
  db: DbClient,
): Promise<void> {
  const n = await db.$executeRaw`
    UPDATE "FlowOutbox"
    SET
      status = 'ambiguous',
      "lastErrorCode" = 'AMBIGUOUS_DELIVERY',
      "lastError" = ${sanitizeError(error)},
      "leaseOwner" = NULL,
      "leaseExpiresAt" = NULL,
      "updatedAt" = NOW()
    WHERE id = ${row.id}
      AND "claimGeneration" = ${row.claimGeneration}
  `;
  if (Number(n) === 0) return;
  await appendApprovalAuditLog({
    shop: row.shop,
    registrationId: row.registrationId,
    operationId: row.eventId,
    eventType: `flow.ambiguous.${FLOW_TRIGGER_HANDLES[row.kind]}`,
    outcome: "partial",
    errorCode: "AMBIGUOUS_DELIVERY",
    actorType: "system",
    metadata: { outboxId: row.id, durable: true },
  }).catch(() => {});
}

async function completeFailedOrRetry(
  row: ClaimedOutboxRow,
  error: string,
  permanent: boolean,
  db: DbClient,
): Promise<void> {
  const exhausted = permanent || row.attempts >= row.maxAttempts;
  if (exhausted) {
    await db.$executeRaw`
      UPDATE "FlowOutbox"
      SET
        status = 'failed',
        "lastErrorCode" = ${permanent ? "PERMANENT" : "TRANSIENT_EXHAUSTED"},
        "lastError" = ${sanitizeError(error)},
        "leaseOwner" = NULL,
        "leaseExpiresAt" = NULL,
        "updatedAt" = NOW()
      WHERE id = ${row.id}
        AND "claimGeneration" = ${row.claimGeneration}
    `;
    await appendApprovalAuditLog({
      shop: row.shop,
      registrationId: row.registrationId,
      operationId: row.eventId,
      eventType: flowFailedEventType(row.kind),
      outcome: "failed",
      errorCode: permanent ? "PERMANENT" : "TRANSIENT_EXHAUSTED",
      actorType: "system",
      metadata: { outboxId: row.id, durable: true },
    }).catch(() => {});
    return;
  }

  const delay = retryDelayMs(row.attempts);
  // Missing offline session: recoverable but slow — use next backoff bucket
  await db.$executeRaw`
    UPDATE "FlowOutbox"
    SET
      status = 'queued',
      "nextAttemptAt" = NOW() + make_interval(secs => ${delay} / 1000.0),
      "lastErrorCode" = ${/offline|session/i.test(error) ? "NO_OFFLINE_SESSION" : "TRANSIENT"},
      "lastError" = ${sanitizeError(error)},
      "leaseOwner" = NULL,
      "leaseExpiresAt" = NULL,
      "dispatchStarted" = false,
      "updatedAt" = NOW()
    WHERE id = ${row.id}
      AND "claimGeneration" = ${row.claimGeneration}
  `;
}

async function priorSubmittedDelivered(
  shop: string,
  registrationId: string,
  approvedSeq: number,
  db: DbClient,
): Promise<boolean> {
  // Approved may proceed if no earlier submitted exists, or the latest submitted with lower seq is delivered/cancelled.
  const blockers = await db.$queryRaw<Array<{ id: string; status: string }>>`
    SELECT id, status FROM "FlowOutbox"
    WHERE shop = ${shop}
      AND "registrationId" = ${registrationId}
      AND kind = 'submitted'
      AND "lifecycleSeq" < ${approvedSeq}
      AND status IN ('queued', 'sending')
    LIMIT 1
  `;
  return blockers.length === 0;
}

async function resolveAdmin(shop: string) {
  try {
    const result = await unauthenticated.admin(shop);
    return result?.admin ?? null;
  } catch (e) {
    console.warn(
      "[FlowOutbox] offline admin unavailable:",
      sanitizeError(e instanceof Error ? e.message : String(e)),
    );
    return null;
  }
}

export async function deliverClaimedFlowOutboxEvent(
  row: ClaimedOutboxRow,
  db: DbClient = prisma,
): Promise<{ ok: boolean; status: FlowOutboxStatus; error?: string }> {
  // Ordering: approved waits for earlier submitted
  if (row.kind === "approved") {
    const ready = await priorSubmittedDelivered(row.shop, row.registrationId, row.lifecycleSeq, db);
    if (!ready) {
      // Put back without counting as failure — release lease, keep attempts
      await db.$executeRaw`
        UPDATE "FlowOutbox"
        SET
          status = 'queued',
          attempts = GREATEST(attempts - 1, 0),
          "nextAttemptAt" = NOW() + INTERVAL '15 seconds',
          "leaseOwner" = NULL,
          "leaseExpiresAt" = NULL,
          "dispatchStarted" = false,
          "updatedAt" = NOW()
        WHERE id = ${row.id}
          AND "claimGeneration" = ${row.claimGeneration}
      `;
      return { ok: false, status: "queued", error: "waiting_for_submitted" };
    }
  }

  const admin = await resolveAdmin(row.shop);
  if (!admin) {
    // Bounded retries only (maxAttempts) — never endless; recovers after reauthorization.
    await completeFailedOrRetry(
      row,
      "Missing offline shop session for Flow delivery",
      false,
      db,
    );
    return { ok: false, status: "queued", error: "NO_OFFLINE_SESSION" };
  }

  const registrationBeforeFence = await db.registration.findFirst({
    where: { id: row.registrationId, shop: row.shop },
    select: { id: true },
  });
  if (!registrationBeforeFence) {
    return { ok: false, status: "cancelled", error: "registration_deleted" };
  }

  const fenced = await markDispatchStarted(row.id, row.claimGeneration, db);
  if (!fenced) {
    return { ok: false, status: "sending", error: "stale_claim" };
  }

  // Close the race where merchant/GDPR deletion removes the registration after
  // the claim fence and before Shopify Flow is invoked.
  const registrationStillPresent = await db.registration.findFirst({
    where: { id: row.registrationId, shop: row.shop },
    select: { id: true },
  });
  if (!registrationStillPresent) {
    return { ok: false, status: "cancelled", error: "registration_deleted" };
  }

  const result = await sendFlowTriggerReceive(admin, row.handle, row.payload);
  if (result.ok) {
    await completeDelivered(row, db);
    return { ok: true, status: "delivered" };
  }
  if (result.ambiguous) {
    await completeAmbiguous(row, result.error, db);
    return { ok: false, status: "ambiguous", error: result.error };
  }

  const permanent = isPermanentFlowDeliveryError(result.error);
  const transient = isTransientFlowDeliveryError(result.error);
  await completeFailedOrRetry(row, result.error, permanent || !transient, db);
  return {
    ok: false,
    status: permanent ? "failed" : "queued",
    error: result.error,
  };
}

export type FlowDrainReport = {
  claimed: number;
  delivered: number;
  failed: number;
  ambiguous: number;
  deferred: number;
  leaseOwner: string;
};

/**
 * Bounded drain worker. Safe for Cron and opportunistic admin calls.
 */
export async function runFlowOutboxDrainBatch(args?: {
  shop?: string | null;
  limit?: number;
  concurrency?: number;
  db?: DbClient;
}): Promise<FlowDrainReport> {
  const db = args?.db ?? prisma;
  const leaseOwner = `flow-drain-${randomUUID().slice(0, 10)}`;
  const claimed = await claimDueFlowOutboxEvents({
    shop: args?.shop,
    limit: args?.limit,
    leaseOwner,
    db,
  });

  const report: FlowDrainReport = {
    claimed: claimed.length,
    delivered: 0,
    failed: 0,
    ambiguous: 0,
    deferred: 0,
    leaseOwner,
  };

  const concurrency = Math.max(
    1,
    Math.min(FLOW_OUTBOX_WORKER_CONCURRENCY, args?.concurrency ?? FLOW_OUTBOX_WORKER_CONCURRENCY),
  );

  // Process with limited concurrency while preserving per-registration order:
  // group by registrationId and process groups in parallel, seq order within group.
  const byReg = new Map<string, ClaimedOutboxRow[]>();
  for (const row of claimed) {
    const key = `${row.shop}::${row.registrationId}`;
    const list = byReg.get(key) || [];
    list.push(row);
    byReg.set(key, list);
  }
  for (const list of byReg.values()) {
    list.sort((a, b) => a.lifecycleSeq - b.lifecycleSeq);
  }

  const groups = [...byReg.values()];
  let cursor = 0;

  async function worker() {
    while (cursor < groups.length) {
      const idx = cursor++;
      const group = groups[idx];
      if (!group) break;
      for (const row of group) {
        const res = await deliverClaimedFlowOutboxEvent(row, db);
        if (res.status === "delivered") report.delivered += 1;
        else if (res.status === "ambiguous") report.ambiguous += 1;
        else if (res.status === "failed") report.failed += 1;
        else report.deferred += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, groups.length) }, () => worker()));
  return report;
}

/** Non-blocking best-effort drain after a local transition (storefront-safe). */
export function scheduleFlowOutboxDrainBestEffort(args?: {
  shop?: string | null;
  limit?: number;
}): void {
  scheduleBackgroundTask(
    runFlowOutboxDrainBatch({
      shop: args?.shop,
      limit: args?.limit ?? 5,
      concurrency: 1,
    }),
    (err) => {
      console.warn(
        "[FlowOutbox] opportunistic drain failed:",
        sanitizeError(err instanceof Error ? err.message : String(err)),
      );
    },
  );
}

export async function deleteFlowOutboxForShop(
  shop: string,
  db: DbClient = prisma,
): Promise<number> {
  const shopNorm = normalizeTenantShop(shop);
  const result = await db.$executeRaw`
    DELETE FROM "FlowOutbox" WHERE shop = ${shopNorm}
  `;
  return Number(result) || 0;
}

/**
 * Retention cleanup: scrub/delete old terminal rows. Never touches queued/sending.
 */
export async function runFlowOutboxRetentionCleanup(args?: {
  shop?: string | null;
  batchSize?: number;
  db?: DbClient;
  now?: Date;
}): Promise<{ scrubbed: number; deleted: number }> {
  const db = args?.db ?? prisma;
  const batch = Math.max(1, Math.min(500, args?.batchSize ?? 100));
  const shop = args?.shop ? normalizeTenantShop(args.shop) : null;

  // Scrub payloads on delivered past retention (keep row for dedupe briefly)
  const scrub = shop
    ? await db.$executeRaw`
        UPDATE "FlowOutbox"
        SET
          payload = '{}'::jsonb,
          "payloadScrubbed" = true,
          "updatedAt" = NOW()
        WHERE id IN (
          SELECT id FROM "FlowOutbox"
          WHERE shop = ${shop}
            AND status = 'delivered'
            AND "payloadScrubbed" = false
            AND "deliveredAt" IS NOT NULL
            AND "deliveredAt" < NOW() - (${FLOW_RETENTION_DELIVERED_DAYS} || ' days')::interval
          ORDER BY "deliveredAt" ASC
          LIMIT ${batch}
        )
      `
    : await db.$executeRaw`
        UPDATE "FlowOutbox"
        SET
          payload = '{}'::jsonb,
          "payloadScrubbed" = true,
          "updatedAt" = NOW()
        WHERE id IN (
          SELECT id FROM "FlowOutbox"
          WHERE status = 'delivered'
            AND "payloadScrubbed" = false
            AND "deliveredAt" IS NOT NULL
            AND "deliveredAt" < NOW() - (${FLOW_RETENTION_DELIVERED_DAYS} || ' days')::interval
          ORDER BY "deliveredAt" ASC
          LIMIT ${batch}
        )
      `;

  const del = shop
    ? await db.$executeRaw`
        DELETE FROM "FlowOutbox"
        WHERE id IN (
          SELECT id FROM "FlowOutbox"
          WHERE shop = ${shop}
            AND (
              (status = 'delivered' AND "deliveredAt" < NOW() - ((${FLOW_RETENTION_DELIVERED_DAYS} + 7) || ' days')::interval)
              OR (status = 'failed' AND "updatedAt" < NOW() - (${FLOW_RETENTION_FAILED_DAYS} || ' days')::interval)
              OR (status = 'ambiguous' AND "updatedAt" < NOW() - (${FLOW_RETENTION_AMBIGUOUS_DAYS} || ' days')::interval)
              OR (status = 'cancelled' AND "updatedAt" < NOW() - (${FLOW_RETENTION_FAILED_DAYS} || ' days')::interval)
            )
          ORDER BY "updatedAt" ASC
          LIMIT ${batch}
        )
      `
    : await db.$executeRaw`
        DELETE FROM "FlowOutbox"
        WHERE id IN (
          SELECT id FROM "FlowOutbox"
          WHERE (
            (status = 'delivered' AND "deliveredAt" < NOW() - ((${FLOW_RETENTION_DELIVERED_DAYS} + 7) || ' days')::interval)
            OR (status = 'failed' AND "updatedAt" < NOW() - (${FLOW_RETENTION_FAILED_DAYS} || ' days')::interval)
            OR (status = 'ambiguous' AND "updatedAt" < NOW() - (${FLOW_RETENTION_AMBIGUOUS_DAYS} || ' days')::interval)
            OR (status = 'cancelled' AND "updatedAt" < NOW() - (${FLOW_RETENTION_FAILED_DAYS} || ' days')::interval)
          )
          ORDER BY "updatedAt" ASC
          LIMIT ${batch}
        )
      `;

  return { scrubbed: Number(scrub) || 0, deleted: Number(del) || 0 };
}

export function flowOutboxPayloadFingerprint(payload: FlowTriggerPayload): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
}
