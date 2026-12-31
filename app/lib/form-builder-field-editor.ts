/**
 * Form Builder field-editor helpers: accordion summaries and save-error reveal.
 * Read-only over existing field config — does not change save, mapping, or validation engines.
 */
import { applyCountryRequirementsToFields, sanitizeCountryRequirements } from "./country-requirements";
import {
  canBeConditionalTarget,
  normalizeFieldTypeKey,
  PROTECTED_CONDITIONAL_TARGET_TYPES,
  resolveFieldKey,
  validateConditionalGraph,
} from "./conditional-logic";
import {
  canHaveAdvancedValidation,
  sanitizeFieldValidation,
  validateFieldValidationConfigs,
} from "./field-validation";
import {
  canMapFieldType,
  findDuplicateCustomerMetafieldDestinations,
  sanitizeCustomerMetafieldMapping,
  validateFieldMappingAgainstType,
} from "./customer-metafield-mapping";

export type FieldEditorSectionId = "display" | "conditional" | "validation" | "mapping";

export type FieldEditorField = {
  label?: unknown;
  type?: unknown;
  sortKey?: unknown;
  translationKey?: unknown;
  enabled?: unknown;
  helpText?: unknown;
  width?: unknown;
  step?: unknown;
  options?: unknown;
  textFormat?: unknown;
  dateFormat?: unknown;
  phoneCountryCode?: unknown;
  showAllCountries?: unknown;
  addressAutocomplete?: unknown;
  minRequired?: unknown;
  maxFileCount?: unknown;
  maxFileSizeMb?: unknown;
  countryRequirements?: unknown;
  conditionalLogic?: unknown;
  validation?: unknown;
  customerMetafieldMapping?: unknown;
};

export type FieldEditorIssue = {
  sortKey: string;
  section: FieldEditorSectionId;
};

function fieldSortKey(field: FieldEditorField): string {
  return typeof field.sortKey === "string" ? field.sortKey : "";
}

function findFieldByKey(fields: FieldEditorField[], fieldKey: string): FieldEditorField | undefined {
  return fields.find((f) => resolveFieldKey({
    type: normalizeFieldTypeKey(f.type),
    sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
    translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
    label: typeof f.label === "string" ? f.label : null,
  }) === fieldKey);
}

export function fieldHasDisplayConfiguration(
  field: FieldEditorField,
  opts?: { defaultCountry?: string },
): boolean {
  if (typeof field.helpText === "string" && field.helpText.trim()) return true;
  if (field.width === "50" || field.width === "30") return true;
  if (typeof field.step === "number" && field.step > 1) return true;
  if (Array.isArray(field.options) && field.options.length > 0) return true;
  if (typeof field.textFormat === "string" && field.textFormat && field.textFormat !== "text") return true;
  if (typeof field.dateFormat === "string" && field.dateFormat && field.dateFormat !== "dd_slash_mm_yyyy") return true;
  if (field.showAllCountries === true) return true;
  if (field.addressAutocomplete === true) return true;
  if (typeof field.minRequired === "number" && field.minRequired > 0) return true;
  if (typeof field.maxFileCount === "number" && field.maxFileCount !== 1) return true;
  if (typeof field.maxFileSizeMb === "number" && field.maxFileSizeMb !== 5) return true;
  if (
    typeof field.phoneCountryCode === "string" &&
    opts?.defaultCountry &&
    field.phoneCountryCode !== opts.defaultCountry
  ) {
    return true;
  }
  return false;
}

export function fieldConditionalSummary(field: FieldEditorField): {
  countryCount: number;
  hasConditions: boolean;
} {
  const country = sanitizeCountryRequirements(field.countryRequirements);
  const logic = field.conditionalLogic as { enabled?: unknown; rules?: unknown } | undefined;
  const rules = Array.isArray(logic?.rules) ? logic.rules : [];
  return {
    countryCount: country?.enabled ? country.countries.length : 0,
    hasConditions: logic?.enabled === true && rules.length > 0,
  };
}

export function fieldValidationRuleCount(field: FieldEditorField): number {
  const type = normalizeFieldTypeKey(field.type);
  if (!canHaveAdvancedValidation(type)) return 0;
  const { config } = sanitizeFieldValidation(field.validation);
  return config?.rules?.length ?? 0;
}

export function fieldMappingSummary(field: FieldEditorField): {
  mapped: boolean;
  destination?: string;
} {
  const mapping = sanitizeCustomerMetafieldMapping(field.customerMetafieldMapping);
  if (!mapping?.enabled) return { mapped: false };
  return {
    mapped: true,
    destination: `${mapping.namespace}.${mapping.key}`,
  };
}

