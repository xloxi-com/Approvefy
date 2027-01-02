/**
 * Phase 06 — Customer metafield mapping (FormConfig.fields JSON).
 * Pure helpers: schema, compatibility matrix, serialization, destination validation.
 * No GraphQL / Prisma here — keep storefront-safe and unit-testable.
 */

import { resolveFieldKey, normalizeFieldTypeKey } from "./conditional-logic";

export const CUSTOMER_METAFIELD_MAPPING_VERSION = 1 as const;

export const CUSTOMER_METAFIELD_PLAN_CUSTOM_DATA_KEY = "_approvefyCustomerMetafieldPlan";

export type CustomerMetafieldSyncTiming = "on_approval";
export type CustomerMetafieldOverwritePolicy = "only_if_empty" | "overwrite";

/**
 * Shopify metafield owner for sync destinations.
 * Missing/legacy mappings default to CUSTOMER (backward compatible).
 * Approvefy-only storage = mapping disabled (enabled:false / undefined).
 */
export type MetafieldMappingOwner = "CUSTOMER" | "COMPANY" | "COMPANY_LOCATION";

export const METAFIELD_MAPPING_OWNERS: MetafieldMappingOwner[] = [
  "CUSTOMER",
  "COMPANY",
  "COMPANY_LOCATION",
];

export type CustomerMetafieldMapping = {
  version: typeof CUSTOMER_METAFIELD_MAPPING_VERSION;
  enabled: boolean;
  /** Destination resource. Defaults to CUSTOMER when omitted (legacy configs). */
  owner: MetafieldMappingOwner;
  definitionId: string;
  namespace: string;
  key: string;
  type: string;
  /** Friendly Shopify definition name (display / snapshot only). */
  definitionName?: string;
  syncTiming: CustomerMetafieldSyncTiming;
  overwritePolicy: CustomerMetafieldOverwritePolicy;
};

/** Snapshot stored on Registration.customData at submit time (revision-safe). */
export type CustomerMetafieldPlanSnapshot = {
  version: typeof CUSTOMER_METAFIELD_MAPPING_VERSION;
  capturedAt: string;
  formId?: string | null;
  mappings: Array<{
    fieldKey: string;
    fieldType: string;
    submitName: string;
    mapping: CustomerMetafieldMapping;
  }>;
};

export type CustomerMetafieldSyncStatus =
  | "not_configured"
  | "pending"
  | "synced"
  | "skipped"
  | "conflict"
  | "failed";

/** Approvefy field types that may map to customer metafields. */
export const METAFIELD_ELIGIBLE_FIELD_TYPES = new Set([
  "text",
  "textarea",
  "email",
  "phone",
  "dropdown",
  "radio",
  "checkbox",
  "number",
  "date",
  "country",
  "url",
  "company_id",
  "tax_id",
  "company",
  "address",
  "address2",
  "city",
  "state",
  "zip_code",
  "first_name",
  "last_name",
]);

/** Never map these field types. */
export const METAFIELD_EXCLUDED_FIELD_TYPES = new Set([
  "password",
  "file_upload",
  "file",
  "heading",
  "newsletter",
  "company_tax_information",
]);

/**
 * Shopify metafield types we will write.
 * Excludes file_reference, resource references, json (unstructured), money, etc.
 */
export const SUPPORTED_SHOPIFY_METAFIELD_TYPES = new Set([
  "single_line_text_field",
  "multi_line_text_field",
  "number_integer",
  "number_decimal",
  "date",
  "url",
  "boolean",
  "list.single_line_text_field",
]);

/** Reserved namespaces — never write merchant mappings here. */
const RESERVED_NAMESPACE_EXACT = new Set(["approvefy"]);
const RESERVED_NAMESPACE_PREFIXES = ["$app:", "app--"];

/** Reserved keys inside any namespace (security / guard). */
const RESERVED_KEYS = new Set([
  "checkout_guard",
  "storefront_form",
  "b2b_checkout_grants",
  "checkout_validation_config",
  "approval_status",
  "approval_grants",
  "price_visibility",
  "price_access",
]);

