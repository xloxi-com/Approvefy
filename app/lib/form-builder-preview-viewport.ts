import type { CSSProperties } from "react";

/**
 * Phase 13E — admin Form Builder device preview viewports.
 *
 * Storefront responsive rules use viewport `@media` queries
 * (`extensions/registration-form/assets/registration-form.css`).
 * Narrowing an admin div does not change those media queries, so the live
 * preview applies equivalent rules via `[data-fb-preview-mode]` keyed to the
 * selected device's *internal* layout width (optionally CSS-scaled to fit).
 *
 * Device selection is transient UI state only — never persisted, never dirties
 * the Save Bar, never creates revisions, never publishes.
 */

export type PreviewDevice = "desktop" | "tablet" | "mobile";

export type PreviewDeviceViewport = {
  id: PreviewDevice;
  /** Internal CSS layout width (px) before fit-to-panel scaling. */
  width: number;
  /** Suggested canvas height hint for merchants (px). */
  height: number;
};

/** Suggested defaults from Phase 13E brief; adapted to existing preview frame. */
export const PREVIEW_DEVICE_VIEWPORTS: Record<PreviewDevice, PreviewDeviceViewport> = {
  desktop: { id: "desktop", width: 1280, height: 800 },
  tablet: { id: "tablet", width: 768, height: 1024 },
  mobile: { id: "mobile", width: 390, height: 844 },
};

export const PREVIEW_DEVICE_ORDER: PreviewDevice[] = ["desktop", "tablet", "mobile"];

/**
 * Must stay aligned with storefront `registration-form.css` breakpoints:
 * - max-width 749px → title/description mobile text-align
 * - max-width 640px → half-width field stacking + input 16px
 * - max-width 280px → phone dial row wrap
 */
export const STOREFRONT_RESPONSIVE_BREAKPOINTS = {
  titleAlignMaxPx: 749,
  fieldStackMaxPx: 640,
  phoneWrapMaxPx: 280,
} as const;

export function isPreviewDevice(value: unknown): value is PreviewDevice {
  return value === "desktop" || value === "tablet" || value === "mobile";
}

export function resolvePreviewDevice(value: unknown): PreviewDevice {
  return isPreviewDevice(value) ? value : "desktop";
}

export function getPreviewDeviceViewport(device: PreviewDevice): PreviewDeviceViewport {
  return PREVIEW_DEVICE_VIEWPORTS[resolvePreviewDevice(device)];
}

/** True when storefront would stack field-w-30 / field-w-50 to full width. */
export function previewDeviceStacksFields(device: PreviewDevice): boolean {
  return getPreviewDeviceViewport(device).width <= STOREFRONT_RESPONSIVE_BREAKPOINTS.fieldStackMaxPx;
}

/** True when storefront applies mobile title/description alignment. */
export function previewDeviceUsesMobileTitleAlign(device: PreviewDevice): boolean {
  return getPreviewDeviceViewport(device).width <= STOREFRONT_RESPONSIVE_BREAKPOINTS.titleAlignMaxPx;
}

/** True when storefront wraps the native phone dial row. */
export function previewDeviceWrapsPhoneRow(device: PreviewDevice): boolean {
  return getPreviewDeviceViewport(device).width <= STOREFRONT_RESPONSIVE_BREAKPOINTS.phoneWrapMaxPx;
}

export function formatPreviewViewportLabel(device: PreviewDevice): string {
  const vp = getPreviewDeviceViewport(device);
  return `${vp.width} × ${vp.height}`;
}

/**
 * Fit-to-panel scale so a wide internal viewport can display in a narrow admin
 * column without changing layout breakpoints (scale after reflow).
 */
export function computePreviewFitScale(
  availableWidthPx: number,
  device: PreviewDevice,
  options?: { minScale?: number; maxScale?: number },
): number {
  const minScale = options?.minScale ?? 0.35;
  const maxScale = options?.maxScale ?? 1;
  const deviceWidth = getPreviewDeviceViewport(device).width;
  if (!Number.isFinite(availableWidthPx) || availableWidthPx <= 0 || deviceWidth <= 0) {
    return 1;
  }
  const raw = availableWidthPx / deviceWidth;
  return Math.min(maxScale, Math.max(minScale, raw));
}

