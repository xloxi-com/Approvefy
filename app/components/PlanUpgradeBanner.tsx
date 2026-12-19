import { memo } from "react";
import { PlanUpgradeLink } from "./PlanUpgradeLink";

export type PlanUpgradeBannerProps = {
  /** Short headline shown inside the banner */
  title?: string;
  /** Supporting sentence — explain why the section is locked */
  message: string;
  /** Minimum tier name shown on CTA (e.g. Standard, Premium) */
  requiredPlan?: string;
};

/** Polaris banner + link to in-app Pricing (upgrade path). */
export const PlanUpgradeBanner = memo(function PlanUpgradeBanner({
  title = "Unlock more features",
  message,
  requiredPlan = "Standard",
}: PlanUpgradeBannerProps) {
  return (
    <s-banner tone="info" heading={title}>
      <s-stack gap="small">
        <s-paragraph>{message}</s-paragraph>
        <s-stack direction="inline" gap="small">
          <PlanUpgradeLink requiredPlan={requiredPlan} />
        </s-stack>
      </s-stack>
    </s-banner>
  );
});