const DEFINITION_ID_RE = /^gid:\/\/shopify\/MetafieldDefinition\/\d+$/;
const NAMESPACE_RE = /^[a-zA-Z0-9_./-]{1,255}$/;
const KEY_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export type CompatibilityResult =
  | { ok: true }
  | { ok: false; reason: string };

/** Compatibility matrix: Approvefy field type → Shopify metafield type. */
export function isFieldTypeCompatibleWithMetafieldType(
  fieldType: string,
  metafieldType: string,
): CompatibilityResult {
  const ft = normalizeFieldTypeKey(fieldType);
  const mt = String(metafieldType || "").trim();

  if (METAFIELD_EXCLUDED_FIELD_TYPES.has(ft)) {
    return { ok: false, reason: "Field type cannot be mapped for security or structural reasons." };
  }
  if (!METAFIELD_ELIGIBLE_FIELD_TYPES.has(ft)) {
    return { ok: false, reason: "Field type is not eligible for customer metafield mapping." };
  }
  if (!SUPPORTED_SHOPIFY_METAFIELD_TYPES.has(mt)) {
    return { ok: false, reason: "Shopify metafield type is not supported for mapping." };
  }

  const textLike = new Set([
    "text",
    "textarea",
    "email",
    "phone",
    "dropdown",
    "radio",
    "company_id",
    "tax_id",
    "company",
    "address",
    "address2",
    "city",
    "state",
    "zip_code",
    "first_name",
    "last_name",
    "url",
    "country",
  ]);

  switch (mt) {
    case "single_line_text_field":
      if (ft === "textarea" || ft === "checkbox") {
        return { ok: false, reason: "Use multi-line or list text for this field type." };
      }
      if (textLike.has(ft) || ft === "number" || ft === "date") return { ok: true };
      return { ok: false, reason: "Incompatible with single-line text." };
    case "multi_line_text_field":
      if (ft === "textarea" || ft === "text" || ft === "address") return { ok: true };
      return { ok: false, reason: "Multi-line text expects text/textarea/address." };
    case "number_integer":
    case "number_decimal":
      if (ft === "number") return { ok: true };
      return { ok: false, reason: "Number metafields require a number field." };
    case "date":
      if (ft === "date") return { ok: true };
      return { ok: false, reason: "Date metafields require a date field." };
    case "url":
      if (ft === "url" || ft === "text") return { ok: true };
      return { ok: false, reason: "URL metafields require a url or text field." };
    case "boolean":
      if (ft === "checkbox" || ft === "radio" || ft === "dropdown") return { ok: true };
      return { ok: false, reason: "Boolean metafields require checkbox/radio/dropdown." };
    case "list.single_line_text_field":
      if (ft === "checkbox") return { ok: true };
      return { ok: false, reason: "List text metafields require a multi-checkbox field." };
    default:
      return { ok: false, reason: "Unsupported metafield type." };
  }
}

export function isReservedCustomerMetafieldDestination(
  namespace: string,
  key: string,
): boolean {
  const ns = String(namespace || "").trim();
  const k = String(key || "").trim();
  if (!ns || !k) return true;
  const nsLower = ns.toLowerCase();
  if (RESERVED_NAMESPACE_EXACT.has(nsLower)) return true;
  if (RESERVED_NAMESPACE_PREFIXES.some((p) => nsLower.startsWith(p))) return true;
  if (RESERVED_KEYS.has(k.toLowerCase())) return true;
  return false;
}

export function canMapFieldType(fieldType: string): boolean {
  const ft = normalizeFieldTypeKey(fieldType);
  if (METAFIELD_EXCLUDED_FIELD_TYPES.has(ft)) return false;
  return METAFIELD_ELIGIBLE_FIELD_TYPES.has(ft);
}

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function cleanStr(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, max);
}

/**
 * Sanitize merchant-supplied mapping from Form Builder JSON.
 * Returns undefined when disabled / empty / invalid.
 */
