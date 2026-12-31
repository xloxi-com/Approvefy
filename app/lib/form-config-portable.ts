/**
 * Phase 09 — Versioned portable FormConfig import/export (pure, untrusted-input safe).
 */

import {
  sanitizeCompanyTaxInformationConfig,
  type CompanyTaxInformationConfig,
} from "./company-tax-information";
import {
  sanitizeConditionalLogic,
  validateConditionalGraph,
  type ConditionalLogic,
} from "./conditional-logic";
import {
  ensureUniqueFieldTranslationKeys,
  isCustomTranslatableFieldType,
  newCustomFieldTranslationKey,
} from "./custom-field-translations";
import {
  isReservedCustomerMetafieldDestination,
  SUPPORTED_SHOPIFY_METAFIELD_TYPES,
  type CustomerMetafieldOverwritePolicy,
} from "./customer-metafield-mapping";
import {
  filterFieldsForFormType,
  formSupportsMultiStepSettings,
  isRemovedFormFieldType,
  normalizeFormFieldType,
  readShowProgressBarForForm,
} from "./default-form-config";
import {
  fieldValidationForPersistence,
  validateFieldValidationConfigs,
} from "./field-validation";
import {
  applyCountryRequirementsToFields,
  sanitizeCountryRequirements,
} from "./country-requirements";
import { getAppearanceTemplateId, type AppearanceTemplateId } from "./appearance-templates";
import { normalizeThemeSettings, type ThemeSettings } from "./theme-settings";
import { stripFormCreateIdempotencyTags } from "./form-create-concurrency-tags";

export const APPROVEFY_FORM_FORMAT = "approvefy-form" as const;
export const APPROVEFY_FORM_SCHEMA_VERSION = 1 as const;

export const PORTABLE_FORM_MAX_BYTES = 512_000;
export const PORTABLE_FORM_MAX_FIELDS = 80;
export const PORTABLE_FORM_MAX_OPTIONS = 50;
export const PORTABLE_FORM_MAX_STRING = 2_000;
export const PORTABLE_FORM_MAX_NAME = 120;
export const PORTABLE_FORM_MAX_NESTING = 12;
export const PORTABLE_FORM_MAX_TRANSLATION_LANGS = 20;
export const PORTABLE_FORM_MAX_TRANSLATION_KEYS = 200;
export const PORTABLE_FORM_MAX_CUSTOMER_TAGS = 30;
export const PORTABLE_FORM_MAX_TAG_CHARS = 40;

/** Allowlisted field types for portable import (reject unknown types). */
export const PORTABLE_SUPPORTED_FIELD_TYPES = new Set([
  "first_name",
  "last_name",
  "email",
  "phone",
  "company",
  "company_id",
  "tax_id",
  "company_tax_information",
  "address",
  "address2",
  "city",
  "state",
  "zip_code",
  "country",
  "text",
  "textarea",
  "number",
  "dropdown",
  "radio",
  "checkbox",
  "date",
  "url",
  "heading",
  "file_upload",
  "password",
  "newsletter",
]);

function isPortableSupportedFieldType(type: string): boolean {
  return PORTABLE_SUPPORTED_FIELD_TYPES.has(normalizeFormFieldType(type));
}

export type PortableMetafieldDescriptor = {
  namespace: string;
  key: string;
  type: string;
  overwritePolicy: CustomerMetafieldOverwritePolicy;
  definitionName?: string;
};

export type PortableField = {
  portableKey: string;
  type: string;
  label: string;
  required: boolean;
  enabled: boolean;
  step: number;
  width: "30" | "50" | "100";
  isDefault?: boolean;
  helpText?: string;
  placeholder?: string;
  options?: Array<{ portableOptionKey: string; label: string }>;
  placeholderEmpty?: boolean;
  textFormat?: string;
  dateFormat?: string;
  minRequired?: number;
  maxFileCount?: number;
  maxFileSizeMb?: number;
  headingLevel?: "h2" | "h3" | "h4";
  phoneCountryCode?: string;
  showAllCountries?: boolean;
  addressAutocomplete?: boolean;
  newsletterChannels?: Record<string, boolean>;
  newsletterChannelOrder?: string[];
  companyTaxInformation?: CompanyTaxInformationConfig;
  validation?: unknown;
  conditionalLogic?: ConditionalLogic;
  /** Phase 13D — compiles to conditionalLogic; portable for round-trip. */
  countryRequirements?: unknown;
  metafield?: PortableMetafieldDescriptor;
};

export type PortableFormPayload = {
  name: string;
  formType: "wholesale" | "multi_step" | "company";
  showProgressBar: boolean;
  storefrontHeading?: string | null;
  storefrontDescription?: string | null;
  storefrontSubmitButtonText?: string | null;
  customerTags: string[];
  fields: PortableField[];
};

export type PortableAppearance = {
  themeSettings: ThemeSettings;
  appearanceTemplateId: AppearanceTemplateId;
  /** Always omitted in schema v1 — see CSS safety decision. */
  customCssExcluded: true;
};

export type ApproveyFormExportDocument = {
  format: typeof APPROVEFY_FORM_FORMAT;
  schemaVersion: typeof APPROVEFY_FORM_SCHEMA_VERSION;
  exportedAt: string;
  notices: string[];
  form: PortableFormPayload;
  appearance?: PortableAppearance;
  /** lang -> portableFieldKey -> translated label (optional). */
  translations?: Record<string, Record<string, string>>;
};

