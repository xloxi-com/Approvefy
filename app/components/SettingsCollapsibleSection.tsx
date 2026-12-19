import type { ReactNode } from "react";
import { SettingsSectionCard } from "./SettingsSectionCard";

/**
 * Polaris App Home disclosure card — SettingsSectionCard + tertiary chevron.
 * No Collapsible web component; controlled show/hide matches Shopify migration guidance.
 */
export function SettingsCollapsibleSection({
  id,
  heading,
  subheading,
  open,
  onToggle,
  badge,
  accessory,
  children,
}: {
  id: string;
  heading: string;
  subheading?: string;
  open: boolean;
  onToggle: () => void;
  badge?: ReactNode;
  /** Extra header actions (kept beside the expand control). */
  accessory?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsSectionCard
      heading={heading}
      subheading={subheading}
      badge={badge}
      accessory={
        <s-stack direction="inline" gap="small-200" alignItems="center">
          {accessory}
          <s-button
            type="button"
            variant="tertiary"
            icon={open ? "chevron-up" : "chevron-down"}
            accessibilityLabel={`${open ? "Collapse" : "Expand"} ${heading}`}
            aria-expanded={open ? "true" : "false"}
            aria-controls={id}
            onClick={onToggle}
          />
        </s-stack>
      }
    >
      {open ? (
        <s-stack id={id} gap="base">
          {children}
        </s-stack>
      ) : null}
    </SettingsSectionCard>
  );
}
