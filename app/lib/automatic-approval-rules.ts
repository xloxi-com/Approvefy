/**
 * Phase 13C — Conditional automatic approval rules (pure).
 * Shop-scoped configuration stored in AppSettings.customerApprovalSettings JSON.
 * No eval / RegExp / merchant JS. Fail closed → pending manual review.
 */

export const AUTOMATIC_APPROVAL_RULES_VERSION = 1 as const;
export const AUTOMATIC_APPROVAL_MAX_RULES = 20;
export const AUTOMATIC_APPROVAL_MAX_VALUE_CHARS = 200;
export const AUTOMATIC_APPROVAL_MAX_LIST_ITEMS = 25;

export type ApprovalMatchMode = "all" | "any";
export type ApprovalOnMatch = "approve";
export type ApprovalOnNoMatch = "pending";

/** Allowlisted operators — typed per source kind. */
export type ApprovalRuleOperator =
  | "equals"
  | "not_equals"
  | "is_present"
  | "is_absent"
  | "is_in"
  | "is_not_in"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "is_checked"
  | "is_unchecked"
  | "email_domain_equals";

export type ApprovalRuleSourceKind =
  | "country"
  | "email_domain"
  | "company"
  | "tax_id"
  | "field";

export type AutomaticApprovalRule = {
  /** Stable source identity — never a display label. */
  sourceKey: string;
  sourceKind: ApprovalRuleSourceKind;
  /** Required when sourceKind === "field" — resolveFieldKey identity. */
  fieldKey?: string;
  operator: ApprovalRuleOperator;
  /** Comparison value or comma-separated list for is_in / is_not_in. */
  value?: string;
};

export type AutomaticApprovalRulesConfig = {
  schemaVersion: typeof AUTOMATIC_APPROVAL_RULES_VERSION;
  enabled: boolean;
  match: ApprovalMatchMode;
  rules: AutomaticApprovalRule[];
  onMatch: ApprovalOnMatch;
  onNoMatch: ApprovalOnNoMatch;
};

export type ApprovalDecisionOutcome = "approve" | "pending";

export type ApprovalRuleEvaluationDetail = {
  sourceKey: string;
  operator: ApprovalRuleOperator;
  matched: boolean;
  /** Safe reason — never raw PII beyond truncated domain/country codes. */
  reasonCode: string;
};

export type AutomaticApprovalDecision = {
  outcome: ApprovalDecisionOutcome;
  mode: "manual" | "auto" | "conditional";
  configValid: boolean;
  matchedAllRequired: boolean;
  details: ApprovalRuleEvaluationDetail[];
  reasonCode: string;
};

export type ApprovalEvalFieldMeta = {
  type: string;
  sortKey?: string | null;
  translationKey?: string | null;
  label?: string | null;
  enabled?: boolean | null;
  options?: unknown;
};

export type ApprovalEvalContext = {
  /** Builtin registration values (server-validated). */
  country?: string | null;
  email?: string | null;
  company?: string | null;
  taxId?: string | null;
  /** Flat map of fieldKey → string | string[] | boolean | number | null */
  valuesByFieldKey: Record<string, unknown>;
  /** Visibility after conditional logic (false = hidden → treat as missing). */
  visibilityByFieldKey?: Record<string, boolean>;
  /** Field metadata for type checks. */
  fieldsByKey?: Record<string, ApprovalEvalFieldMeta>;
};

const OPS_BY_KIND: Record<ApprovalRuleSourceKind, ApprovalRuleOperator[]> = {
  country: ["equals", "not_equals", "is_in", "is_not_in", "is_present", "is_absent"],
  email_domain: ["email_domain_equals", "is_in", "is_not_in", "is_present", "is_absent"],
  company: ["equals", "not_equals", "is_present", "is_absent"],
  tax_id: ["is_present", "is_absent"],
  field: [
    "equals",
    "not_equals",
    "is_present",
    "is_absent",
    "is_in",
    "is_not_in",
    "gt",
    "gte",
    "lt",
    "lte",
    "is_checked",
    "is_unchecked",
  ],
};

