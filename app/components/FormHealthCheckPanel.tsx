import { useCallback, useEffect, useMemo, useState } from "react";
import {
  overallStatusLabel,
  type FormHealthCheckResult,
  type HealthDiagnostic,
  type HealthSeverity,
} from "../lib/form-health-check";
import { getFormBuilderAdminUiStrings } from "../lib/form-builder-admin-ui-i18n";

export type FormHealthCheckPanelProps = {
  formId: string | null;
  formType: string;
  showProgressBar: boolean;
  draftFields: unknown[];
  isDirty: boolean;
  customerTags: string;
  adminUiLanguage?: string;
  /** When true, mark previous results stale without running. */
  configRevision: number;
  onReviewField?: (fieldKey: string) => void;
  onOpenTestRegistration?: () => void;
};

function severityTone(
  severity: HealthSeverity,
): "success" | "warning" | "critical" | "info" | "neutral" {
  if (severity === "pass") return "success";
  if (severity === "warning") return "warning";
  if (severity === "error") return "critical";
  if (severity === "not_checked") return "info";
  return "neutral";
}

function overallTone(
  status: FormHealthCheckResult["overallStatus"],
): "success" | "warning" | "critical" | "info" {
  if (status === "configuration_errors") return "critical";
  if (status === "needs_attention") return "warning";
  if (status === "not_checked") return "info";
  return "success";
}

export function FormHealthCheckPanel({
  formId,
  formType,
  showProgressBar,
  draftFields,
  isDirty,
  customerTags,
  adminUiLanguage = "en",
  configRevision,
  onReviewField,
  onOpenTestRegistration,
}: FormHealthCheckPanelProps) {
  const ui = useMemo(() => getFormBuilderAdminUiStrings(adminUiLanguage), [adminUiLanguage]);
  const [source, setSource] = useState<"draft" | "saved">(isDirty ? "draft" : formId ? "saved" : "draft");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FormHealthCheckResult | null>(null);
  const [resultRevision, setResultRevision] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);

  const stale = result != null && resultRevision != null && resultRevision !== configRevision;

  useEffect(() => {
    setSource(isDirty ? "draft" : formId ? "saved" : "draft");
  }, [isDirty, formId]);

  const runCheck = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        source,
        formId: formId || undefined,
        formType,
        showProgressBar,
        customerTags: customerTags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      };
      if (source === "draft") {
        payload.fields = draftFields;
      }
      const res = await fetch("/app/api/form-health-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        result?: FormHealthCheckResult;
      };
      if (!res.ok || !data.result) {
        setError(data.error || ui.healthCheckFailed);
        setResult(null);
        setResultRevision(null);
      } else {
        setResult(data.result);
        setResultRevision(configRevision);
        setExpanded(true);
      }
    } catch {
      setError(ui.healthCheckFailed);
      setResult(null);
      setResultRevision(null);
    } finally {
      setRunning(false);
    }
  }, [
    source,
    formId,
    formType,
    showProgressBar,
    customerTags,
    draftFields,
    configRevision,
    ui.healthCheckFailed,
  ]);

  const importantBanner =
    result && !stale && result.counts.error > 0
      ? "critical"
      : result && !stale && result.counts.warning > 0
        ? "warning"
        : null;

  const visibleDiagnostics: HealthDiagnostic[] = useMemo(() => {
    if (!result) return [];
    // Prefer actionable issues first; keep passes collapsed unless expanded details.
    const issues = result.diagnostics.filter((d) =>
      ["error", "warning", "not_checked"].includes(d.severity),
    );
    if (expanded) {
      return [...issues, ...result.diagnostics.filter((d) => d.severity === "pass" || d.severity === "not_applicable")];
    }
    return issues.slice(0, 12);
  }, [result, expanded]);

  return (
    <s-section heading={ui.formHealth}>
      <s-stack gap="small">
        <s-stack gap="small-200">
          <s-button-group gap="none" accessibilityLabel={ui.formHealth}>
            <s-button
              slot="secondary-actions"
              variant={source === "draft" ? "primary" : "secondary"}
              disabled={!isDirty && !!formId}
              onClick={() => setSource("draft")}
            >
              {ui.testUnsavedDraft}
            </s-button>
            <s-button
              slot="secondary-actions"
              variant={source === "saved" ? "primary" : "secondary"}
              disabled={!formId}
              onClick={() => setSource("saved")}
            >
              {ui.testLastSaved}
            </s-button>
          </s-button-group>
          <s-button
            variant="secondary"
            type="button"
            disabled={running}
            onClick={() => void runCheck()}
          >
            {running ? ui.healthChecking : result ? ui.healthRecheck : ui.healthCheck}
          </s-button>
        </s-stack>

        {error ? (
          <s-banner tone="critical">
            <s-paragraph>{error}</s-paragraph>
          </s-banner>
        ) : null}

        {stale ? (
          <s-banner tone="warning">
            <s-paragraph>{ui.healthStale}</s-paragraph>
          </s-banner>
        ) : null}

        {result && !stale && importantBanner ? (
          <s-banner tone={importantBanner}>
            <s-paragraph>
              {overallStatusLabel(result.overallStatus)} — {result.counts.error}{" "}
              {ui.healthErrors}, {result.counts.warning} {ui.healthWarnings}.
            </s-paragraph>
          </s-banner>
        ) : null}

        {result ? (
          <div role="status" aria-live="polite">
          <s-stack gap="small">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-badge tone={overallTone(result.overallStatus)}>
                {overallStatusLabel(result.overallStatus)}
              </s-badge>
              <s-text color="subdued">
                {result.source === "draft" ? ui.testModeDraftNote : ui.testModeSavedNote}
              </s-text>
            </s-stack>
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-text>
                {ui.healthPassed}: {result.counts.pass}
              </s-text>
              <s-text>
                {ui.healthWarnings}: {result.counts.warning}
              </s-text>
              <s-text>
                {ui.healthErrors}: {result.counts.error}
              </s-text>
              <s-text>
                {ui.healthNotChecked}: {result.counts.not_checked}
              </s-text>
            </s-stack>

            <s-button variant="tertiary" onClick={() => setExpanded((v) => !v)}>
              {expanded ? ui.healthHideDetails : ui.healthShowDetails}
            </s-button>

            {visibleDiagnostics.map((d) => (
              <s-stack key={d.id} gap="none">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-badge tone={severityTone(d.severity)}>{d.severity}</s-badge>
                  <s-text type="strong">{d.message}</s-text>
                </s-stack>
                {d.resolution ? (
                  <s-paragraph color="subdued">{d.resolution}</s-paragraph>
                ) : null}
                {d.fieldKey && onReviewField ? (
                  <s-button
                    variant="tertiary"
                    onClick={() => onReviewField(d.fieldKey!)}
                  >
                    {ui.healthReviewField}
                  </s-button>
                ) : null}
              </s-stack>
            ))}

            {onOpenTestRegistration ? (
              <s-button variant="secondary" onClick={onOpenTestRegistration}>
                {ui.healthOpenTestRegistration}
              </s-button>
            ) : null}
          </s-stack>
          </div>
        ) : (
          <s-paragraph color="subdued">{ui.healthEmpty}</s-paragraph>
        )}
      </s-stack>
    </s-section>
  );
}
