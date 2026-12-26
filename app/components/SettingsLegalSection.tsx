/**
 * Settings → Legal — DPA acceptance, customer data-request downloads, in-app legal documents.
 * No retention cleanup controls (staging CLI / server jobs only).
 * Uses useSubmit (not nested <form>) so it can render inside the Settings save form.
 */
import { useNavigation, useSubmit } from "react-router";
import { useEffect, useMemo, useState } from "react";
import { LegalDocumentBody } from "./LegalDocumentBody";
import type { LegalDocumentView } from "../lib/legal-document-types";
import type { MerchantDpaAcceptanceStatus } from "../lib/merchant-agreement";
import { getSettingsLegalUiStrings } from "../lib/settings-legal-ui-i18n";
import { useAdminUiLanguage } from "../lib/use-admin-ui";
import { DATE_SHORT, formatDateForRender, useHydrated } from "../lib/hydration-safe-date";

type DsarDeliveryRow = {
  id: string;
  status: string;
  matchedRegistrationCount: number;
  expiresAt: string;
  createdAt: string;
};

export type SettingsLegalActionFlash = {
  ok?: boolean;
  error?: string;
  intent?: string;
  packageJson?: string;
  deliveryId?: string;
  dpa?: MerchantDpaAcceptanceStatus;
  alreadyAccepted?: boolean;
};

const DOCUMENT_MODAL_ID = "approvefy-legal-document-modal";

function formatShortDate(iso: string | null | undefined, hydrated: boolean): string {
  return formatDateForRender(iso, hydrated, DATE_SHORT) ?? "—";
}

function dsarStatusTone(status: string): "success" | "info" | "warning" | "critical" | "neutral" {
  const s = String(status || "").toLowerCase();
  if (s === "downloaded") return "success";
  if (s === "pending" || s === "notified") return "info";
  if (s.includes("fail") || s.includes("error") || s.includes("unavailable")) return "critical";
  if (s.includes("expir")) return "warning";
  return "neutral";
}

function interpolate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => values[key] ?? "");
}