export function emptyAutomaticApprovalRules(): AutomaticApprovalRulesConfig {
  return {
    schemaVersion: AUTOMATIC_APPROVAL_RULES_VERSION,
    enabled: false,
    match: "all",
    rules: [],
    onMatch: "approve",
    onNoMatch: "pending",
  };
}

export function operatorsForApprovalSourceKind(kind: ApprovalRuleSourceKind): ApprovalRuleOperator[] {
  return [...(OPS_BY_KIND[kind] || [])];
}

function clampStr(raw: unknown, max = AUTOMATIC_APPROVAL_MAX_VALUE_CHARS): string {
  return String(raw ?? "")
    .trim()
    .slice(0, max);
}

function normalizeCountry(raw: unknown): string {
  return clampStr(raw, 8).toUpperCase();
}

export function extractEmailDomain(email: string): string | null {
  const e = clampStr(email, 320).toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1 || at === e.length - 1) return null;
  const domain = e.slice(at + 1).replace(/\.+$/, "");
  if (!domain.includes(".") || domain.length > 253) return null;
  return domain;
}

function parseList(raw: string): string[] {
  return raw
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, AUTOMATIC_APPROVAL_MAX_LIST_ITEMS);
}

function isTruthyChecked(v: unknown): boolean {
  if (v === true || v === 1) return true;
  if (v === false || v === 0 || v == null) return false;
  const s = String(v).trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes" || s === "on" || s === "checked";
}

function isPresentValue(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.length > 0;
  return String(v).trim().length > 0;
}

