/**
 * Presentation-only mapping for customer approval activity.
 * Stored audit rows are never mutated; filtering and grouping happen in memory.
 */

export const MEANINGFUL_ACTIVITY_PREVIEW_LIMIT = 5;
export const CUSTOMER_ACTIVITY_AUDIT_FETCH_LIMIT = 50;

export type ApprovalActivityLog = {
  id: string;
  eventType: string;
  previousState: string | null;
  newState: string | null;
  outcome: string;
  errorCode: string | null;
  actorType: string;
  createdAt: string;
  operationId?: string | null;
};

export type ApprovalActivityPersistedState = {
  status?: string | null;
  approvalState?: string | null;
  approvalVerifiedAt?: string | null;
  grantSyncStatus?: string | null;
  checkoutGrantSynced?: boolean | null;
};

export type MeaningfulActivityKind =
  | "registration_submitted"
  | "customer_approved"
  | "customer_rejected"
  | "approval_failed"
  | "manual_review_required"
  | "approval_revoked"
  | "sync_completed"
  | "sync_failed"
  | "revocation_failed"
  | "flow_failed"
  | "notification_failed";

export type MeaningfulActivityEvent = {
  id: string;
  kind: MeaningfulActivityKind;
  createdAt: string;
  tone: "success" | "critical" | "warning" | "info" | "neutral";
  icon:
    | "check-circle"
    | "x-circle"
    | "alert-triangle"
    | "alert-circle"
    | "clock"
    | "refresh"
    | "undo";
};

export type TechnicalActivityEvent = ApprovalActivityLog;

const APPROVED_PREVIOUS_STATES = new Set([
  "approved",
  "verified_approved",
  "grant_sync_pending",
  "verification_in_progress",
  "approval_in_progress",
  "recoverable_failure",
  "permanent_failure",
]);

function sortNewestFirst<T extends { createdAt: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const delta = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    return Number.isFinite(delta) ? delta : 0;
  });
}

export function isShopifySyncCurrentlyVerified(
  state: ApprovalActivityPersistedState | null | undefined,
): boolean {
  if (!state) return false;
  const approvalState = String(state.approvalState || "").trim();
  const verifiedAt = String(state.approvalVerifiedAt || "").trim();
  const grantSynced =
    state.grantSyncStatus === "synced" || state.checkoutGrantSynced === true;
  return approvalState === "verified_approved" && Boolean(verifiedAt) && grantSynced;
}

function startedStateForOperation(
  logs: ApprovalActivityLog[],
  operationId: string | null | undefined,
  startedEventType: string,
): string | null {
  if (!operationId) return null;
  const started = logs.find(
    (row) => row.operationId === operationId && row.eventType === startedEventType,
  );
  return started?.previousState ?? null;
}

function classifyRevocationCompleted(
  log: ApprovalActivityLog,
  logs: ApprovalActivityLog[],
): MeaningfulActivityKind {
  const previous = startedStateForOperation(logs, log.operationId, "revocation.started");
  if (previous && APPROVED_PREVIOUS_STATES.has(previous)) {
    return "approval_revoked";
  }
  if (previous === "pending" || previous === "registration_pending") {
    return "customer_rejected";
  }
  // Fallback when the started event is unavailable: approved history implies revocation.
  const hadApproval = logs.some(
    (row) =>
      row.eventType === "approval.completed" ||
      (row.eventType === "approval.grant_outbox_recovered" && row.outcome === "succeeded"),
  );
  return hadApproval ? "approval_revoked" : "customer_rejected";
}

function classifyLog(
  log: ApprovalActivityLog,
  logs: ApprovalActivityLog[],
  persisted: ApprovalActivityPersistedState | null | undefined,
): MeaningfulActivityKind | null {
  const eventType = String(log.eventType || "");
  const outcome = String(log.outcome || "");
  const newState = String(log.newState || "");

  if (eventType === "registration.submitted" && outcome !== "failed") {
    return "registration_submitted";
  }
  if (eventType === "approval.completed" && outcome === "succeeded") {
    return "customer_approved";
  }
  if (eventType === "approval.failed") {
    return newState === "manual_review_required"
      ? "manual_review_required"
      : "approval_failed";
  }
  if (eventType === "revocation.completed" && outcome === "succeeded") {
    return classifyRevocationCompleted(log, logs);
  }
  if (eventType === "revocation.failed") {
    return "revocation_failed";
  }
  if (eventType === "reconciliation.verified" && outcome === "succeeded") {
    return isShopifySyncCurrentlyVerified(persisted) ? "sync_completed" : null;
  }
  if (eventType === "reconciliation.drift_detected") {
    return newState === "manual_review_required"
      ? "manual_review_required"
      : "sync_failed";
  }
  if (eventType === "approval.grant_compensation_failed") {
    return "sync_failed";
  }
  if (eventType === "approval.grant_outbox_recovered" && outcome === "succeeded") {
    const hasVerifiedEvent = logs.some(
      (row) => row.eventType === "reconciliation.verified" && row.outcome === "succeeded",
    );
    const hasCompleted = logs.some(
      (row) => row.eventType === "approval.completed" && row.outcome === "succeeded",
    );
    if (isShopifySyncCurrentlyVerified(persisted) && !hasVerifiedEvent && !hasCompleted) {
      return "customer_approved";
    }
    return null;
  }
  if (eventType.startsWith("flow.failed.") || eventType.startsWith("flow.ambiguous.")) {
    return "flow_failed";
  }
  if (eventType.startsWith("notification.") && outcome === "failed") {
    return "notification_failed";
  }
  return null;
}

function presentationForKind(kind: MeaningfulActivityKind): Pick<
  MeaningfulActivityEvent,
  "tone" | "icon"
> {
  switch (kind) {
    case "customer_approved":
    case "sync_completed":
      return { tone: "success", icon: "check-circle" };
    case "customer_rejected":
    case "approval_revoked":
      return { tone: "neutral", icon: kind === "approval_revoked" ? "undo" : "x-circle" };
    case "manual_review_required":
      return { tone: "warning", icon: "alert-triangle" };
    case "registration_submitted":
      return { tone: "info", icon: "clock" };
    default:
      return { tone: "critical", icon: "alert-circle" };
  }
}

export function buildMeaningfulActivityEvents(
  logs: ApprovalActivityLog[],
  persisted?: ApprovalActivityPersistedState | null,
): MeaningfulActivityEvent[] {
  const newestFirst = sortNewestFirst(logs);
  const mapped: MeaningfulActivityEvent[] = [];
  for (const log of newestFirst) {
    const kind = classifyLog(log, newestFirst, persisted);
    if (!kind) continue;
    const previous = mapped[mapped.length - 1];
    if (previous && previous.kind === kind) continue;
    mapped.push({
      id: log.id,
      kind,
      createdAt: log.createdAt,
      ...presentationForKind(kind),
    });
  }
  return mapped;
}

export function buildTechnicalActivityEvents(
  logs: ApprovalActivityLog[],
): TechnicalActivityEvent[] {
  return sortNewestFirst(logs);
}

export function isTechnicalActivityEvent(eventType: string): boolean {
  const value = String(eventType || "");
  return (
    value.startsWith("flow.queued.") ||
    value.startsWith("flow.delivered.") ||
    value === "approval.started" ||
    value === "approval.grant_outbox_committed" ||
    value === "approval.grant_outbox_recovered" ||
    value === "approval.stale_grant_blocked" ||
    value === "approval.fenced_abort" ||
    value === "approval.grant_compensated" ||
    value === "revocation.started" ||
    value === "automatic_approval_rules_evaluated" ||
    value.startsWith("notification.")
  );
}
