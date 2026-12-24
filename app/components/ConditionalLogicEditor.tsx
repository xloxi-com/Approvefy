/**
 * Compact Conditional logic editor for Form Builder Advanced settings.
 * Updates only when merchant changes rules — expand/collapse is parent-local.
 */

import { useMemo } from "react";
import {
  canBeConditionalSource,
  canBeConditionalTarget,
  emptyConditionalLogic,
  normalizeFieldTypeKey,
  operatorLabel,
  operatorsForSourceType,
  resolveConditionalOptionValue,
  resolveFieldKey,
  sanitizeConditionalLogic,
  type ConditionalLogic,
  type ConditionalMatch,
  type ConditionalOperator,
  type ConditionalRule,
} from "../lib/conditional-logic";
import {
  readPolarisFieldValue as readSelectValue,
  readPolarisFieldValue as readInputValue,
  readPolarisCheckboxChecked as readChecked,
} from "../lib/polaris-field-events";

export type ConditionalEditorField = {
  label: string;
  type: string;
  sortKey?: string;
  translationKey?: string;
  step?: number;
  options?: Array<string | { id?: string; text?: string; label?: string; value?: string }>;
};

type Props = {
  field: ConditionalEditorField;
  fieldIndex: number;
  allFields: ConditionalEditorField[];
  value: unknown;
  onChange: (next: ConditionalLogic | undefined) => void;
};

function optionLabel(opt: string | { id?: string; text?: string; label?: string; value?: string }): string {
  if (typeof opt === "string") return opt;
  return String(opt.label ?? opt.text ?? opt.value ?? "").trim();
}

function optionValue(opt: string | { id?: string; text?: string; label?: string; value?: string }): string {
  if (typeof opt === "string") return opt.trim();
  return String(opt.value ?? opt.label ?? opt.text ?? opt.id ?? "").trim();
}

function needsCompareValue(op: ConditionalOperator): boolean {
  return ![
    "is_empty",
    "is_not_empty",
    "is_checked",
    "is_not_checked",
  ].includes(op);
}

export function ConditionalLogicEditor({
  field,
  fieldIndex,
  allFields,
  value,
  onChange,
}: Props) {
  const type = normalizeFieldTypeKey(field.type);
  const allowedTarget = canBeConditionalTarget(type);

  const logic = useMemo(() => {
    return sanitizeConditionalLogic(value) ?? emptyConditionalLogic();
  }, [value]);

  const sourceOptions = useMemo(() => {
    return allFields
      .slice(0, fieldIndex)
      .filter((f) => canBeConditionalSource(normalizeFieldTypeKey(f.type)))
      .map((f) => ({
        key: resolveFieldKey(f),
        label: String(f.label || f.type || "Field").trim() || "Field",
        type: normalizeFieldTypeKey(f.type),
        options: f.options,
        step: Math.max(1, Number(f.step) || 1),
      }))
      .filter((s) => s.key);
  }, [allFields, fieldIndex]);

  const sourceByKey = useMemo(() => {
    const m = new Map<string, (typeof sourceOptions)[number]>();
    for (const s of sourceOptions) m.set(s.key, s);
    return m;
  }, [sourceOptions]);

  const emit = (next: ConditionalLogic) => {
    if (!next.enabled && next.rules.length === 0) {
      onChange(undefined);
      return;
    }
    onChange(next);
  };

  if (!allowedTarget) {
    return (
      <s-banner tone="info">
        <s-paragraph>
          Conditional logic cannot hide this field. Email, name, and password fields must remain
          available for registration.
        </s-paragraph>
      </s-banner>
    );
  }

  return (
    <s-stack gap="base">
      <s-checkbox
        label="Enable conditional logic"
        checked={logic.enabled}
        onChange={(e) => {
          const checked = readChecked(e);
          const next: ConditionalLogic = {
            ...logic,
            enabled: checked,
            rules:
              checked && logic.rules.length === 0
                ? [
                    {
                      sourceFieldKey: sourceOptions[0]?.key || "",
                      operator: "equals",
                      value: "",
                    },
                  ]
                : logic.rules,
          };
          emit(next);
        }}
        details="Show this field only when the conditions below match. Sources must be earlier fields on the form."
      />

      {logic.enabled && (
        <s-stack gap="base">
          <s-banner tone="info">
            <s-paragraph>
              Show this field when conditions match. Only preceding fields (including earlier steps)
              can be used as sources. Circular dependencies are blocked.
            </s-paragraph>
          </s-banner>

          <s-select
            label="Match"
            value={logic.match}
            onChange={(e) => {
              const match = (readSelectValue(e) === "any" ? "any" : "all") as ConditionalMatch;
              emit({ ...logic, match });
            }}
          >
            <s-option value="all">Match all conditions (AND)</s-option>
            <s-option value="any">Match any condition (OR)</s-option>
          </s-select>

          {logic.rules.map((rule, ruleIndex) => {
            const src = sourceByKey.get(rule.sourceFieldKey);
            const srcType = src?.type || "text";
            const ops = operatorsForSourceType(srcType);
            const op = (ops.includes(rule.operator) ? rule.operator : ops[0]) as ConditionalOperator;
            const showValue = needsCompareValue(op);

            return (
              <s-box
                key={`cond-rule-${ruleIndex}`}
                padding="base"
                background="subdued"
                border="base"
                borderRadius="base"
              >
                <s-stack gap="base">
                  <s-grid
                    gridTemplateColumns="repeat(auto-fit, minmax(160px, 1fr))"
                    gap="base"
                    alignItems="end"
                  >
                    <s-select
                      label="Source field"
                      value={rule.sourceFieldKey}
                      onChange={(e) => {
                        const key = readSelectValue(e);
                        const nextSrc = sourceByKey.get(key);
                        const nextOps = operatorsForSourceType(nextSrc?.type || "text");
                        const nextOp = nextOps[0] || "equals";
                        const rules = [...logic.rules];
                        rules[ruleIndex] = {
                          sourceFieldKey: key,
                          operator: nextOp,
                          value: needsCompareValue(nextOp) ? "" : undefined,
                        };
                        emit({ ...logic, rules });
                      }}
                    >
                      {sourceOptions.length === 0 ? (
                        <s-option value="">No preceding fields</s-option>
                      ) : (
                        sourceOptions.map((s) => (
                          <s-option key={s.key} value={s.key}>
                            {s.label}
                          </s-option>
                        ))
                      )}
                    </s-select>

                    <s-select
                      label="Operator"
                      value={op}
                      onChange={(e) => {
                        const nextOp = readSelectValue(e) as ConditionalOperator;
                        const rules = [...logic.rules];
                        rules[ruleIndex] = {
                          ...rule,
                          operator: nextOp,
                          value: needsCompareValue(nextOp) ? rule.value || "" : undefined,
                        };
                        emit({ ...logic, rules });
                      }}
                    >
                      {ops.map((o) => (
                        <s-option key={o} value={o}>
                          {operatorLabel(o)}
                        </s-option>
                      ))}
                    </s-select>
                  </s-grid>

                  {showValue && (
                    <CompareValueInput
                      sourceType={srcType}
                      sourceOptions={src?.options}
                      value={rule.value || ""}
                      onChange={(val) => {
                        const rules = [...logic.rules];
                        rules[ruleIndex] = { ...rule, operator: op, value: val };
                        emit({ ...logic, rules });
                      }}
                    />
                  )}

                  <s-stack direction="inline" gap="base">
                    <s-button
                      type="button"
                      variant="tertiary"
                      tone="critical"
                      disabled={logic.rules.length <= 1}
                      onClick={() => {
                        const rules = logic.rules.filter((_, i) => i !== ruleIndex);
                        emit({ ...logic, rules });
                      }}
                    >
                      Remove condition
                    </s-button>
                  </s-stack>
                </s-stack>
              </s-box>
            );
          })}

          <s-button
            type="button"
            variant="secondary"
            disabled={
              logic.rules.length >= 10 || sourceOptions.length === 0
            }
            onClick={() => {
              const fresh: ConditionalRule = {
                sourceFieldKey: sourceOptions[0]?.key || "",
                operator: "equals",
                value: "",
              };
              emit({ ...logic, rules: [...logic.rules, fresh] });
            }}
          >
            Add condition
          </s-button>
        </s-stack>
      )}
    </s-stack>
  );
}

