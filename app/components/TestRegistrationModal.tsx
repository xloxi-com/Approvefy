import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  generateSyntheticSampleValues,
  type TestRegistrationRunResult,
  type TestResultCategory,
} from "../lib/test-registration-mode";
import { COUNTRY_ENTRIES } from "../lib/country-code";
import {
  buildConditionalValueMap,
  evaluateAllVisibility,
  normalizeFieldTypeKey,
  resolveFieldKey,
  type ConditionalFieldMeta,
} from "../lib/conditional-logic";
import { isCustomFieldTranslationKey } from "../lib/custom-field-translations";
import { formSupportsMultiStepSettings } from "../lib/default-form-config";
import { getFormBuilderAdminUiStrings } from "../lib/form-builder-admin-ui-i18n";
import {
  getTestRegistrationUiStrings,
  isTestRegistrationCategoryId,
  testRegistrationDetailText,
  testRegistrationErrorMessage,
  testRegistrationIssueMessage,
  type TestRegistrationUiStrings,
} from "../lib/test-registration-ui-i18n";
import {
  readPolarisCheckboxChecked,
  readPolarisFieldValue,
} from "../lib/polaris-field-events";
import { resolveSubmitNameForRegistrationField } from "../lib/registration-validation";

type OverlayModalElement = HTMLElement & {
  showOverlay?: () => void;
  hideOverlay?: () => void;
};

export type TestRegistrationModalProps = {
  open: boolean;
  onClose: () => void;
  formId: string | null;
  formType: string;
  showProgressBar: boolean;
  /** Current editor fields (may be unsaved). */
  draftFields: unknown[];
  isDirty: boolean;
  customerTags: string;
  adminUiLanguage?: string;
};

function statusTone(status: TestResultCategory["status"]): "success" | "critical" | "warning" | "info" {
  if (status === "passed") return "success";
  if (status === "failed") return "critical";
  if (status === "warning") return "warning";
  return "info";
}

/** Merchant-facing badge copy — never show raw enum tokens like `not_tested`. */
function statusLabel(
  cat: TestResultCategory,
  ui: ReturnType<typeof getFormBuilderAdminUiStrings>,
): string {
  switch (cat.status) {
    case "passed":
      return ui.testStatusPassed;
    case "failed":
      return ui.testStatusFailed;
    case "warning":
      return ui.testStatusWarning;
    case "simulated":
      return ui.testStatusSimulated;
    case "not_tested":
      // Blocked by prior failure = genuinely untested; otherwise feature not configured.
      return cat.reason === "blocked" ? ui.testStatusNotTested : ui.testStatusNotApplicable;
    default:
      return ui.testStatusNotApplicable;
  }
}

/** Hide internal create-idempotency noise; keep real failures/warnings. */
function visibleResultCategories(categories: TestResultCategory[]): TestResultCategory[] {
  return categories.filter((cat: { id: string }) => cat.id !== "idem");
}

function categoryTitle(cat: TestResultCategory, tr: TestRegistrationUiStrings): string {
  return isTestRegistrationCategoryId(cat.id) ? tr.categories[cat.id] : cat.label;
}

function categoryDetail(cat: TestResultCategory, tr: TestRegistrationUiStrings): string {
  return cat.detailKey ? testRegistrationDetailText(tr, cat.detailKey, cat.detailParams) : cat.detail;
}

export function TestRegistrationResultSummary({
  result,
  ui,
  tr,
}: {
  result: TestRegistrationRunResult;
  ui: ReturnType<typeof getFormBuilderAdminUiStrings>;
  tr: TestRegistrationUiStrings;
}) {
  return (
    <s-box border="small base solid" borderRadius="base" padding="small">
      <div role="status" aria-live="polite">
        <s-stack gap="small-200">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-heading>{ui.testResults}</s-heading>
            <s-badge tone={result.ok ? "success" : "critical"}>
              {result.ok ? ui.testPassed : ui.testFailed}
            </s-badge>
          </s-stack>
          {visibleResultCategories(result.categories).map((cat) => {
            const detail = categoryDetail(cat, tr);
            return (
              <s-stack key={cat.id} gap="none">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-badge tone={statusTone(cat.status)}>{statusLabel(cat, ui)}</s-badge>
                  <s-text type="strong">{categoryTitle(cat, tr)}</s-text>
                </s-stack>
                {detail ? <s-paragraph color="subdued">{detail}</s-paragraph> : null}
              </s-stack>
            );
          })}
        </s-stack>
      </div>
    </s-box>
  );
}

const SIMULATED_TEST_FILE = { name: "test-document.pdf", size: 1024, type: "application/pdf" };