export function sanitizeCustomerMetafieldMapping(
  input: unknown,
): CustomerMetafieldMapping | undefined {
  const o = asRecord(input);
  if (!o) return undefined;

  const enabled = o.enabled === true;
  if (!enabled) return undefined;

  const definitionId = cleanStr(o.definitionId, 120);
  const namespace = cleanStr(o.namespace, 255);
  const key = cleanStr(o.key, 64);
  const type = cleanStr(o.type, 80);
  const definitionName = cleanStr(o.definitionName, 120) || undefined;

  if (!DEFINITION_ID_RE.test(definitionId)) return undefined;
  const defNum = Number(definitionId.split("/").pop());
  if (!Number.isFinite(defNum) || defNum <= 0) return undefined;
  if (!NAMESPACE_RE.test(namespace) || !KEY_RE.test(key)) return undefined;
  if (!SUPPORTED_SHOPIFY_METAFIELD_TYPES.has(type)) return undefined;
  if (isReservedCustomerMetafieldDestination(namespace, key)) return undefined;

  const overwriteRaw = cleanStr(o.overwritePolicy, 32);
  const overwritePolicy: CustomerMetafieldOverwritePolicy =
    overwriteRaw === "overwrite" ? "overwrite" : "only_if_empty";

  const syncRaw = cleanStr(o.syncTiming, 32);
  const syncTiming: CustomerMetafieldSyncTiming =
    syncRaw === "on_approval" ? "on_approval" : "on_approval";

  const ownerRaw = cleanStr(o.owner ?? o.ownerType, 32).toUpperCase();
  const owner: MetafieldMappingOwner =
    ownerRaw === "COMPANY"
      ? "COMPANY"
      : ownerRaw === "COMPANY_LOCATION"
        ? "COMPANY_LOCATION"
        : "CUSTOMER";

  return {
    version: CUSTOMER_METAFIELD_MAPPING_VERSION,
    enabled: true,
    owner,
    definitionId,
    namespace,
    key,
    type,
    definitionName,
    syncTiming,
    overwritePolicy,
  };
}

export function normalizeMetafieldMappingOwner(raw: unknown): MetafieldMappingOwner {
  const s = cleanStr(raw, 32).toUpperCase();
  if (s === "COMPANY") return "COMPANY";
  if (s === "COMPANY_LOCATION") return "COMPANY_LOCATION";
  return "CUSTOMER";
}

/** Destination identity for duplicate detection (owner-aware). */
export function metafieldDestinationKey(
  owner: MetafieldMappingOwner,
  namespace: string,
  key: string,
): string {
  return `${owner}::${namespace}::${key}`;
}

/** Persist helper for Form Builder validateField. */
export function customerMetafieldMappingForPersistence(
  input: unknown,
): CustomerMetafieldMapping | undefined {
  return sanitizeCustomerMetafieldMapping(input);
}

export type MappingFieldMeta = {
  type?: unknown;
  enabled?: unknown;
  sortKey?: unknown;
  translationKey?: unknown;
  label?: unknown;
  customerMetafieldMapping?: unknown;
};

export type DuplicateDestinationIssue = {
  fieldKey: string;
  otherFieldKey: string;
  owner: MetafieldMappingOwner;
  namespace: string;
  key: string;
};

/**
 * Prevent multiple enabled fields from targeting the same destination in one form.
 * Destinations are scoped by owner + namespace + key.
 */
export function findDuplicateCustomerMetafieldDestinations(
  fields: MappingFieldMeta[],
): DuplicateDestinationIssue[] {
  const seen = new Map<string, string>();
  const issues: DuplicateDestinationIssue[] = [];

  for (const f of fields) {
    const mapping = sanitizeCustomerMetafieldMapping(f.customerMetafieldMapping);
    if (!mapping?.enabled) continue;
    if (!canMapFieldType(String(f.type || ""))) continue;
    if (f.enabled === false) continue;

    const fieldKey = resolveFieldKey({
      type: String(f.type || ""),
      sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
      label: typeof f.label === "string" ? f.label : null,
    });
    if (!fieldKey) continue;

    const dest = metafieldDestinationKey(mapping.owner, mapping.namespace, mapping.key);
    const prior = seen.get(dest);
    if (prior) {
      issues.push({
        fieldKey,
        otherFieldKey: prior,
        owner: mapping.owner,
        namespace: mapping.namespace,
        key: mapping.key,
      });
    } else {
      seen.set(dest, fieldKey);
    }
  }
  return issues;
}

