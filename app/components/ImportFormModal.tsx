import { useCallback, useEffect, useRef, useState } from "react";
import { PORTABLE_FORM_MAX_BYTES } from "../lib/form-config-portable";
import {
  formatImportSelectedFileLabel,
  formatIoCount,
  type FormConfigIoUiStrings,
} from "../lib/form-config-io-ui-i18n";
import {
  formatImportFileSize,
  validateImportFileClient,
} from "../lib/form-import-file";
import type { ImportPreviewSummary } from "../lib/form-config-portable";

type OverlayModalElement = HTMLElement & {
  showOverlay?: () => void;
  hideOverlay?: () => void;
};

type DropZoneElement = HTMLElement & {
  files?: File[];
  value?: string;
  error?: string;
};

export type ImportFormModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blockedByPlan: boolean;
  importing: boolean;
  previewing: boolean;
  importPreview: ImportPreviewSummary | null;
  importRawJson: string;
  importFileName: string;
  importFileSizeBytes: number | null;
  importErrors: string[];
  ioUi: FormConfigIoUiStrings;
  cancelLabel: string;
  onFileAccepted: (file: File) => void;
  onClearSelection: () => void;
  onConfirmImport: () => void;
};

const MODAL_ID = "import-form-modal";

export function ImportFormModal({
  open,
  onOpenChange,
  blockedByPlan,
  importing,
  previewing,
  importPreview,
  importRawJson,
  importFileName,
  importFileSizeBytes,
  importErrors,
  ioUi,
  cancelLabel,
  onFileAccepted,
  onClearSelection,
  onConfirmImport,
}: ImportFormModalProps) {
  const modalRef = useRef<OverlayModalElement | null>(null);
  const dropZoneRef = useRef<DropZoneElement | null>(null);
  const [dropZoneError, setDropZoneError] = useState<string>("");
  const busy = importing || previewing;

  useEffect(() => {
    const el = modalRef.current;
    if (!el) return;
    if (open) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [open]);

  useEffect(() => {
    if (!open) {
      setDropZoneError("");
      const dz = dropZoneRef.current;
      if (dz) dz.value = "";
    }
  }, [open]);

  const resetDropZoneValue = useCallback(() => {
    const dz = dropZoneRef.current;
    if (dz) dz.value = "";
  }, []);

  const handleClearSelection = useCallback(() => {
    setDropZoneError("");
    resetDropZoneValue();
    onClearSelection();
  }, [onClearSelection, resetDropZoneValue]);

  const applyClientFile = useCallback(
    (file: File | null) => {
      if (!file) {
        handleClearSelection();
        return;
      }
      const result = validateImportFileClient(file, PORTABLE_FORM_MAX_BYTES);
      if (!result.ok) {
        if (result.code === "type") setDropZoneError(ioUi.importFileTypeRejected);
        else if (result.code === "size") setDropZoneError(ioUi.importFileTooLarge);
        else setDropZoneError(ioUi.importInvalid);
        resetDropZoneValue();
        onClearSelection();
        return;
      }
      setDropZoneError("");
      onFileAccepted(result.file);
    },
    [handleClearSelection, ioUi.importFileTooLarge, ioUi.importFileTypeRejected, ioUi.importInvalid, onClearSelection, onFileAccepted, resetDropZoneValue],
  );

  const handleDropZoneChange = useCallback(
    (event: Event) => {
      const target = event.currentTarget as DropZoneElement;
      const file = target.files?.[0] ?? null;
      applyClientFile(file);
    },
    [applyClientFile],
  );

  const handleDropRejected = useCallback(() => {
    setDropZoneError(ioUi.importFileTypeRejected);
    resetDropZoneValue();
    onClearSelection();
  }, [ioUi.importFileTypeRejected, onClearSelection, resetDropZoneValue]);

  const handleHide = useCallback(() => {
    if (importing) return;
    setDropZoneError("");
    resetDropZoneValue();
    onOpenChange(false);
  }, [importing, onOpenChange, resetDropZoneValue]);

  const selectedLabel =
    importFileName && importFileSizeBytes != null
      ? formatImportSelectedFileLabel(
          ioUi.importSelectedFile,
          importFileName,
          formatImportFileSize(importFileSizeBytes),
        )
      : importFileName || "";

  const canImport =
    !blockedByPlan &&
    !busy &&
    Boolean(importRawJson) &&
    Boolean(importPreview?.ok) &&
    importErrors.length === 0 &&
    !dropZoneError;

  return (
    <s-modal
      id={MODAL_ID}
      ref={(el) => {
        modalRef.current = el as OverlayModalElement | null;
      }}
      heading={ioUi.importFormModal}
      size="base"
      onHide={handleHide}
    >
      <s-stack gap="base">
        <s-stack gap="small-100">
          <s-paragraph>{ioUi.importDescription}</s-paragraph>
          <s-text color="subdued">{ioUi.importFormatMeta}</s-text>
        </s-stack>

        <s-banner tone="info">
          <s-paragraph>{ioUi.importDraftBanner}</s-paragraph>
        </s-banner>

        <s-paragraph color="subdued">{ioUi.piiWarning}</s-paragraph>

        <s-drop-zone
          ref={(el) => {
            dropZoneRef.current = el as DropZoneElement | null;
          }}
          name="importFormJson"
          label={ioUi.importFileLabel}
          accept=".json,application/json"
          accessibilityLabel={ioUi.importFileLabel}
          disabled={busy || blockedByPlan}
          error={dropZoneError || undefined}
          onChange={handleDropZoneChange}
          onDropRejected={handleDropRejected}
        />

        {selectedLabel ? (
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-icon type="attachment" />
            <s-text>{selectedLabel}</s-text>
            <s-button
              variant="tertiary"
              disabled={busy}
              accessibilityLabel={ioUi.importRemoveFile}
              onClick={handleClearSelection}
            >
              {ioUi.importRemoveFile}
            </s-button>
          </s-stack>
        ) : null}

        {previewing ? (
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-spinner size="base" accessibilityLabel={ioUi.importPreviewing} />
            <s-text color="subdued">{ioUi.importPreviewing}</s-text>
          </s-stack>
        ) : null}

        {importErrors.length > 0 ? (
          <s-banner tone="critical" heading={ioUi.importInvalid}>
            {importErrors.slice(0, 8).map((err) => (
              <s-paragraph key={err}>{err}</s-paragraph>
            ))}
          </s-banner>
        ) : null}

        {importPreview ? (
          <s-box border="small base solid" borderRadius="base" padding="base">
            <s-stack gap="small">
              <s-heading>{ioUi.importPreview}</s-heading>
              <s-paragraph>
                {importPreview.name} · {importPreview.formType}
              </s-paragraph>
              <s-stack direction="inline" gap="small-200">
                <s-badge>{formatIoCount(ioUi.fieldCount, importPreview.fieldCount)}</s-badge>
                <s-badge>
                  {formatIoCount(ioUi.requiredCount, importPreview.requiredCount)}
                </s-badge>
                <s-badge>
                  {formatIoCount(
                    ioUi.conditionalCount,
                    importPreview.conditionalRuleCount,
                  )}
                </s-badge>
                <s-badge>
                  {formatIoCount(
                    ioUi.validationCount,
                    importPreview.validationRuleCount,
                  )}
                </s-badge>
                <s-badge tone="info">
                  {importPreview.multiStep ? ioUi.multiStepYes : ioUi.multiStepNo}
                </s-badge>
              </s-stack>
              {importPreview.unresolvedMetafieldMappings > 0 ? (
                <s-paragraph>
                  {formatIoCount(
                    ioUi.unresolvedMappings,
                    importPreview.unresolvedMetafieldMappings,
                  )}
                </s-paragraph>
              ) : null}
              <s-paragraph color="subdued">{ioUi.appearanceNote}</s-paragraph>
              <s-paragraph color="subdued">{ioUi.cssExcludedNote}</s-paragraph>
              {(importPreview.warnings || []).slice(0, 10).map((w) => (
                <s-paragraph key={w} color="subdued">
                  {w}
                </s-paragraph>
              ))}
            </s-stack>
          </s-box>
        ) : null}
      </s-stack>

      <s-button
        slot="secondary-actions"
        variant="secondary"
        commandFor={MODAL_ID}
        command="--hide"
        disabled={importing}
        onClick={handleHide}
      >
        {cancelLabel}
      </s-button>
      <s-button
        slot="primary-action"
        variant="primary"
        disabled={!canImport}
        loading={importing}
        onClick={onConfirmImport}
      >
        {ioUi.importAsDraft}
      </s-button>
    </s-modal>
  );
}