function fieldSubmitKey(field: Record<string, unknown>, index: number): string {
  const type = normalizeFieldTypeKey(field.type);
  if (type === "country") {
    const tk = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
    if (tk && isCustomFieldTranslationKey(tk)) return tk;
    return "country";
  }
  return resolveSubmitNameForRegistrationField(field, index);
}

export function TestRegistrationModal({
  open,
  onClose,
  formId,
  formType,
  showProgressBar,
  draftFields,
  isDirty,
  customerTags,
  adminUiLanguage = "en",
}: TestRegistrationModalProps) {
  const modalRef = useRef<OverlayModalElement | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [customFields, setCustomFields] = useState<Record<string, string>>({});
  const [simulatedFiles, setSimulatedFiles] = useState<Record<string, boolean>>({});
  const [source, setSource] = useState<"draft" | "saved">(isDirty ? "draft" : "saved");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TestRegistrationRunResult | null>(null);
  const [step, setStep] = useState(1);
  const ui = useMemo(() => getFormBuilderAdminUiStrings(adminUiLanguage), [adminUiLanguage]);
  const tr = useMemo(() => getTestRegistrationUiStrings(adminUiLanguage), [adminUiLanguage]);

  const fields = useMemo(
    () =>
      (Array.isArray(draftFields) ? draftFields : []).filter(
        (f): f is Record<string, unknown> => Boolean(f && typeof f === "object"),
      ),
    [draftFields],
  );

  const maxStep = useMemo(() => {
    if (!formSupportsMultiStepSettings(formType)) return 1;
    return Math.max(1, ...fields.map((f) => Math.max(1, Number(f.step) || 1)));
  }, [fields, formType]);

  const resetData = useCallback(() => {
    setValues({});
    setCustomFields({});
    setSimulatedFiles({});
    setResult(null);
    setError(null);
    setStep(1);
  }, []);

  const fillSamples = useCallback(() => {
    const samples = generateSyntheticSampleValues(fields);
    setValues({
      email: samples.email || "",
      firstName: samples.firstName || "",
      lastName: samples.lastName || "",
      phone: samples.phone || "",
      company: samples.company || "",
      companyId: samples.companyId || "",
      taxId: samples.taxId || "",
      address: samples.address || "",
      address2: samples.address2 || "",
      city: samples.city || "",
      state: samples.state || "",
      zipCode: samples.zipCode || "",
      country: samples.country || "",
    });
    setCustomFields(samples.customFields || {});
    setResult(null);
    setError(null);
  }, [fields]);

  useEffect(() => {
    const el = modalRef.current;
    if (!el) return;
    if (open) {
      el.showOverlay?.();
      setSource(isDirty ? "draft" : formId ? "saved" : "draft");
    } else {
      el.hideOverlay?.();
      resetData();
    }
  }, [open, isDirty, formId, resetData]);

  const setFieldValue = (key: string, value: string, isCustom: boolean) => {
    if (isCustom) setCustomFields((prev) => ({ ...prev, [key]: value }));
    else setValues((prev) => ({ ...prev, [key]: value }));
  };

  const runTest = async () => {
    setRunning(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        source,
        formId: formId || undefined,
        formType,
        showProgressBar,
        customerTags: customerTags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        values: {
          ...values,
          customFields,
        },
        fileMeta: Object.keys(simulatedFiles)
          .filter((fieldKey) => simulatedFiles[fieldKey])
          .map((fieldKey) => ({ fieldKey, files: [SIMULATED_TEST_FILE] })),
      };
      if (source === "draft") {
        payload.fields = draftFields;
      }
      const res = await fetch("/app/api/test-registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        code?: string;
        result?: TestRegistrationRunResult;
      };
      if (!res.ok || !data.result) {
        setError(testRegistrationErrorMessage(tr, data.code));
        setResult(null);
      } else {
        setResult(data.result);
      }
    } catch {
      setError(tr.modal.runUnreachable);
      setResult(null);
    } finally {
      setRunning(false);
    }
  };

  const conditionalMetas = useMemo<ConditionalFieldMeta[]>(
    () =>
      fields.map((f) => ({
        type: normalizeFieldTypeKey(f.type),
        sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
        translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
        label: typeof f.label === "string" ? f.label : null,
        enabled: f.enabled !== false,
        step: typeof f.step === "number" ? f.step : Number(f.step) || 1,
        options: Array.isArray(f.options) ? f.options : undefined,
        conditionalLogic: f.conditionalLogic,
      })),
    [fields],
  );

  const liveVisibility = useMemo(() => {
    const payload: Record<string, unknown> = {
      ...values,
      ...customFields,
    };
    const condValues = buildConditionalValueMap(conditionalMetas, payload);
    return evaluateAllVisibility(conditionalMetas, condValues);
  }, [conditionalMetas, values, customFields]);

  const indexedVisibleFields = useMemo(() => {
    return fields
      .map((field, index) => ({ field, index }))
      .filter(({ field }) => {
        if (field.enabled === false) return false;
        const type = normalizeFieldTypeKey(field.type);
        if (
          type === "heading" ||
          type === "password" ||
          type === "company_tax_information"
        ) {
          return false;
        }
        const condKey = resolveFieldKey({
          type,
          sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
          translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
          label: typeof field.label === "string" ? field.label : null,
        });
        if (condKey && liveVisibility.get(condKey) === false) return false;
        if (maxStep > 1 && Number(field.step || 1) !== step) return false;
        return true;
      });
  }, [fields, liveVisibility, maxStep, step]);

  return (
    <s-modal
      id="test-registration-modal"
      ref={(el) => {
        modalRef.current = el as OverlayModalElement | null;
      }}
      heading={ui.testRegistrationHeading}
      size="large-100"
      onHide={() => {
        if (running) return;
        onClose();
      }}
    >
      <s-stack gap="base">
        <s-banner tone="info">
          <s-paragraph>{ui.testModeBanner}</s-paragraph>
          <s-paragraph>
            {source === "draft" ? ui.testModeDraftNote : ui.testModeSavedNote}
          </s-paragraph>
        </s-banner>

        <s-stack direction="inline" gap="small" alignItems="center">
          <s-button
            variant={source === "draft" ? "primary" : "secondary"}
            disabled={!isDirty && !!formId}
            onClick={() => setSource("draft")}
          >
            {ui.testUnsavedDraft}
          </s-button>
          <s-button
            variant={source === "saved" ? "primary" : "secondary"}
            disabled={!formId}
            onClick={() => setSource("saved")}
          >
            {ui.testLastSaved}
          </s-button>
          <s-button variant="tertiary" onClick={fillSamples} disabled={running}>
            {ui.testFillSample}
          </s-button>
          <s-button variant="tertiary" onClick={resetData} disabled={running}>
            {ui.testReset}
          </s-button>
        </s-stack>

        {maxStep > 1 ? (
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-text>
              {ui.testStepOf.replace("{step}", String(step)).replace("{max}", String(maxStep))}
            </s-text>
            <s-button
              variant="tertiary"
              disabled={step <= 1 || running}
              onClick={() => setStep((s) => Math.max(1, s - 1))}
            >
              {tr.modal.previous}
            </s-button>
            <s-button
              variant="tertiary"
              disabled={step >= maxStep || running}
              onClick={() => setStep((s) => Math.min(maxStep, s + 1))}
            >
              {tr.modal.next}
            </s-button>
            {showProgressBar ? (
              <s-badge tone="info">{ui.showProgressBar}</s-badge>
            ) : null}
          </s-stack>
        ) : null}

        <s-box border="small base solid" borderRadius="base" padding="base">
          <s-stack gap="small">
            {indexedVisibleFields.map(({ field, index: fieldIdx }) => {
              const type = normalizeFieldTypeKey(field.type);
              const key = fieldSubmitKey(field, fieldIdx);
              const condKey = resolveFieldKey({
                type,
                sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
                translationKey:
                  typeof field.translationKey === "string" ? field.translationKey : null,
                label: typeof field.label === "string" ? field.label : null,
              });
              const tk = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
              const isBuiltin = [
                "email",
                "firstName",
                "lastName",
                "phone",
                "company",
                "companyId",
                "taxId",
                "address",
                "address2",
                "city",
                "state",
                "zipCode",
                "country",
              ].includes(key);
              const value = isBuiltin
                ? values[key] || ""
                : customFields[key] ||
                  (condKey ? customFields[condKey] || "" : "") ||
                  (tk ? customFields[tk] || "" : "");
              const label = String(field.label || key);
              const issue = result?.issues.find(
                (i) =>
                  i.field === key ||
                  i.fieldKey === key ||
                  (condKey !== "" && (i.field === condKey || i.fieldKey === condKey)) ||
                  (tk !== "" && i.field === tk),
              );
              const issueMessage = issue ? testRegistrationIssueMessage(tr, issue) : undefined;
              if (type === "file_upload") {
                const fileKey = condKey || key;
                return (
                  <s-stack key={fileKey} gap="small-200">
                    <s-text type="strong">{`${label}${field.required ? " *" : ""}`}</s-text>
                    <s-checkbox
                      label={ui.testSimulateFileUpload}
                      checked={simulatedFiles[fileKey] === true}
                      onChange={(e: Event) => {
                        const checked = readPolarisCheckboxChecked(e);
                        setSimulatedFiles((prev) => ({ ...prev, [fileKey]: checked }));
                      }}
                    />
                    {issueMessage ? <s-text tone="critical">{issueMessage}</s-text> : null}
                  </s-stack>
                );
              }
              if (type === "country") {
                return (
                  <s-stack key={condKey || key} gap="small-200">
                    <s-select
                      label={`${label}${field.required ? " *" : ""}`}
                      value={value}
                      error={issueMessage}
                      onChange={(e: Event) => {
                        setFieldValue(key, readPolarisFieldValue(e), !isBuiltin);
                      }}
                    >
                      <s-option value="">{tr.modal.selectPlaceholder}</s-option>
                      {COUNTRY_ENTRIES.map((c) => (
                        <s-option key={`${key}-${c.code}`} value={c.code}>
                          {`${c.name} (${c.code})`}
                        </s-option>
                      ))}
                    </s-select>
                  </s-stack>
                );
              }
              if (type === "dropdown" || type === "radio") {
                const opts = Array.isArray(field.options) ? field.options : [];
                return (
                  <s-stack key={condKey || key} gap="small-200">
                    <s-select
                      label={`${label}${field.required ? " *" : ""}`}
                      value={value}
                      error={issueMessage}
                      onChange={(e: Event) => {
                        setFieldValue(key, readPolarisFieldValue(e), !isBuiltin);
                      }}
                    >
                      <s-option value="">{tr.modal.selectPlaceholder}</s-option>
                      {opts.map((opt, idx) => {
                        const optLabel =
                          typeof opt === "string"
                            ? opt
                            : String(
                                (opt as { label?: string; text?: string; value?: string }).label ??
                                  (opt as { text?: string }).text ??
                                  (opt as { value?: string }).value ??
                                  "",
                              );
                        return (
                          <s-option key={`${key}-${idx}`} value={optLabel}>
                            {optLabel}
                          </s-option>
                        );
                      })}
                    </s-select>
                  </s-stack>
                );
              }
              if (type === "checkbox") {
                const opts = Array.isArray(field.options) ? field.options : [];
                let selectedList: string[] = [];
                if (value.trim()) {
                  try {
                    const parsed = JSON.parse(value) as unknown;
                    if (Array.isArray(parsed)) selectedList = parsed.map((x) => String(x));
                    else selectedList = [value];
                  } catch {
                    selectedList = value.split(",").map((s) => s.trim()).filter(Boolean);
                  }
                }
                return (
                  <s-stack key={condKey || key} gap="small-200">
                    <s-text type="strong">{`${label}${field.required ? " *" : ""}`}</s-text>
                    {opts.map((opt, idx) => {
                      const optLabel =
                        typeof opt === "string"
                          ? opt
                          : String(
                              (opt as { label?: string; text?: string; value?: string }).label ??
                                (opt as { text?: string }).text ??
                                (opt as { value?: string }).value ??
                                "",
                            );
                      const isChecked = selectedList.includes(optLabel);
                      return (
                        <s-checkbox
                          key={`${key}-${idx}`}
                          label={optLabel}
                          checked={isChecked}
                          onChange={(e: Event) => {
                            const checked = readPolarisCheckboxChecked(e);
                            const next = checked
                              ? [...selectedList.filter((x) => x !== optLabel), optLabel]
                              : selectedList.filter((x) => x !== optLabel);
                            setFieldValue(key, next.length ? JSON.stringify(next) : "", !isBuiltin);
                          }}
                        />
                      );
                    })}
                    {issueMessage ? <s-text tone="critical">{issueMessage}</s-text> : null}
                  </s-stack>
                );
              }
              return (
                <s-text-field
                  key={condKey || key}
                  label={`${label}${field.required ? " *" : ""}`}
                  value={value}
                  error={issueMessage}
                  autocomplete="off"
                  onInput={(e: Event) => {
                    setFieldValue(key, readPolarisFieldValue(e), !isBuiltin);
                  }}
                />
              );
            })}
            {!indexedVisibleFields.length ? (
              <s-paragraph color="subdued">{tr.modal.noFieldsOnStep}</s-paragraph>
            ) : null}
          </s-stack>
        </s-box>

        {error ? (
          <s-banner tone="critical">
            <s-paragraph>{error}</s-paragraph>
          </s-banner>
        ) : null}

        {result ? <TestRegistrationResultSummary result={result} ui={ui} tr={tr} /> : null}
      </s-stack>

      <s-button
        slot="secondary-actions"
        commandFor="test-registration-modal"
        command="--hide"
        disabled={running}
        onClick={onClose}
      >
        {tr.modal.close}
      </s-button>
      <s-button
        slot="primary-action"
        variant="primary"
        disabled={running || (source === "saved" && !formId)}
        onClick={() => void runTest()}
      >
        {running ? ui.testRunning : ui.testRun}
      </s-button>
    </s-modal>
  );
}
