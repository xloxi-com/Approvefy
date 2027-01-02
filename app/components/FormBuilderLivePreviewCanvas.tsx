import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  FORM_BUILDER_PREVIEW_RESPONSIVE_CSS,
  getPreviewDeviceViewport,
  type PreviewDevice,
} from "../lib/form-builder-preview-viewport";
import { FormBuilderLivePreviewField, type LivePreviewFormField } from "./FormBuilderLivePreviewField";

type CountryOption = { label: string; value: string };

export type FormBuilderLivePreviewCanvasProps = {
  device: PreviewDevice;
  /** When false, skip fit-to-panel sizing (expanded modal). Default true. */
  fitToPanel?: boolean;
  storefrontRegistrationBaseCss: string;
  previewAppearanceCss: string;
  /** Matches storefront card layout for preview/storefront parity. */
  cardLayout?: "card" | "borderless";
  storefrontHeading: string;
  storefrontDescription: string;
  storefrontSubmitButtonText: string;
  submitFallbackText: string;
  multiStep: boolean;
  showProgressBar: boolean;
  currentPreviewStep: number;
  previewStepCount: number;
  onPreviewStepChange: (step: number) => void;
  previewFieldsToShow: LivePreviewFormField[];
  emptyFieldsLabel: ReactNode;
  shopCountryCode: string;
  countryOptions: CountryOption[];
  phoneDialByCode: Record<string, string>;
  phoneFlagCdn: string;
  dateFormatPlaceholders: Record<string, string>;
  errorColor?: string;
  resolveFieldKey: (field: LivePreviewFormField) => string;
  previewValues?: Record<string, unknown>;
  onPreviewValueChange: (key: string, value: string) => void;
  previousStepLabel: string;
  nextStepLabel: string;
  submitStepLabel: string;
  stepOfLabel: (step: number, max: number) => string;
  percentCompleteLabel: (pct: number) => string;
};

/**
 * Shared live-preview canvas used by the Form Builder panel and expanded modal.
 *
 * Inline (fitToPanel): layout width tracks the available panel so the form stays
 * readable. Device mode (`data-fb-preview-mode`) still drives breakpoint simulation.
 * Expanded modal: full device viewport widths, no fit compression.
 *
 * Mount at most one instance at a time to keep `#custom-registration-container` unique.
 */
