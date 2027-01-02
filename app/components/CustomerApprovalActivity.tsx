import { useMemo, useState } from "react";
import type { CustomerDetailUiStrings } from "../lib/customer-detail-admin-ui-i18n";
import {
  MEANINGFUL_ACTIVITY_PREVIEW_LIMIT,
  buildMeaningfulActivityEvents,
  buildTechnicalActivityEvents,
  type ApprovalActivityLog,
  type ApprovalActivityPersistedState,
  type MeaningfulActivityKind,
} from "../lib/customer-approval-activity";
import { DATE_TIME_DEFAULT, formatDateForRender, useHydrated } from "../lib/hydration-safe-date";

function labelForKind(kind: MeaningfulActivityKind, ui: CustomerDetailUiStrings): string {
  switch (kind) {
    case "registration_submitted":
      return ui.activityRegistrationSubmitted;
    case "customer_approved":
      return ui.activityCustomerApproved;
    case "customer_rejected":
      return ui.activityCustomerRejected;
    case "approval_failed":
      return ui.activityApprovalFailed;
    case "manual_review_required":
      return ui.activityManualReviewRequired;
    case "approval_revoked":
      return ui.activityApprovalRevoked;
    case "sync_completed":
      return ui.activitySyncCompleted;
    case "sync_failed":
      return ui.activitySyncFailed;
    case "revocation_failed":
      return ui.activityRevocationFailed;
    case "flow_failed":
      return ui.activityFlowFailed;
    case "notification_failed":
      return ui.activityNotificationFailed;
  }
}

function formatActivityTimestamp(iso: string, language: string, hydrated: boolean): string {
  return formatDateForRender(iso, hydrated, DATE_TIME_DEFAULT, language || undefined) ?? iso;
}

function diagnosticLine(log: ApprovalActivityLog): string {
  const parts = [log.outcome];
  if (log.previousState || log.newState) {
    parts.push(
      `${(log.previousState || "—").replace(/_/g, " ")} → ${(log.newState || "—").replace(/_/g, " ")}`,
    );
  }
  if (log.errorCode) parts.push(log.errorCode);
  if (log.actorType) parts.push(String(log.actorType).replace(/_/g, " "));
  return parts.filter(Boolean).join(" · ");
}

export function CustomerApprovalActivity({
  logs,
  ui,
  language,
  persisted,
}: {
  logs: ApprovalActivityLog[];
  ui: CustomerDetailUiStrings;
  language: string;
  persisted: ApprovalActivityPersistedState;
}) {
  const hydrated = useHydrated();
  const [showAllMeaningful, setShowAllMeaningful] = useState(false);
  const [showTechnical, setShowTechnical] = useState(false);
  const meaningful = useMemo(
    () => buildMeaningfulActivityEvents(logs, persisted),
    [logs, persisted],
  );
  const technical = useMemo(() => buildTechnicalActivityEvents(logs), [logs]);
  const visibleMeaningful = showAllMeaningful
    ? meaningful
    : meaningful.slice(0, MEANINGFUL_ACTIVITY_PREVIEW_LIMIT);

  if (!logs.length) return null;

  return (
    <s-section>
      <s-stack gap="small">
        <s-heading>{ui.approvalActivity}</s-heading>
        {visibleMeaningful.length === 0 ? (
          <s-text color="subdued">{ui.activityNoMeaningfulEvents}</s-text>
        ) : (
          <s-stack gap="small-200">
            {visibleMeaningful.map((event) => (
              <s-stack
                key={event.id}
                direction="inline"
                gap="small-200"
                alignItems="start"
              >
                <s-icon type={event.icon} tone={event.tone} size="small" />
                <s-stack gap="small-400">
                  <s-text type="strong">{labelForKind(event.kind, ui)}</s-text>
                  <s-text color="subdued">
                    {formatActivityTimestamp(event.createdAt, language, hydrated)}
                  </s-text>
                </s-stack>
              </s-stack>
            ))}
          </s-stack>
        )}
        {meaningful.length > MEANINGFUL_ACTIVITY_PREVIEW_LIMIT ? (
          <s-button
            type="button"
            variant="tertiary"
            onClick={() => setShowAllMeaningful((open) => !open)}
          >
            {showAllMeaningful ? ui.activityShowLess : ui.activityViewMore}
          </s-button>
        ) : null}
        <s-button
          type="button"
          variant="tertiary"
          icon={showTechnical ? "chevron-up" : "chevron-down"}
          accessibilityLabel={ui.activityViewTechnical}
          onClick={() => setShowTechnical((open) => !open)}
        >
          {ui.activityViewTechnical}
        </s-button>
        {showTechnical ? (
          <s-stack gap="small-200">
            {technical.map((log) => (
              <s-stack key={log.id} gap="small-400">
                <s-text type="strong">{log.eventType.replace(/[._]/g, " ")}</s-text>
                <s-text color="subdued">{diagnosticLine(log)}</s-text>
                <s-text color="subdued">
                  {formatActivityTimestamp(log.createdAt, language, hydrated)}
                </s-text>
              </s-stack>
            ))}
          </s-stack>
        ) : null}
      </s-stack>
    </s-section>
  );
}
