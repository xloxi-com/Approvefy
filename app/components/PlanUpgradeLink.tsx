import { memo, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { mergeEmbedParamsForAppPath } from "../lib/shopify-embed-navigation";

export type PlanUpgradeLinkProps = {
  /** Minimum tier name shown on CTA (e.g. Standard, Premium) */
  requiredPlan?: string;
  /** Override button label (default: Upgrade — {requiredPlan}+) */
  label?: string;
};

/** Polaris link-style button that opens in-app Pricing (upgrade path). */
export const PlanUpgradeLink = memo(function PlanUpgradeLink({
  requiredPlan = "Standard",
  label,
}: PlanUpgradeLinkProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const openPricing = useCallback(() => {
    navigate(mergeEmbedParamsForAppPath("/app/pricing", searchParams));
  }, [navigate, searchParams]);

  const ctaLabel = label ?? `Upgrade — ${requiredPlan}+`;

  return (
    <s-button
      variant="secondary"
      accessibilityLabel={`Open Pricing to upgrade to ${requiredPlan} or higher`}
      onClick={openPricing}
    >
      {ctaLabel}
    </s-button>
  );
});
