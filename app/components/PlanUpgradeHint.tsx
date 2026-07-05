import { memo } from "react";
import { InlineStack, Text } from "@shopify/polaris";
import { PlanUpgradeLink, type PlanUpgradeLinkProps } from "./PlanUpgradeLink";

export type PlanUpgradeHintProps = PlanUpgradeLinkProps & {
  /** Short explanation shown beside the upgrade link */
  message: string;
};

/** Compact subdued line with an upgrade link — use below plan-gated disabled controls. */
export const PlanUpgradeHint = memo(function PlanUpgradeHint({
  message,
  requiredPlan,
  label,
}: PlanUpgradeHintProps) {
  return (
    <InlineStack gap="100" blockAlign="center" wrap>
      <Text as="span" variant="bodySm" tone="subdued">
        {message}
      </Text>
      <PlanUpgradeLink requiredPlan={requiredPlan} label={label} />
    </InlineStack>
  );
});