export type ImportPreviewSummary = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  fieldCount: number;
  requiredCount: number;
  conditionalRuleCount: number;
  validationRuleCount: number;
  multiStep: boolean;
  formType: string;
  name: string;
  unresolvedMetafieldMappings: number;
  appearanceIncluded: boolean;
  customCssExcluded: boolean;
  planNotes: string[];
};

export type ImportNormalizeResult =
  | {
      ok: true;
      document: ApproveyFormExportDocument;
      preview: ImportPreviewSummary;
      /** Fields ready for FormConfig persistence (new identities). */
      remappedFields: Array<Record<string, unknown>>;
      formType: PortableFormPayload["formType"];
      showProgressBar: boolean;
      name: string;
      storefrontHeading: string | null;
      storefrontDescription: string | null;
      storefrontSubmitButtonText: string | null;
      customerTags: string[];
      appearance?: PortableAppearance;
      /** Remapped translation packs keyed by new translationKey. */
      remappedTranslations: Record<string, Record<string, string>>;
    }
  | { ok: false; errors: string[]; preview?: ImportPreviewSummary };

const PROHIBITED_EXPORT_KEYS = [
  "password",
  "accessToken",
  "refreshToken",
  "apiSecret",
  "apiKey",
  "session",
  "webhookSecret",
  "encryptionKey",
  "flowOutbox",
  "registrationId",
  "shopifyCustomerId",
  "companyId",
  "companyLocationId",
  "definitionId",
  "checkoutGrant",
  "billing",
];

const MERCHANT_TEXT_NOTICE =
  "Exported labels, help text, and descriptions may contain information you entered. Review before sharing.";

const CSS_EXCLUDED_NOTICE =
  "Custom CSS is not included in schema v1. Theme appearance settings and appearance template id are portable; re-apply custom CSS manually if needed.";

function cleanStr(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, max);
}

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function maxDepth(value: unknown, depth = 0): number {
  if (depth > PORTABLE_FORM_MAX_NESTING + 2) return depth;
  if (!value || typeof value !== "object") return depth;
  let max = depth;
  const entries = Array.isArray(value) ? value : Object.values(value as object);
  for (const child of entries) {
    max = Math.max(max, maxDepth(child, depth + 1));
  }
  return max;
}

function hasPrototypePollution(value: unknown, depth = 0): boolean {
  if (depth > PORTABLE_FORM_MAX_NESTING + 2) return true;
  if (!value || typeof value !== "object") return false;
  if (Object.prototype.hasOwnProperty.call(value, "__proto__")) return true;
  if (Object.prototype.hasOwnProperty.call(value, "constructor")) {
    const c = (value as { constructor?: unknown }).constructor;
    if (c && typeof c === "object") return true;
  }
  if (Object.prototype.hasOwnProperty.call(value, "prototype")) return true;
  const entries = Array.isArray(value) ? value : Object.values(value as object);
  return entries.some((child) => hasPrototypePollution(child, depth + 1));
}

function containsUnsafeScriptish(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("<script") ||
    t.includes("javascript:") ||
    t.includes("expression(") ||
    t.includes("@import") ||
    t.includes("behavior:") ||
    t.includes("-moz-binding")
  );
}

function newPortableKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function newOptionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function fieldKeyOf(f: Record<string, unknown>): string {
  const sk = cleanStr(f.sortKey, 80);
  if (sk) return sk;
  const tk = cleanStr(f.translationKey, 80);
  if (tk) return tk;
  return `${cleanStr(f.type, 40)}:${cleanStr(f.label, 40)}`;
}

function portableMetafieldFromField(raw: unknown): PortableMetafieldDescriptor | undefined {
  const o = asRecord(raw);
  if (!o || o.enabled !== true) return undefined;
  const namespace = cleanStr(o.namespace, 255);
  const key = cleanStr(o.key, 64);
  const type = cleanStr(o.type, 80);
  if (!namespace || !key || !type) return undefined;
  if (!SUPPORTED_SHOPIFY_METAFIELD_TYPES.has(type)) return undefined;
  if (isReservedCustomerMetafieldDestination(namespace, key)) return undefined;
  const overwriteRaw = cleanStr(o.overwritePolicy, 32);
  return {
    namespace,
    key,
    type,
    overwritePolicy: overwriteRaw === "overwrite" ? "overwrite" : "only_if_empty",
    definitionName: cleanStr(o.definitionName, 120) || undefined,
  };
}

function sanitizePortableMetafield(raw: unknown): PortableMetafieldDescriptor | undefined {
  return portableMetafieldFromField({ ...(asRecord(raw) || {}), enabled: true });
}

function exportOptions(raw: unknown): PortableField["options"] {
  if (!Array.isArray(raw)) return undefined;
  const out: NonNullable<PortableField["options"]> = [];
  for (const item of raw.slice(0, PORTABLE_FORM_MAX_OPTIONS)) {
    if (typeof item === "string") {
      const label = cleanStr(item, 200);
      if (!label) continue;
      out.push({ portableOptionKey: newPortableKey(), label });
      continue;
    }
    const o = asRecord(item);
    if (!o) continue;
    const label = cleanStr(o.label ?? o.text ?? o.value, 200);
    if (!label) continue;
    const portableOptionKey =
      cleanStr(o.id, 80) || cleanStr(o.portableOptionKey, 80) || newPortableKey();
    out.push({ portableOptionKey, label });
  }
  return out.length ? out : undefined;
}

