/**
 * Compact conditional automatic-approval rules editor (Settings → Approval).
 * Shop-scoped; references stable field keys / builtin sources only.
 */

import { useMemo } from "react";
import {
  AUTOMATIC_APPROVAL_MAX_RULES,
  builtinApprovalSourceKey,
  emptyAutomaticApprovalRules,
  fieldApprovalSourceKey,
  operatorsForApprovalSourceKind,
  sanitizeAutomaticApprovalRules,
  validateAutomaticApprovalRulesConfig,
  type ApprovalMatchMode,
  type ApprovalRuleOperator,
  type ApprovalRuleSourceKind,
  type AutomaticApprovalRule,
  type AutomaticApprovalRulesConfig,
} from "../lib/automatic-approval-rules";
import { normalizeFieldTypeKey, resolveFieldKey } from "../lib/conditional-logic";

export type ApprovalRuleEditorField = {
  label: string;
  type: string;
  sortKey?: string | null;
  translationKey?: string | null;
  enabled?: boolean | null;
  options?: Array<string | { id?: string; text?: string; label?: string; value?: string }>;
};

type UiStrings = {
  conditionalHeading: string;
  conditionalHelp: string;
  matchAllOption: string;
  matchAnyOption: string;
  matchLabel: string;
  addConditionLabel: string;
  removeConditionLabel: string;
  sourceLabel: string;
  operatorLabel: string;
  valueLabel: string;
  valueHelp: string;
  onMatchLabel: string;
  onMatchApprove: string;
  onNoMatchLabel: string;
  onNoMatchPending: string;
  sourceCountry: string;
  sourceEmailDomain: string;
  sourceCompany: string;
  sourceTaxId: string;
  sourceCustomField: string;
  emptyRulesWarning: string;
  verificationDisclaimer: string;
  noCustomFields: string;
};

const OP_LABELS: Record<ApprovalRuleOperator, string> = {
  equals: "Equals",
  not_equals: "Does not equal",
  is_present: "Is present",
  is_absent: "Is absent",
  is_in: "Is in list",
  is_not_in: "Is not in list",
  gt: "Greater than",
  gte: "Greater than or equal",
  lt: "Less than",
  lte: "Less than or equal",
  is_checked: "Checked",
  is_unchecked: "Unchecked",
  email_domain_equals: "Email domain equals",
};

const UNSAFE_FIELD_TYPES = new Set([
  "password",
  "file_upload",
  "file",
  "heading",
  "paragraph",
  "divider",
]);

function readSelectValue(e: Event): string {
  const t = e.currentTarget as unknown as { value?: string };
  return t?.value ?? "";
}

function readInputValue(e: Event): string {
  const t = e.currentTarget as unknown as { value?: string };
  return t?.value ?? "";
}

function needsCompareValue(op: ApprovalRuleOperator): boolean {
  return !["is_present", "is_absent", "is_checked", "is_unchecked"].includes(op);
}

function operatorsForFieldType(type: string): ApprovalRuleOperator[] {
  const t = normalizeFieldTypeKey(type);
  if (t === "checkbox") return ["is_checked", "is_unchecked", "is_present", "is_absent"];
  if (t === "number" || t === "numeric") return ["equals", "not_equals", "gt", "gte", "lt", "lte", "is_present", "is_absent"];
  if (t === "select" || t === "dropdown" || t === "radio") {
    return ["equals", "not_equals", "is_in", "is_not_in", "is_present", "is_absent"];
  }
  return ["equals", "not_equals", "is_present", "is_absent", "is_in", "is_not_in"];
}

type BuiltinSource = {
  kind: Exclude<ApprovalRuleSourceKind, "field">;
  key: string;
  label: string;
};

type FieldSource = {
  kind: "field";
  key: string;
  fieldKey: string;
  label: string;
  type: string;
  options?: ApprovalRuleEditorField["options"];
};

type Props = {
  value: unknown;
  onChange: (next: AutomaticApprovalRulesConfig) => void;
  availableFields?: ApprovalRuleEditorField[];
  ui: UiStrings;
};

