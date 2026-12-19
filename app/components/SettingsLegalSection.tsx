/**
 * Settings → Legal — DPA acceptance, customer data-request downloads, policy links.
 * No retention cleanup controls (staging CLI / server jobs only).
 * Uses useSubmit (not nested <form>) so it can render inside the Settings save form.
 */
import { useNavigation, useSubmit } from "react-router";
import { useEffect, useState } from "react";
import type { MerchantDpaAcceptanceStatus } from "../lib/merchant-agreement";
import type { PrivacyPolicyLink } from "../lib/privacy-policy-links";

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

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return String(iso).slice(0, 10);
  }
}

function dsarStatusTone(status: string): "success" | "info" | "warning" | "critical" | "neutral" {
  const s = String(status || "").toLowerCase();
  if (s === "downloaded") return "success";
  if (s === "pending" || s === "notified") return "info";
  if (s.includes("fail") || s.includes("error") || s.includes("unavailable")) return "critical";
  if (s.includes("expir")) return "warning";
  return "neutral";
}

function dsarStatusLabel(status: string): string {
  const s = String(status || "").toLowerCase();
  if (s === "downloaded") return "Downloaded";
  if (s === "pending") return "Ready";
  if (s === "notified") return "Notified";
  if (!s) return "Unknown";
  return status.replace(/_/g, " ");
}

export function SettingsLegalSection({
  shop,
  dpa,
  deliveries,
  policyLinks,
  dpaReviewUrl,
  actionFlash,
}: {
  shop: string;
  dpa: MerchantDpaAcceptanceStatus;
  deliveries: DsarDeliveryRow[];
  policyLinks: PrivacyPolicyLink[];
  dpaReviewUrl: string | null;
  actionFlash?: SettingsLegalActionFlash | null;
}) {
  const navigation = useNavigation();
  const submit = useSubmit();
  const busy = navigation.state !== "idle";
  const effectiveDpa = actionFlash?.dpa || dpa;
  const [dpaConfirmed, setDpaConfirmed] = useState(false);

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
      <s-section accessibilityLabel="Merchant Data Processing Agreement">
        <div id="merchant-dpa">
          <s-stack gap="base">
            <s-stack
              direction="inline"
              gap="small"
              alignItems="center"
              justifyContent="space-between"
            >
              <s-stack gap="small-200">
                <s-heading>Merchant Data Processing Agreement</s-heading>
                <s-paragraph color="subdued">
                  Approvefy processes customer registration data on your instructions. Acceptance is
                  recorded for this shop only and is never applied automatically.
                </s-paragraph>
              </s-stack>
              {effectiveDpa.accepted ? (
                <s-badge tone="success">Accepted</s-badge>
              ) : (
                <s-badge tone="warning">Pending</s-badge>
              )}
            </s-stack>

            <s-paragraph>
              Current version: <strong>{effectiveDpa.currentVersion}</strong>
              {effectiveDpa.accepted ? (
                <>
                  {" "}
                  · Accepted {formatShortDate(effectiveDpa.acceptedAt)}
                  {effectiveDpa.acceptedVersion
                    ? ` (version ${effectiveDpa.acceptedVersion})`
                    : null}
                </>
              ) : null}
            </s-paragraph>

            {actionFlash?.ok && actionFlash.intent === "acceptDpa" ? (
              <s-banner tone="success" heading="Agreement accepted">
                <s-paragraph>
                  Version {effectiveDpa.acceptedVersion || effectiveDpa.currentVersion} was recorded
                  for this shop.
                </s-paragraph>
              </s-banner>
            ) : null}

            {actionFlash?.error &&
            (actionFlash.intent === "acceptDpa" || actionFlash.intent === "downloadDsar") ? (
              <s-banner tone="critical" heading="Something went wrong">
                <s-paragraph>{actionFlash.error}</s-paragraph>
              </s-banner>
            ) : null}

            {effectiveDpa.accepted ? (
              <s-stack gap="small">
                <s-paragraph color="subdued">
                  You can review the agreement anytime. Contact support if you need a newer version
                  recorded for this shop.
                </s-paragraph>
                {dpaReviewUrl ? (
                  <s-button href={dpaReviewUrl} target="_blank" variant="tertiary">
                    Review agreement
                  </s-button>
                ) : null}
              </s-stack>
            ) : (
              <s-stack gap="base">
                {dpaReviewUrl ? (
                  <s-button href={dpaReviewUrl} target="_blank" variant="secondary">
                    Review agreement
                  </s-button>
                ) : null}
                <s-checkbox
                  name="confirmDpa"
                  checked={dpaConfirmed}
                  label={`I am authorized for ${shop || "this shop"} and accept Merchant DPA ${effectiveDpa.currentVersion}`}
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
                  Accept agreement
                </s-button>
              </s-stack>
            )}
          </s-stack>
        </div>
      </s-section>

      <s-section accessibilityLabel="Customer data requests">
        <s-stack gap="base">
          <s-heading>Customer data requests</s-heading>
          <s-paragraph color="subdued">
            When a customer asks Shopify for their data, Approvefy prepares a secure package you can
            download while signed in. Packages are not emailed as attachments and are not available
            on public links.
          </s-paragraph>

          {deliveries.length === 0 ? (
            <s-empty-state heading="No data requests yet">
              <s-text slot="subheading">
                When Shopify sends a customer data request for this store, a secure download will
                appear here.
              </s-text>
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
                          <s-text type="strong">Customer data request</s-text>
                          <s-paragraph color="subdued">
                            Requested {formatShortDate(d.createdAt)}
                            {d.expiresAt ? ` · Expires ${formatShortDate(d.expiresAt)}` : ""}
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
                        {canDownload ? "Download secure package" : "Already downloaded"}
                      </s-button>
                    </s-stack>
                  </s-box>
                );
              })}
            </s-stack>
          )}
        </s-stack>
      </s-section>

      <s-section accessibilityLabel="Policies" id="privacy-policy">
        <s-stack gap="base">
          <s-heading>Policies</s-heading>
          <s-paragraph color="subdued">
            Official policy pages for Approvefy. Incomplete or unpublished documents are labeled
            clearly.
          </s-paragraph>
          {policyLinks.map((link) => (
            <s-box
              key={link.id}
              padding="base"
              borderWidth="base"
              borderRadius="base"
              background="base"
            >
              <s-stack
                direction="inline"
                gap="base"
                alignItems="center"
                justifyContent="space-between"
              >
                <s-stack gap="small-200">
                  <s-stack direction="inline" gap="small" alignItems="center">
                    <s-text type="strong">{link.title}</s-text>
                    <s-badge
                      tone={
                        link.status === "ready"
                          ? "success"
                          : link.status === "incomplete"
                            ? "warning"
                            : "info"
                      }
                    >
                      {link.statusLabel}
                    </s-badge>
                  </s-stack>
                  <s-paragraph color="subdued">{link.description}</s-paragraph>
                </s-stack>
                {link.url ? (
                  <s-button href={link.url} target="_blank" variant="tertiary">
                    Open
                  </s-button>
                ) : (
                  <s-text color="subdued">URL not configured</s-text>
                )}
              </s-stack>
            </s-box>
          ))}
        </s-stack>
      </s-section>
    </s-stack>
  );
}
