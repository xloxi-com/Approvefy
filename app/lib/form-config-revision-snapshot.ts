/**
 * Phase 12 — Form-scoped configuration snapshot allowlist, hash, and comparison.
 * Pure module (no DB / no Shopify side effects).
 */

import { createHash } from "node:crypto";
import { stripFormCreateIdempotencyTags } from "./form-create-concurrency-tags";
import { normalizeFormCustomerTagsFromDb } from "./form-customer-tags";
import { normalizeFormFieldType, readShowProgressBarForForm } from "./default-form-config";

export const FORM_CONFIG_REVISION_SCHEMA_VERSION = 1 as const;
export const FORM_CONFIG_REVISION_RETENTION = 30 as const;
export const FORM_CONFIG_REVISION_MAX_SNAPSHOT_BYTES = 400_000;
export const FORM_CONFIG_REVISION_MAX_DIFF_ITEMS = 200;

export type FormConfigRevisionChangeSource =
  | "create"
  | "template"
  | "import"
  | "clone"
  | "save"
  | "restore";

/** Allowlisted form-scoped snapshot (shop-wide appearance/CSS/translations are NOT versioned). */
export type FormConfigRevisionSnapshot = {
  schemaVersion: typeof FORM_CONFIG_REVISION_SCHEMA_VERSION;
  name: string;
  formType: string;
  enabled: boolean;
  isDefault: boolean;
  showProgressBar: boolean;
  storefrontHeading: string | null;
  storefrontDescription: string | null;
  storefrontSubmitButtonText: string | null;
  customerTags: string[];
  fields: unknown[];
};

export type FormConfigRevisionSnapshotInput = {
  name?: unknown;
  formType?: unknown;
  enabled?: unknown;
  isDefault?: unknown;
  showProgressBar?: unknown;
  storefrontHeading?: unknown;
  storefrontDescription?: unknown;
  storefrontSubmitButtonText?: unknown;
  customerTags?: unknown;
  fields?: unknown;
};

const FIELD_ALLOW_KEYS = new Set([
  "type",
  "label",
  "required",
  "enabled",
  "step",
  "width",
  "isDefault",
  "helpText",
  "placeholder",
  "options",
  "sortKey",
  "translationKey",
  "conditionalLogic",
  "countryRequirements",
  "validation",
  "customerMetafieldMapping",
  "customerMetafield",
  "metafield",
  "fileTypes",
  "maxFileSizeMb",
  "min",
  "max",
  "pattern",
  "defaultValue",
  "rows",
  "dateFormat",
  "textFormat",
  "companyTaxInformation",
  "phoneCountryCode",
  "showAllCountries",
  "addressAutocomplete",
  "maxFileCount",
  "minRequired",
  "headingLevel",
  "newsletterChannels",
  "newsletterChannelOrder",
  "placeholderEmpty",
]);

function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

function sortKeysDeep(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    out[key] = sortKeysDeep(obj[key]);
  }
  return out;
}