export function validateFieldMappingAgainstType(
  fieldType: string,
  mapping: CustomerMetafieldMapping | undefined,
): CompatibilityResult {
  if (!mapping?.enabled) return { ok: true };
  if (!canMapFieldType(fieldType)) {
    return { ok: false, reason: "This field type cannot use customer metafield mapping." };
  }
  return isFieldTypeCompatibleWithMetafieldType(fieldType, mapping.type);
}

/** Builtin FormData / customData submit names for standard fields. */
const BUILTIN_SUBMIT: Record<string, string> = {
  email: "email",
  first_name: "firstName",
  last_name: "lastName",
  phone: "phone",
  company: "company",
  company_id: "companyId",
  tax_id: "taxId",
  address: "address",
  city: "city",
  state: "state",
  zip_code: "zipCode",
  country: "country",
};

export function resolveSubmitNameForField(field: MappingFieldMeta): string {
  const type = normalizeFieldTypeKey(field.type);
  if (BUILTIN_SUBMIT[type]) return BUILTIN_SUBMIT[type];
  const tk = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (tk && /^custom_field_[a-z0-9]+$/i.test(tk)) return tk;
  return resolveFieldKey({
    type,
    sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
    translationKey: tk || null,
    label: typeof field.label === "string" ? field.label : null,
  });
}

/**
 * Build a revision-safe plan from the form fields at registration time.
 */
export function buildCustomerMetafieldPlanSnapshot(
  fields: MappingFieldMeta[],
  opts?: { formId?: string | null; now?: Date },
): CustomerMetafieldPlanSnapshot | null {
  const mappings: CustomerMetafieldPlanSnapshot["mappings"] = [];
  for (const f of fields) {
    if (f.enabled === false) continue;
    const mapping = sanitizeCustomerMetafieldMapping(f.customerMetafieldMapping);
    if (!mapping?.enabled) continue;
    const fieldType = normalizeFieldTypeKey(f.type);
    if (!canMapFieldType(fieldType)) continue;
    const compat = isFieldTypeCompatibleWithMetafieldType(fieldType, mapping.type);
    if (!compat.ok) continue;
    const fieldKey = resolveFieldKey({
      type: fieldType,
      sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
      label: typeof f.label === "string" ? f.label : null,
    });
    if (!fieldKey) continue;
    mappings.push({
      fieldKey,
      fieldType,
      submitName: resolveSubmitNameForField(f),
      mapping,
    });
  }
  if (mappings.length === 0) return null;
  return {
    version: CUSTOMER_METAFIELD_MAPPING_VERSION,
    capturedAt: (opts?.now ?? new Date()).toISOString(),
    formId: opts?.formId ?? null,
    mappings,
  };
}

export function readCustomerMetafieldPlanSnapshot(
  customData: unknown,
): CustomerMetafieldPlanSnapshot | null {
  const cd = asRecord(customData);
  if (!cd) return null;
  const raw = asRecord(cd[CUSTOMER_METAFIELD_PLAN_CUSTOM_DATA_KEY]);
  if (!raw) return null;
  if (raw.version !== CUSTOMER_METAFIELD_MAPPING_VERSION) return null;
  if (!Array.isArray(raw.mappings) || raw.mappings.length === 0) return null;

  const mappings: CustomerMetafieldPlanSnapshot["mappings"] = [];
  for (const row of raw.mappings) {
    const r = asRecord(row);
    if (!r) continue;
    const mapping = sanitizeCustomerMetafieldMapping(r.mapping);
    if (!mapping?.enabled) continue;
    const fieldKey = cleanStr(r.fieldKey, 120);
    const fieldType = cleanStr(r.fieldType, 64);
    const submitName = cleanStr(r.submitName, 120);
    if (!fieldKey || !submitName) continue;
    mappings.push({ fieldKey, fieldType, submitName, mapping });
  }
  if (mappings.length === 0) return null;
  return {
    version: CUSTOMER_METAFIELD_MAPPING_VERSION,
    capturedAt: cleanStr(raw.capturedAt, 40) || new Date(0).toISOString(),
    formId: typeof raw.formId === "string" ? raw.formId : null,
    mappings,
  };
}