function toPortableField(raw: Record<string, unknown>): PortableField | null {
  const type = normalizeFormFieldType(raw.type);
  if (!type || isRemovedFormFieldType(type) || !isPortableSupportedFieldType(type)) return null;
  const portableKey = fieldKeyOf(raw) || newPortableKey();
  const label = cleanStr(raw.label, PORTABLE_FORM_MAX_STRING) || "Field";
  if (containsUnsafeScriptish(label)) return null;
  const field: PortableField = {
    portableKey,
    type,
    label,
    required: raw.required === true,
    enabled: raw.enabled !== false,
    step: Math.max(1, Math.min(20, Number(raw.step) || 1)),
    width: raw.width === "30" || raw.width === "50" ? raw.width : "100",
  };
  if (raw.isDefault === true) field.isDefault = true;
  const helpText = cleanStr(raw.helpText, PORTABLE_FORM_MAX_STRING);
  if (helpText && !containsUnsafeScriptish(helpText)) field.helpText = helpText;
  if (raw.placeholderEmpty === true) field.placeholderEmpty = true;
  if (typeof raw.placeholder === "string") {
    const ph = raw.placeholder.slice(0, PORTABLE_FORM_MAX_STRING);
    if (!containsUnsafeScriptish(ph)) field.placeholder = ph;
  }
  const options = exportOptions(raw.options);
  if (options) field.options = options;
  if (typeof raw.textFormat === "string") field.textFormat = cleanStr(raw.textFormat, 40);
  if (typeof raw.dateFormat === "string") field.dateFormat = cleanStr(raw.dateFormat, 40);
  if (typeof raw.minRequired === "number") field.minRequired = raw.minRequired;
  if (typeof raw.maxFileCount === "number") field.maxFileCount = raw.maxFileCount;
  if (typeof raw.maxFileSizeMb === "number") field.maxFileSizeMb = raw.maxFileSizeMb;
  if (raw.headingLevel === "h2" || raw.headingLevel === "h3" || raw.headingLevel === "h4") {
    field.headingLevel = raw.headingLevel;
  }
  if (typeof raw.phoneCountryCode === "string") {
    field.phoneCountryCode = cleanStr(raw.phoneCountryCode, 8);
  }
  if (typeof raw.showAllCountries === "boolean") field.showAllCountries = raw.showAllCountries;
  if (type === "address" && raw.addressAutocomplete === true) field.addressAutocomplete = true;
  if (raw.newsletterChannels && typeof raw.newsletterChannels === "object" && !Array.isArray(raw.newsletterChannels)) {
    const ch: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(raw.newsletterChannels as Record<string, unknown>)) {
      if (/^(email|sms|whatsapp)$/.test(k)) {
        ch[k] = v !== false && v !== 0 && v !== "false" && v !== "0";
      }
    }
    if (Object.keys(ch).length) field.newsletterChannels = ch;
  }
  if (Array.isArray(raw.newsletterChannelOrder)) {
    const order = raw.newsletterChannelOrder
      .map((x) => cleanStr(x, 16).toLowerCase())
      .filter((x) => /^(email|sms|whatsapp)$/.test(x))
      .slice(0, 3);
    if (order.length) field.newsletterChannelOrder = order;
  }
  if (type === "company_tax_information" && raw.companyTaxInformation) {
    field.companyTaxInformation = sanitizeCompanyTaxInformationConfig(raw.companyTaxInformation);
  }
  const validation = fieldValidationForPersistence(raw.validation);
  if (validation) field.validation = validation;
  const logic = sanitizeConditionalLogic(raw.conditionalLogic);
  if (logic?.enabled && logic.rules.length) field.conditionalLogic = logic;
  const countryRequirements = sanitizeCountryRequirements(raw.countryRequirements);
  if (countryRequirements?.enabled) field.countryRequirements = countryRequirements;
  const metafield = portableMetafieldFromField(raw.customerMetafieldMapping);
  if (metafield) field.metafield = metafield;
  return field;
}

export type ExportFormInput = {
  name: string;
  formType: string;
  fields: unknown;
  showProgressBar?: boolean | null;
  storefrontHeading?: string | null;
  storefrontDescription?: string | null;
  storefrontSubmitButtonText?: string | null;
  customerTags?: unknown;
  themeSettings?: unknown;
  appearanceTemplateId?: unknown;
  formTranslations?: unknown;
};

