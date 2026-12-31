/**
 * Deterministic conditional field visibility (AND/OR).
 * Shared by Admin builder, live preview, and authoritative registration validation.
 * Storefront JS mirrors this contract — keep parity tests in sync.
 *
 * No eval / dynamic code. No DB migration — stored on FormConfig.fields JSON.
 */

import { resolveCountryCode } from "./country-code";

export const CONDITIONAL_LOGIC_VERSION = 1 as const;

export const CONDITIONAL_MAX_RULES_PER_FIELD = 10;
export const CONDITIONAL_MAX_VALUE_CHARS = 200;
export const CONDITIONAL_MAX_FIELDS_WITH_RULES = 50;

export type ConditionalMatch = "all" | "any";

export type ConditionalOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with"
  | "is_empty"
  | "is_not_empty"
  | "is_checked"
  | "is_not_checked"
  | "includes"
  | "not_includes"
  | "gt"
  | "lt"
  | "gte"
  | "lte";

export type ConditionalRule = {
  sourceFieldKey: string;
  operator: ConditionalOperator;
  value?: string;
};

export type ConditionalLogic = {
  version: typeof CONDITIONAL_LOGIC_VERSION;
  enabled: boolean;
  /** v1: show the field when the match group succeeds. */
  action: "show";
  match: ConditionalMatch;
  rules: ConditionalRule[];
};

export type ConditionalFieldMeta = {
  type: string;
  sortKey?: string | null;
  translationKey?: string | null;
  label?: string | null;
  step?: number | null;
  enabled?: boolean | null;
  required?: boolean | null;
  conditionalLogic?: unknown;
  options?: unknown;
};

/** Types that cannot be conditional *targets* (must remain available for registration). */
export const PROTECTED_CONDITIONAL_TARGET_TYPES = new Set([
  "email",
  "first_name",
  "last_name",
  "password",
]);

/** Types that cannot be used as *sources* (no reliable comparable value). */
export const UNSUPPORTED_CONDITIONAL_SOURCE_TYPES = new Set([
  "heading",
  "file_upload",
  "file",
  "company_tax_information",
  "newsletter",
  "password",
]);

const TEXT_OPS: ConditionalOperator[] = [
  "equals",
  "not_equals",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "is_empty",
  "is_not_empty",
];
const SELECT_OPS: ConditionalOperator[] = ["equals", "not_equals", "is_empty", "is_not_empty"];
const CHECKBOX_OPS: ConditionalOperator[] = [
  "is_checked",
  "is_not_checked",
  "includes",
  "not_includes",
];
const NUMBER_OPS: ConditionalOperator[] = [
  "equals",
  "not_equals",
  "gt",
  "lt",
  "gte",
  "lte",
  "is_empty",
  "is_not_empty",
];
const COUNTRY_OPS: ConditionalOperator[] = ["equals", "not_equals", "is_empty", "is_not_empty"];

const ALL_OPS = new Set<string>([
  ...TEXT_OPS,
  ...SELECT_OPS,
  ...CHECKBOX_OPS,
  ...NUMBER_OPS,
  ...COUNTRY_OPS,
]);

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function clip(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) : s;
}

