/**
 * Shopify Flow trigger delivery for Approvefy registration lifecycle.
 *
 * Delivery uses Admin GraphQL `flowTriggerReceive` (API 2026-10).
 * Durability (no new migration): ApprovalAuditLog markers
 *   flow.queued.* → attempt delivery → flow.delivered.* | flow.failed.* | flow.ambiguous.*
 * Idempotent on (shop, eventId=operationId, eventType).
 *
 * Failures never throw to business callers. Storefront paths only enqueue (non-blocking).
 *
 * Docs:
 * https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/flowTriggerReceive
 * https://shopify.dev/docs/apps/build/flow/triggers/create
 */

import prisma from "../db.server";
import { scheduleBackgroundTask } from "./background-task.server";
import {
  appendApprovalAuditLog,
  type AuditActorType,
} from "./approval-audit.server";
import { normalizeTenantShop } from "./b2b-persistence.server";
import { unauthenticated } from "../shopify.server";
import {
  buildFlowEventId,
  buildFlowTriggerPayload,
  flowAmbiguousEventType,
  flowDeliveredEventType,
  flowFailedEventType,
  flowQueuedEventType,
  isPermanentFlowDeliveryError,
  isTransientFlowDeliveryError,
  type FlowApprovalMethod,
  type FlowRegistrationStatus,
  type FlowTriggerKind,
  type FlowTriggerPayload,
  type FlowTriggerPayloadInput,
} from "./shopify-flow-triggers";
import { sendFlowTriggerReceive } from "./shopify-flow-delivery.server";

export { sendFlowTriggerReceive };

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export type FlowEnqueueInput = {
  shop: string;
  kind: FlowTriggerKind;
  registrationId: string;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  registrationStatus: FlowRegistrationStatus;
  previousStatus?: string | null;
  approvalMethod: FlowApprovalMethod;
  customerGidOrId?: string | null;
  actorType?: AuditActorType;
  actorId?: string | null;
  /** When true, attempt delivery inline (admin paths). Storefront should leave false. */
  deliverInline?: boolean;
  /**
   * Queue durable audit marker only — do not schedule/network yet.
   * Used for auto-approve so submitted can be delivered before approved.
   */
  deferDelivery?: boolean;
  /**
   * When scheduling approved (automatic), deliver submitted for the same
   * registration first (explicit ordering).
   */
  awaitPriorSubmitted?: boolean;
  /** Optional pre-resolved Admin client (authenticated request). */
  admin?: AdminGraphqlClient | null;
};

export type FlowDeliveryResult =
  | { ok: true; handle: string; eventId: string; skipped?: boolean; bytes?: number }
  | {
      ok: false;
      eventId: string;
      error: string;
      permanent?: boolean;
      ambiguous?: boolean;
    };

const MAX_INLINE_RETRIES = 2;

function sanitizeFlowLog(message: string): string {
  return String(message || "")
    .replace(/shpat_[a-zA-Z0-9]+/gi, "[REDACTED]")
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[REDACTED]")
    .slice(0, 400);
}

async function hasAuditEvent(
  shop: string,
  operationId: string,
  eventType: string,
): Promise<boolean> {
  const row = await prisma.approvalAuditLog.findUnique({
    where: {
      shop_operationId_eventType: { shop, operationId, eventType },
    },
    select: { id: true },
  });
  return Boolean(row);
}

async function resolveAdminForShop(
  shop: string,
  admin?: AdminGraphqlClient | null,
): Promise<AdminGraphqlClient | null> {
  if (admin) return admin;
  try {
    const result = await unauthenticated.admin(shop);
    return result?.admin ?? null;
  } catch (e) {
    console.warn(
      "[ShopifyFlow] offline admin unavailable:",
      sanitizeFlowLog(e instanceof Error ? e.message : String(e)),
    );
    return null;
  }
}

/**
 * Persist idempotent queued marker, then optionally deliver.
 * Never throws. Safe after successful business transitions only.
 */