export function buildFormExportDocument(input: ExportFormInput): ApproveyFormExportDocument {
  const formTypeRaw = cleanStr(input.formType, 40).toLowerCase();
  const formType: PortableFormPayload["formType"] =
    formTypeRaw === "multi_step" || formTypeRaw === "company" ? formTypeRaw : "wholesale";
  const rawFields = Array.isArray(input.fields) ? input.fields : [];
  const fields: PortableField[] = [];
  const keyAlias = new Map<string, string>();

  for (const raw of rawFields.slice(0, PORTABLE_FORM_MAX_FIELDS)) {
    const o = asRecord(raw);
    if (!o) continue;
    const portable = toPortableField(o);
    if (!portable) continue;
    keyAlias.set(fieldKeyOf(o), portable.portableKey);
    fields.push(portable);
  }

  // Remap conditional sources to portable keys (already sortKeys in saved forms)
  // and canonicalize any legacy option-id compare values to option labels so fresh
  // option IDs generated on import never orphan conditional rules.
  const fieldsByPortableKey = new Map<string, PortableField>();
  for (const pf of fields) fieldsByPortableKey.set(pf.portableKey, pf);

  for (const f of fields) {
    if (!f.conditionalLogic) continue;
    const remapped = f.conditionalLogic.rules
      .map((rule) => {
        const next = keyAlias.get(rule.sourceFieldKey) || rule.sourceFieldKey;
        const srcField = fieldsByPortableKey.get(next);
        let nextValue = rule.value;
        if (nextValue && srcField?.options?.length) {
          const matchByKey = srcField.options.find(
            (o) => o.portableOptionKey === nextValue && o.label !== nextValue,
          );
          if (matchByKey) nextValue = matchByKey.label;
        }
        return {
          ...rule,
          sourceFieldKey: next,
          ...(nextValue !== undefined ? { value: nextValue } : {}),
        };
      })
      .filter((r) => fieldsByPortableKey.has(r.sourceFieldKey));
    if (!remapped.length) {
      delete f.conditionalLogic;
      continue;
    }
    f.conditionalLogic = { ...f.conditionalLogic, rules: remapped };
  }
  for (const f of fields) {
    const cr = sanitizeCountryRequirements(f.countryRequirements);
    if (!cr?.enabled) {
      delete f.countryRequirements;
      continue;
    }
    const src = cr.countrySourceFieldKey
      ? keyAlias.get(cr.countrySourceFieldKey) || cr.countrySourceFieldKey
      : undefined;
    f.countryRequirements = {
      ...cr,
      ...(src ? { countrySourceFieldKey: src } : {}),
    };
  }

  const tags = stripFormCreateIdempotencyTags(input.customerTags)
    .map((t) => t.slice(0, PORTABLE_FORM_MAX_TAG_CHARS))
    .filter(Boolean)
    .slice(0, PORTABLE_FORM_MAX_CUSTOMER_TAGS);

  const notices = [MERCHANT_TEXT_NOTICE, CSS_EXCLUDED_NOTICE];

  const appearance: PortableAppearance = {
    themeSettings: normalizeThemeSettings(input.themeSettings),
    appearanceTemplateId: getAppearanceTemplateId(input.appearanceTemplateId),
    customCssExcluded: true,
  };

  const translations: Record<string, Record<string, string>> = {};
  const packs = asRecord(input.formTranslations);
  if (packs) {
    let langCount = 0;
    for (const [lang, pack] of Object.entries(packs)) {
      if (lang === "_sources") continue;
      if (langCount >= PORTABLE_FORM_MAX_TRANSLATION_LANGS) break;
      const p = asRecord(pack);
      if (!p) continue;
      const out: Record<string, string> = {};
      let keyCount = 0;
      for (const f of fields) {
        const oldKey = [...keyAlias.entries()].find(([, v]) => v === f.portableKey)?.[0];
        // Prefer translationKey entries from original fields when present in packs
        const candidates = [f.portableKey, oldKey].filter(Boolean) as string[];
        for (const cand of candidates) {
          const val = cleanStr(p[cand], PORTABLE_FORM_MAX_STRING);
          if (val && !containsUnsafeScriptish(val)) {
            out[f.portableKey] = val;
            keyCount += 1;
            break;
          }
        }
        if (keyCount >= PORTABLE_FORM_MAX_TRANSLATION_KEYS) break;
      }
      if (Object.keys(out).length) {
        translations[cleanStr(lang, 12) || lang] = out;
        langCount += 1;
      }
    }
  }

  return {
    format: APPROVEFY_FORM_FORMAT,
    schemaVersion: APPROVEFY_FORM_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    notices,
    form: {
      name: cleanStr(input.name, PORTABLE_FORM_MAX_NAME) || "Registration form",
      formType,
      showProgressBar: readShowProgressBarForForm(formType, input.showProgressBar),
      storefrontHeading: cleanStr(input.storefrontHeading, 200) || null,
      storefrontDescription: cleanStr(input.storefrontDescription, 2000) || null,
      storefrontSubmitButtonText: cleanStr(input.storefrontSubmitButtonText, 100) || null,
      customerTags: tags,
      fields,
    },
    appearance,
    translations: Object.keys(translations).length ? translations : undefined,
  };
}

export function exportFilenameForForm(name: string, formType: string): string {
  const slug = cleanStr(name, 60)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const type = cleanStr(formType, 24)
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "-")
    .slice(0, 24);
  const base = slug || type || "registration";
  return `approvefy-${base}-v${APPROVEFY_FORM_SCHEMA_VERSION}.json`;
}

export function assertExportAllowlist(doc: ApproveyFormExportDocument): string[] {
  const json = JSON.stringify(doc);
  const hits: string[] = [];
  for (const key of PROHIBITED_EXPORT_KEYS) {
    if (new RegExp(`"${key}"\\s*:`, "i").test(json)) hits.push(key);
  }
  if (/gid:\/\/shopify\/CustomerMetafieldDefinition\//i.test(json)) {
    hits.push("definitionId");
  }
  if (/"customCss"\s*:/i.test(json)) hits.push("customCss");
  return hits;
}

function countConditionalRules(fields: PortableField[]): number {
  return fields.reduce((n, f) => n + (f.conditionalLogic?.rules?.length || 0), 0);
}

function countValidationRules(fields: PortableField[]): number {
  return fields.reduce((n, f) => {
    const v = asRecord(f.validation);
    const rules = Array.isArray(v?.rules) ? v!.rules.length : 0;
    return n + rules;
  }, 0);
}

/**
 * Parse + validate + remap an untrusted portable document into a draft FormConfig payload.
 * Side-effect free (no DB / Shopify).
 */