export function normalizeFieldTypeKey(type: unknown): string {
  const key = String(type || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (key === "address1" || key === "address_1" || key === "address_line_1" || key === "address_line1") return "address";
  if (key === "address_2" || key === "address_line_2" || key === "address_line2") return "address2";
  if (key === "state_province" || key === "province") return "state";
  if (key === "zip" || key === "postal_code" || key === "postcode") return "zip_code";
  return key;
}

/**
 * Stable field identity for conditional references.
 * Prefer sortKey (row id), then translationKey, then builtin type.
 */
export function resolveFieldKey(field: ConditionalFieldMeta): string {
  const sk = String(field.sortKey || "").trim();
  if (sk) return sk;
  const tk = String(field.translationKey || "").trim();
  if (tk) return tk;
  return normalizeFieldTypeKey(field.type);
}

export function operatorsForSourceType(type: string): ConditionalOperator[] {
  const t = normalizeFieldTypeKey(type);
  if (t === "country") return [...COUNTRY_OPS];
  if (t === "checkbox") return [...CHECKBOX_OPS];
  if (t === "dropdown" || t === "radio" || t === "select") return [...SELECT_OPS];
  if (t === "number") return [...NUMBER_OPS];
  if (t === "date") return ["equals", "not_equals", "is_empty", "is_not_empty"];
  // text, email, phone, company, textarea, address parts, etc.
  return [...TEXT_OPS];
}

export function isValidOperatorForType(type: string, op: string): boolean {
  return operatorsForSourceType(type).includes(op as ConditionalOperator);
}

export function canBeConditionalTarget(type: string): boolean {
  const t = normalizeFieldTypeKey(type);
  if (!t) return false;
  if (PROTECTED_CONDITIONAL_TARGET_TYPES.has(t)) return false;
  if (t === "heading") return true; // decorative show/hide is allowed
  return true;
}

export function canBeConditionalSource(type: string): boolean {
  const t = normalizeFieldTypeKey(type);
  if (!t) return false;
  if (UNSUPPORTED_CONDITIONAL_SOURCE_TYPES.has(t)) return false;
  return true;
}

export function emptyConditionalLogic(): ConditionalLogic {
  return {
    version: CONDITIONAL_LOGIC_VERSION,
    enabled: false,
    action: "show",
    match: "all",
    rules: [],
  };
}

/** Sanitize unknown JSON into a safe ConditionalLogic or null (omit when disabled/empty). */
export function sanitizeConditionalLogic(raw: unknown): ConditionalLogic | null {
  const o = asRecord(raw);
  if (!o) return null;
  const enabled = o.enabled === true;
  const match: ConditionalMatch = o.match === "any" ? "any" : "all";
  const rulesRaw = Array.isArray(o.rules) ? o.rules : [];
  const rules: ConditionalRule[] = [];
  for (const item of rulesRaw.slice(0, CONDITIONAL_MAX_RULES_PER_FIELD)) {
    const r = asRecord(item);
    if (!r) continue;
    const sourceFieldKey = clip(String(r.sourceFieldKey || "").trim(), 120);
    const operator = String(r.operator || "").trim() as ConditionalOperator;
    if (!sourceFieldKey || !ALL_OPS.has(operator)) continue;
    const needsValue = ![
      "is_empty",
      "is_not_empty",
      "is_checked",
      "is_not_checked",
    ].includes(operator);
    let value: string | undefined;
    if (needsValue) {
      value = clip(String(r.value ?? "").trim(), CONDITIONAL_MAX_VALUE_CHARS);
    }
    rules.push({ sourceFieldKey, operator, value });
  }
  if (!enabled && rules.length === 0) return null;
  return {
    version: CONDITIONAL_LOGIC_VERSION,
    enabled,
    action: "show",
    match,
    rules,
  };
}

export type ConditionalGraphIssue =
  | { code: "SELF_REFERENCE"; fieldKey: string }
  | { code: "MISSING_SOURCE"; fieldKey: string; sourceFieldKey: string }
  | { code: "UNSUPPORTED_SOURCE"; fieldKey: string; sourceFieldKey: string; sourceType: string }
  | { code: "PROTECTED_TARGET"; fieldKey: string; type: string }
  | { code: "INVALID_OPERATOR"; fieldKey: string; sourceFieldKey: string; operator: string }
  | { code: "FORWARD_REFERENCE"; fieldKey: string; sourceFieldKey: string }
  | { code: "CROSS_STEP_FORWARD"; fieldKey: string; sourceFieldKey: string }
  | { code: "CYCLE"; fieldKeys: string[] }
  | { code: "TOO_MANY_RULED_FIELDS"; count: number };

export type ConditionalGraphResult = {
  ok: boolean;
  issues: ConditionalGraphIssue[];
  /** fieldKey → sanitized logic (enabled only when valid enough to keep) */
  byFieldKey: Map<string, ConditionalLogic>;
};

/**
 * Validate dependency graph: preceding fields only, no cycles, no protected targets.
 * Fields array order = form order (and step order within that).
 */
export function validateConditionalGraph(
  fields: ConditionalFieldMeta[],
): ConditionalGraphResult {
  const issues: ConditionalGraphIssue[] = [];
  const byFieldKey = new Map<string, ConditionalLogic>();
  const keyToIndex = new Map<string, number>();
  const keyToMeta = new Map<string, ConditionalFieldMeta>();

  fields.forEach((f, i) => {
    const key = resolveFieldKey(f);
    if (!key) return;
    // First wins for duplicate keys (should not happen with unique sortKeys)
    if (!keyToIndex.has(key)) {
      keyToIndex.set(key, i);
      keyToMeta.set(key, f);
    }
  });

  let ruledCount = 0;
  const edges = new Map<string, string[]>(); // target → sources (when enabled)

  fields.forEach((f, index) => {
    const fieldKey = resolveFieldKey(f);
    const type = normalizeFieldTypeKey(f.type);
    const logic = sanitizeConditionalLogic(f.conditionalLogic);
    if (!logic || !logic.enabled || logic.rules.length === 0) {
      if (logic && logic.enabled && logic.rules.length === 0) {
        // enabled with no rules → treat as disabled
        byFieldKey.set(fieldKey, { ...logic, enabled: false });
      }
      return;
    }

    if (!canBeConditionalTarget(type)) {
      issues.push({ code: "PROTECTED_TARGET", fieldKey, type });
      byFieldKey.set(fieldKey, { ...logic, enabled: false });
      return;
    }

    ruledCount += 1;
    const sources: string[] = [];
    const cleanRules: ConditionalRule[] = [];

    for (const rule of logic.rules) {
      if (rule.sourceFieldKey === fieldKey) {
        issues.push({ code: "SELF_REFERENCE", fieldKey });
        continue;
      }
      const srcIdx = keyToIndex.get(rule.sourceFieldKey);
      const srcMeta = keyToMeta.get(rule.sourceFieldKey);
      if (srcIdx == null || !srcMeta) {
        issues.push({
          code: "MISSING_SOURCE",
          fieldKey,
          sourceFieldKey: rule.sourceFieldKey,
        });
        continue;
      }
      const srcType = normalizeFieldTypeKey(srcMeta.type);
      if (!canBeConditionalSource(srcType)) {
        issues.push({
          code: "UNSUPPORTED_SOURCE",
          fieldKey,
          sourceFieldKey: rule.sourceFieldKey,
          sourceType: srcType,
        });
        continue;
      }
      if (!isValidOperatorForType(srcType, rule.operator)) {
        issues.push({
          code: "INVALID_OPERATOR",
          fieldKey,
          sourceFieldKey: rule.sourceFieldKey,
          operator: rule.operator,
        });
        continue;
      }
      if (srcIdx >= index) {
        issues.push({
          code: "FORWARD_REFERENCE",
          fieldKey,
          sourceFieldKey: rule.sourceFieldKey,
        });
        continue;
      }
      const srcStep = Math.max(1, Number(srcMeta.step) || 1);
      const tgtStep = Math.max(1, Number(f.step) || 1);
      if (srcStep > tgtStep) {
        issues.push({
          code: "CROSS_STEP_FORWARD",
          fieldKey,
          sourceFieldKey: rule.sourceFieldKey,
        });
        continue;
      }
      cleanRules.push(rule);
      sources.push(rule.sourceFieldKey);
    }

    const next: ConditionalLogic = {
      ...logic,
      enabled: cleanRules.length > 0,
      rules: cleanRules,
    };
    byFieldKey.set(fieldKey, next);
    if (next.enabled) edges.set(fieldKey, sources);
  });

  if (ruledCount > CONDITIONAL_MAX_FIELDS_WITH_RULES) {
    issues.push({ code: "TOO_MANY_RULED_FIELDS", count: ruledCount });
  }

  // Cycle detection (DFS)
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cycleKeys: string[] = [];

  function dfs(node: string, stack: string[]): boolean {
    if (visiting.has(node)) {
      cycleKeys.push(...stack, node);
      return true;
    }
    if (visited.has(node)) return false;
    visiting.add(node);
    for (const src of edges.get(node) || []) {
      // edge is target→source; for cycles among targets that depend on each other:
      // also walk if source is itself a conditional target
      if (edges.has(src) && dfs(src, [...stack, node])) return true;
    }
    visiting.delete(node);
    visited.add(node);
    return false;
  }

  for (const node of edges.keys()) {
    if (dfs(node, [])) {
      issues.push({ code: "CYCLE", fieldKeys: [...new Set(cycleKeys)] });
      break;
    }
  }

  const blocking = issues.some((i) =>
    ["CYCLE", "PROTECTED_TARGET", "TOO_MANY_RULED_FIELDS"].includes(i.code),
  );
  // Soft issues (missing/forward source) strip bad rules; save proceeds with warnings.
  return {
    ok: !blocking,
    issues,
    byFieldKey,
  };
}

/** Normalize comparison values: trim; country → uppercase ISO; empty → "". */
export function normalizeCompareValue(
  type: string,
  raw: unknown,
): string {
  const t = normalizeFieldTypeKey(type);
  if (raw == null) return "";
  if (typeof raw === "boolean") return raw ? "true" : "false";
  if (Array.isArray(raw)) {
    return raw
      .map((x) => String(x ?? "").trim())
      .filter(Boolean)
      .join("\u0001");
  }
  let s = String(raw).trim();
  if (t === "country") {
    s = s ? (resolveCountryCode(s) || s.toUpperCase()) : "";
  }
  if (t === "email") s = s.toLowerCase();
  return s;
}

function isEmptyValue(normalized: string): boolean {
  return normalized === "";
}

function toNumber(s: string): number | null {
  if (!s.trim()) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Resolve canonical option value (`value ?? label ?? text`) from a field's `options` array.
 * Preserves full backward compatibility when an older saved rule stored `option.id`.
 */
export function resolveConditionalOptionValue(
  options: unknown,
  rawValue: string | undefined,
): string {
  const target = typeof rawValue === "string" ? rawValue.trim() : "";
  if (!target || !Array.isArray(options) || options.length === 0) return target;

  for (const opt of options) {
    if (typeof opt === "string") {
      if (opt.trim() === target) return target;
      continue;
    }
    if (opt && typeof opt === "object") {
      const rec = opt as Record<string, unknown>;
      const canonical = String(rec.value ?? rec.label ?? rec.text ?? "").trim();
      if (canonical && canonical === target) return canonical;
    }
  }

  for (const opt of options) {
    if (!opt || typeof opt !== "object") continue;
    const rec = opt as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    if (id && id === target) {
      const canonical = String(rec.value ?? rec.label ?? rec.text ?? id).trim();
      if (canonical) return canonical;
    }
  }

  return target;
}

function parseCheckboxSelectionList(raw: unknown): string[] | null {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x ?? "").trim()).filter(Boolean);
        }
      } catch {
        // Fall through to scalar comparison when not valid JSON array.
      }
    }
  }
  return null;
}

