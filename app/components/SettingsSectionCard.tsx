import type { ReactNode } from "react";

/**
 * One Polaris card block with title + description inside the card body
 * (avoids floating `heading`/`subheading` props that render outside the surface).
 */
export function SettingsSectionCard({
  heading,
  subheading,
  badge,
  accessory,
  children,
}: {
  heading: string;
  subheading?: string;
  badge?: ReactNode;
  accessory?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <s-section accessibilityLabel={heading}>
      <s-stack gap="base">
        <s-stack
          direction="inline"
          gap="small"
          alignItems="start"
          justifyContent="space-between"
        >
          <s-stack gap="small-200">
            <s-heading>{heading}</s-heading>
            {subheading ? (
              <s-paragraph color="subdued">{subheading}</s-paragraph>
            ) : null}
          </s-stack>
          {badge || accessory ? (
            <s-stack direction="inline" gap="small-200" alignItems="center">
              {badge}
              {accessory}
            </s-stack>
          ) : null}
        </s-stack>
        {children}
      </s-stack>
    </s-section>
  );
}