export function FormBuilderLivePreviewCanvas({
  device,
  fitToPanel = true,
  storefrontRegistrationBaseCss,
  previewAppearanceCss,
  cardLayout = "card",
  storefrontHeading,
  storefrontDescription,
  storefrontSubmitButtonText,
  submitFallbackText,
  multiStep,
  showProgressBar,
  currentPreviewStep,
  previewStepCount,
  onPreviewStepChange,
  previewFieldsToShow,
  emptyFieldsLabel,
  shopCountryCode,
  countryOptions,
  phoneDialByCode,
  phoneFlagCdn,
  dateFormatPlaceholders,
  errorColor,
  resolveFieldKey,
  previewValues,
  onPreviewValueChange,
  previousStepLabel,
  nextStepLabel,
  submitStepLabel,
  stepOfLabel,
  percentCompleteLabel,
}: FormBuilderLivePreviewCanvasProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);

  useEffect(() => {
    if (!fitToPanel) {
      setAvailableWidth(0);
      return;
    }
    const el = shellRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? 0;
      setAvailableWidth((prev) => (Math.abs(prev - width) < 0.5 ? prev : width));
    });
    ro.observe(el);
    setAvailableWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, [fitToPanel]);

  const vp = getPreviewDeviceViewport(device);

  /**
   * Readable inline preview: use the panel width (capped at the device viewport)
   * instead of shrinking a fixed 1280px frame with CSS scale. Expanded modal keeps
   * the authoritative device width for full-device inspection.
   */
  const layoutWidth = useMemo(() => {
    if (!fitToPanel) return vp.width;
    if (availableWidth <= 0) return Math.min(vp.width, 640);
    return Math.max(280, Math.min(vp.width, Math.floor(availableWidth)));
  }, [availableWidth, fitToPanel, vp.width]);

  const frameStyle = useMemo((): CSSProperties => {
    return {
      width: `${layoutWidth}px`,
      maxWidth: "100%",
      minWidth: 0,
      boxSizing: "border-box",
    };
  }, [layoutWidth]);

  const combinedAppearanceCss = `${previewAppearanceCss}\n${FORM_BUILDER_PREVIEW_RESPONSIVE_CSS}`;
  const progressPct = Math.min(100, Math.round((currentPreviewStep / Math.max(1, previewStepCount)) * 100));
  /** Avoid FOUC: wait for panel measure + storefront base CSS before revealing. */
  const previewReady = Boolean(storefrontRegistrationBaseCss) && (!fitToPanel || availableWidth > 0);

  return (
    <div
      ref={shellRef}
      data-fb-preview-shell=""
      data-fb-preview-device={device}
      style={{
        width: "100%",
        maxWidth: "100%",
        minWidth: 0,
        overflowX: fitToPanel ? "hidden" : "auto",
        overflowY: "visible",
      }}
    >
      <div
        data-fb-preview-mode={device}
        data-fb-preview-frame=""
        data-fb-preview-width={String(layoutWidth)}
        data-fb-preview-scale="1.000"
        data-fb-preview-ready={previewReady ? "true" : "false"}
        style={{
          ...frameStyle,
          visibility: previewReady ? "visible" : "hidden",
        }}
      >
        <style dangerouslySetInnerHTML={{ __html: storefrontRegistrationBaseCss }} />
        <style dangerouslySetInnerHTML={{ __html: combinedAppearanceCss }} />
        <div
          id="custom-registration-container"
          className={
            cardLayout === "borderless"
              ? "approvefy-registration approvefy-card-layout--borderless"
              : "approvefy-registration"
          }
          data-approvefy-registration-root=""
          data-approvefy-card-layout={cardLayout}
        >
          {(storefrontHeading || "").trim() ? (
            <h2 className="approvefy-form-title">{(storefrontHeading || "").trim()}</h2>
          ) : null}
          {(storefrontDescription || "").trim() ? (
            <p className="approvefy-form-description form-description">
              {(storefrontDescription || "").trim()}
            </p>
          ) : null}
          {/*
            Use a div (not <form>) so Shopify Admin form styles cannot crush the grid.
            Class matches storefront `.custom-registration-form-el` layout CSS.
          */}
          <div id="custom-registration-form" className="custom-registration-form-el">
            {multiStep && previewStepCount > 1 ? (
              <>
                {showProgressBar ? (
                  <div className="approvefy-step-progress">
                    <div className="approvefy-step-progress-track">
                      <div
                        className="approvefy-step-progress-bar"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <span className="approvefy-step-progress-text">
                      {percentCompleteLabel(progressPct)}
                    </span>
                  </div>
                ) : null}
                <p className="approvefy-form-description form-description">
                  {stepOfLabel(currentPreviewStep, previewStepCount)}
                </p>
              </>
            ) : null}
            <div className="form-fields-grid">
              {previewFieldsToShow.length === 0 ? emptyFieldsLabel : null}
              {previewFieldsToShow.map((field, i) => {
                const resolvedKey = resolveFieldKey(field);
                return (
                  <FormBuilderLivePreviewField
                    key={field.sortKey || `${field.type}-${i}`}
                    field={field}
                    index={i}
                    shopCountryCode={shopCountryCode}
                    countryOptions={countryOptions}
                    phoneDialByCode={phoneDialByCode}
                    phoneFlagCdn={phoneFlagCdn}
                    dateFormatPlaceholders={dateFormatPlaceholders}
                    theme={{ errorColor }}
                    fieldKey={resolvedKey}
                    previewValue={
                      previewValues && resolvedKey && previewValues[resolvedKey] != null
                        ? String(previewValues[resolvedKey])
                        : undefined
                    }
                    onPreviewValueChange={onPreviewValueChange}
                  />
                );
              })}
            </div>
            {multiStep && previewStepCount > 1 ? (
              <div className="form-step-nav approvefy-step-nav-wrap">
                <button
                  type="button"
                  className="custom-prev-btn"
                  disabled={currentPreviewStep <= 1}
                  onClick={() => onPreviewStepChange(Math.max(1, currentPreviewStep - 1))}
                >
                  {previousStepLabel}
                </button>
                <button
                  type="button"
                  className="custom-next-btn"
                  onClick={() => {
                    if (currentPreviewStep >= previewStepCount) return;
                    onPreviewStepChange(currentPreviewStep + 1);
                  }}
                >
                  {currentPreviewStep >= previewStepCount ? submitStepLabel : nextStepLabel}
                </button>
              </div>
            ) : (
              <button type="button" className="custom-submit-btn form-final-step">
                {(storefrontSubmitButtonText || "").trim() || submitFallbackText}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