export function attachCustomerMetafieldPlanToCustomData(
  customData: Record<string, unknown>,
  plan: CustomerMetafieldPlanSnapshot | null,
): void {
  if (!plan) {
    delete customData[CUSTOMER_METAFIELD_PLAN_CUSTOM_DATA_KEY];
    return;
  }
  customData[CUSTOMER_METAFIELD_PLAN_CUSTOM_DATA_KEY] = plan;
}

/**
 * True when a metafield value is considered "empty" for only_if_empty.
 * false and 0 are NOT empty.
 */
export function isMetafieldValueEmpty(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw === "boolean") return false;
  if (typeof raw === "number") return false;
  if (typeof raw === "string") {
    const t = raw.trim();
    if (t === "") return true;
    // Shopify list JSON
    if (t === "[]") return true;
    return false;
  }
  if (Array.isArray(raw)) return raw.length === 0;
  return false;
}

export type SerializeResult =
  | { ok: true; value: string }
  | { ok: false; reason: string; skip?: boolean };

/**
 * Serialize a registration answer into a Shopify metafield value string.
 * Uses canonical option ids/values — not translated display labels when ids exist.
 */
export function serializeValueForMetafieldType(
  metafieldType: string,
  fieldType: string,
  raw: unknown,
  opts?: {
    /** For select fields: prefer option id/value over label. */
    options?: Array<string | { id?: string; text?: string; label?: string; value?: string }>;
  },
): SerializeResult {
  const mt = String(metafieldType || "").trim();
  const ft = normalizeFieldTypeKey(fieldType);

  if (raw === null || raw === undefined) {
    return { ok: false, reason: "Empty value", skip: true };
  }

  // Multi-checkbox → list
  if (mt === "list.single_line_text_field") {
    let items: string[] = [];
    if (Array.isArray(raw)) {
      items = raw.map((x) => String(x).trim()).filter(Boolean);
    } else if (typeof raw === "string") {
      const t = raw.trim();
      if (!t) return { ok: false, reason: "Empty value", skip: true };
      try {
        const parsed = JSON.parse(t) as unknown;
        if (Array.isArray(parsed)) {
          items = parsed.map((x) => String(x).trim()).filter(Boolean);
        } else {
          items = t.split(",").map((s) => s.trim()).filter(Boolean);
        }
      } catch {
        items = t.split(",").map((s) => s.trim()).filter(Boolean);
      }
    } else {
      return { ok: false, reason: "Expected list values for checkbox mapping." };
    }
    if (items.length === 0) return { ok: false, reason: "Empty value", skip: true };
    // Cap list size / item length
    const capped = items.slice(0, 50).map((s) => s.slice(0, 255));
    return { ok: true, value: JSON.stringify(capped) };
  }

  if (mt === "boolean") {
    if (typeof raw === "boolean") {
      return { ok: true, value: raw ? "true" : "false" };
    }
    if (typeof raw === "number") {
      if (raw === 0) return { ok: true, value: "false" };
      if (raw === 1) return { ok: true, value: "true" };
      return { ok: false, reason: "Invalid boolean number." };
    }
    const s = String(raw).trim().toLowerCase();
    if (!s) return { ok: false, reason: "Empty value", skip: true };
    if (["true", "1", "yes", "on", "checked"].includes(s)) return { ok: true, value: "true" };
    if (["false", "0", "no", "off"].includes(s)) return { ok: true, value: "false" };
    // Single selected option — non-empty truthy for radio/dropdown
    if (ft === "radio" || ft === "dropdown" || ft === "checkbox") {
      return { ok: true, value: "true" };
    }
    return { ok: false, reason: "Cannot coerce value to boolean." };
  }

  if (mt === "number_integer") {
    if (typeof raw === "boolean") {
      return { ok: false, reason: "Boolean is not a valid integer." };
    }
    const s = String(raw).trim();
    if (!s) return { ok: false, reason: "Empty value", skip: true };
    if (!/^-?\d+$/.test(s)) return { ok: false, reason: "Value is not a valid integer." };
    // Avoid silent truncation of oversized integers
    if (s.replace(/^-/, "").length > 15) {
      return { ok: false, reason: "Integer value exceeds safe length." };
    }
    return { ok: true, value: s };
  }

  if (mt === "number_decimal") {
    if (typeof raw === "boolean") {
      return { ok: false, reason: "Boolean is not a valid decimal." };
    }
    const s = String(raw).trim();
    if (!s) return { ok: false, reason: "Empty value", skip: true };
    if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, reason: "Value is not a valid decimal." };
    return { ok: true, value: s };
  }

  if (mt === "date") {
    const s = String(raw).trim();
    if (!s) return { ok: false, reason: "Empty value", skip: true };
    // Accept ISO date YYYY-MM-DD or convert common slash/dash formats when unambiguous
    const iso = normalizeToIsoDate(s);
    if (!iso) return { ok: false, reason: "Value is not a valid date (YYYY-MM-DD)." };
    return { ok: true, value: iso };
  }

  if (mt === "url") {
    const s = String(raw).trim();
    if (!s) return { ok: false, reason: "Empty value", skip: true };
    if (s.length > 2048) return { ok: false, reason: "URL exceeds maximum length." };
    try {
      const u = new URL(s);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        return { ok: false, reason: "URL must use http or https." };
      }
      return { ok: true, value: u.toString() };
    } catch {
      return { ok: false, reason: "Value is not a valid URL." };
    }
  }

  // Text types
  if (mt === "single_line_text_field" || mt === "multi_line_text_field") {
    let s: string;
    if (Array.isArray(raw)) {
      s = raw.map((x) => String(x).trim()).filter(Boolean).join(", ");
    } else if (typeof raw === "boolean") {
      s = raw ? "true" : "false";
    } else if (typeof raw === "number") {
      s = String(raw);
    } else {
      s = String(raw).trim();
    }
    if (!s) return { ok: false, reason: "Empty value", skip: true };

    // Country → prefer ISO code (already stored as code)
    if (ft === "country") {
      s = s.toUpperCase().slice(0, 8);
    }

    // Prefer canonical option identity when options provided
    if (opts?.options?.length && (ft === "dropdown" || ft === "radio")) {
      const matched = matchOptionCanonical(opts.options, s);
      if (matched) s = matched;
    }

    const max = mt === "single_line_text_field" ? 255 : 100_000;
    if (s.length > max) {
      return { ok: false, reason: `Value exceeds ${max} character limit.` };
    }
    return { ok: true, value: s };
  }

  return { ok: false, reason: "Unsupported metafield type for serialization." };
}