function CompareValueInput({
  sourceType,
  sourceOptions,
  value,
  onChange,
}: {
  sourceType: string;
  sourceOptions?: ConditionalEditorField["options"];
  value: string;
  onChange: (v: string) => void;
}) {
  if (sourceType === "checkbox") {
    const resolvedVal = resolveConditionalOptionValue(sourceOptions, value);
    return (
      <s-select
        label="Value"
        value={resolvedVal}
        onChange={(e) => onChange(readSelectValue(e))}
      >
        <s-option value="">Select an option</s-option>
        {(sourceOptions || []).map((opt, i) => {
          const v = optionValue(opt);
          const lab = optionLabel(opt) || v;
          return (
            <s-option key={`${v}-${i}`} value={v}>
              {lab}
            </s-option>
          );
        })}
      </s-select>
    );
  }

  if (sourceType === "dropdown" || sourceType === "radio") {
    const resolvedVal = resolveConditionalOptionValue(sourceOptions, value);
    return (
      <s-select
        label="Value"
        value={resolvedVal}
        onChange={(e) => onChange(readSelectValue(e))}
      >
        <s-option value="">Select an option</s-option>
        {(sourceOptions || []).map((opt, i) => {
          const v = optionValue(opt);
          const lab = optionLabel(opt) || v;
          return (
            <s-option key={`${v}-${i}`} value={v}>
              {lab}
            </s-option>
          );
        })}
      </s-select>
    );
  }

  if (sourceType === "country") {
    return (
      <s-text-field
        label="Country ISO code"
        value={value}
        onInput={(e) => onChange(readInputValue(e).toUpperCase())}
        autocomplete="off"
        details="Use a two-letter ISO country code (for example FR or US)."
        placeholder="FR"
      />
    );
  }

  if (sourceType === "number") {
    return (
      <s-text-field
        label="Value"
        value={value}
        onInput={(e) => onChange(readInputValue(e))}
        autocomplete="off"
      />
    );
  }

  return (
    <s-text-field
      label="Value"
      value={value}
      onInput={(e) => onChange(readInputValue(e))}
      autocomplete="off"
    />
  );
}
