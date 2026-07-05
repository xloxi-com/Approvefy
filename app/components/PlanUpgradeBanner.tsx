import { memo } from "react";
import { Banner, InlineStack } from "@shopify/polaris";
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
    <Banner tone="info" title={title}>
      <InlineStack gap="300" blockAlign="center" wrap>
        <span>{message}</span>
        <PlanUpgradeLink requiredPlan={requiredPlan} />
      </InlineStack>
    </Banner>
  );
});
