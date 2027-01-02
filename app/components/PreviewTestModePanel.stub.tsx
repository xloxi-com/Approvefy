import type { PricingTierId } from "../lib/pricing-tiers";

type PreviewFetcher = {
  submit: (target: Record<string, string>, options: { method: "POST" }) => void;
};

export function previewTestPlanCtaLabel(_lang: string): string {
  return "";
}

export function submitPreviewTestPlanActivation(
  _fetcher: PreviewFetcher,
  _plan: PricingTierId,
): void {}

export function PreviewTestModeNotice() {
  return null;
}

export function PreviewTestModeControls(_props: {
  activePlan: PricingTierId | null;
  busy: boolean;
  fetcher: PreviewFetcher;
}) {
  return null;
}
