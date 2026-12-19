import { useCallback, useMemo, useState } from "react";
import { SettingsSectionCard } from "./SettingsSectionCard";
import { getFormBuilderAdminUiStrings } from "../lib/form-builder-admin-ui-i18n";
import type { FormConfigDiffItem } from "../lib/form-config-revision-snapshot";

type RevisionListItem = {
  id: string;
  version: number;
  createdAt: string;
  changeSource: string;
  changeSummary: string | null;
  isCurrent: boolean;
  restoredFromVersion: number | null;
};

export type FormVersionHistoryPanelProps = {
  formId: string | null;
  isDirty: boolean;
  adminUiLanguage?: string;
  onRestoreDraft: (draft: {
    revisionId: string;
    version: number;
    name: string;
    formType: string;
    showProgressBar: boolean;
    storefrontHeading: string;
    storefrontDescription: string;
    storefrontSubmitButtonText: string;
    customerTags: string;
    fields: unknown[];
  }) => void;
};

function formatWhen(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale || "en", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function FormVersionHistoryPanel({
  formId,
  isDirty,
  adminUiLanguage = "en",
  onRestoreDraft,
}: FormVersionHistoryPanelProps) {
  const ui = useMemo(() => getFormBuilderAdminUiStrings(adminUiLanguage), [adminUiLanguage]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<RevisionListItem[]>([]);
  const [currentVersion, setCurrentVersion] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [preview, setPreview] = useState<{
    version: number;
    summary: string | null;
    snapshot: Record<string, unknown>;
  } | null>(null);
  const [compare, setCompare] = useState<{
    summary: string;
    items: FormConfigDiffItem[];
    truncated: boolean;
    leftVersion: number;
    rightVersion: number;
  } | null>(null);
  const [compareLeftId, setCompareLeftId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadHistory = useCallback(
    async (cursor?: number | null, append = false) => {
      if (!formId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/app/api/form-version-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            intent: "list",
            formId,
            cursor: cursor ?? undefined,
            limit: 10,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          items?: RevisionListItem[];
          currentVersion?: number | null;
          nextCursor?: number | null;
        };
        if (!res.ok || data.ok === false) {
          setError(data.error || ui.versionHistoryFailed);
          return;
        }
        setCurrentVersion(data.currentVersion ?? null);
        setNextCursor(data.nextCursor ?? null);
        setItems((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
      } catch {
        setError(ui.versionHistoryFailed);
      } finally {
        setLoading(false);
      }
    },
    [formId, ui.versionHistoryFailed],
  );

  const openPanel = useCallback(() => {
    setOpen(true);
    setPreview(null);
    setCompare(null);
    setCompareLeftId(null);
    void loadHistory(null, false);
  }, [loadHistory]);

  const handlePreview = useCallback(
    async (revisionId: string) => {
      if (!formId) return;
      setBusyId(revisionId);
      setError(null);
      try {
        const res = await fetch("/app/api/form-version-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ intent: "get", formId, revisionId }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          revision?: {
            version: number;
            changeSummary: string | null;
            snapshot: Record<string, unknown>;
          };
        };
        if (!res.ok || data.ok === false || !data.revision) {
          setError(data.error || ui.versionHistoryFailed);
          return;
        }
        setPreview({
          version: data.revision.version,
          summary: data.revision.changeSummary,
          snapshot: data.revision.snapshot || {},
        });
        setCompare(null);
      } catch {
        setError(ui.versionHistoryFailed);
      } finally {
        setBusyId(null);
      }
    },
    [formId, ui.versionHistoryFailed],
  );

  const handleComparePick = useCallback(
    async (revisionId: string) => {
      if (!formId) return;
      if (!compareLeftId) {
        setCompareLeftId(revisionId);
        setCompare(null);
        return;
      }
      if (compareLeftId === revisionId) {
        setCompareLeftId(null);
        setCompare(null);
        return;
      }
      setBusyId(revisionId);
      setError(null);
      try {
        const res = await fetch("/app/api/form-version-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            intent: "compare",
            formId,
            leftRevisionId: compareLeftId,
            rightRevisionId: revisionId,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          summary?: string;
          diff?: { items?: FormConfigDiffItem[]; truncated?: boolean };
          left?: { version: number };
          right?: { version: number };
        };
        if (!res.ok || data.ok === false) {
          setError(data.error || ui.versionHistoryFailed);
          return;
        }
        setCompare({
          summary: data.summary || "",
          items: data.diff?.items || [],
          truncated: Boolean(data.diff?.truncated),
          leftVersion: data.left?.version || 0,
          rightVersion: data.right?.version || 0,
        });
        setPreview(null);
        setCompareLeftId(null);
      } catch {
        setError(ui.versionHistoryFailed);
      } finally {
        setBusyId(null);
      }
    },
    [compareLeftId, formId, ui.versionHistoryFailed],
  );

  const handleRestore = useCallback(
    async (revisionId: string) => {
      if (!formId) return;
      const confirmMsg = isDirty
        ? ui.versionHistoryRestoreConfirmDirty
        : ui.versionHistoryRestoreConfirm;
      if (!window.confirm(confirmMsg)) return;
      setBusyId(revisionId);
      setError(null);
      try {
        const res = await fetch("/app/api/form-version-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ intent: "restorePreview", formId, revisionId }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          revision?: { id: string; version: number };
          draft?: {
            name: string;
            formType: string;
            showProgressBar: boolean;
            storefrontHeading: string;
            storefrontDescription: string;
            storefrontSubmitButtonText: string;
            customerTags: string;
            fields: unknown[];
          };
        };
        if (!res.ok || data.ok === false || !data.draft || !data.revision) {
          setError(data.error || ui.versionHistoryFailed);
          return;
        }
        onRestoreDraft({
          revisionId: data.revision.id,
          version: data.revision.version,
          ...data.draft,
        });
        setOpen(false);
      } catch {
        setError(ui.versionHistoryFailed);
      } finally {
        setBusyId(null);
      }
    },
    [
      formId,
      isDirty,
      onRestoreDraft,
      ui.versionHistoryFailed,
      ui.versionHistoryRestoreConfirm,
      ui.versionHistoryRestoreConfirmDirty,
    ],
  );

  if (!formId) return null;

  if (!open) {
    return (
      <SettingsSectionCard heading={ui.versionHistory}>
        <s-button
          variant="secondary"
          type="button"
          onClick={openPanel}
          accessibilityLabel={ui.versionHistory}
        >
          {ui.versionHistory}
        </s-button>
      </SettingsSectionCard>
    );
  }

  return (
    <SettingsSectionCard
      heading={ui.versionHistory}
      subheading={
        currentVersion != null
          ? `${ui.versionHistoryCurrent}: v${currentVersion}`
          : ui.versionHistoryHint
      }
      accessory={
        <s-button type="button" variant="tertiary" onClick={() => setOpen(false)}>
          {ui.versionHistoryClose}
        </s-button>
      }
    >
      <s-stack gap="small">
        <s-text color="subdued">{ui.versionHistoryHint}</s-text>
        {error ? <s-banner tone="critical">{error}</s-banner> : null}
        {compareLeftId ? (
          <s-banner tone="info">{ui.versionHistoryComparePick}</s-banner>
        ) : null}
        {loading && items.length === 0 ? (
          <s-text color="subdued">{ui.versionHistoryLoading}</s-text>
        ) : null}
        {items.length === 0 && !loading ? (
          <s-text color="subdued">{ui.versionHistoryEmpty}</s-text>
        ) : null}
        {items.map((item, index) => (
          <s-stack key={item.id} gap="small-200">
            {index > 0 ? <s-divider /> : null}
            <s-stack direction="inline" gap="small-200" alignItems="center" justifyContent="space-between">
              <s-stack direction="inline" gap="small-100" alignItems="center">
                <s-text type="strong">
                  v{item.version}
                  {item.isCurrent ? ` (${ui.versionHistoryCurrentLabel})` : ""}
                </s-text>
                <s-text color="subdued">{formatWhen(item.createdAt, adminUiLanguage)}</s-text>
              </s-stack>
              <s-text color="subdued">{item.changeSource}</s-text>
            </s-stack>
            <s-text>
              {item.changeSummary || ui.versionHistoryNoSummary}
              {item.restoredFromVersion != null
                ? ` · ${ui.versionHistoryRestoredFrom} v${item.restoredFromVersion}`
                : ""}
            </s-text>
            <s-stack direction="inline" gap="small-100">
              <s-button
                variant="tertiary"
                disabled={busyId === item.id}
                onClick={() => void handlePreview(item.id)}
              >
                {ui.versionHistoryPreview}
              </s-button>
              <s-button
                variant="tertiary"
                disabled={busyId === item.id}
                onClick={() => void handleComparePick(item.id)}
              >
                {compareLeftId === item.id
                  ? ui.versionHistoryCompareCancel
                  : ui.versionHistoryCompare}
              </s-button>
              <s-button
                variant="secondary"
                disabled={busyId === item.id || item.isCurrent}
                onClick={() => void handleRestore(item.id)}
              >
                {ui.versionHistoryRestore}
              </s-button>
            </s-stack>
          </s-stack>
        ))}
        {nextCursor != null ? (
          <s-button
            variant="tertiary"
            disabled={loading}
            onClick={() => void loadHistory(nextCursor, true)}
          >
            {ui.versionHistoryLoadMore}
          </s-button>
        ) : null}

        {preview ? (
          <s-stack gap="small-100">
            <s-divider />
            <s-heading>
              {ui.versionHistoryPreviewTitle} v{preview.version}
            </s-heading>
            <s-text color="subdued">{preview.summary}</s-text>
            <s-text>
              {ui.versionHistoryFieldCount}:{" "}
              {Array.isArray(preview.snapshot.fields) ? preview.snapshot.fields.length : 0}
            </s-text>
            <s-text>
              {String(preview.snapshot.name || "")} · {String(preview.snapshot.formType || "")}
            </s-text>
          </s-stack>
        ) : null}

        {compare ? (
          <s-stack gap="small-100">
            <s-divider />
            <s-heading>
              {ui.versionHistoryCompareTitle} v{compare.leftVersion} → v{compare.rightVersion}
            </s-heading>
            <s-text>{compare.summary}</s-text>
            {compare.items.slice(0, 40).map((diff, idx) => (
              <s-text key={`${diff.path}-${idx}`} color="subdued">
                • {diff.summary}
              </s-text>
            ))}
            {compare.truncated || compare.items.length > 40 ? (
              <s-text color="subdued">{ui.versionHistoryCompareTruncated}</s-text>
            ) : null}
          </s-stack>
        ) : null}
      </s-stack>
    </SettingsSectionCard>
  );
}