export function SettingsLegalSection({
  shop,
  dpa,
  deliveries,
  documents,
  acceptedDpaDocument,
  actionFlash,
}: {
  shop: string;
  dpa: MerchantDpaAcceptanceStatus;
  deliveries: DsarDeliveryRow[];
  documents: LegalDocumentView[];
  acceptedDpaDocument: LegalDocumentView;
  actionFlash?: SettingsLegalActionFlash | null;
}) {
  const navigation = useNavigation();
  const submit = useSubmit();
  const language = useAdminUiLanguage();
  const ui = useMemo(() => getSettingsLegalUiStrings(language), [language]);
  const busy = navigation.state !== "idle";
  const effectiveDpa = actionFlash?.dpa || dpa;
  const hydrated = useHydrated();
  const [dpaConfirmed, setDpaConfirmed] = useState(false);
  const [openDocument, setOpenDocument] = useState<LegalDocumentView | null>(null);

  useEffect(() => {
    if (!actionFlash?.ok || !actionFlash.packageJson || !actionFlash.deliveryId) return;
    try {
      const blob = new Blob([actionFlash.packageJson], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `approvefy-dsar-${actionFlash.deliveryId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }, [actionFlash?.ok, actionFlash?.packageJson, actionFlash?.deliveryId]);

  const documentTitle = (doc: LegalDocumentView): string => {
    if (doc.id === "privacy") return ui.privacyTitle;
    if (doc.id === "terms") return ui.termsTitle;
    if (doc.id === "dpa" || doc.id === "dpa-accepted") return ui.dpaTitle;
    if (doc.id === "subprocessors") return ui.subprocessorsTitle;
    return doc.title;
  };

  const dsarStatusLabel = (status: string): string => {
    const s = String(status || "").toLowerCase();
    if (s === "downloaded") return ui.statusDownloaded;
    if (s === "pending") return ui.statusReady;
    if (s === "notified") return ui.statusNotified;
    if (!s) return ui.statusUnknown;
    return status.replace(/_/g, " ");
  };

  const submitAcceptDpa = () => {
    const fd = new FormData();
    fd.set("intent", "acceptDpa");
    if (dpaConfirmed) fd.set("confirmDpa", "on");
    submit(fd, { method: "post" });
  };

  const submitDownload = (deliveryId: string) => {
    const fd = new FormData();
    fd.set("intent", "downloadDsar");
    fd.set("deliveryId", deliveryId);
    submit(fd, { method: "post" });
  };

  return (
    <s-stack gap="base" id="settings-legal">
      <s-section accessibilityLabel={ui.dpaHeading}>
        <div id="merchant-dpa">
          <s-stack gap="base">
            <s-stack
              direction="inline"
              gap="small"
              alignItems="center"
              justifyContent="space-between"
            >
              <s-stack gap="small-200">
                <s-heading>{ui.dpaHeading}</s-heading>
                <s-paragraph color="subdued">{ui.dpaBody}</s-paragraph>
              </s-stack>
              {effectiveDpa.accepted ? (
                <s-badge tone="success">{ui.acceptedBadge}</s-badge>
              ) : (
                <s-badge tone="warning">{ui.pendingBadge}</s-badge>
              )}
            </s-stack>

            <s-paragraph>
              {ui.currentVersionLabel}: <strong>{effectiveDpa.currentVersion}</strong>
              {effectiveDpa.accepted ? (
                <>
                  {" "}
                  · {ui.acceptedOnLabel} {formatShortDate(effectiveDpa.acceptedAt, hydrated)}
                  {effectiveDpa.acceptedVersion
                    ? ` (${ui.acceptedVersionLabel} ${effectiveDpa.acceptedVersion})`
                    : null}
                </>
              ) : null}
            </s-paragraph>

            {actionFlash?.ok && actionFlash.intent === "acceptDpa" ? (
              <s-banner tone="success" heading={ui.agreementAcceptedHeading}>
                <s-paragraph>
                  {interpolate(ui.agreementAcceptedBody, {
                    version: effectiveDpa.acceptedVersion || effectiveDpa.currentVersion,
                  })}
                </s-paragraph>
              </s-banner>
            ) : null}

            {actionFlash?.error &&
            (actionFlash.intent === "acceptDpa" || actionFlash.intent === "downloadDsar") ? (
              <s-banner tone="critical" heading={ui.errorHeading}>
                <s-paragraph>{actionFlash.error}</s-paragraph>
              </s-banner>
            ) : null}

            {effectiveDpa.accepted ? (
              <s-stack gap="small">
                <s-paragraph color="subdued">{ui.acceptedReviewNote}</s-paragraph>
                <s-stack direction="inline" gap="small">
                  <s-button
                    type="button"
                    variant="tertiary"
                    commandFor={DOCUMENT_MODAL_ID}
                    command="--show"
                    onClick={() => setOpenDocument(acceptedDpaDocument)}
                  >
                    {ui.reviewAcceptedLabel}
                  </s-button>
                  <s-button
                    type="button"
                    variant="tertiary"
                    commandFor={DOCUMENT_MODAL_ID}
                    command="--show"
                    onClick={() =>
                      setOpenDocument(documents.find((doc) => doc.id === "dpa") || acceptedDpaDocument)
                    }
                  >
                    {ui.reviewDraftLabel}
                  </s-button>
                </s-stack>
              </s-stack>
            ) : (
              <s-stack gap="base">
                <s-button
                  type="button"
                  variant="secondary"
                  commandFor={DOCUMENT_MODAL_ID}
                  command="--show"
                  onClick={() => setOpenDocument(acceptedDpaDocument)}
                >
                  {ui.reviewAcceptedLabel}
                </s-button>
                <s-checkbox
                  name="confirmDpa"
                  checked={dpaConfirmed}
                  label={interpolate(ui.confirmDpaLabel, {
                    shop: shop || "this shop",
                    version: effectiveDpa.currentVersion,
                  })}
                  onChange={(event: Event) => {
                    const t = event.currentTarget as HTMLInputElement & { checked?: boolean };
                    setDpaConfirmed(Boolean(t.checked));
                  }}
                />
                <s-button
                  type="button"
                  variant="primary"
                  disabled={busy}
                  onClick={submitAcceptDpa}
                >
                  {ui.acceptAgreementLabel}
                </s-button>
              </s-stack>
            )}
          </s-stack>
        </div>
      </s-section>

      <s-section accessibilityLabel={ui.dsarHeading}>
        <s-stack gap="base">
          <s-heading>{ui.dsarHeading}</s-heading>
          <s-paragraph color="subdued">{ui.dsarBody}</s-paragraph>

          {deliveries.length === 0 ? (
            <s-empty-state heading={ui.dsarEmptyHeading}>
              <s-text slot="subheading">{ui.dsarEmptyBody}</s-text>
            </s-empty-state>
          ) : (
            <s-stack gap="base">
              {deliveries.map((d) => {
                const canDownload = d.status !== "downloaded";
                return (
                  <s-box
                    key={d.id}
                    padding="base"
                    borderWidth="base"
                    borderRadius="base"
                    background="base"
                  >
                    <s-stack gap="small">
                      <s-stack
                        direction="inline"
                        gap="small"
                        alignItems="center"
                        justifyContent="space-between"
                      >
                        <s-stack gap="small-200">
                          <s-text type="strong">{ui.dsarRequestTitle}</s-text>
                          <s-paragraph color="subdued">
                            {ui.requestedLabel} {formatShortDate(d.createdAt, hydrated)}
                            {d.expiresAt
                              ? ` · ${ui.expiresLabel} ${formatShortDate(d.expiresAt, hydrated)}`
                              : ""}
                          </s-paragraph>
                        </s-stack>
                        <s-badge tone={dsarStatusTone(d.status)}>
                          {dsarStatusLabel(d.status)}
                        </s-badge>
                      </s-stack>
                      <s-button
                        type="button"
                        variant="secondary"
                        disabled={busy || !canDownload}
                        onClick={() => submitDownload(d.id)}
                      >
                        {canDownload ? ui.downloadPackageLabel : ui.alreadyDownloadedLabel}
                      </s-button>
                    </s-stack>
                  </s-box>
                );
              })}
            </s-stack>
          )}
        </s-stack>
      </s-section>

      <s-section heading={ui.documentsHeading} accessibilityLabel={ui.documentsHeading} id="privacy-policy">
        <s-stack gap="small">
          <s-paragraph color="subdued">{ui.documentsSubheading}</s-paragraph>
          {documents.map((doc) => (
            <s-grid
              key={doc.id}
              gridTemplateColumns="1fr auto"
              gap="small"
              alignItems="center"
            >
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-text type="strong">{documentTitle(doc)}</s-text>
                <s-badge tone="warning">{doc.reviewStatusLabel}</s-badge>
              </s-stack>
              <s-button
                type="button"
                variant="secondary"
                commandFor={DOCUMENT_MODAL_ID}
                command="--show"
                onClick={() => setOpenDocument(doc)}
              >
                {ui.viewLabel}
              </s-button>
            </s-grid>
          ))}
        </s-stack>
      </s-section>

      <s-modal
        id={DOCUMENT_MODAL_ID}
        heading={openDocument ? documentTitle(openDocument) : ui.documentsHeading}
        size="large"
      >
        {openDocument ? (
          <s-stack gap="small">
            <s-paragraph color="subdued">
              {ui.versionLabel}: {openDocument.version} · {ui.effectiveDateLabel}:{" "}
              {openDocument.effectiveDate} · {ui.reviewStatusLabel}: {openDocument.reviewStatusLabel}
            </s-paragraph>
            <s-paragraph color="subdued">{ui.documentLanguageNote}</s-paragraph>
            <s-scroll-box
              maxBlockSize="560px"
              padding="small"
              accessibilityLabel={documentTitle(openDocument)}
            >
              <LegalDocumentBody markdown={openDocument.markdown} />
            </s-scroll-box>
          </s-stack>
        ) : null}
        <s-button
          slot="secondary-actions"
          commandFor={DOCUMENT_MODAL_ID}
          command="--hide"
          onClick={() => setOpenDocument(null)}
        >
          {ui.closeLabel}
        </s-button>
      </s-modal>
    </s-stack>
  );
}
