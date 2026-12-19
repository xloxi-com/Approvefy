/**
 * Pure Shopify Flow trigger contracts for Approvefy registration lifecycle.
 * Safe for tests (no DB / Shopify client).
 *
 * Docs: https://shopify.dev/docs/apps/build/flow/triggers/create
 *       https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/flowTriggerReceive
 */

export const SHOPIFY_FLOW_PAYLOAD_MAX_BYTES = 50_000;

export const FLOW_TRIGGER_HANDLES = {
  submitted: "approvefy-registration-submitted",
  approved: "approvefy-registration-approved",
  rejected: "approvefy-registration-rejected",
} as const;

export type FlowTriggerKind = keyof typeof FLOW_TRIGGER_HANDLES;
export type FlowTriggerHandle = (typeof FLOW_TRIGGER_HANDLES)[FlowTriggerKind];

export type FlowApprovalMethod =
  | "storefront_registration"
  | "manual"
  | "automatic"
  | "bulk";

export type FlowRegistrationStatus = "pending" | "approved" | "denied";

export type FlowTriggerPayloadInput = {
  registrationId: string;
  formId?: string | null;
  formName?: string | null;
  formType?: string | null;
  registrationStatus: FlowRegistrationStatus;
  previousStatus?: string | null;
  approvalMethod: FlowApprovalMethod;
  eventId: string;
  eventTimestamp?: string | Date;
  /** Shopify Customer GID or numeric id — only for approved/rejected when known. */
  customerGidOrId?: string | null;
};

/** Keys must match extension TOML `[[settings.fields]] key` values (and customer_id for references). */
export type FlowTriggerPayload = Record<string, string | number>;

export function flowTriggerHandle(kind: FlowTriggerKind): FlowTriggerHandle {
  return FLOW_TRIGGER_HANDLES[kind];
}

/**
 * Transition-specific event identity.
 * Format: flow_<kind>_<registrationId>_s<lifecycleSeq>
 * Retries must reuse the same lifecycleSeq / eventId.
 */
export function buildFlowEventId(
  kind: FlowTriggerKind,
  registrationId: string,
  lifecycleSeq?: number,
): string {
  const id = String(registrationId || "").trim();
  if (!id) return `flow_${kind}_invalid`;
  const seq =
    typeof lifecycleSeq === "number" && Number.isFinite(lifecycleSeq) && lifecycleSeq > 0
      ? Math.floor(lifecycleSeq)
      : null;
  // Legacy (pre-outbox) ids omitted the seq suffix; new durable events always include it.
  if (seq == null) return `flow_${kind}_${id}`;
  return `flow_${kind}_${id}_s${seq}`;
}

/**
 * Extract numeric Shopify customer id for Flow `customer_reference` payload key `customer_id`.
 * Returns null when unavailable — callers must not fabricate IDs.
 */
export function numericCustomerIdFromShopifyId(raw: string | null | undefined): number | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const m = /^gid:\/\/shopify\/Customer\/(\d+)$/i.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function clip(value: unknown, max = 191): string {
  const s = String(value ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function isoTimestamp(value?: string | Date): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "string" && value.trim()) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

export function buildFlowTriggerPayload(
  kind: FlowTriggerKind,
  input: FlowTriggerPayloadInput,
): { ok: true; handle: FlowTriggerHandle; payload: FlowTriggerPayload; bytes: number } | { ok: false; error: string } {
  const registrationId = clip(input.registrationId, 64);
  const eventId = clip(input.eventId || buildFlowEventId(kind, registrationId), 96);
  if (!registrationId || !eventId) {
    return { ok: false, error: "registrationId and eventId are required" };
  }

  const base: FlowTriggerPayload = {
    "Registration ID": registrationId,
    "Form ID": clip(input.formId, 64) || "unknown",
    "Form name": clip(input.formName, 120) || "Registration",
    "Form type": clip(input.formType, 32) || "wholesale",
    "Registration status": clip(input.registrationStatus, 32) || "pending",
    "Approval method": clip(input.approvalMethod, 32) || "manual",
    "Event ID": eventId,
    "Event timestamp": isoTimestamp(input.eventTimestamp),
  };

  if (kind === "approved" || kind === "rejected") {
    base["Previous status"] = clip(input.previousStatus, 32) || "pending";
  }

  // customer_reference is declared only on the approved trigger — require a real numeric id.
  // Rejected registrations may exist before a Shopify customer is created; do not fabricate IDs.
  if (kind === "approved") {
    const customerId = numericCustomerIdFromShopifyId(input.customerGidOrId);
    if (!customerId) {
      return {
        ok: false,
        error: "customer_reference requires a real Shopify customer id for approved triggers",
      };
    }
    base.customer_id = customerId;
  }

  const bytes = Buffer.byteLength(JSON.stringify(base), "utf8");
  if (bytes > SHOPIFY_FLOW_PAYLOAD_MAX_BYTES) {
    return { ok: false, error: `Flow payload exceeds ${SHOPIFY_FLOW_PAYLOAD_MAX_BYTES} bytes (${bytes})` };
  }

  // Defense: never allow secret-looking values in payload strings.
  for (const [k, v] of Object.entries(base)) {
    if (typeof v === "string" && /^(shpat_|shpca_|sb_secret_|eyJ)/i.test(v)) {
      return { ok: false, error: `Refusing to send secret-like value in field ${k}` };
    }
  }

  return {
    ok: true,
    handle: FLOW_TRIGGER_HANDLES[kind],
    payload: base,
    bytes,
  };
}

export function isPermanentFlowDeliveryError(message: string): boolean {
  const m = String(message || "").toLowerCase();
  return (
    /access[_\s-]?denied/.test(m) ||
    /unauthorized/.test(m) ||
    /forbidden/.test(m) ||
    /invalid/.test(m) ||
    /not found/.test(m) ||
    /uninstalled/.test(m) ||
    /no offline/.test(m) ||
    /missing.*(?:offline|session)/.test(m) ||
    /offline.*session/.test(m) ||
    /session.*missing/.test(m) ||
    /payload exceeds/.test(m) ||
    /customer_reference requires/.test(m) ||
    /app is not/.test(m)
  );
}

export function isTransientFlowDeliveryError(message: string): boolean {
  if (isPermanentFlowDeliveryError(message)) return false;
  const m = String(message || "").toLowerCase();
  return (
    /throttl/.test(m) ||
    /rate.?limit/.test(m) ||
    /timeout/.test(m) ||
    /temporar/.test(m) ||
    /503/.test(m) ||
    /502/.test(m) ||
    /504/.test(m) ||
    /econnreset/.test(m) ||
    /fetch failed/.test(m) ||
    /network/.test(m) ||
    /ambiguous/.test(m)
  );
}

/** Audit event types for durable intent / delivery markers (ApprovalAuditLog). */
export function flowQueuedEventType(kind: FlowTriggerKind): string {
  return `flow.queued.${FLOW_TRIGGER_HANDLES[kind]}`;
}

export function flowDeliveredEventType(kind: FlowTriggerKind): string {
  return `flow.delivered.${FLOW_TRIGGER_HANDLES[kind]}`;
}

export function flowFailedEventType(kind: FlowTriggerKind): string {
  return `flow.failed.${FLOW_TRIGGER_HANDLES[kind]}`;
}

export function flowAmbiguousEventType(kind: FlowTriggerKind): string {
  return `flow.ambiguous.${FLOW_TRIGGER_HANDLES[kind]}`;
}