export function fieldSectionHasIssue(
  field: FieldEditorField,
  section: FieldEditorSectionId,
  allFields: FieldEditorField[],
): boolean {
  const issue = findFirstFieldEditorIssue(allFields);
  return Boolean(
    issue &&
      issue.section === section &&
      issue.sortKey === fieldSortKey(field),
  );
}

/** First save-blocking field/section, using the same engines as the save action. */
export function findFirstFieldEditorIssue(fields: FieldEditorField[]): FieldEditorIssue | null {
  const applied = applyCountryRequirementsToFields(fields);
  const countryIssue = applied.issues.find((i) =>
    [
      "invalid_config",
      "protected_target",
      "empty_countries",
      "missing_country_source",
      "too_many_country_rules",
    ].includes(i.code),
  );
  if (countryIssue?.fieldKey) {
    const field = findFieldByKey(fields, countryIssue.fieldKey);
    const sortKey = field ? fieldSortKey(field) : "";
    if (sortKey) return { sortKey, section: "conditional" };
  }

  const graph = validateConditionalGraph(
    fields.map((f) => ({
      type: typeof f.type === "string" ? f.type : "",
      sortKey: typeof f.sortKey === "string" ? f.sortKey : undefined,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : undefined,
      label: typeof f.label === "string" ? f.label : undefined,
      enabled: f.enabled === false ? false : true,
      step: typeof f.step === "number" ? f.step : undefined,
      options: f.options,
      conditionalLogic: f.conditionalLogic,
    })),
  );
  if (!graph.ok) {
    const first = graph.issues[0];
    const fieldKey =
      first && "fieldKey" in first
        ? first.fieldKey
        : first && "fieldKeys" in first
          ? first.fieldKeys[0]
          : "";
    if (fieldKey) {
      const field = findFieldByKey(fields, fieldKey);
      const sortKey = field ? fieldSortKey(field) : "";
      if (sortKey) return { sortKey, section: "conditional" };
    }
  }

  const validationErrors = validateFieldValidationConfigs(
    fields.map((f) => ({
      type: f.type,
      validation: f.validation,
      textFormat: f.textFormat,
      label: f.label,
      sortKey: f.sortKey,
      translationKey: f.translationKey,
    })),
  );
  if (validationErrors.length > 0) {
    const err = validationErrors[0] || "";
    const field = fields.find((f) => {
      const key = resolveFieldKey({
        type: normalizeFieldTypeKey(f.type),
        sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
        translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
        label: typeof f.label === "string" ? f.label : null,
      });
      return Boolean(key && err.startsWith(`${key}:`));
    });
    const sortKey = field ? fieldSortKey(field) : "";
    if (sortKey) return { sortKey, section: "validation" };
    const fallback = fields.find((f) => {
      const { errors } = sanitizeFieldValidation(f.validation);
      return errors.length > 0;
    });
    const fallbackKey = fallback ? fieldSortKey(fallback) : "";
    if (fallbackKey) return { sortKey: fallbackKey, section: "validation" };
  }

  const duplicates = findDuplicateCustomerMetafieldDestinations(fields);
  if (duplicates.length > 0) {
    const field = findFieldByKey(fields, duplicates[0].fieldKey);
    const sortKey = field ? fieldSortKey(field) : "";
    if (sortKey) return { sortKey, section: "mapping" };
  }

  for (const field of fields) {
    const mapping = sanitizeCustomerMetafieldMapping(field.customerMetafieldMapping);
    if (!mapping) continue;
    const compat = validateFieldMappingAgainstType(String(field.type || ""), mapping);
    if (!compat.ok) {
      const sortKey = fieldSortKey(field);
      if (sortKey) return { sortKey, section: "mapping" };
    }
  }

  return null;
}

export function canUseCountryRequirements(fieldType: string): boolean {
  const type = normalizeFieldTypeKey(fieldType);
  return (
    !PROTECTED_CONDITIONAL_TARGET_TYPES.has(type) &&
    type !== "country" &&
    type !== "heading" &&
    type !== "password"
  );
}

export function canShowConditionalSection(fieldType: string): boolean {
  return canUseCountryRequirements(fieldType) || canBeConditionalTarget(fieldType);
}

export function canShowMappingSection(fieldType: string, nativeDest: string | null): boolean {
  return Boolean(nativeDest) || canMapFieldType(fieldType);
}
