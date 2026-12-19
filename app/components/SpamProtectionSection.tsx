/**
 * Compact Settings → Spam protection status (Phase 13A/13B).
 * Read-only — does not expose detection thresholds or disable mandatory gates.
 */

import { useState } from "react";
import { SettingsSectionCard } from "./SettingsSectionCard";

export type SpamProtectionStatusProps = {
  enabled?: boolean;
  modeLabel?: string;
  pepperConfigured?: boolean;
};

export function SpamProtectionSection(props?: SpamProtectionStatusProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const durableEnabled = Boolean(props?.enabled);
  const durableModeLabel =
    props?.modeLabel || "Process-local fallback (not multi-instance safe)";
  const pepperConfigured = Boolean(props?.pepperConfigured);
  const active = durableEnabled && pepperConfigured;

  return (
    <SettingsSectionCard
      heading="Spam protection"
      subheading="Mandatory storefront registration protections. These controls cannot be turned off here."
      badge={
        <s-badge tone={active ? "success" : undefined}>
          {active ? "Active" : "Protected"}
        </s-badge>
      }
    >
      <s-stack gap="base">
        <s-stack gap="small-200">
          <s-paragraph>
            <s-text type="strong">Always on:</s-text>{" "}
            app-proxy auth, form ownership checks, body size limits, duplicate prevention, honeypot
            (`afy_hp_extra`).
          </s-paragraph>
          <s-paragraph>
            <s-text type="strong">Rate limiter:</s-text> {durableModeLabel}
            {active ? " — active for this environment." : "."}
          </s-paragraph>
          <s-paragraph color="subdued">
            No CAPTCHA or third-party bot API is configured. Thresholds and keys are never shown.
          </s-paragraph>
        </s-stack>

        <s-stack direction="inline" gap="base" alignItems="center" justifyContent="end">
          <s-button
            type="button"
            variant="tertiary"
            icon={detailsOpen ? "chevron-up" : "chevron-down"}
            accessibilityLabel={detailsOpen ? "Hide spam protection details" : "Show spam protection details"}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {detailsOpen ? "Hide details" : "Show details"}
          </s-button>
        </s-stack>

        {detailsOpen ? (
          <s-stack gap="small">
            <s-banner tone="info">
              <s-paragraph>
                Rate limits and honeypot checks run after Shopify app-proxy authentication. Shop
                identity always comes from the verified proxy session — never from client-supplied
                shop IDs or IP headers alone.
              </s-paragraph>
            </s-banner>
            <s-paragraph color="subdued">
              Shop-scoped email rate limits and streamed request size limits stay enabled.
              Untrusted forwarding headers (for example X-Forwarded-For) are not used as durable
              client identity. Process-local memory is never equivalent to durable multi-instance
              enforcement.
            </s-paragraph>
          </s-stack>
        ) : null}
      </s-stack>
    </SettingsSectionCard>
  );
}
