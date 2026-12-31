/**
 * Compact Validation rules editor for Form Builder Advanced settings.
 * Test input is local-only and must not dirty the form.
 */
import { useMemo, useState } from "react";
import { FieldSettingsInfo } from "./FieldSettingsAccordion";
import {
  canHaveAdvancedValidation,
  evaluateFieldValidation,
  escapeValidationMessage,
  fieldValidationForPersistence,
  ruleTypesForFieldType,
  sanitizeFieldValidation,
  type FieldValidationConfig,
  type FieldValidationFormatPreset,
  type FieldValidationRule,
} from "../lib/field-validation";
import {
  readPolarisFieldValue as readInputValue,
  readPolarisFieldValue as readSelectValue,
  readPolarisCheckboxChecked as readChecked,
} from "../lib/polaris-field-events";
import { useAdminUiLanguage } from "../lib/use-admin-ui";
import { getFormBuilderAdminUiStrings } from "../lib/form-builder-admin-ui-i18n";

type Props = {
  fieldType: string;
  value: unknown;
  textFormat?: string;
  minRequired?: number;
  options?: Array<string | { id?: string; label?: string; value?: string; text?: string }>;
  onChange: (next: FieldValidationConfig | undefined) => void;
};

function hasRule(rules: FieldValidationRule[], type: string): boolean {
  return rules.some((r) => r.type === type);
}

function getNum(rules: FieldValidationRule[], type: string): string {
  const r = rules.find((x) => x.type === type) as { value?: number } | undefined;
  return r?.value != null ? String(r.value) : "";
}

function getStr(rules: FieldValidationRule[], type: string): string {
  const r = rules.find((x) => x.type === type) as { value?: string } | undefined;
  return r?.value ?? "";
}

function getDomains(rules: FieldValidationRule[], type: string): string {
  const r = rules.find((x) => x.type === type) as { value?: string[] } | undefined;
  return Array.isArray(r?.value) ? r!.value.join("\n") : "";
}

