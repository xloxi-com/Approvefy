/**
 * Compact Validation rules editor for Form Builder Advanced settings.
 * Test input is local-only and must not dirty the form.
 */
import { useMemo, useState } from "react";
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

type Props = {
  fieldType: string;
  value: unknown;
  textFormat?: string;
  minRequired?: number;
  options?: Array<string | { id?: string; label?: string; value?: string; text?: string }>;
  onChange: (next: FieldValidationConfig | undefined) => void;
};

const FORMAT_OPTIONS: { label: string; value: FieldValidationFormatPreset }[] = [
  { label: "Digits only", value: "digits" },
  { label: "Letters (Unicode)", value: "letters" },
  { label: "Letters + spaces", value: "letters_spaces" },
  { label: "Alphanumeric", value: "alphanumeric" },
  { label: "Alphanumeric + spaces", value: "alphanumeric_spaces" },
  { label: "Alphanumeric + - _", value: "alphanumeric_hyphen_underscore" },
  { label: "Postal code (format)", value: "postal_code" },
  { label: "VAT-like (format only)", value: "vat_like" },
  { label: "Company ID-like (format only)", value: "company_id_like" },
];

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
        <s-paragraph>
          Advanced validation is not available for this field type. Built-in security limits still
          apply.
        </s-paragraph>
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
      setTestResult({ ok: true, message: "Valid input" });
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
      {!configured && (
        <s-paragraph color="subdued">
          Add length, format, domain, numeric, date, or safe pattern rules. Custom JavaScript regex
          is not supported (ReDoS protection).
        </s-paragraph>
      )}

      {allowedRules.has("minLength") && (
        <s-number-field
          label="Minimum length"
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
          label="Maximum length"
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

      {allowedRules.has("format") && (
        <s-select
          label="Format preset"
          value={getStr(config.rules, "format")}
          onChange={(e: Event) => {
            const v = readSelectValue(e) as FieldValidationFormatPreset;
            if (!v) upsert(null, "format");
            else upsert({ type: "format", value: v }, "format");
          }}
        >
          <s-option value="">None (use field Format above if set)</s-option>
          {FORMAT_OPTIONS.map((o) => (
            <s-option key={o.value} value={o.value}>
              {o.label}
            </s-option>
          ))}
        </s-select>
      )}

      {allowedRules.has("startsWith") && (
        <s-text-field
          label="Must start with"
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
          label="Must end with"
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
          label="Must contain"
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
        <s-text-field
          label="Safe pattern"
          value={
            (config.rules.find((r) => r.type === "safePattern") as { pattern?: string } | undefined)
              ?.pattern || ""
          }
          details="Tokens: # digit, @ letter, * alnum, . any, ? optional. Example: ##-####. Not JavaScript regex."
          onInput={(e: Event) => {
            const v = readInputValue(e);
            if (!v.trim()) upsert(null, "safePattern");
            else upsert({ type: "safePattern", pattern: v }, "safePattern");
          }}
          autocomplete="off"
        />
      )}

      {allowedRules.has("minValue") && (
        <s-number-field
          label="Minimum value"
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
          label="Maximum value"
          value={getNum(config.rules, "maxValue")}
          onInput={(e: Event) => {
            const v = readInputValue(e);
            if (v === "") upsert(null, "maxValue");
            else upsert({ type: "maxValue", value: Number(v) }, "maxValue");
          }}
          autocomplete="off"
        />
      )}
      {allowedRules.has("integerOnly") && (
        <s-checkbox
          label="Integer only"
          checked={hasRule(config.rules, "integerOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "integerOnly" }, "integerOnly");
            else upsert(null, "integerOnly");
          }}
        />
      )}
      {allowedRules.has("nonNegative") && (
        <s-checkbox
          label="Non-negative"
          checked={hasRule(config.rules, "nonNegative")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "nonNegative" }, "nonNegative");
            else upsert(null, "nonNegative");
          }}
        />
      )}
      {allowedRules.has("positive") && (
        <s-checkbox
          label="Positive only"
          checked={hasRule(config.rules, "positive")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "positive" }, "positive");
            else upsert(null, "positive");
          }}
        />
      )}

      {allowedRules.has("minDate") && (
        <s-text-field
          label="Earliest date (YYYY-MM-DD)"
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
          label="Latest date (YYYY-MM-DD)"
          value={getStr(config.rules, "maxDate")}
          onInput={(e: Event) => {
            const v = readInputValue(e);
            if (!v.trim()) upsert(null, "maxDate");
            else upsert({ type: "maxDate", value: v }, "maxDate");
          }}
          autocomplete="off"
        />
      )}
      {allowedRules.has("pastOnly") && (
        <s-checkbox
          label="Past dates only (UTC date)"
          checked={hasRule(config.rules, "pastOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "pastOnly" }, "pastOnly");
            else upsert(null, "pastOnly");
          }}
        />
      )}
      {allowedRules.has("futureOnly") && (
        <s-checkbox
          label="Future dates only (UTC date)"
          checked={hasRule(config.rules, "futureOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "futureOnly" }, "futureOnly");
            else upsert(null, "futureOnly");
          }}
        />
      )}

      {allowedRules.has("urlHttpsOnly") && (
        <s-checkbox
          label="HTTPS only"
          checked={hasRule(config.rules, "urlHttpsOnly")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "urlHttpsOnly" }, "urlHttpsOnly");
            else upsert(null, "urlHttpsOnly");
          }}
        />
      )}

      {allowedRules.has("emailAllowDomains") && (
        <s-text-area
          label="Allowed email domains (one per line)"
          value={getDomains(config.rules, "emailAllowDomains")}
          details="Exact domains. Enable subdomain matching separately. Format check only — not mailbox ownership."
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
      )}
      {allowedRules.has("emailBlockDomains") && (
        <s-text-area
          label="Blocked email domains (one per line)"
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
          label="Match subdomains of listed domains"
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

      {allowedRules.has("minSelections") && (
        <s-number-field
          label="Minimum selections"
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
          label="Maximum selections"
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
      {allowedRules.has("allowedOptions") && (
        <s-checkbox
          label="Reject values not in configured options"
          checked={hasRule(config.rules, "allowedOptions")}
          onChange={(e: Event) => {
            if (readChecked(e)) upsert({ type: "allowedOptions" }, "allowedOptions");
            else upsert(null, "allowedOptions");
          }}
        />
      )}

      <s-text-field
        label="Custom error message"
        value={config.errorMessage || ""}
        onInput={(e: Event) => {
          const msg = escapeValidationMessage(readInputValue(e));
          emitRules(config.rules, msg || undefined);
        }}
        autocomplete="off"
      />

      <s-divider />
      <s-text type="strong">Test validation</s-text>
      <s-paragraph color="subdued">
        Uses the same rules as storefront and server. Does not save or create registrations. Avoid
        real customer data.
      </s-paragraph>
      <s-stack direction="inline" gap="small-200" alignItems="end">
        <s-text-field
          label="Sample value"
          value={testValue}
          onInput={(e: Event) => {
            setTestValue(readInputValue(e));
            setTestResult(null);
          }}
          autocomplete="off"
        />
        <s-button type="button" variant="secondary" onClick={runTest}>
          Test
        </s-button>
        <s-button
          type="button"
          variant="tertiary"
          onClick={() => {
            setTestValue("");
            setTestResult(null);
          }}
        >
          Clear
        </s-button>
      </s-stack>
      {testResult && (
        <s-banner tone={testResult.ok ? "success" : "critical"}>
          <s-paragraph>{testResult.message}</s-paragraph>
        </s-banner>
      )}

      <s-button type="button" variant="tertiary" onClick={resetAll}>
        Reset validation rules
      </s-button>
    </s-stack>
  );
}
