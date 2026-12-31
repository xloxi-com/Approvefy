/**
 * Compact Form Builder field-settings accordion.
 * App Home has no native details/accordion web component, so this uses Polaris
 * clickable + box + chevron, matching SettingsCollapsibleSection.
 * Children stay mounted while collapsed so unsaved editor values are preserved.
 */
import type { ReactNode } from "react";

export type FieldSettingsAccordionItem = {
  id: string;
  heading: string;
  summary?: string;
  error?: boolean;
  children: ReactNode;
};

export function FieldSettingsInfo({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <>
      <s-button
        type="button"
        variant="tertiary"
        icon="info"
        commandFor={id}
        command="--toggle"
        accessibilityLabel={label}
      />
      <s-popover id={id} inlineSize="280px">
        <s-box padding="small">
          <s-stack gap="small-200">{children}</s-stack>
        </s-box>
      </s-popover>
    </>
  );
}

export function FieldSettingsAccordion({
  items,
  openId,
  onOpenChange,
  expandLabel,
  collapseLabel,
}: {
  items: FieldSettingsAccordionItem[];
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  expandLabel: string;
  collapseLabel: string;
}) {
  if (items.length === 0) return null;

  return (
    <s-stack gap="small-200">
      {items.map((item) => {
        const open = openId === item.id;
        const panelId = `field-settings-${item.id}`;
        return (
          <s-box
            key={item.id}
            padding="small-200"
            background="base"
            border="base"
            borderRadius="base"
          >
            <s-clickable
              onClick={() => onOpenChange(open ? null : item.id)}
              padding="small-200"
              borderRadius="small"
              accessibilityLabel={`${open ? collapseLabel : expandLabel} ${item.heading}`}
            >
              <s-grid gridTemplateColumns="1fr auto" gap="small-200" alignItems="center">
                <s-stack gap="small-100">
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-text type="strong">{item.heading}</s-text>
                    {item.error ? <s-badge tone="critical">!</s-badge> : null}
                  </s-stack>
                  {!open && item.summary ? (
                    <s-text color="subdued">{item.summary}</s-text>
                  ) : null}
                </s-stack>
                <s-icon type={open ? "chevron-up" : "chevron-down"} color="subdued" />
              </s-grid>
            </s-clickable>
            <div
              id={panelId}
              hidden={!open}
              style={open ? undefined : { display: "none" }}
            >
              <s-box paddingBlock="small-200">{item.children}</s-box>
            </div>
          </s-box>
        );
      })}
    </s-stack>
  );
}