export async function enqueueShopifyFlowTrigger(
  input: FlowEnqueueInput,
): Promise<FlowDeliveryResult> {
  const shop = normalizeTenantShop(input.shop);
  const eventId = buildFlowEventId(input.kind, input.registrationId);
  const payloadInput: FlowTriggerPayloadInput = {
    registrationId: input.registrationId,
    formId: input.formId,
    formName: input.formName,
    formType: input.formType,
    registrationStatus: input.registrationStatus,
    previousStatus: input.previousStatus,
    approvalMethod: input.approvalMethod,
    eventId,
    customerGidOrId: input.customerGidOrId,
  };

  const built = buildFlowTriggerPayload(input.kind, payloadInput);
  if (!built.ok) {
    return { ok: false, eventId, error: built.error, permanent: true };
  }

  if (await hasAuditEvent(shop, eventId, flowDeliveredEventType(input.kind))) {
    return { ok: true, handle: built.handle, eventId, skipped: true, bytes: built.bytes };
  }

  try {
    await appendApprovalAuditLog({
      shop,
      registrationId: input.registrationId,
      operationId: eventId,
      eventType: flowQueuedEventType(input.kind),
      previousState: input.previousStatus ?? null,
      newState: input.registrationStatus,
      outcome: "started",
      actorType: input.actorType ?? "system",
      actorId: input.actorId ?? null,
      metadata: {
        handle: built.handle,
        approvalMethod: input.approvalMethod,
        formId: input.formId ?? null,
        formType: input.formType ?? null,
        bytes: built.bytes,
      },
    });
  } catch (e) {
    // Unique violation / race: another worker already queued — continue to deliver.
    console.warn(
      "[ShopifyFlow] queue marker:",
      sanitizeFlowLog(e instanceof Error ? e.message : String(e)),
    );
  }

  if (input.deferDelivery) {
    return { ok: true, handle: built.handle, eventId, bytes: built.bytes };
  }

  if (!input.deliverInline) {
    // Non-blocking delivery for storefront / background paths.
    scheduleShopifyFlowDelivery({
      shop,
      kind: input.kind,
      eventId,
      handle: built.handle,
      payload: built.payload,
      registrationId: input.registrationId,
      actorType: input.actorType,
      actorId: input.actorId,
      admin: input.admin,
      awaitPriorSubmitted: input.awaitPriorSubmitted === true,
      formId: input.formId,
      formName: input.formName,
      formType: input.formType,
      previousStatus: input.previousStatus,
      approvalMethod: input.approvalMethod,
    });
    return { ok: true, handle: built.handle, eventId, bytes: built.bytes };
  }

  if (input.awaitPriorSubmitted) {
    await deliverPriorSubmittedIfQueued({
      shop,
      registrationId: input.registrationId,
      formId: input.formId,
      formName: input.formName,
      formType: input.formType,
      actorType: input.actorType,
      actorId: input.actorId,
      admin: input.admin,
    });
  }

  return deliverShopifyFlowTrigger({
    shop,
    kind: input.kind,
    eventId,
    handle: built.handle,
    payload: built.payload,
    registrationId: input.registrationId,
    actorType: input.actorType,
    actorId: input.actorId,
    admin: input.admin,
  });
}