export function evaluateRule(
  operator: ConditionalOperator,
  sourceType: string,
  sourceValue: unknown,
  compareValue: string | undefined,
  sourceOptions?: unknown,
): boolean {
  const type = normalizeFieldTypeKey(sourceType);
  const resolvedCompare = resolveConditionalOptionValue(sourceOptions, compareValue);
  const normalizedSource =
    typeof sourceValue === "string" && (type === "radio" || type === "dropdown")
      ? resolveConditionalOptionValue(sourceOptions, sourceValue)
      : sourceValue;
  const left = normalizeCompareValue(type, normalizedSource);
  const right = normalizeCompareValue(type, resolvedCompare);
  const checkboxList = type === "checkbox" ? parseCheckboxSelectionList(sourceValue) : null;

  switch (operator) {
    case "is_empty":
      if (checkboxList != null) return checkboxList.length === 0;
      return isEmptyValue(left);
    case "is_not_empty":
      if (checkboxList != null) return checkboxList.length > 0;
      return !isEmptyValue(left);
    case "is_checked":
      // checkbox multi: non-empty array or JSON array means at least one; boolean true; "true"/"on"/"1"
      if (typeof sourceValue === "boolean") return sourceValue;
      if (checkboxList != null) return checkboxList.length > 0;
      if (Array.isArray(sourceValue)) return sourceValue.length > 0;
      return left === "true" || left === "on" || left === "1" || left === "yes";
    case "is_not_checked":
      return !evaluateRule("is_checked", sourceType, sourceValue, compareValue, sourceOptions);
    case "equals":
      return left === right;
    case "not_equals":
      return left !== right;
    case "contains":
      return left.includes(right);
    case "not_contains":
      return !left.includes(right);
    case "starts_with":
      return left.startsWith(right);
    case "ends_with":
      return left.endsWith(right);
    case "includes": {
      if (checkboxList != null) {
        return checkboxList
          .map((item) => resolveConditionalOptionValue(sourceOptions, item))
          .includes(right);
      }
      const parts = left ? left.split("\u0001") : [];
      if (Array.isArray(sourceValue)) {
        return sourceValue
          .map((x) => resolveConditionalOptionValue(sourceOptions, String(x).trim()))
          .includes(right);
      }
      return parts.includes(right) || left === right;
    }
    case "not_includes":
      return !evaluateRule("includes", sourceType, sourceValue, compareValue, sourceOptions);
    case "gt":
    case "lt":
    case "gte":
    case "lte": {
      const a = toNumber(left);
      const b = toNumber(right);
      if (a == null || b == null) return false;
      if (operator === "gt") return a > b;
      if (operator === "lt") return a < b;
      if (operator === "gte") return a >= b;
      return a <= b;
    }
    default:
      return false;
  }
}