function clipString(value: unknown, max = 2000): string | null {
  if (value == null) return null;
  const s = String(value);
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

function fieldIdentity(field: Record<string, unknown>): string {
  const sortKey = typeof field.sortKey === "string" ? field.sortKey.trim() : "";
  if (sortKey) return `sk:${sortKey}`;
  const translationKey =
    typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (translationKey) return `tk:${translationKey}`;
  const type = normalizeFormFieldType(String(field.type || "text"));
  const label = String(field.label || "").trim().toLowerCase();
  return `ty:${type}|lb:${label}`;
}

function allowlistField(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const type = normalizeFormFieldType(String(src.type || ""));
  if (!type) return null;
  const out: Record<string, unknown> = { type };
  for (const key of FIELD_ALLOW_KEYS) {
    if (key === "type") continue;
    if (!(key in src)) continue;
    const v = src[key];
    if (v === undefined) continue;
    // Never retain passwords / document URLs / secrets if mis-tagged on a field.
    if (key === "defaultValue" && type === "password") continue;
    out[key] = sortKeysDeep(v);
  }
  return out;
}

/**
 * Build a strict form-scoped configuration snapshot.
 * Excludes registrations, passwords, uploads, credentials, Flow/Audit, `_afy_idem:*`, shop-wide settings.
 */
export function buildFormConfigRevisionSnapshot(
  input: FormConfigRevisionSnapshotInput,
): FormConfigRevisionSnapshot {
  const formType = String(input.formType || "wholesale").trim() || "wholesale";
  const rawFields = Array.isArray(input.fields) ? input.fields : [];
  const fields: unknown[] = [];
  for (const raw of rawFields) {
    const f = allowlistField(raw);
    if (f) fields.push(f);
  }

  const tags = normalizeFormCustomerTagsFromDb(
    stripFormCreateIdempotencyTags(input.customerTags),
  ).filter((t) => !t.startsWith("_afy_idem:"));

  return {
    schemaVersion: FORM_CONFIG_REVISION_SCHEMA_VERSION,
    name: String(input.name || "Registration Form").trim().slice(0, 120) || "Registration Form",
    formType,
    enabled: input.enabled !== false,
    isDefault: input.isDefault === true,
    showProgressBar: readShowProgressBarForForm(
      formType,
      typeof input.showProgressBar === "boolean" ? input.showProgressBar : undefined,
    ),
    storefrontHeading: clipString(input.storefrontHeading),
    storefrontDescription: clipString(input.storefrontDescription),
    storefrontSubmitButtonText: clipString(input.storefrontSubmitButtonText, 200),
    customerTags: tags,
    fields,
  };
}

export function hashFormConfigRevisionSnapshot(snapshot: FormConfigRevisionSnapshot): string {
  return createHash("sha256").update(stableStringify(snapshot), "utf8").digest("hex");
}

export function assertSnapshotSize(snapshot: FormConfigRevisionSnapshot): void {
  const bytes = Buffer.byteLength(stableStringify(snapshot), "utf8");
  if (bytes > FORM_CONFIG_REVISION_MAX_SNAPSHOT_BYTES) {
    throw new Error(`Form configuration snapshot exceeds ${FORM_CONFIG_REVISION_MAX_SNAPSHOT_BYTES} bytes`);
  }
}

export type FormConfigDiffCategory =
  | "metadata"
  | "fields_added"
  | "fields_removed"
  | "fields_order"
  | "field_label"
  | "field_placeholder"
  | "field_required"
  | "field_visibility"
  | "field_options"
  | "field_conditional"
  | "field_validation"
  | "field_metafield"
  | "field_step"
  | "field_other"
  | "multistep"
  | "customer_tags";

export type FormConfigDiffItem = {
  category: FormConfigDiffCategory;
  path: string;
  before?: unknown;
  after?: unknown;
  fieldId?: string;
  summary: string;
};

export type FormConfigDiffResult = {
  equal: boolean;
  items: FormConfigDiffItem[];
  truncated: boolean;
};

function pushDiff(
  items: FormConfigDiffItem[],
  truncated: { value: boolean },
  item: FormConfigDiffItem,
): void {
  if (items.length >= FORM_CONFIG_REVISION_MAX_DIFF_ITEMS) {
    truncated.value = true;
    return;
  }
  items.push(item);
}

function metaEqual(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

/**
 * Deterministic comparison of two allowlisted snapshots.
 * Uses stable field identities; ignores serialization order of object keys.
 */
export function diffFormConfigSnapshots(
  before: FormConfigRevisionSnapshot,
  after: FormConfigRevisionSnapshot,
): FormConfigDiffResult {
  const items: FormConfigDiffItem[] = [];
  const truncated = { value: false };

  const metaKeys: Array<keyof FormConfigRevisionSnapshot> = [
    "name",
    "formType",
    "enabled",
    "isDefault",
    "showProgressBar",
    "storefrontHeading",
    "storefrontDescription",
    "storefrontSubmitButtonText",
  ];
  for (const key of metaKeys) {
    if (!metaEqual(before[key], after[key])) {
      pushDiff(items, truncated, {
        category: key === "showProgressBar" ? "multistep" : "metadata",
        path: key,
        before: before[key],
        after: after[key],
        summary: `${key} changed`,
      });
    }
  }

  if (!metaEqual(before.customerTags, after.customerTags)) {
    pushDiff(items, truncated, {
      category: "customer_tags",
      path: "customerTags",
      before: before.customerTags,
      after: after.customerTags,
      summary: "Customer tags changed",
    });
  }

  const beforeFields = (before.fields || []) as Record<string, unknown>[];
  const afterFields = (after.fields || []) as Record<string, unknown>[];
  const beforeMap = new Map<string, { field: Record<string, unknown>; index: number }>();
  const afterMap = new Map<string, { field: Record<string, unknown>; index: number }>();
  beforeFields.forEach((f, index) => beforeMap.set(fieldIdentity(f), { field: f, index }));
  afterFields.forEach((f, index) => afterMap.set(fieldIdentity(f), { field: f, index }));

  for (const [id, { field }] of beforeMap) {
    if (!afterMap.has(id)) {
      pushDiff(items, truncated, {
        category: "fields_removed",
        path: `fields.${id}`,
        fieldId: id,
        before: field.label ?? field.type,
        summary: `Removed field ${String(field.label || field.type || id)}`,
      });
    }
  }
  for (const [id, { field }] of afterMap) {
    if (!beforeMap.has(id)) {
      pushDiff(items, truncated, {
        category: "fields_added",
        path: `fields.${id}`,
        fieldId: id,
        after: field.label ?? field.type,
        summary: `Added field ${String(field.label || field.type || id)}`,
      });
    }
  }

  const beforeOrder = beforeFields.map((f) => fieldIdentity(f)).filter((id) => afterMap.has(id));
  const afterOrder = afterFields.map((f) => fieldIdentity(f)).filter((id) => beforeMap.has(id));
  if (!metaEqual(beforeOrder, afterOrder)) {
    pushDiff(items, truncated, {
      category: "fields_order",
      path: "fields.order",
      before: beforeOrder,
      after: afterOrder,
      summary: "Field order changed",
    });
  }

  for (const [id, afterEntry] of afterMap) {
    const beforeEntry = beforeMap.get(id);
    if (!beforeEntry) continue;
    const b = beforeEntry.field;
    const a = afterEntry.field;

    const checks: Array<{ key: string; category: FormConfigDiffCategory; label: string }> = [
      { key: "label", category: "field_label", label: "label" },
      { key: "placeholder", category: "field_placeholder", label: "placeholder" },
      { key: "helpText", category: "field_placeholder", label: "help text" },
      { key: "required", category: "field_required", label: "required" },
      { key: "enabled", category: "field_visibility", label: "visibility" },
      { key: "width", category: "field_visibility", label: "width" },
      { key: "options", category: "field_options", label: "options" },
      { key: "conditionalLogic", category: "field_conditional", label: "conditional logic" },
      { key: "validation", category: "field_validation", label: "validation" },
      { key: "customerMetafieldMapping", category: "field_metafield", label: "metafield mapping" },
      { key: "customerMetafield", category: "field_metafield", label: "metafield mapping" },
      { key: "metafield", category: "field_metafield", label: "metafield mapping" },
      { key: "step", category: "field_step", label: "step" },
    ];
    for (const c of checks) {
      if (!metaEqual(b[c.key], a[c.key])) {
        pushDiff(items, truncated, {
          category: c.category,
          path: `fields.${id}.${c.key}`,
          fieldId: id,
          before: b[c.key],
          after: a[c.key],
          summary: `Field ${String(a.label || b.label || id)} ${c.label} changed`,
        });
      }
    }

    // Catch other allowlisted differences not covered above.
    const otherBefore = { ...b };
    const otherAfter = { ...a };
    for (const c of checks) {
      delete otherBefore[c.key];
      delete otherAfter[c.key];
    }
    delete otherBefore.type;
    delete otherAfter.type;
    delete otherBefore.sortKey;
    delete otherAfter.sortKey;
    delete otherBefore.translationKey;
    delete otherAfter.translationKey;
    if (!metaEqual(otherBefore, otherAfter)) {
      pushDiff(items, truncated, {
        category: "field_other",
        path: `fields.${id}`,
        fieldId: id,
        before: otherBefore,
        after: otherAfter,
        summary: `Field ${String(a.label || b.label || id)} settings changed`,
      });
    }
  }

  return {
    equal: items.length === 0,
    items,
    truncated: truncated.value,
  };
}

/** Summarize a diff for revision list UI (bounded). */
export function summarizeFormConfigDiff(diff: FormConfigDiffResult, max = 120): string {
  if (diff.equal) return "No configuration changes";
  const parts = diff.items.slice(0, 3).map((i) => i.summary);
  let text = parts.join("; ");
  if (diff.items.length > 3) text += ` (+${diff.items.length - 3} more)`;
  if (diff.truncated) text += " (truncated)";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