function asComparableString(v: unknown): string | null {
  if (v == null) return null;
  if (Array.isArray(v)) {
    return v
      .map((x) => String(x).trim())
      .filter(Boolean)
      .join(",");
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  const s = String(v).trim();
  return s.length ? s : null;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function isApprovalOperator(op: string): op is ApprovalRuleOperator {
  return (
    OPS_BY_KIND.country.includes(op as ApprovalRuleOperator) ||
    OPS_BY_KIND.email_domain.includes(op as ApprovalRuleOperator) ||
    OPS_BY_KIND.field.includes(op as ApprovalRuleOperator)
  );
}

function isSourceKind(k: string): k is ApprovalRuleSourceKind {
  return k === "country" || k === "email_domain" || k === "company" || k === "tax_id" || k === "field";
}

/** Canonical sourceKey for builtins. */
export function builtinApprovalSourceKey(kind: Exclude<ApprovalRuleSourceKind, "field">): string {
  return `builtin:${kind}`;
}

export function fieldApprovalSourceKey(fieldKey: string): string {
  return `field:${clampStr(fieldKey, 120)}`;
}

/**
 * Sanitize unknown JSON into a valid config, or null if irreparably invalid.
 * Invalid configs must fail closed at evaluation time.
 */
export function sanitizeAutomaticApprovalRules(input: unknown): AutomaticApprovalRulesConfig | null {
  if (input == null) return emptyAutomaticApprovalRules();
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const version = Number(raw.schemaVersion);
  if (version !== AUTOMATIC_APPROVAL_RULES_VERSION && raw.schemaVersion != null) {
    // Unknown future version — refuse rather than guess.
    if (version > AUTOMATIC_APPROVAL_RULES_VERSION) return null;
  }
  const match: ApprovalMatchMode = raw.match === "any" ? "any" : "all";
  const enabled = raw.enabled === true;
  const rulesIn = Array.isArray(raw.rules) ? raw.rules : [];
  if (rulesIn.length > AUTOMATIC_APPROVAL_MAX_RULES) return null;

  const rules: AutomaticApprovalRule[] = [];
  for (const item of rulesIn) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const r = item as Record<string, unknown>;
    const sourceKindRaw = String(r.sourceKind || "").trim();
    if (!isSourceKind(sourceKindRaw)) return null;
    const operatorRaw = String(r.operator || "").trim();
    if (!isApprovalOperator(operatorRaw)) return null;
    if (!OPS_BY_KIND[sourceKindRaw].includes(operatorRaw)) return null;

    let sourceKey = clampStr(r.sourceKey, 160);
    let fieldKey: string | undefined;
    if (sourceKindRaw === "field") {
      fieldKey = clampStr(r.fieldKey ?? "", 120);
      if (!fieldKey) return null;
      sourceKey = fieldApprovalSourceKey(fieldKey);
    } else {
      sourceKey = builtinApprovalSourceKey(sourceKindRaw);
    }

    const value = clampStr(r.value, AUTOMATIC_APPROVAL_MAX_VALUE_CHARS);
    const needsValue = ![
      "is_present",
      "is_absent",
      "is_checked",
      "is_unchecked",
    ].includes(operatorRaw);
    if (needsValue && !value) return null;

    rules.push({
      sourceKey,
      sourceKind: sourceKindRaw,
      ...(fieldKey ? { fieldKey } : {}),
      operator: operatorRaw,
      ...(value ? { value } : {}),
    });
  }

  return {
    schemaVersion: AUTOMATIC_APPROVAL_RULES_VERSION,
    enabled,
    match,
    rules,
    onMatch: "approve",
    onNoMatch: "pending",
  };
}

export type ApprovalRulesValidationIssue = {
  code: string;
  message: string;
  ruleIndex?: number;
};

/** Static validation for Settings / Health Check (does not evaluate registration values). */
export function validateAutomaticApprovalRulesConfig(
  config: AutomaticApprovalRulesConfig | null,
  opts?: { knownFieldKeys?: Set<string>; fieldsByKey?: Record<string, ApprovalEvalFieldMeta> },
): ApprovalRulesValidationIssue[] {
  const issues: ApprovalRulesValidationIssue[] = [];
  if (!config) {
    issues.push({ code: "invalid_config", message: "Automatic approval rules configuration is invalid." });
    return issues;
  }
  if (!config.enabled) return issues;
  if (!config.rules.length) {
    issues.push({
      code: "empty_rules",
      message: "Conditional approval is enabled but has no rules. Registrations will remain pending.",
    });
    return issues;
  }
  config.rules.forEach((rule, i) => {
    if (rule.sourceKind === "field") {
      const fk = rule.fieldKey || "";
      if (!fk) {
        issues.push({ code: "missing_field_key", message: "Rule is missing a field reference.", ruleIndex: i });
        return;
      }
      if (opts?.knownFieldKeys && !opts.knownFieldKeys.has(fk)) {
        issues.push({
          code: "missing_source_field",
          message: `Rule references missing or deleted field “${fk}”.`,
          ruleIndex: i,
        });
      }
      const meta = opts?.fieldsByKey?.[fk];
      if (meta) {
        const t = String(meta.type || "").toLowerCase();
        if (t === "password" || t === "file_upload" || t === "file" || t === "heading") {
          issues.push({
            code: "unsupported_field_type",
            message: `Field type “${t}” cannot be used in automatic approval rules.`,
            ruleIndex: i,
          });
        }
        if (meta.enabled === false) {
          issues.push({
            code: "disabled_source_field",
            message: `Rule references a disabled field “${fk}”.`,
            ruleIndex: i,
          });
        }
      }
    }
    if (!OPS_BY_KIND[rule.sourceKind].includes(rule.operator)) {
      issues.push({
        code: "unsupported_operator",
        message: `Operator “${rule.operator}” is not valid for this source.`,
        ruleIndex: i,
      });
    }
  });
  return issues;
}

function resolveSourceValue(
  rule: AutomaticApprovalRule,
  ctx: ApprovalEvalContext,
): { value: unknown; missing: boolean; reasonCode: string } {
  if (rule.sourceKind === "country") {
    const c = normalizeCountry(ctx.country);
    return { value: c || null, missing: !c, reasonCode: c ? "country_ok" : "country_missing" };
  }
  if (rule.sourceKind === "email_domain") {
    const domain = extractEmailDomain(String(ctx.email || ""));
    return {
      value: domain,
      missing: !domain,
      reasonCode: domain ? "email_domain_ok" : "email_domain_missing",
    };
  }
  if (rule.sourceKind === "company") {
    const c = clampStr(ctx.company);
    return { value: c || null, missing: !c, reasonCode: c ? "company_ok" : "company_missing" };
  }
  if (rule.sourceKind === "tax_id") {
    const t = clampStr(ctx.taxId);
    return { value: t || null, missing: !t, reasonCode: t ? "tax_id_ok" : "tax_id_missing" };
  }
  const fk = rule.fieldKey || "";
  if (!fk) return { value: null, missing: true, reasonCode: "field_key_missing" };
  if (ctx.visibilityByFieldKey && ctx.visibilityByFieldKey[fk] === false) {
    return { value: null, missing: true, reasonCode: "field_hidden" };
  }
  const meta = ctx.fieldsByKey?.[fk];
  if (meta && meta.enabled === false) {
    return { value: null, missing: true, reasonCode: "field_disabled" };
  }
  const v = ctx.valuesByFieldKey[fk];
  const missing = !isPresentValue(v);
  return { value: v, missing, reasonCode: missing ? "field_missing" : "field_ok" };
}

function evaluateOneRule(
  rule: AutomaticApprovalRule,
  ctx: ApprovalEvalContext,
): ApprovalRuleEvaluationDetail {
  const resolved = resolveSourceValue(rule, ctx);
  const op = rule.operator;
  const compare = clampStr(rule.value);

  // Negative / absence operators must not approve when the source is hidden or invalid.
  if (resolved.reasonCode === "field_hidden" || resolved.reasonCode === "field_disabled") {
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched: false,
      reasonCode: resolved.reasonCode,
    };
  }

  if (op === "is_present") {
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched: !resolved.missing,
      reasonCode: resolved.missing ? "not_present" : "is_present",
    };
  }
  if (op === "is_absent") {
    // Safe: only matches when truly absent — not when hidden/disabled (already rejected above).
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched: resolved.missing,
      reasonCode: resolved.missing ? "is_absent" : "not_absent",
    };
  }
  if (op === "is_checked") {
    if (resolved.missing) {
      return { sourceKey: rule.sourceKey, operator: op, matched: false, reasonCode: "missing_for_checked" };
    }
    const ok = isTruthyChecked(resolved.value);
    return { sourceKey: rule.sourceKey, operator: op, matched: ok, reasonCode: ok ? "checked" : "not_checked" };
  }
  if (op === "is_unchecked") {
    if (resolved.missing) {
      return { sourceKey: rule.sourceKey, operator: op, matched: false, reasonCode: "missing_for_unchecked" };
    }
    const ok = !isTruthyChecked(resolved.value);
    return { sourceKey: rule.sourceKey, operator: op, matched: ok, reasonCode: ok ? "unchecked" : "checked" };
  }

  if (resolved.missing) {
    // Missing values never satisfy positive equality / list / numeric / domain operators.
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched: false,
      reasonCode: "missing_value",
    };
  }

  if (op === "email_domain_equals" || (rule.sourceKind === "email_domain" && op === "equals")) {
    const domain = String(resolved.value || "").toLowerCase();
    const want = compare.toLowerCase().replace(/^@/, "");
    const ok = Boolean(want) && domain === want;
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched: ok,
      reasonCode: ok ? "domain_match" : "domain_mismatch",
    };
  }

  if (op === "equals" || op === "not_equals") {
    let left = asComparableString(resolved.value);
    let right = compare;
    if (rule.sourceKind === "country") {
      left = normalizeCountry(left);
      right = normalizeCountry(right);
    } else {
      left = (left || "").toLowerCase();
      right = right.toLowerCase();
    }
    const eq = left === right;
    const matched = op === "equals" ? eq : !eq;
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched,
      reasonCode: matched ? "equals_ok" : "equals_fail",
    };
  }

  if (op === "is_in" || op === "is_not_in") {
    const list = parseList(compare).map((x) =>
      rule.sourceKind === "country" || rule.sourceKind === "email_domain"
        ? rule.sourceKind === "country"
          ? normalizeCountry(x)
          : x.toLowerCase().replace(/^@/, "")
        : x.toLowerCase(),
    );
    let candidate = asComparableString(resolved.value) || "";
    if (rule.sourceKind === "country") candidate = normalizeCountry(candidate);
    else if (rule.sourceKind === "email_domain") candidate = candidate.toLowerCase();
    else candidate = candidate.toLowerCase();
    const inList = list.includes(candidate);
    const matched = op === "is_in" ? inList : !inList;
    // is_not_in with empty list → never match (fail closed)
    if (op === "is_not_in" && list.length === 0) {
      return { sourceKey: rule.sourceKey, operator: op, matched: false, reasonCode: "empty_list" };
    }
    if (op === "is_in" && list.length === 0) {
      return { sourceKey: rule.sourceKey, operator: op, matched: false, reasonCode: "empty_list" };
    }
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched,
      reasonCode: matched ? "list_ok" : "list_fail",
    };
  }

  if (op === "gt" || op === "gte" || op === "lt" || op === "lte") {
    const left = asNumber(resolved.value);
    const right = asNumber(compare);
    if (left == null || right == null) {
      return { sourceKey: rule.sourceKey, operator: op, matched: false, reasonCode: "numeric_invalid" };
    }
    let matched = false;
    if (op === "gt") matched = left > right;
    if (op === "gte") matched = left >= right;
    if (op === "lt") matched = left < right;
    if (op === "lte") matched = left <= right;
    return {
      sourceKey: rule.sourceKey,
      operator: op,
      matched,
      reasonCode: matched ? "numeric_ok" : "numeric_fail",
    };
  }

  return {
    sourceKey: rule.sourceKey,
    operator: op,
    matched: false,
    reasonCode: "unsupported_operator",
  };
}