export type ValueMap = Record<string, unknown>;

/**
 * Evaluate whether a field should be visible given current values.
 * Missing / disabled source → rule fails (does not match).
 * Invalid / disabled logic → visible (safe default for unconfigured fields).
 *
 * Chained visibility: if a source field is itself conditionally hidden, its value
 * is treated as empty (does not activate downstream rules).
 */
export function isFieldVisible(args: {
  fieldKey: string;
  logic: ConditionalLogic | null | undefined;
  fieldsByKey: Map<string, ConditionalFieldMeta & { logic?: ConditionalLogic | null }>;
  values: ValueMap;
  /** Memo for chain evaluation */
  _visCache?: Map<string, boolean>;
}): boolean {
  const { fieldKey, logic, fieldsByKey, values } = args;
  const cache = args._visCache ?? new Map<string, boolean>();
  if (cache.has(fieldKey)) return cache.get(fieldKey)!;

  if (!logic || !logic.enabled || logic.rules.length === 0) {
    cache.set(fieldKey, true);
    return true;
  }

  // Temporary mark to break accidental cycles
  cache.set(fieldKey, true);

  const results: boolean[] = [];
  for (const rule of logic.rules) {
    const src = fieldsByKey.get(rule.sourceFieldKey);
    if (!src) {
      results.push(false);
      continue;
    }
    // Source must be visible
    const srcLogic = src.logic ?? sanitizeConditionalLogic(src.conditionalLogic);
    const srcVisible = isFieldVisible({
      fieldKey: rule.sourceFieldKey,
      logic: srcLogic,
      fieldsByKey,
      values,
      _visCache: cache,
    });
    if (!srcVisible) {
      results.push(false);
      continue;
    }
    if (src.enabled === false && normalizeFieldTypeKey(src.type) !== "password") {
      results.push(false);
      continue;
    }
    const rawVal = values[rule.sourceFieldKey];
    results.push(
      evaluateRule(rule.operator, normalizeFieldTypeKey(src.type), rawVal, rule.value, src.options),
    );
  }

  const matched =
    logic.match === "any" ? results.some(Boolean) : results.every(Boolean);
  // action === "show": visible when matched
  const visible = matched;
  cache.set(fieldKey, visible);
  return visible;
}

