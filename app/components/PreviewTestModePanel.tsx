import { useAdminUiLanguage } from "../lib/use-admin-ui";
import { getPreviewTestBillingUiStrings } from "../lib/preview-test-billing-ui";
import type { PricingTierId } from "../lib/pricing-tiers";

type PreviewFetcher = {
  submit: (target: Record<string, string>, options: { method: "POST" }) => void;
};

export function previewTestPlanCtaLabel(lang: string): string {
  return getPreviewTestBillingUiStrings(lang).activateTestPlanCta;
}

export function submitPreviewTestPlanActivation(
  fetcher: PreviewFetcher,
  plan: PricingTierId,
): void {
  fetcher.submit({ intent: "preview_test_activate", plan }, { method: "POST" });
}

export function PreviewTestModeNotice() {
  const language = useAdminUiLanguage();
  const ui = getPreviewTestBillingUiStrings(language);
  return (
    <s-banner tone="warning" heading={ui.previewTestModeNotice}>
      <s-paragraph>{ui.previewTestModeNotice}</s-paragraph>
    </s-banner>
  );
}

export function PreviewTestModeControls({
  activePlan,
  busy,
  fetcher,
}: {
  activePlan: PricingTierId | null;
  busy: boolean;
  fetcher: PreviewFetcher;
}) {
  const language = useAdminUiLanguage();
  const ui = getPreviewTestBillingUiStrings(language);
  const activePlanLabel = activePlan ? ui.activeTestPlan.replace("{plan}", activePlan) : null;
  return (
    <s-box padding="base" border="base" borderRadius="base">
      <s-stack gap="small-200">
        {activePlanLabel ? <s-text>{activePlanLabel}</s-text> : null}
        <s-stack direction="inline" gap="small-200">
          <s-button
            variant="secondary"
            disabled={busy}
            onClick={() => fetcher.submit({ intent: "preview_test_reset" }, { method: "POST" })}
          >
            {ui.resetTestSubscription}
          </s-button>
          <s-button
            variant="secondary"
            disabled={busy}
            onClick={() => fetcher.submit({ intent: "preview_test_expire" }, { method: "POST" })}
          >
            {ui.simulateTrialExpiry}
          </s-button>
          <s-button
            variant="secondary"
            tone="critical"
            disabled={busy}
            onClick={() => fetcher.submit({ intent: "preview_test_cancel" }, { method: "POST" })}
          >
            {ui.simulateCancellation}
          </s-button>
        </s-stack>
      </s-stack>
    </s-box>
  );
}