export async function deliverShopifyFlowTrigger(args: {
  shop: string;
  kind: FlowTriggerKind;
  eventId: string;
  handle: string;
  payload: FlowTriggerPayload;
  registrationId: string;
  actorType?: AuditActorType;
  actorId?: string | null;
  admin?: AdminGraphqlClient | null;
}): Promise<FlowDeliveryResult> {
  const shop = normalizeTenantShop(args.shop);
  if (await hasAuditEvent(shop, args.eventId, flowDeliveredEventType(args.kind))) {
    return { ok: true, handle: args.handle, eventId: args.eventId, skipped: true };
  }

  const admin = await resolveAdminForShop(shop, args.admin);
  if (!admin) {
    await appendApprovalAuditLog({
      shop,
      registrationId: args.registrationId,
      operationId: args.eventId,
      eventType: flowFailedEventType(args.kind),
      outcome: "failed",
      errorCode: "NO_OFFLINE_SESSION",
      actorType: args.actorType ?? "system",
      actorId: args.actorId ?? null,
      metadata: { handle: args.handle },
    }).catch(() => {});
    return {
      ok: false,
      eventId: args.eventId,
      error: "Missing offline shop session for Flow delivery",
      permanent: true,
    };
  }

  let lastError = "unknown";
  let ambiguous = false;
  for (let attempt = 0; attempt <= MAX_INLINE_RETRIES; attempt++) {
    const result = await sendFlowTriggerReceive(admin, args.handle, args.payload);
    if (result.ok) {
      await appendApprovalAuditLog({
        shop,
        registrationId: args.registrationId,
        operationId: args.eventId,
        eventType: flowDeliveredEventType(args.kind),
        outcome: "succeeded",
        actorType: args.actorType ?? "system",
        actorId: args.actorId ?? null,
        metadata: { handle: args.handle, attempt },
      }).catch(() => {});
      return { ok: true, handle: args.handle, eventId: args.eventId };
    }
    lastError = result.error;
    ambiguous = result.ambiguous === true;
    if (ambiguous) {
      await appendApprovalAuditLog({
        shop,
        registrationId: args.registrationId,
        operationId: args.eventId,
        eventType: flowAmbiguousEventType(args.kind),
        outcome: "partial",
        errorCode: "AMBIGUOUS_DELIVERY",
        actorType: args.actorType ?? "system",
        actorId: args.actorId ?? null,
        metadata: { handle: args.handle, attempt, error: lastError },
      }).catch(() => {});
      // Stop retries after ambiguous accept — Shopify may have started the workflow.
      return {
        ok: false,
        eventId: args.eventId,
        error: lastError,
        ambiguous: true,
        permanent: false,
      };
    }
    if (isPermanentFlowDeliveryError(lastError) || !isTransientFlowDeliveryError(lastError)) {
      break;
    }
    await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
  }

  await appendApprovalAuditLog({
    shop,
    registrationId: args.registrationId,
    operationId: args.eventId,
    eventType: flowFailedEventType(args.kind),
    outcome: "failed",
    errorCode: isPermanentFlowDeliveryError(lastError) ? "PERMANENT" : "TRANSIENT_EXHAUSTED",
    actorType: args.actorType ?? "system",
    actorId: args.actorId ?? null,
    metadata: { handle: args.handle, error: lastError },
  }).catch(() => {});

  return {
    ok: false,
    eventId: args.eventId,
    error: lastError,
    permanent: isPermanentFlowDeliveryError(lastError),
  };
}

export function scheduleShopifyFlowDelivery(args: {
  shop: string;
  kind: FlowTriggerKind;
  eventId: string;
  handle: string;
  payload: FlowTriggerPayload;
  registrationId: string;
  actorType?: AuditActorType;
  actorId?: string | null;
  admin?: AdminGraphqlClient | null;
  awaitPriorSubmitted?: boolean;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  previousStatus?: string | null;
  approvalMethod?: FlowApprovalMethod;
}): void {
  scheduleBackgroundTask(
    (async () => {
      if (args.awaitPriorSubmitted) {
        await deliverPriorSubmittedIfQueued({
          shop: args.shop,
          registrationId: args.registrationId,
          formId: args.formId,
          formName: args.formName,
          formType: args.formType,
          actorType: args.actorType,
          actorId: args.actorId,
          admin: args.admin,
        });
      }
      await deliverShopifyFlowTrigger(args);
    })(),
    (err) => {
      console.warn(
        "[ShopifyFlow] background delivery failed:",
        sanitizeFlowLog(err instanceof Error ? err.message : String(err)),
      );
    },
  );
}

/**
 * Deliver a previously queued "submitted" event (idempotent) before approved.
 * Used for automatic approval ordering: submitted → approved.
 */
