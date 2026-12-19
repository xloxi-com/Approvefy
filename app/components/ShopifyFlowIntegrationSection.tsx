/**
 * Compact Shopify Flow guidance for Settings → Approval.
 * Does not claim workflows are active; merchants configure Flow in Shopify Admin.
 */

import { useState } from "react";
import { FLOW_TRIGGER_HANDLES } from "../lib/shopify-flow-triggers";
import { SettingsSectionCard } from "./SettingsSectionCard";

const FLOW_DOCS_URL = "https://shopify.dev/docs/apps/build/flow";
const FLOW_ADMIN_HELP = "https://help.shopify.com/en/manual/shopify-flow";

const TRIGGERS = [
  {
    label: "Registration submitted",
    handle: FLOW_TRIGGER_HANDLES.submitted,
  },
  {
    label: "Registration approved",
    handle: FLOW_TRIGGER_HANDLES.approved,
  },
  {
    label: "Registration rejected",
    handle: FLOW_TRIGGER_HANDLES.rejected,
  },
] as const;

export function ShopifyFlowIntegrationSection() {
  const [detailsOpen, setDetailsOpen] = useState(false);

  return (
    <SettingsSectionCard
      heading="Shopify Flow integration"
      subheading="Native Flow triggers for registration submitted, approved, and rejected. Workflows are created in Shopify Flow — this page does not verify whether one is active."
      badge={<s-badge>Available</s-badge>}
    >
      <s-stack gap="base">
        <s-stack gap="small-200">
          {TRIGGERS.map((trigger) => (
            <s-paragraph key={trigger.handle}>
              <s-text type="strong">{trigger.label}</s-text>
              {" "}
              <s-text color="subdued">({trigger.handle})</s-text>
            </s-paragraph>
          ))}
        </s-stack>

        <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
          <s-stack direction="inline" gap="base">
            <s-link href={FLOW_ADMIN_HELP} target="_blank">
              Shopify Flow help
            </s-link>
            <s-link href={FLOW_DOCS_URL} target="_blank">
              Developer Flow docs
            </s-link>
          </s-stack>
          <s-button
            type="button"
            variant="tertiary"
            icon={detailsOpen ? "chevron-up" : "chevron-down"}
            accessibilityLabel={detailsOpen ? "Hide Flow details" : "Show Flow details"}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {detailsOpen ? "Hide details" : "Show details"}
          </s-button>
        </s-stack>

        {detailsOpen ? (
          <s-stack gap="small">
            <s-banner tone="info">
              <s-paragraph>
                Requires Shopify Flow (Plus or a development store). Events queue after successful
                lifecycle transitions and never block registration, approval, or rejection.
              </s-paragraph>
            </s-banner>
            <s-paragraph color="subdued">
              Setup: Shopify Admin → Flow → create a workflow → choose an Approvefy trigger → add a
              test action → turn it on → confirm the run in Flow history.
            </s-paragraph>
            <s-paragraph color="subdued">
              Examples: submitted → Slack/email alert · approved → customer tag · rejected → notify
              review team.
            </s-paragraph>
          </s-stack>
        ) : null}
      </s-stack>
    </SettingsSectionCard>
  );
}