function matchOptionCanonical(
  options: Array<string | { id?: string; text?: string; label?: string; value?: string }>,
  selected: string,
): string | null {
  const sel = selected.trim();
  for (const opt of options) {
    if (typeof opt === "string") {
      if (opt.trim() === sel) return opt.trim();
      continue;
    }
    const id = String(opt.id ?? "").trim();
    const value = String(opt.value ?? "").trim();
    const label = String(opt.label ?? opt.text ?? "").trim();
    if (id && (id === sel || label === sel || value === sel)) return id || value || label;
    if (value && (value === sel || label === sel)) return value;
    if (label && label === sel) return label;
  }
  return null;
}

function normalizeToIsoDate(input: string): string | null {
  const s = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return null;
    return s;
  }
  // YYYY/MM/DD
  let m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (m) {
    const iso = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : iso;
  }
  // DD/MM/YYYY or MM/DD/YYYY — ambiguous; only accept when day > 12 clarifies DMY
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    const y = m[3];
    if (a > 12) {
      const iso = `${y}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`;
      const d = new Date(`${iso}T00:00:00Z`);
      return Number.isNaN(d.getTime()) ? null : iso;
    }
    if (b > 12) {
      const iso = `${y}-${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`;
      const d = new Date(`${iso}T00:00:00Z`);
      return Number.isNaN(d.getTime()) ? null : iso;
    }
    // Ambiguous — reject rather than corrupt
    return null;
  }
  return null;
}

/** Sanitize merchant-facing sync error (no PII / stack). */
export function sanitizeMetafieldSyncErrorMessage(raw: unknown, max = 200): string {
  const s = String(raw ?? "Synchronization failed")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted]")
    .replace(/\bgid:\/\/shopify\/Customer\/\d+/gi, "gid://shopify/Customer/[id]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim();
  return (s || "Synchronization failed").slice(0, max);
}