export function normalizeImportedFormConfig(
  rawText: string,
  opts?: { maxBytes?: number },
): ImportNormalizeResult {
  const maxBytes = opts?.maxBytes ?? PORTABLE_FORM_MAX_BYTES;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (typeof rawText !== "string") {
    return { ok: false, errors: ["Import must be a JSON text file."] };
  }
  if (rawText.length > maxBytes) {
    return {
      ok: false,
      errors: [`File is too large. Maximum size is ${Math.floor(maxBytes / 1024)} KB.`],
    };
  }
  if (/^\s*</.test(rawText) || rawText.includes("\u0000")) {
    return { ok: false, errors: ["File does not look like JSON."] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, errors: ["Invalid JSON syntax."] };
  }

  if (hasPrototypePollution(parsed)) {
    return { ok: false, errors: ["Import rejected: unsafe object keys."] };
  }
  if (maxDepth(parsed) > PORTABLE_FORM_MAX_NESTING) {
    return {
      ok: false,
      errors: [`Import rejected: nesting exceeds ${PORTABLE_FORM_MAX_NESTING} levels.`],
    };
  }

  const root = asRecord(parsed);
  if (!root) return { ok: false, errors: ["Root value must be a JSON object."] };

  if (root.format !== APPROVEFY_FORM_FORMAT) {
    return {
      ok: false,
      errors: [`Unsupported format. Expected "${APPROVEFY_FORM_FORMAT}".`],
    };
  }
  const schemaVersion = Number(root.schemaVersion);
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
    return { ok: false, errors: ["Missing or invalid schemaVersion."] };
  }
  if (schemaVersion > APPROVEFY_FORM_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        `Unsupported schema version ${schemaVersion}. This app supports up to v${APPROVEFY_FORM_SCHEMA_VERSION}.`,
      ],
    };
  }

  const form = asRecord(root.form);
  if (!form) return { ok: false, errors: ["Missing form object."] };

  const name = cleanStr(form.name, PORTABLE_FORM_MAX_NAME) || "Imported registration form";
  const formTypeRaw = cleanStr(form.formType, 40).toLowerCase();
  const formType: PortableFormPayload["formType"] =
    formTypeRaw === "multi_step" || formTypeRaw === "company" ? formTypeRaw : "wholesale";

  if (!Array.isArray(form.fields) || form.fields.length === 0) {
    return { ok: false, errors: ["Form must include at least one field."] };
  }
  if (form.fields.length > PORTABLE_FORM_MAX_FIELDS) {
    return {
      ok: false,
      errors: [`Too many fields (max ${PORTABLE_FORM_MAX_FIELDS}).`],
    };
  }

  warnings.push(MERCHANT_TEXT_NOTICE);
  warnings.push(CSS_EXCLUDED_NOTICE);
  if (root.appearance && asRecord(root.appearance)?.customCss) {
    warnings.push("Imported customCss was ignored for security.");
  }

  const portableFields: PortableField[] = [];
  const seenKeys = new Set<string>();

  for (const item of form.fields) {
    const o = asRecord(item);
    if (!o) {
      errors.push("A field entry is not an object.");
      continue;
    }
    const type = normalizeFormFieldType(o.type);
    if (!type || isRemovedFormFieldType(type) || !isPortableSupportedFieldType(type)) {
      errors.push(`Unsupported field type: ${String(o.type || "")}`);
      continue;
    }
    const portableKey = cleanStr(o.portableKey ?? o.sortKey, 80) || newPortableKey();
    if (seenKeys.has(portableKey)) {
      errors.push(`Duplicate portable field key: ${portableKey}`);
      continue;
    }
    seenKeys.add(portableKey);
    const label = cleanStr(o.label, PORTABLE_FORM_MAX_STRING) || "Field";
    if (containsUnsafeScriptish(label)) {
      errors.push(`Field label contains disallowed content: ${portableKey}`);
      continue;
    }
    const field: PortableField = {
      portableKey,
      type,
      label,
      required: o.required === true,
      enabled: o.enabled !== false,
      step: Math.max(1, Math.min(20, Number(o.step) || 1)),
      width: o.width === "30" || o.width === "50" ? o.width : "100",
    };
    if (o.isDefault === true) field.isDefault = true;
    const helpText = cleanStr(o.helpText, PORTABLE_FORM_MAX_STRING);
    if (helpText) {
      if (containsUnsafeScriptish(helpText)) {
        errors.push(`Help text contains disallowed content on ${portableKey}`);
      } else field.helpText = helpText;
    }
    if (o.placeholderEmpty === true) field.placeholderEmpty = true;
    if (typeof o.placeholder === "string") {
      const ph = o.placeholder.slice(0, PORTABLE_FORM_MAX_STRING);
      if (containsUnsafeScriptish(ph)) {
        errors.push(`Placeholder contains disallowed content on ${portableKey}`);
      } else field.placeholder = ph;
    }
    if (Array.isArray(o.options)) {
      if (o.options.length > PORTABLE_FORM_MAX_OPTIONS) {
        errors.push(`Too many options on ${portableKey}`);
      } else {
        field.options = exportOptions(o.options);
      }
    }
    if (typeof o.textFormat === "string") field.textFormat = cleanStr(o.textFormat, 40);
    if (typeof o.dateFormat === "string") field.dateFormat = cleanStr(o.dateFormat, 40);
    if (typeof o.minRequired === "number") field.minRequired = o.minRequired;
    if (typeof o.maxFileCount === "number") field.maxFileCount = o.maxFileCount;
    if (typeof o.maxFileSizeMb === "number") field.maxFileSizeMb = o.maxFileSizeMb;
    if (o.headingLevel === "h2" || o.headingLevel === "h3" || o.headingLevel === "h4") {
      field.headingLevel = o.headingLevel;
    }
    if (typeof o.phoneCountryCode === "string") {
      field.phoneCountryCode = cleanStr(o.phoneCountryCode, 8);
    }
    if (typeof o.showAllCountries === "boolean") field.showAllCountries = o.showAllCountries;
    if (type === "address" && o.addressAutocomplete === true) field.addressAutocomplete = true;
    if (o.newsletterChannels && typeof o.newsletterChannels === "object" && !Array.isArray(o.newsletterChannels)) {
      const ch: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(o.newsletterChannels as Record<string, unknown>)) {
        if (/^(email|sms|whatsapp)$/.test(k)) {
          ch[k] = v !== false && v !== 0 && v !== "false" && v !== "0";
        }
      }
      if (Object.keys(ch).length) field.newsletterChannels = ch;
    }
    if (Array.isArray(o.newsletterChannelOrder)) {
      const order = o.newsletterChannelOrder
        .map((x) => cleanStr(x, 16).toLowerCase())
        .filter((x) => /^(email|sms|whatsapp)$/.test(x))
        .slice(0, 3);
      if (order.length) field.newsletterChannelOrder = order;
    }
    if (type === "company_tax_information" && o.companyTaxInformation) {
      field.companyTaxInformation = sanitizeCompanyTaxInformationConfig(o.companyTaxInformation);
    }

    const validation = fieldValidationForPersistence(o.validation);
    if (o.validation && !validation) {
      errors.push(`Invalid validation configuration on ${portableKey}`);
    } else if (validation) field.validation = validation;

    const logic = sanitizeConditionalLogic(o.conditionalLogic);
    if (o.conditionalLogic && (!logic || !logic.enabled)) {
      // Soft: disabled/empty ok; invalid structure already stripped
      if (asRecord(o.conditionalLogic)?.enabled === true) {
        errors.push(`Invalid conditional logic on ${portableKey}`);
      }
    } else if (logic?.enabled) field.conditionalLogic = logic;

    const countryRequirements = sanitizeCountryRequirements(o.countryRequirements);
    if (o.countryRequirements != null && !countryRequirements) {
      errors.push(`Invalid or unsupported country requirements on ${portableKey}`);
    } else if (countryRequirements?.enabled) {
      field.countryRequirements = countryRequirements;
    }

    // Reject shop-specific definition IDs if present; accept portable metafield only.
    const mappingRaw = asRecord(o.customerMetafieldMapping) || asRecord(o.metafield);
    if (mappingRaw) {
      if (cleanStr(mappingRaw.definitionId, 120)) {
        warnings.push(
          `Metafield definition ID on ${portableKey} was dropped (shop-specific). Namespace/key kept when valid.`,
        );
      }
      const portable = sanitizePortableMetafield(mappingRaw);
      if (mappingRaw.enabled === true && !portable) {
        warnings.push(
          `Metafield mapping on ${portableKey} could not be imported safely and was disabled.`,
        );
      } else if (portable) {
        field.metafield = portable;
        warnings.push(
          `Metafield mapping ${portable.namespace}.${portable.key} requires destination-shop resolution before activation.`,
        );
      }
    }

    portableFields.push(field);
  }

  if (errors.length) {
    return {
      ok: false,
      errors,
      preview: {
        ok: false,
        errors,
        warnings,
        fieldCount: portableFields.length,
        requiredCount: portableFields.filter((f) => f.required).length,
        conditionalRuleCount: countConditionalRules(portableFields),
        validationRuleCount: countValidationRules(portableFields),
        multiStep:
          formType === "multi_step" || portableFields.some((f) => f.step > 1),
        formType,
        name,
        unresolvedMetafieldMappings: portableFields.filter((f) => f.metafield).length,
        appearanceIncluded: Boolean(asRecord(root.appearance)),
        customCssExcluded: true,
        planNotes: [],
      },
    };
  }

  // Remap identities
  const keyToSortKey = new Map<string, string>();
  const remappedFields: Array<Record<string, unknown>> = [];
  const protectedTypes =
    formType === "company"
      ? new Set(["company", "first_name", "last_name", "email"])
      : new Set(["first_name", "last_name", "email"]);

  for (const def of portableFields) {
    const sortKey = newPortableKey();
    keyToSortKey.set(def.portableKey, sortKey);
    const row: Record<string, unknown> = {
      type: def.type,
      label: def.label,
      required: protectedTypes.has(def.type) ? true : def.required === true,
      enabled: def.enabled !== false,
      step: def.step,
      width: def.width,
      sortKey,
    };
    if (def.isDefault || protectedTypes.has(def.type)) row.isDefault = true;
    if (def.helpText) row.helpText = def.helpText;
    if (def.placeholderEmpty === true) row.placeholderEmpty = true;
    if (def.placeholder != null) row.placeholder = def.placeholder;
    if (def.textFormat) row.textFormat = def.textFormat;
    if (def.dateFormat) row.dateFormat = def.dateFormat;
    if (def.minRequired != null) row.minRequired = def.minRequired;
    if (def.maxFileCount != null) row.maxFileCount = def.maxFileCount;
    if (def.maxFileSizeMb != null) row.maxFileSizeMb = def.maxFileSizeMb;
    if (def.headingLevel) row.headingLevel = def.headingLevel;
    if (def.phoneCountryCode) row.phoneCountryCode = def.phoneCountryCode;
    if (def.showAllCountries != null) row.showAllCountries = def.showAllCountries;
    if (def.type === "address" && def.addressAutocomplete === true) row.addressAutocomplete = true;
    if (def.newsletterChannels) row.newsletterChannels = { ...def.newsletterChannels };
    if (def.newsletterChannelOrder) row.newsletterChannelOrder = [...def.newsletterChannelOrder];
    if (def.type === "company_tax_information" && def.companyTaxInformation) {
      row.companyTaxInformation = sanitizeCompanyTaxInformationConfig(def.companyTaxInformation);
    }
    const countryRequirements = sanitizeCountryRequirements(def.countryRequirements);
    if (countryRequirements?.enabled) row.countryRequirements = countryRequirements;
    if (def.options?.length) {
      row.options = def.options.map((opt) => ({
        id: newOptionId(),
        label: opt.label,
      }));
    }
    if (isCustomTranslatableFieldType(def.type)) {
      row.translationKey = newCustomFieldTranslationKey();
    }
    const validation = fieldValidationForPersistence(def.validation);
    if (validation) row.validation = validation;
    // Metafield mappings imported as disabled portable descriptors (no definitionId).
    if (def.metafield) {
      row.customerMetafieldMapping = {
        version: 1,
        enabled: false,
        namespace: def.metafield.namespace,
        key: def.metafield.key,
        type: def.metafield.type,
        definitionName: def.metafield.definitionName,
        overwritePolicy: def.metafield.overwritePolicy,
        syncTiming: "on_approval",
        definitionId: "",
        _importPending: true,
      };
      // sanitize on save will drop enabled:false — keep pending note via warning only
      delete row.customerMetafieldMapping;
      warnings.push(
        `Metafield ${def.metafield.namespace}.${def.metafield.key} imported unresolved (disabled). Configure in Advanced settings.`,
      );
    }
    remappedFields.push(row);
  }

  portableFields.forEach((def, index) => {
    if (!def.conditionalLogic) return;
    const remappedRules = def.conditionalLogic.rules
      .map((rule) => {
        const next = keyToSortKey.get(rule.sourceFieldKey);
        if (!next) return null;
        const srcPortable = portableFields.find((pf) => pf.portableKey === rule.sourceFieldKey);
        let nextValue = rule.value;
        if (nextValue && srcPortable?.options?.length) {
          const matchByKey = srcPortable.options.find(
            (o) => o.portableOptionKey === nextValue && o.label !== nextValue,
          );
          if (matchByKey) nextValue = matchByKey.label;
        }
        return {
          ...rule,
          sourceFieldKey: next,
          ...(nextValue !== undefined ? { value: nextValue } : {}),
        };
      })
      .filter((r): r is NonNullable<typeof r> => r != null);
    if (!remappedRules.length) {
      errors.push(`Conditional logic on ${def.label} references missing fields.`);
      return;
    }
    if (remappedRules.length !== def.conditionalLogic.rules.length) {
      errors.push(`Conditional logic on ${def.label} could not remap all sources.`);
      return;
    }
    const logic = sanitizeConditionalLogic({
      ...def.conditionalLogic,
      rules: remappedRules,
    });
    if (logic?.enabled) remappedFields[index].conditionalLogic = logic;
  });

  portableFields.forEach((def, index) => {
    const cr = sanitizeCountryRequirements(def.countryRequirements);
    if (!cr?.enabled) return;
    const src = cr.countrySourceFieldKey
      ? keyToSortKey.get(cr.countrySourceFieldKey)
      : undefined;
    if (cr.countrySourceFieldKey && !src) {
      errors.push(`Country requirements on ${def.label} reference a missing country source.`);
      return;
    }
    remappedFields[index].countryRequirements = {
      ...cr,
      ...(src ? { countrySourceFieldKey: src } : {}),
    };
  });

  if (errors.length) return { ok: false, errors, preview: undefined };

  const uniqueFields = ensureUniqueFieldTranslationKeys(remappedFields as never[]);
  let filtered = filterFieldsForFormType(uniqueFields, formType) as Array<
    Record<string, unknown>
  >;

  {
    const applied = applyCountryRequirementsToFields(filtered);
    const blocking = applied.issues.filter((i) =>
      ["invalid_config", "protected_target", "empty_countries", "missing_country_source"].includes(
        i.code,
      ),
    );
    if (blocking.length) {
      return { ok: false, errors: [blocking[0]!.message] };
    }
    filtered = applied.fields as Array<Record<string, unknown>>;
  }

  const graph = validateConditionalGraph(
    filtered.map((f) => ({
      type: String(f.type || ""),
      sortKey: String(f.sortKey || ""),
      translationKey: String(f.translationKey || ""),
      label: String(f.label || ""),
      step: Number(f.step) || 1,
      enabled: f.enabled !== false,
      required: f.required === true,
      conditionalLogic: f.conditionalLogic,
      options: f.options,
    })),
  );
  if (!graph.ok) {
    return { ok: false, errors: ["Imported conditional logic is invalid or circular."] };
  }
  for (const f of filtered) {
    const key = String(f.sortKey || "");
    const cleaned = graph.byFieldKey.get(key);
    if (cleaned) f.conditionalLogic = cleaned.enabled ? cleaned : undefined;
  }

  const valErrors = validateFieldValidationConfigs(filtered as never[]);
  if (valErrors.length) {
    return { ok: false, errors: [valErrors[0]] };
  }

  // Protected fields must exist (on B2B Company forms, `company_tax_information` with `showCompany !== false` satisfies `company`)
  for (const t of protectedTypes) {
    const hasDirect = filtered.some((f) => f.type === t);
    const hasCtiCompany =
      t === "company" &&
      filtered.some((f) => {
        if (f.type !== "company_tax_information") return false;
        const cti = asRecord(f.companyTaxInformation);
        return !cti || cti.showCompany !== false;
      });
    if (!hasDirect && !hasCtiCompany) {
      return {
        ok: false,
        errors: [`Imported form is missing protected field type: ${t}`],
      };
    }
  }

  let appearance: PortableAppearance | undefined;
  const appearanceRaw = asRecord(root.appearance);
  if (appearanceRaw) {
    appearance = {
      themeSettings: normalizeThemeSettings(appearanceRaw.themeSettings),
      appearanceTemplateId: getAppearanceTemplateId(appearanceRaw.appearanceTemplateId),
      customCssExcluded: true,
    };
    warnings.push(
      "Appearance settings were validated but are shop-level. They are not applied automatically on import — review Form appearance after opening the draft.",
    );
  }

  const remappedTranslations: Record<string, Record<string, string>> = {};
  const translationsRaw = asRecord(root.translations);
  if (translationsRaw) {
    const portableToTranslationKey = new Map<string, string>();
    portableFields.forEach((def, i) => {
      const tk = cleanStr(filtered[i]?.translationKey, 80);
      if (tk) portableToTranslationKey.set(def.portableKey, tk);
    });
    for (const [lang, pack] of Object.entries(translationsRaw)) {
      if (lang === "_sources") continue;
      const p = asRecord(pack);
      if (!p) continue;
      const out: Record<string, string> = {};
      for (const [portableKey, label] of Object.entries(p)) {
        const tk = portableToTranslationKey.get(portableKey);
        const val = cleanStr(label, PORTABLE_FORM_MAX_STRING);
        if (!tk || !val || containsUnsafeScriptish(val)) continue;
        out[tk] = val;
      }
      if (Object.keys(out).length) remappedTranslations[cleanStr(lang, 12) || lang] = out;
    }
    if (Object.keys(remappedTranslations).length) {
      warnings.push(
        "Field translations were remapped and can be merged into shop translations after import confirmation.",
      );
    }
  }

  const customerTags = stripFormCreateIdempotencyTags(form.customerTags)
    .map((t) => t.slice(0, PORTABLE_FORM_MAX_TAG_CHARS))
    .filter((t) => !containsUnsafeScriptish(t))
    .slice(0, PORTABLE_FORM_MAX_CUSTOMER_TAGS);

  const showProgressBar =
    formSupportsMultiStepSettings(formType) && form.showProgressBar !== false;

  const document: ApproveyFormExportDocument = {
    format: APPROVEFY_FORM_FORMAT,
    schemaVersion: APPROVEFY_FORM_SCHEMA_VERSION,
    exportedAt: cleanStr(root.exportedAt, 40) || new Date().toISOString(),
    notices: Array.isArray(root.notices)
      ? root.notices.map((n) => cleanStr(n, 300)).filter(Boolean).slice(0, 20)
      : [MERCHANT_TEXT_NOTICE, CSS_EXCLUDED_NOTICE],
    form: {
      name,
      formType,
      showProgressBar,
      storefrontHeading: cleanStr(form.storefrontHeading, 200) || null,
      storefrontDescription: cleanStr(form.storefrontDescription, 2000) || null,
      storefrontSubmitButtonText: cleanStr(form.storefrontSubmitButtonText, 100) || null,
      customerTags,
      fields: portableFields,
    },
    appearance,
    translations: translationsRaw
      ? (translationsRaw as Record<string, Record<string, string>>)
      : undefined,
  };

  const preview: ImportPreviewSummary = {
    ok: true,
    errors: [],
    warnings,
    fieldCount: filtered.length,
    requiredCount: filtered.filter((f) => f.required === true).length,
    conditionalRuleCount: countConditionalRules(portableFields),
    validationRuleCount: countValidationRules(portableFields),
    multiStep: formType === "multi_step" || filtered.some((f) => Number(f.step) > 1),
    formType,
    name,
    unresolvedMetafieldMappings: portableFields.filter((f) => f.metafield).length,
    appearanceIncluded: Boolean(appearance),
    customCssExcluded: true,
    planNotes: [],
  };

  return {
    ok: true,
    document,
    preview,
    remappedFields: filtered,
    formType,
    showProgressBar,
    name,
    storefrontHeading: document.form.storefrontHeading ?? null,
    storefrontDescription: document.form.storefrontDescription ?? null,
    storefrontSubmitButtonText: document.form.storefrontSubmitButtonText ?? null,
    customerTags,
    appearance,
    remappedTranslations,
  };
}

/** Round-trip helper for tests: export → JSON → import normalize. */
export function roundTripPortableForm(input: ExportFormInput): ImportNormalizeResult {
  const doc = buildFormExportDocument(input);
  const banned = assertExportAllowlist(doc);
  if (banned.length) {
    return { ok: false, errors: [`Export allowlist violated: ${banned.join(", ")}`] };
  }
  return normalizeImportedFormConfig(JSON.stringify(doc));
}