/** Build visibility map for all fields with one shared cache. */
export function evaluateAllVisibility(
  fields: ConditionalFieldMeta[],
  values: ValueMap,
): Map<string, boolean> {
  const fieldsByKey = new Map<string, ConditionalFieldMeta & { logic?: ConditionalLogic | null }>();
  for (const f of fields) {
    const key = resolveFieldKey(f);
    const logic = sanitizeConditionalLogic(f.conditionalLogic);
    fieldsByKey.set(key, { ...f, logic });
  }
  const cache = new Map<string, boolean>();
  const out = new Map<string, boolean>();
  for (const f of fields) {
    const key = resolveFieldKey(f);
    const meta = fieldsByKey.get(key)!;
    out.set(
      key,
      isFieldVisible({
        fieldKey: key,
        logic: meta.logic,
        fieldsByKey,
        values,
        _visCache: cache,
      }),
    );
  }
  return out;
}

/**
 * Persist helper: attach sanitized conditionalLogic onto a field object.
 * Returns undefined when disabled/empty so JSON stays small.
 */
export function conditionalLogicForPersistence(
  raw: unknown,
): ConditionalLogic | undefined {
  const logic = sanitizeConditionalLogic(raw);
  if (!logic || (!logic.enabled && logic.rules.length === 0)) return undefined;
  return logic;
}

export function operatorLabel(op: ConditionalOperator): string {
  const labels: Record<ConditionalOperator, string> = {
    equals: "Is equal to",
    not_equals: "Is not equal to",
    contains: "Contains",
    not_contains: "Does not contain",
    starts_with: "Starts with",
    ends_with: "Ends with",
    is_empty: "Is empty",
    is_not_empty: "Is not empty",
    is_checked: "Is checked",
    is_not_checked: "Is not checked",
    includes: "Includes",
    not_includes: "Does not include",
    gt: "Greater than",
    lt: "Less than",
    gte: "Greater than or equal to",
    lte: "Less than or equal to",
  };
  return labels[op] || op;
}