/**
 * Authoritative evaluation. Invalid / empty enabled configs → pending.
 */
export function evaluateAutomaticApprovalRules(
  configInput: unknown,
  ctx: ApprovalEvalContext,
  opts?: { approvalMode?: "manual" | "auto" | "conditional" },
): AutomaticApprovalDecision {
  const mode = opts?.approvalMode || "conditional";
  if (mode === "manual") {
    return {
      outcome: "pending",
      mode,
      configValid: true,
      matchedAllRequired: false,
      details: [],
      reasonCode: "manual_mode",
    };
  }
  if (mode === "auto") {
    return {
      outcome: "approve",
      mode,
      configValid: true,
      matchedAllRequired: true,
      details: [],
      reasonCode: "unconditional_auto",
    };
  }

  const config = sanitizeAutomaticApprovalRules(configInput);
  if (!config) {
    return {
      outcome: "pending",
      mode: "conditional",
      configValid: false,
      matchedAllRequired: false,
      details: [],
      reasonCode: "invalid_config",
    };
  }
  if (!config.enabled || config.rules.length === 0) {
    return {
      outcome: "pending",
      mode: "conditional",
      configValid: true,
      matchedAllRequired: false,
      details: [],
      reasonCode: config.enabled ? "empty_rules" : "rules_disabled",
    };
  }

  const staticIssues = validateAutomaticApprovalRulesConfig(config, {
    knownFieldKeys: ctx.fieldsByKey ? new Set(Object.keys(ctx.fieldsByKey)) : undefined,
    fieldsByKey: ctx.fieldsByKey,
  });
  if (staticIssues.some((i) => i.code === "missing_source_field" || i.code === "unsupported_field_type")) {
    return {
      outcome: "pending",
      mode: "conditional",
      configValid: false,
      matchedAllRequired: false,
      details: [],
      reasonCode: "stale_or_unsupported_rules",
    };
  }

  const details = config.rules.map((r) => evaluateOneRule(r, ctx));
  const matched =
    config.match === "any" ? details.some((d) => d.matched) : details.every((d) => d.matched);

  if (!matched) {
    return {
      outcome: "pending",
      mode: "conditional",
      configValid: true,
      matchedAllRequired: false,
      details,
      reasonCode: "rules_not_matched",
    };
  }

  return {
    outcome: "approve",
    mode: "conditional",
    configValid: true,
    matchedAllRequired: true,
    details,
    reasonCode: "rules_matched",
  };
}

/** Sanitize decision for audit metadata (no emails/passwords). */
export function approvalDecisionAuditMeta(decision: AutomaticApprovalDecision): Record<string, unknown> {
  return {
    decisionSource: "automatic_approval_rules",
    approvalMode: decision.mode,
    outcome: decision.outcome,
    reasonCode: decision.reasonCode,
    configValid: decision.configValid,
    matchCount: decision.details.filter((d) => d.matched).length,
    ruleCount: decision.details.length,
    schemaVersion: AUTOMATIC_APPROVAL_RULES_VERSION,
  };
}