export function buildPreviewFrameStyle(
  device: PreviewDevice,
  scale = 1,
): CSSProperties {
  const vp = getPreviewDeviceViewport(device);
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return {
    width: `${vp.width}px`,
    maxWidth: `${vp.width}px`,
    marginInline: "auto",
    minWidth: 0,
    transform: safeScale < 0.999 ? `scale(${safeScale})` : undefined,
    transformOrigin: "top center",
    // Reserve layout space after CSS scale so following content does not overlap.
    marginBottom: safeScale < 0.999 ? undefined : undefined,
  };
}

/**
 * Outer shell that measures available width and clips overflow while the inner
 * canvas keeps the authoritative device width.
 */
export function buildPreviewShellStyle(): CSSProperties {
  return {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    overflowX: "auto",
    overflowY: "visible",
  };
}

/**
 * Admin-only CSS mirroring storefront viewport media queries for the selected
 * device mode. Does not ship to the storefront extension.
 *
 * Applied when `data-fb-preview-mode="mobile"` (390px internal width ⇒ ≤640 and ≤749).
 * Tablet (768) and desktop (1280) intentionally omit these rules to match
 * storefront behavior at those viewport widths.
 */
export const FORM_BUILDER_PREVIEW_RESPONSIVE_CSS = `
/* Phase 13E: mirror storefront @media (max-width: 749px) */
[data-fb-preview-mode="mobile"] #custom-registration-container .approvefy-form-title,
[data-fb-preview-mode="mobile"] #custom-registration-container h2.approvefy-form-title,
[data-fb-preview-mode="mobile"] #custom-registration-container h2 {
  text-align: var(--approvefy-title-text-align-mobile, left) !important;
}
[data-fb-preview-mode="mobile"] #custom-registration-container .approvefy-form-description,
[data-fb-preview-mode="mobile"] #custom-registration-container .form-description {
  text-align: var(--approvefy-desc-text-align-mobile, left) !important;
}

/* Phase 13E: mirror storefront @media (max-width: 640px) field stacking */
[data-fb-preview-mode="mobile"] #custom-registration-form .form-fields-grid {
  column-gap: var(--approvefy-field-stack-gap, 16px);
  row-gap: 0;
}
[data-fb-preview-mode="mobile"] #custom-registration-form .form-fields-grid > .custom-form-field:is(.field-w-30, .field-w-50) {
  grid-column: span 12;
}
[data-fb-preview-mode="mobile"] #custom-registration-form .company-tax-information-block {
  padding: 14px;
}
[data-fb-preview-mode="mobile"] #custom-registration-form .custom-form-field :is(input:not([type="radio"]):not([type="checkbox"]), select, textarea),
[data-fb-preview-mode="mobile"] #custom-registration-form .custom-select-trigger,
[data-fb-preview-mode="mobile"] #custom-registration-form .custom-country-select-trigger,
[data-fb-preview-mode="mobile"] #custom-registration-form .custom-dropdown-search {
  font-size: 16px;
}
[data-fb-preview-mode="mobile"] #custom-registration-form :is(.custom-radio-item, .custom-checkbox-item) {
  min-height: calc(var(--approvefy-choice-control-size, 16px) + 8px);
  padding: 2px 0;
}
[data-fb-preview-mode="mobile"] #custom-registration-form :is(.custom-file-upload-zone, .custom-file-dropzone) {
  min-height: 112px;
  padding: 22px 14px;
}

/* Preview chrome: visible device frame without affecting saved form config */
[data-fb-preview-shell] {
  box-sizing: border-box;
}
[data-fb-preview-frame] {
  box-sizing: border-box;
  transition: max-width 160ms ease, width 160ms ease;
}
/* Nested in admin card — drop outer page margin; keep storefront card padding. */
[data-fb-preview-frame] #custom-registration-container,
[data-fb-preview-frame] .approvefy-registration#custom-registration-container {
  margin-block: 0;
}
[data-fb-preview-frame] #custom-registration-container .approvefy-form-title,
[data-fb-preview-frame] #custom-registration-container h2.approvefy-form-title {
  margin-top: 0;
}
@media (prefers-reduced-motion: reduce) {
  [data-fb-preview-frame] {
    transition: none;
  }
}
`;

/** @deprecated Use FORM_BUILDER_PREVIEW_RESPONSIVE_CSS — kept as alias for imports. */
export const FORM_BUILDER_PREVIEW_MOBILE_CSS = FORM_BUILDER_PREVIEW_RESPONSIVE_CSS;