export function AutomaticApprovalRulesEditor({
  value,
  onChange,
  availableFields = [],
  ui,
}: Props) {
  const config = useMemo(() => {
    return sanitizeAutomaticApprovalRules(value) ?? emptyAutomaticApprovalRules();
  }, [value]);

  const builtins: BuiltinSource[] = useMemo(
    () => [
      { kind: "country", key: builtinApprovalSourceKey("country"), label: ui.sourceCountry },
      {
        kind: "email_domain",
        key: builtinApprovalSourceKey("email_domain"),
        label: ui.sourceEmailDomain,
      },
      { kind: "company", key: builtinApprovalSourceKey("company"), label: ui.sourceCompany },
      { kind: "tax_id", key: builtinApprovalSourceKey("tax_id"), label: ui.sourceTaxId },
    ],
    [ui.sourceCompany, ui.sourceCountry, ui.sourceEmailDomain, ui.sourceTaxId],
  );

  const fieldSources: FieldSource[] = useMemo(() => {
    const out: FieldSource[] = [];
    for (const f of availableFields) {
      const type = normalizeFieldTypeKey(f.type);
      if (UNSAFE_FIELD_TYPES.has(type)) continue;
      if (f.enabled === false) continue;
      // Builtins cover these core types — avoid duplicate rule identities.
      if (
        type === "country" ||
        type === "email" ||
        type === "company" ||
        type === "tax_id" ||
        type === "password"
      ) {
        continue;
      }
      const fieldKey = resolveFieldKey({
        type,
        sortKey: f.sortKey,
        translationKey: f.translationKey,
        label: f.label,
      });
      if (!fieldKey) continue;
      out.push({
        kind: "field",
        key: fieldApprovalSourceKey(fieldKey),
        fieldKey,
        label: `${ui.sourceCustomField}: ${String(f.label || fieldKey).trim() || fieldKey}`,
        type,
        options: f.options,
      });
    }
    return out;
  }, [availableFields, ui.sourceCustomField]);

  const sourceByKey = useMemo(() => {
    const m = new Map<string, BuiltinSource | FieldSource>();
    for (const b of builtins) m.set(b.key, b);
    for (const f of fieldSources) m.set(f.key, f);
    return m;
  }, [builtins, fieldSources]);

  const knownFieldKeys = useMemo(
    () => new Set(fieldSources.map((f) => f.fieldKey)),
    [fieldSources],
  );

  const issues = useMemo(
    () =>
      validateAutomaticApprovalRulesConfig(
        { ...config, enabled: true },
        { knownFieldKeys },
      ),
    [config, knownFieldKeys],
  );

  const emit = (next: AutomaticApprovalRulesConfig) => {
    onChange({
      ...next,
      enabled: true,
      onMatch: "approve",
      onNoMatch: "pending",
      schemaVersion: 1,
    });
  };

  const defaultRule = (): AutomaticApprovalRule => {
    const first = builtins[0];
    return {
      sourceKey: first.key,
      sourceKind: first.kind,
      operator: operatorsForApprovalSourceKind(first.kind)[0] || "equals",
      value: "",
    };
  };

  return (
    <s-stack gap="base">
      <s-banner tone="info">
        <s-paragraph>{ui.conditionalHelp}</s-paragraph>
      </s-banner>
      <s-banner tone="warning">
        <s-paragraph>{ui.verificationDisclaimer}</s-paragraph>
      </s-banner>

      <s-select
        label={ui.matchLabel}
        value={config.match}
        onChange={(e) => {
          const match = (readSelectValue(e) === "any" ? "any" : "all") as ApprovalMatchMode;
          emit({ ...config, match });
        }}
      >
        <s-option value="all">{ui.matchAllOption}</s-option>
        <s-option value="any">{ui.matchAnyOption}</s-option>
      </s-select>

      <s-grid gridTemplateColumns="@container (inline-size > 480px) 1fr 1fr, 1fr" gap="base">
        <s-select label={ui.onMatchLabel} value="approve" disabled>
          <s-option value="approve">{ui.onMatchApprove}</s-option>
        </s-select>
        <s-select label={ui.onNoMatchLabel} value="pending" disabled>
          <s-option value="pending">{ui.onNoMatchPending}</s-option>
        </s-select>
      </s-grid>

      {config.rules.length === 0 ? (
        <s-banner tone="warning">
          <s-paragraph>{ui.emptyRulesWarning}</s-paragraph>
        </s-banner>
      ) : null}

      {issues
        .filter((i) => i.code !== "empty_rules")
        .map((issue, idx) => (
          <s-banner key={`rule-issue-${idx}`} tone="critical">
            <s-paragraph>
              {issue.ruleIndex != null ? `Condition ${issue.ruleIndex + 1}: ` : ""}
              {issue.message}
            </s-paragraph>
          </s-banner>
        ))}

      {config.rules.map((rule, ruleIndex) => {
        const src = sourceByKey.get(rule.sourceKey);
        const kind: ApprovalRuleSourceKind =
          src?.kind || rule.sourceKind || "country";
        const ops =
          kind === "field" && src && "type" in src
            ? operatorsForFieldType(src.type)
            : operatorsForApprovalSourceKind(kind);
        const op = (ops.includes(rule.operator) ? rule.operator : ops[0]) as ApprovalRuleOperator;
        const showValue = needsCompareValue(op);
        const fieldOpts = src && "options" in src ? src.options : undefined;

        return (
          <s-box
            key={`approval-rule-${ruleIndex}`}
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
                  label={ui.sourceLabel}
                  value={rule.sourceKey}
                  onChange={(e) => {
                    const key = readSelectValue(e);
                    const nextSrc = sourceByKey.get(key);
                    const nextKind = (nextSrc?.kind || "country") as ApprovalRuleSourceKind;
                    const nextOps =
                      nextKind === "field" && nextSrc && "type" in nextSrc
                        ? operatorsForFieldType(nextSrc.type)
                        : operatorsForApprovalSourceKind(nextKind);
                    const nextOp = nextOps[0] || "equals";
                    const rules = [...config.rules];
                    rules[ruleIndex] = {
                      sourceKey: key,
                      sourceKind: nextKind,
                      ...(nextKind === "field" && nextSrc && "fieldKey" in nextSrc
                        ? { fieldKey: nextSrc.fieldKey }
                        : {}),
                      operator: nextOp,
                      value: needsCompareValue(nextOp) ? "" : undefined,
                    };
                    emit({ ...config, rules });
                  }}
                >
                  {builtins.map((b) => (
                    <s-option key={b.key} value={b.key}>
                      {b.label}
                    </s-option>
                  ))}
                  {fieldSources.length === 0 ? (
                    <s-option value="" disabled>
                      {ui.noCustomFields}
                    </s-option>
                  ) : (
                    fieldSources.map((f) => (
                      <s-option key={f.key} value={f.key}>
                        {f.label}
                      </s-option>
                    ))
                  )}
                </s-select>

                <s-select
                  label={ui.operatorLabel}
                  value={op}
                  onChange={(e) => {
                    const nextOp = readSelectValue(e) as ApprovalRuleOperator;
                    const rules = [...config.rules];
                    rules[ruleIndex] = {
                      ...rule,
                      operator: nextOp,
                      value: needsCompareValue(nextOp) ? rule.value || "" : undefined,
                    };
                    emit({ ...config, rules });
                  }}
                >
                  {ops.map((o) => (
                    <s-option key={o} value={o}>
                      {OP_LABELS[o] || o}
                    </s-option>
                  ))}
                </s-select>
              </s-grid>

              {showValue ? (
                fieldOpts && fieldOpts.length > 0 && (op === "equals" || op === "not_equals") ? (
                  <s-select
                    label={ui.valueLabel}
                    value={rule.value || ""}
                    details={ui.valueHelp}
                    onChange={(e) => {
                      const val = readSelectValue(e);
                      const rules = [...config.rules];
                      rules[ruleIndex] = { ...rule, operator: op, value: val };
                      emit({ ...config, rules });
                    }}
                  >
                    <s-option value="">Select a value</s-option>
                    {fieldOpts.map((opt, i) => {
                      const label =
                        typeof opt === "string"
                          ? opt
                          : String(opt.label ?? opt.text ?? opt.value ?? "").trim();
                      const val =
                        typeof opt === "string"
                          ? opt
                          : String(opt.id ?? opt.value ?? opt.label ?? opt.text ?? "").trim();
                      return (
                        <s-option key={`${val}-${i}`} value={val}>
                          {label || val}
                        </s-option>
                      );
                    })}
                  </s-select>
                ) : (
                  <s-text-field
                    label={ui.valueLabel}
                    value={rule.value || ""}
                    details={ui.valueHelp}
                    onInput={(e) => {
                      const val = readInputValue(e);
                      const rules = [...config.rules];
                      rules[ruleIndex] = { ...rule, operator: op, value: val };
                      emit({ ...config, rules });
                    }}
                  />
                )
              ) : null}

              <s-stack direction="inline" gap="base">
                <s-button
                  type="button"
                  variant="tertiary"
                  tone="critical"
                  disabled={config.rules.length <= 1}
                  onClick={() => {
                    const rules = config.rules.filter((_, i) => i !== ruleIndex);
                    emit({ ...config, rules });
                  }}
                >
                  {ui.removeConditionLabel}
                </s-button>
              </s-stack>
            </s-stack>
          </s-box>
        );
      })}

      <s-button
        type="button"
        variant="secondary"
        disabled={config.rules.length >= AUTOMATIC_APPROVAL_MAX_RULES}
        onClick={() => {
          emit({
            ...config,
            rules: [...config.rules, defaultRule()],
          });
        }}
      >
        {ui.addConditionLabel}
      </s-button>
    </s-stack>
  );
}