export async function deliverPriorSubmittedIfQueued(args: {
  shop: string;
  registrationId: string;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  actorType?: AuditActorType;
  actorId?: string | null;
  admin?: AdminGraphqlClient | null;
}): Promise<void> {
  const shop = normalizeTenantShop(args.shop);
  const eventId = buildFlowEventId("submitted", args.registrationId);
  if (await hasAuditEvent(shop, eventId, flowDeliveredEventType("submitted"))) return;
  if (!(await hasAuditEvent(shop, eventId, flowQueuedEventType("submitted")))) return;

  const built = buildFlowTriggerPayload("submitted", {
    registrationId: args.registrationId,
    formId: args.formId,
    formName: args.formName,
    formType: args.formType,
    registrationStatus: "pending",
    approvalMethod: "storefront_registration",
    eventId,
  });
  if (!built.ok) return;

  await deliverShopifyFlowTrigger({
    shop,
    kind: "submitted",
    eventId,
    handle: built.handle,
    payload: built.payload,
    registrationId: args.registrationId,
    actorType: args.actorType,
    actorId: args.actorId,
    admin: args.admin,
  });
}

/** Kick deferred submitted delivery when auto-approve did not run or failed. */
export function scheduleDeferredSubmittedDelivery(args: {
  shop: string;
  registrationId: string;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  actorType?: AuditActorType;
  actorId?: string | null;
  admin?: AdminGraphqlClient | null;
}): void {
  scheduleBackgroundTask(deliverPriorSubmittedIfQueued(args), (err) => {
    console.warn(
      "[ShopifyFlow] deferred submitted delivery failed:",
      sanitizeFlowLog(err instanceof Error ? err.message : String(err)),
    );
  });
}

/**
 * Safe lifecycle emission after successful business transitions.
 * Never throws to callers.
 */
export async function emitRegistrationFlowEvent(input: {
  shop: string;
  kind: FlowTriggerKind;
  registrationId: string;
  customData?: unknown;
  registrationStatus: FlowRegistrationStatus;
  previousStatus?: string | null;
  approvalMethod: FlowApprovalMethod;
  customerGidOrId?: string | null;
  actorType?: AuditActorType;
  actorId?: string | null;
  deliverInline?: boolean;
  deferDelivery?: boolean;
  awaitPriorSubmitted?: boolean;
  admin?: AdminGraphqlClient | null;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
}): Promise<FlowDeliveryResult | null> {
  try {
    const form =
      input.formId || input.formName || input.formType
        ? {
            formId: input.formId ?? null,
            formName: input.formName ?? null,
            formType: input.formType ?? null,
          }
        : await loadFlowFormContext(input.shop, input.customData);
    return await enqueueShopifyFlowTrigger({
      shop: input.shop,
      kind: input.kind,
      registrationId: input.registrationId,
      formId: form.formId,
      formName: form.formName,
      formType: form.formType,
      registrationStatus: input.registrationStatus,
      previousStatus: input.previousStatus,
      approvalMethod: input.approvalMethod,
      customerGidOrId: input.customerGidOrId,
      actorType: input.actorType,
      actorId: input.actorId,
      deliverInline: input.deliverInline,
      deferDelivery: input.deferDelivery,
      awaitPriorSubmitted: input.awaitPriorSubmitted,
      admin: input.admin,
    });
  } catch (e) {
    console.warn(
      "[ShopifyFlow] emit failed:",
      sanitizeFlowLog(e instanceof Error ? e.message : String(e)),
    );
    return null;
  }
}

/** Load form metadata for Flow payloads without PII. */
export async function loadFlowFormContext(
  shop: string,
  customData: unknown,
): Promise<{ formId: string | null; formName: string | null; formType: string | null }> {
  const shopNorm = normalizeTenantShop(shop);
  let formId: string | null = null;
  if (customData && typeof customData === "object" && !Array.isArray(customData)) {
    const o = customData as Record<string, unknown>;
    if (typeof o.formId === "string" && o.formId.trim()) formId = o.formId.trim();
    else if (typeof o.form_id === "string" && o.form_id.trim()) formId = o.form_id.trim();
  }
  if (formId) {
    const form = await prisma.formConfig.findFirst({
      where: { id: formId, shop: shopNorm },
      select: { id: true, name: true, formType: true },
    });
    if (form) {
      return { formId: form.id, formName: form.name, formType: form.formType };
    }
  }
  const fallback = await prisma.formConfig.findFirst({
    where: { shop: shopNorm, enabled: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true, name: true, formType: true },
  });
  return {
    formId: fallback?.id ?? null,
    formName: fallback?.name ?? null,
    formType: fallback?.formType ?? null,
  };
}