/** Builtin type → typical registration POST name. */
export const BUILTIN_SUBMIT_NAME_BY_TYPE: Record<string, string> = {
  first_name: "firstName",
  last_name: "lastName",
  email: "email",
  phone: "phone",
  company: "company",
  company_id: "companyId",
  tax_id: "taxId",
  password: "password",
  address: "address",
  address2: "address2",
  zip_code: "zipCode",
  city: "city",
  state: "state",
  country: "country",
};

/**
 * Build value map keyed by resolveFieldKey() from a flat registration payload
 * (FormData-like Record or customFields bag).
 */
export function buildConditionalValueMap(
  fields: ConditionalFieldMeta[],
  payload: Record<string, unknown>,
): ValueMap {
  const values: ValueMap = {};
  let seenPrimaryCountry = false;
  for (let idx = 0; idx < fields.length; idx++) {
    const f = fields[idx];
    const key = resolveFieldKey(f);
    const type = normalizeFieldTypeKey(f.type);
    const tk = String(f.translationKey || "").trim();
    const hasCustomKey = tk && /^custom_field_[a-z0-9]+$/i.test(tk);
    const slug = String(f.label || type || "field")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_");
    const legacySlugName = `custom_${slug}_${idx}`;
    const liquidIndexName = `custom_${idx}`;
    let submit: string | null = null;
    if (type === "country") {
      if (!seenPrimaryCountry && !hasCustomKey) {
        seenPrimaryCountry = true;
        submit = "country";
      } else if (!seenPrimaryCountry && hasCustomKey) {
        seenPrimaryCountry = true;
        submit = Object.prototype.hasOwnProperty.call(payload, tk) ? tk : "country";
      } else {
        submit = hasCustomKey ? tk : `custom_country_${key}`;
      }
    } else {
      submit = BUILTIN_SUBMIT_NAME_BY_TYPE[type] || (hasCustomKey ? tk : null);
    }
    let raw: unknown = undefined;
    if (submit && Object.prototype.hasOwnProperty.call(payload, submit)) {
      raw = payload[submit];
    } else if (Object.prototype.hasOwnProperty.call(payload, key)) {
      raw = payload[key];
    } else if (tk && Object.prototype.hasOwnProperty.call(payload, tk)) {
      raw = payload[tk];
    } else if (Object.prototype.hasOwnProperty.call(payload, legacySlugName)) {
      raw = payload[legacySlugName];
    } else if (Object.prototype.hasOwnProperty.call(payload, liquidIndexName)) {
      raw = payload[liquidIndexName];
    }
    values[key] = raw;
  }
  return values;
}

/** True when a field is currently applicable (enabled + visible under conditionals). */
export function isFieldApplicable(
  field: ConditionalFieldMeta,
  fields: ConditionalFieldMeta[],
  values: ValueMap,
  visibility?: Map<string, boolean>,
): boolean {
  if (field.enabled === false) return false;
  const key = resolveFieldKey(field);
  const vis = visibility ?? evaluateAllVisibility(fields, values);
  return vis.get(key) !== false;
}

export function describeConditionalIssues(issues: ConditionalGraphIssue[]): string[] {
  return issues.map((i) => {
    switch (i.code) {
      case "SELF_REFERENCE":
        return `Field cannot depend on itself (${i.fieldKey}).`;
      case "MISSING_SOURCE":
        return `Missing source field for a condition on ${i.fieldKey}.`;
      case "UNSUPPORTED_SOURCE":
        return `Unsupported source type (${i.sourceType}) for ${i.fieldKey}.`;
      case "PROTECTED_TARGET":
        return `Conditional logic cannot hide protected field (${i.type}).`;
      case "INVALID_OPERATOR":
        return `Invalid operator “${i.operator}” on ${i.fieldKey}.`;
      case "FORWARD_REFERENCE":
        return `Conditions may only use preceding fields (${i.fieldKey}).`;
      case "CROSS_STEP_FORWARD":
        return `Conditions cannot depend on a later step (${i.fieldKey}).`;
      case "CYCLE":
        return `Circular conditional dependency detected.`;
      case "TOO_MANY_RULED_FIELDS":
        return `Too many fields with conditional logic (max ${CONDITIONAL_MAX_FIELDS_WITH_RULES}).`;
      default:
        return "Invalid conditional configuration.";
    }
  });
}