export function FieldValidationEditor({
  fieldType,
  value,
  textFormat,
  minRequired,
  options,
  onChange,
}: Props) {
  const adminUiLanguage = useAdminUiLanguage();
  const ui = useMemo(
    () => getFormBuilderAdminUiStrings(adminUiLanguage),
    [adminUiLanguage],
  );
  const formatOptions: { label: string; value: FieldValidationFormatPreset }[] = [
    { label: ui.validationFormatDigits, value: "digits" },
    { label: ui.validationFormatLetters, value: "letters" },
    { label: ui.validationFormatLettersSpaces, value: "letters_spaces" },
    { label: ui.validationFormatAlphanumeric, value: "alphanumeric" },
    { label: ui.validationFormatAlphanumericSpaces, value: "alphanumeric_spaces" },
    { label: ui.validationFormatAlphanumericHyphen, value: "alphanumeric_hyphen_underscore" },
    { label: ui.validationFormatPostal, value: "postal_code" },
    { label: ui.validationFormatVat, value: "vat_like" },
    { label: ui.validationFormatCompanyId, value: "company_id_like" },
  ];
  const allowed = canHaveAdvancedValidation(fieldType);
  const allowedRules = useMemo(() => new Set(ruleTypesForFieldType(fieldType)), [fieldType]);

  const config = useMemo(() => {
    const { config: c } = sanitizeFieldValidation(value);
    return c ?? { version: 1 as const, rules: [] as FieldValidationRule[] };
  }, [value]);

  const [testValue, setTestValue] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  if (!allowed) {
    return (
      <s-banner tone="info">
        <s-paragraph>{ui.validationUnavailable}</s-paragraph>
      </s-banner>
    );
  }

  const emitRules = (nextRules: FieldValidationRule[], errorMessage?: string) => {
    const draft: FieldValidationConfig = {
      version: 1,
      rules: nextRules,
      errorMessage: errorMessage ?? config.errorMessage,
    };
    // Keep draft in form state for Save validation; empty rules clear the config.
    if (nextRules.length === 0 && !(draft.errorMessage || "").trim()) {
      onChange(undefined);
      return;
    }
    onChange(draft);
  };

  const upsert = (rule: FieldValidationRule | null, removeType: string) => {
    const filtered = config.rules.filter((r) => r.type !== removeType);
    if (rule) filtered.push(rule);
    emitRules(filtered);
  };

  const resetAll = () => {
    setTestValue("");
    setTestResult(null);
    onChange(undefined);
  };

  const runTest = () => {
    const persisted = fieldValidationForPersistence(config) ?? null;
    const result = evaluateFieldValidation(persisted, testValue, {
      fieldType,
      textFormat,
      minRequired,
      options,
      applicable: true,
      required: false,
    });
    if (result.ok) {
      setTestResult({ ok: true, message: ui.validationValidInput });
    } else {
      setTestResult({
        ok: false,
        message: `${result.issues[0]?.ruleType}: ${result.issues[0]?.message}`,
      });
    }
  };

  const configured = (config.rules?.length ?? 0) > 0;

  return (
    <s-stack gap="small-300">
      <s-stack direction="inline" gap="small-200" alignItems="center">
        <s-text color="subdued">
          {configured ? ui.validationRulesConfigured : ui.validationNoExtraRules}
        </s-text>
        <FieldSettingsInfo id={`validation-help-${fieldType}`} label={ui.moreInformation}>
          <s-paragraph>{ui.validationHelp}</s-paragraph>
        </FieldSettingsInfo>
      </s-stack>

      {(allowedRules.has("minLength") || allowedRules.has("maxLength")) && (
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(140px, 1fr))" gap="small-200">
          {allowedRules.has("minLength") && (
            <s-number-field
              label={ui.validationMinLength}
              value={getNum(config.rules, "minLength")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (v === "") upsert(null, "minLength");
                else upsert({ type: "minLength", value: parseInt(v, 10) || 0 }, "minLength");
              }}
              autocomplete="off"
              min={0}
            />
          )}
          {allowedRules.has("maxLength") && (
            <s-number-field
              label={ui.validationMaxLength}
              value={getNum(config.rules, "maxLength")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (v === "") upsert(null, "maxLength");
                else upsert({ type: "maxLength", value: parseInt(v, 10) || 0 }, "maxLength");
              }}
              autocomplete="off"
              min={0}
            />
          )}
        </s-grid>
      )}

      {allowedRules.has("format") && (
        <s-select
          label={ui.validationFormatPreset}
          value={getStr(config.rules, "format")}
          onChange={(e: Event) => {
            const v = readSelectValue(e) as FieldValidationFormatPreset;
            if (!v) upsert(null, "format");
            else upsert({ type: "format", value: v }, "format");
          }}
        >
          <s-option value="">{ui.validationFormatNone}</s-option>
          {formatOptions.map((o) => (
            <s-option key={o.value} value={o.value}>
              {o.label}
            </s-option>
          ))}
        </s-select>
      )}

      {allowedRules.has("startsWith") && (
        <s-text-field
          label={ui.validationStartsWith}
          value={getStr(config.rules, "startsWith")}
          onInput={(e: Event) => {
            const v = readInputValue(e);
            if (!v.trim()) upsert(null, "startsWith");
            else upsert({ type: "startsWith", value: v }, "startsWith");
          }}
          autocomplete="off"
        />
      )}
      {allowedRules.has("endsWith") && (
        <s-text-field
          label={ui.validationEndsWith}
          value={getStr(config.rules, "endsWith")}
          onInput={(e: Event) => {
            const v = readInputValue(e);
            if (!v.trim()) upsert(null, "endsWith");
            else upsert({ type: "endsWith", value: v }, "endsWith");
          }}
          autocomplete="off"
        />
      )}
      {allowedRules.has("contains") && (
        <s-text-field
          label={ui.validationContains}
          value={getStr(config.rules, "contains")}
          onInput={(e: Event) => {
            const v = readInputValue(e);
            if (!v.trim()) upsert(null, "contains");
            else upsert({ type: "contains", value: v }, "contains");
          }}
          autocomplete="off"
        />
      )}

      {allowedRules.has("safePattern") && (
        <s-stack gap="small-100">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-text>{ui.validationSafePattern}</s-text>
            <FieldSettingsInfo id={`safe-pattern-help-${fieldType}`} label={ui.moreInformation}>
              <s-paragraph>{ui.validationSafePatternHelp}</s-paragraph>
            </FieldSettingsInfo>
          </s-stack>
          <s-text-field
            label={ui.validationSafePattern}
            labelAccessibilityVisibility="exclusive"
            value={
              (config.rules.find((r) => r.type === "safePattern") as { pattern?: string } | undefined)
                ?.pattern || ""
            }
            onInput={(e: Event) => {
              const v = readInputValue(e);
              if (!v.trim()) upsert(null, "safePattern");
              else upsert({ type: "safePattern", pattern: v }, "safePattern");
            }}
            autocomplete="off"
          />
        </s-stack>
      )}

      {(allowedRules.has("minValue") || allowedRules.has("maxValue")) && (
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(140px, 1fr))" gap="small-200">
          {allowedRules.has("minValue") && (
            <s-number-field
              label={ui.validationMinValue}
              value={getNum(config.rules, "minValue")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (v === "") upsert(null, "minValue");
                else upsert({ type: "minValue", value: Number(v) }, "minValue");
              }}
              autocomplete="off"
            />
          )}
          {allowedRules.has("maxValue") && (
            <s-number-field
              label={ui.validationMaxValue}
              value={getNum(config.rules, "maxValue")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (v === "") upsert(null, "maxValue");
                else upsert({ type: "maxValue", value: Number(v) }, "maxValue");
              }}
              autocomplete="off"
            />
          )}
        </s-grid>
      )}
      {allowedRules.has("integerOnly") && (
        <s-checkbox
          label={ui.validationIntegerOnly}
          checked={hasRule(config.rules, "integerOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "integerOnly" }, "integerOnly");
            else upsert(null, "integerOnly");
          }}
        />
      )}
      {allowedRules.has("nonNegative") && (
        <s-checkbox
          label={ui.validationNonNegative}
          checked={hasRule(config.rules, "nonNegative")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "nonNegative" }, "nonNegative");
            else upsert(null, "nonNegative");
          }}
        />
      )}
      {allowedRules.has("positive") && (
        <s-checkbox
          label={ui.validationPositiveOnly}
          checked={hasRule(config.rules, "positive")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "positive" }, "positive");
            else upsert(null, "positive");
          }}
        />
      )}

      {(allowedRules.has("minDate") || allowedRules.has("maxDate")) && (
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(140px, 1fr))" gap="small-200">
          {allowedRules.has("minDate") && (
            <s-text-field
              label={ui.validationEarliestDate}
              value={getStr(config.rules, "minDate")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (!v.trim()) upsert(null, "minDate");
                else upsert({ type: "minDate", value: v }, "minDate");
              }}
              autocomplete="off"
            />
          )}
          {allowedRules.has("maxDate") && (
            <s-text-field
              label={ui.validationLatestDate}
              value={getStr(config.rules, "maxDate")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (!v.trim()) upsert(null, "maxDate");
                else upsert({ type: "maxDate", value: v }, "maxDate");
              }}
              autocomplete="off"
            />
          )}
        </s-grid>
      )}
      {allowedRules.has("pastOnly") && (
        <s-checkbox
          label={ui.validationPastOnly}
          checked={hasRule(config.rules, "pastOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "pastOnly" }, "pastOnly");
            else upsert(null, "pastOnly");
          }}
        />
      )}
      {allowedRules.has("futureOnly") && (
        <s-checkbox
          label={ui.validationFutureOnly}
          checked={hasRule(config.rules, "futureOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "futureOnly" }, "futureOnly");
            else upsert(null, "futureOnly");
          }}
        />
      )}

      {allowedRules.has("urlHttpsOnly") && (
        <s-checkbox
          label={ui.validationHttpsOnly}
          checked={hasRule(config.rules, "urlHttpsOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "urlHttpsOnly" }, "urlHttpsOnly");
            else upsert(null, "urlHttpsOnly");
          }}
        />
      )}

      {allowedRules.has("emailAllowDomains") && (
        <s-stack gap="small-100">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-text>{ui.validationEmailAllowDomains}</s-text>
            <FieldSettingsInfo id={`email-domain-help-${fieldType}`} label={ui.moreInformation}>
              <s-paragraph>{ui.validationEmailDomainHelp}</s-paragraph>
            </FieldSettingsInfo>
          </s-stack>
        <s-text-area
          label={ui.validationEmailAllowDomainsLine}
          value={getDomains(config.rules, "emailAllowDomains")}
          onInput={(e: Event) => {
            const lines = readInputValue(e)
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!lines.length) upsert(null, "emailAllowDomains");
            else upsert({ type: "emailAllowDomains", value: lines }, "emailAllowDomains");
          }}
          rows={3}
        />
        </s-stack>
      )}
      {allowedRules.has("emailBlockDomains") && (
        <s-text-area
          label={ui.validationEmailBlockDomains}
          value={getDomains(config.rules, "emailBlockDomains")}
          onInput={(e: Event) => {
            const lines = readInputValue(e)
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!lines.length) upsert(null, "emailBlockDomains");
            else upsert({ type: "emailBlockDomains", value: lines }, "emailBlockDomains");
          }}
          rows={3}
        />
      )}
      {allowedRules.has("emailAllowSubdomains") && (
        <s-checkbox
          label={ui.validationEmailSubdomains}
          checked={
            (
              config.rules.find((r) => r.type === "emailAllowSubdomains") as
                | { value?: boolean }
                | undefined
            )?.value === true
          }
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "emailAllowSubdomains", value: true }, "emailAllowSubdomains");
            else upsert(null, "emailAllowSubdomains");
          }}
        />
      )}

      {(allowedRules.has("minSelections") || allowedRules.has("maxSelections")) && (
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(140px, 1fr))" gap="small-200">
          {allowedRules.has("minSelections") && (
            <s-number-field
              label={ui.validationMinSelections}
              value={getNum(config.rules, "minSelections")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (v === "") upsert(null, "minSelections");
                else upsert({ type: "minSelections", value: parseInt(v, 10) || 0 }, "minSelections");
              }}
              autocomplete="off"
              min={0}
            />
          )}
          {allowedRules.has("maxSelections") && (
            <s-number-field
              label={ui.validationMaxSelections}
              value={getNum(config.rules, "maxSelections")}
              onInput={(e: Event) => {
                const v = readInputValue(e);
                if (v === "") upsert(null, "maxSelections");
                else upsert({ type: "maxSelections", value: parseInt(v, 10) || 0 }, "maxSelections");
              }}
              autocomplete="off"
              min={0}
            />
          )}
        </s-grid>
      )}
      {allowedRules.has("allowedOptions") && (
        <s-checkbox
          label={ui.validationAllowedOptions}
          checked={hasRule(config.rules, "allowedOptions")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "allowedOptions" }, "allowedOptions");
            else upsert(null, "allowedOptions");
          }}
        />
      )}

      <s-text-field
        label={ui.validationCustomError}
        value={config.errorMessage || ""}
        onInput={(e: Event) => {
          const msg = escapeValidationMessage(readInputValue(e));
          emitRules(config.rules, msg || undefined);
        }}
        autocomplete="off"
      />

      <s-stack direction="inline" gap="small-200" alignItems="center">
        <s-text type="strong">{ui.validationTest}</s-text>
        <FieldSettingsInfo id={`validation-test-help-${fieldType}`} label={ui.moreInformation}>
          <s-paragraph>{ui.validationTestHelp}</s-paragraph>
        </FieldSettingsInfo>
      </s-stack>
      <s-stack direction="inline" gap="small-200" alignItems="end">
        <s-text-field
          label={ui.validationSampleValue}
          value={testValue}
          onInput={(e: Event) => {
            setTestValue(readInputValue(e));
            setTestResult(null);
          }}
          autocomplete="off"
        />
        <s-button type="button" variant="secondary" onClick={runTest}>
          {ui.validationTestButton}
        </s-button>
        <s-button
          type="button"
          variant="tertiary"
          onClick={() => {
            setTestValue("");
            setTestResult(null);
          }}
        >
          {ui.validationClear}
        </s-button>
      </s-stack>
      {testResult && (
        <s-banner tone={testResult.ok ? "success" : "critical"}>
          <s-paragraph>{testResult.message}</s-paragraph>
        </s-banner>
      )}

      <s-button type="button" variant="tertiary" onClick={resetAll}>
        {ui.validationReset}
      </s-button>
    </s-stack>
  );
}
