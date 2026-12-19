import {
  formatPreviewViewportLabel,
  PREVIEW_DEVICE_ORDER,
  type PreviewDevice,
} from "../lib/form-builder-preview-viewport";

export type PreviewDeviceControlLabels = {
  desktop: string;
  tablet: string;
  mobile: string;
  expandPreview: string;
  collapsePreview: string;
  deviceGroupAria: string;
  viewportSizeAria: string;
};

const DEVICE_ICONS: Record<PreviewDevice, "desktop" | "tablet" | "mobile"> = {
  desktop: "desktop",
  tablet: "tablet",
  mobile: "mobile",
};

type FormBuilderPreviewDeviceControlsProps = {
  device: PreviewDevice;
  onDeviceChange: (device: PreviewDevice) => void;
  labels: PreviewDeviceControlLabels;
  /** When set, shows Expand / Close for the expanded preview modal. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
  expandModalId?: string;
  /** Compact Test control (icon + text) in the same toolbar row. */
  testLabel?: string;
  onTest?: () => void;
};

/**
 * Compact Desktop / Tablet / Mobile / Expand / Test toolbar for Live preview.
 * Selection is transient — callers must keep it out of dirty/save/revision paths.
 * Device + Expand are icon-only; accessible names come from accessibilityLabel.
 */
export function FormBuilderPreviewDeviceControls({
  device,
  onDeviceChange,
  labels,
  expanded = false,
  onToggleExpanded,
  expandModalId,
  testLabel,
  onTest,
}: FormBuilderPreviewDeviceControlsProps) {
  return (
    <s-stack direction="inline" gap="small-200" alignItems="center">
      <s-button-group gap="none" accessibilityLabel={labels.deviceGroupAria}>
        {PREVIEW_DEVICE_ORDER.map((id) => {
          const label =
            id === "desktop" ? labels.desktop : id === "tablet" ? labels.tablet : labels.mobile;
          return (
            <s-button
              key={id}
              slot="secondary-actions"
              type="button"
              variant={device === id ? "primary" : "secondary"}
              icon={DEVICE_ICONS[id]}
              accessibilityLabel={`${label} (${formatPreviewViewportLabel(id)})`}
              onClick={() => onDeviceChange(id)}
            />
          );
        })}
        {onToggleExpanded && expandModalId ? (
          <s-button
            slot="secondary-actions"
            type="button"
            variant="secondary"
            icon={expanded ? "minimize" : "maximize"}
            commandFor={expandModalId}
            command={expanded ? "--hide" : "--show"}
            onClick={onToggleExpanded}
            accessibilityLabel={expanded ? labels.collapsePreview : labels.expandPreview}
          />
        ) : null}
      </s-button-group>
      {testLabel && onTest ? (
        <s-button variant="secondary" icon="play" type="button" onClick={onTest}>
          {testLabel}
        </s-button>
      ) : null}
    </s-stack>
  );
}
