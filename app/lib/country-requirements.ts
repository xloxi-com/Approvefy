/**
 * Phase 13D — Country-based registration requirements (merchant-friendly layer).
 *
 * Compiles to existing Phase 05 conditionalLogic + required/validation so storefront
 * and server reuse one visibility engine. No second rules runtime. No DB migration.
 *
 * Authoritative registration country = form country field ISO value (never IP / dial / locale).
 */

import { resolveCountryCode } from "./country-code";
import {
  PROTECTED_CONDITIONAL_TARGET_TYPES,
  normalizeFieldTypeKey,
  resolveFieldKey,
  sanitizeConditionalLogic,
  type ConditionalLogic,
  type ConditionalRule,
} from "./conditional-logic";
import type { FieldValidationConfig } from "./field-validation";

export const COUNTRY_REQUIREMENTS_VERSION = 1 as const;
export const COUNTRY_REQUIREMENTS_MAX_COUNTRIES = 40;
export const COUNTRY_REQUIREMENTS_MAX_FIELDS_WITH_RULES = 40;

export type CountryRequirementsConfig = {
  schemaVersion: typeof COUNTRY_REQUIREMENTS_VERSION;
  enabled: boolean;
  /** ISO 3166-1 alpha-2 codes. */
  countries: string[];
  /** When country matches: field is required (only while visible). */
  requiredWhenMatched: boolean;
  /**
   * Hide field when country does not match (compiled to conditional show-when).
   * Default true. When false, field stays visible but required only when matched
   * is not supported in v1 — hideWhenUnmatched must be true for requiredWhenMatched.
   */
  hideWhenUnmatched: boolean;
  /** Optional override; default = first enabled country-type field key. */
  countrySourceFieldKey?: string;
};

export type CountryRequirementIssue = {
  code: string;
  message: string;
  fieldKey?: string;
};

export type CountryRequirementPresetId =
  | "fr_siret"
  | "fr_siren"
  | "fr_vat"
  | "gb_company_number"
  | "gb_vat"
  | "au_abn"
  | "au_acn"
  | "de_vat"
  | "lk_business_registration";

export type CountryRequirementPreset = {
  id: CountryRequirementPresetId;
  countries: string[];
  /** Suggested field label (merchant may customize). */
  label: string;
  suggestedType: "text" | "tax_id" | "company_id";
  helpText: string;
  /** Format-only validation suggestion — never official verification. */
  validation?: FieldValidationConfig;
  /** Authoritative format references (documentation only). */
  sources: string[];
  disclaimer: string;
};

const ISO_RE = /^[A-Z]{2}$/;

export function emptyCountryRequirements(): CountryRequirementsConfig {
  return {
    schemaVersion: COUNTRY_REQUIREMENTS_VERSION,
    enabled: false,
    countries: [],
    requiredWhenMatched: true,
    hideWhenUnmatched: true,
  };
}

export function normalizeIsoCountryCode(raw: unknown): string | null {
  const resolved = resolveCountryCode(raw);
  if (!resolved || !ISO_RE.test(resolved)) return null;
  return resolved;
}

export function sanitizeCountryRequirements(input: unknown): CountryRequirementsConfig | null {
  if (input == null) return emptyCountryRequirements();
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const version = Number(raw.schemaVersion);
  if (raw.schemaVersion != null && version !== COUNTRY_REQUIREMENTS_VERSION) {
    if (version > COUNTRY_REQUIREMENTS_VERSION) return null;
  }
  const countriesRaw = Array.isArray(raw.countries) ? raw.countries : [];
  if (countriesRaw.length > COUNTRY_REQUIREMENTS_MAX_COUNTRIES) return null;
  const countries: string[] = [];
  const seen = new Set<string>();
  for (const c of countriesRaw) {
    const code = normalizeIsoCountryCode(c);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    countries.push(code);
  }
  const sourceKey =
    typeof raw.countrySourceFieldKey === "string"
      ? raw.countrySourceFieldKey.trim().slice(0, 120)
      : "";
  return {
    schemaVersion: COUNTRY_REQUIREMENTS_VERSION,
    enabled: raw.enabled === true,
    countries,
    requiredWhenMatched: raw.requiredWhenMatched !== false,
    hideWhenUnmatched: raw.hideWhenUnmatched !== false,
    ...(sourceKey ? { countrySourceFieldKey: sourceKey } : {}),
  };
}

export function findDefaultCountrySourceFieldKey(
  fields: Array<{ type?: unknown; sortKey?: unknown; translationKey?: unknown; label?: unknown; enabled?: unknown }>,
): string | null {
  for (const f of fields) {
    if (f.enabled === false) continue;
    const type = normalizeFieldTypeKey(f.type);
    if (type !== "country") continue;
    const key = resolveFieldKey({
      type,
      sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
      label: typeof f.label === "string" ? f.label : null,
    });
    if (key) return key;
  }
  return null;
}

/** Compile merchant country requirements → Phase 05 conditionalLogic (show when country in list). */
export function compileCountryRequirementsToConditional(
  config: CountryRequirementsConfig,
  countrySourceFieldKey: string,
): ConditionalLogic | undefined {
  if (!config.enabled || !config.hideWhenUnmatched || !config.countries.length) {
    return undefined;
  }
  const source = countrySourceFieldKey.trim();
  if (!source) return undefined;
  const rules: ConditionalRule[] = config.countries.map((code) => ({
    sourceFieldKey: source,
    operator: "equals" as const,
    value: code,
  }));
  return {
    version: 1,
    enabled: true,
    action: "show",
    match: "any",
    rules,
  };
}

export function countryRequirementsCompiledMatches(
  config: CountryRequirementsConfig,
  conditional: unknown,
  countrySourceFieldKey: string,
): boolean {
  const expected = compileCountryRequirementsToConditional(config, countrySourceFieldKey);
  const actual = sanitizeConditionalLogic(conditional);
  if (!expected) return !actual?.enabled;
  if (!actual?.enabled) return false;
  if (actual.match !== "any" || actual.action !== "show") return false;
  if (actual.rules.length !== expected.rules.length) return false;
  const norm = (r: ConditionalRule) =>
    `${r.sourceFieldKey}|${r.operator}|${String(r.value || "").toUpperCase()}`;
  const a = new Set(actual.rules.map(norm));
  const b = expected.rules.map(norm);
  return b.every((x) => a.has(x));
}

/**
 * Apply country requirements onto a mutable field record for persistence.
 * Sets conditionalLogic (compiled) and required when hide+require.
 */
export function applyCountryRequirementsToField(
  field: Record<string, unknown>,
  allFields: Array<Record<string, unknown>>,
): { field: Record<string, unknown>; issues: CountryRequirementIssue[] } {
  const issues: CountryRequirementIssue[] = [];
  const type = normalizeFieldTypeKey(field.type);
  const fieldKey = resolveFieldKey({
    type,
    sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
    translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
    label: typeof field.label === "string" ? field.label : null,
  });
  const cfg = sanitizeCountryRequirements(field.countryRequirements);
  if (!cfg) {
    issues.push({
      code: "invalid_config",
      message: "Country requirements configuration is invalid.",
      fieldKey: fieldKey || undefined,
    });
    const next = { ...field };
    delete next.countryRequirements;
    return { field: next, issues };
  }
  if (!cfg.enabled) {
    const next = { ...field, countryRequirements: cfg };
    return { field: next, issues };
  }

  if (PROTECTED_CONDITIONAL_TARGET_TYPES.has(type) || type === "country" || type === "heading") {
    issues.push({
      code: "protected_target",
      message: `Field type “${type}” cannot use country requirements.`,
      fieldKey: fieldKey || undefined,
    });
    const next = { ...field, countryRequirements: { ...cfg, enabled: false } };
    return { field: next, issues };
  }

  if (!cfg.countries.length) {
    issues.push({
      code: "empty_countries",
      message: "Country requirements are enabled but no countries are selected.",
      fieldKey: fieldKey || undefined,
    });
  }

  const defaultSource = findDefaultCountrySourceFieldKey(allFields);
  const sourceKey = (cfg.countrySourceFieldKey || defaultSource || "").trim();
  if (!sourceKey) {
    issues.push({
      code: "missing_country_source",
      message: "No country source field is available for country requirements.",
      fieldKey: fieldKey || undefined,
    });
  } else {
    const sourceExists = allFields.some((f) => {
      if (f.enabled === false) return false;
      const k = resolveFieldKey({
        type: normalizeFieldTypeKey(f.type),
        sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
        translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
        label: typeof f.label === "string" ? f.label : null,
      });
      return k === sourceKey;
    });
    if (!sourceExists) {
      issues.push({
        code: "missing_country_source",
        message: `Country source field “${sourceKey}” is missing or disabled.`,
        fieldKey: fieldKey || undefined,
      });
    }
  }

  const next: Record<string, unknown> = {
    ...field,
    countryRequirements: {
      ...cfg,
      ...(sourceKey ? { countrySourceFieldKey: sourceKey } : {}),
    },
  };

  if (cfg.hideWhenUnmatched && cfg.countries.length && sourceKey) {
    const compiled = compileCountryRequirementsToConditional(
      { ...cfg, countrySourceFieldKey: sourceKey },
      sourceKey,
    );
    if (compiled) next.conditionalLogic = compiled;
    if (cfg.requiredWhenMatched) next.required = true;
  }

  return { field: next, issues };
}

/** Persist helper: sanitize + compile all fields. */
export function applyCountryRequirementsToFields(
  fields: unknown[],
): { fields: unknown[]; issues: CountryRequirementIssue[] } {
  const records = fields
    .map((f) =>
      f && typeof f === "object" && !Array.isArray(f)
        ? { ...(f as Record<string, unknown>) }
        : null,
    )
    .filter((f): f is Record<string, unknown> => Boolean(f));

  let withRules = 0;
  const issues: CountryRequirementIssue[] = [];
  const out: unknown[] = [];

  for (const field of records) {
    const cfg = sanitizeCountryRequirements(field.countryRequirements);
    if (cfg?.enabled) withRules += 1;
    if (withRules > COUNTRY_REQUIREMENTS_MAX_FIELDS_WITH_RULES) {
      issues.push({
        code: "too_many_country_rules",
        message: `At most ${COUNTRY_REQUIREMENTS_MAX_FIELDS_WITH_RULES} fields may use country requirements.`,
      });
      out.push({ ...field, countryRequirements: { ...(cfg || emptyCountryRequirements()), enabled: false } });
      continue;
    }
    const applied = applyCountryRequirementsToField(field, records);
    issues.push(...applied.issues);
    out.push(applied.field);
  }
  return { fields: out, issues };
}

export function validateCountryRequirementsGraph(
  fields: unknown[],
): CountryRequirementIssue[] {
  const { issues } = applyCountryRequirementsToFields(fields);
  const records = fields.filter(
    (f): f is Record<string, unknown> => !!f && typeof f === "object" && !Array.isArray(f),
  );
  const source = findDefaultCountrySourceFieldKey(records);
  for (const field of records) {
    const cfg = sanitizeCountryRequirements(field.countryRequirements);
    if (!cfg?.enabled) continue;
    const key = resolveFieldKey({
      type: normalizeFieldTypeKey(field.type),
      sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
      translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
      label: typeof field.label === "string" ? field.label : null,
    });
    const src = cfg.countrySourceFieldKey || source || "";
    if (cfg.enabled && !countryRequirementsCompiledMatches(cfg, field.conditionalLogic, src)) {
      issues.push({
        code: "conditional_drift",
        message:
          "Country requirements and conditional logic are out of sync. Re-save the field to recompile.",
        fieldKey: key || undefined,
      });
    }
    for (const code of cfg.countries) {
      if (!normalizeIsoCountryCode(code)) {
        issues.push({
          code: "invalid_iso",
          message: `Invalid ISO country code “${code}”.`,
          fieldKey: key || undefined,
        });
      }
    }
  }
  return issues;
}

/** Optional merchant presets — format suggestions only; never auto-enable requirements. */
export const COUNTRY_REQUIREMENT_PRESETS: CountryRequirementPreset[] = [
  {
    id: "fr_siret",
    countries: ["FR"],
    label: "SIRET",
    suggestedType: "text",
    helpText: "14-digit French establishment identifier. Format check only.",
    validation: {
      version: 1,
      rules: [
        { type: "safeCharset", charset: "digits", minLength: 14, maxLength: 14 },
      ],
      errorMessage: "Enter a 14-digit SIRET (digits only).",
    },
    sources: ["https://www.impots.gouv.fr/professionnel/les-numeros-didentification"],
    disclaimer: "Format-only. Not official INSEE/SIRENE verification.",
  },
  {
    id: "fr_siren",
    countries: ["FR"],
    label: "SIREN",
    suggestedType: "text",
    helpText: "9-digit French enterprise identifier. Format check only.",
    validation: {
      version: 1,
      rules: [
        { type: "safeCharset", charset: "digits", minLength: 9, maxLength: 9 },
      ],
      errorMessage: "Enter a 9-digit SIREN (digits only).",
    },
    sources: ["https://www.impots.gouv.fr/professionnel/les-numeros-didentification"],
    disclaimer: "Format-only. Not official registration verification.",
  },
  {
    id: "fr_vat",
    countries: ["FR"],
    label: "French VAT number",
    suggestedType: "tax_id",
    helpText: "FR + 2-digit key + 9-digit SIREN. Format check only — not VIES verification.",
    validation: {
      version: 1,
      rules: [{ type: "safePattern", pattern: "FR###########" }],
      errorMessage: "Enter a French VAT number like FR12345678901.",
    },
    sources: [
      "https://www.impots.gouv.fr/professionnel/les-numeros-didentification",
      "https://entreprendre.service-public.gouv.fr/vosdroits/F23570",
    ],
    disclaimer: "Format-only. Not EU VIES or tax-status verification.",
  },
  {
    id: "gb_company_number",
    countries: ["GB"],
    label: "Company registration number",
    suggestedType: "company_id",
    helpText: "Companies House number (8 digits, or 2 letters + 6 digits). Format check only.",
    validation: {
      version: 1,
      rules: [
        { type: "safeCharset", charset: "alnum", minLength: 6, maxLength: 8 },
        { type: "minLength", value: 6 },
        { type: "maxLength", value: 8 },
      ],
      errorMessage: "Enter a Companies House number (6–8 alphanumeric characters).",
    },
    sources: ["https://www.gov.uk/government/organisations/companies-house"],
    disclaimer: "Format-only. Leading zeros must be preserved. Not Companies House registry verification.",
  },
  {
    id: "gb_vat",
    countries: ["GB"],
    label: "UK VAT number",
    suggestedType: "tax_id",
    helpText: "UK VAT format suggestion. Format check only.",
    validation: {
      version: 1,
      rules: [{ type: "format", value: "vat_like" }],
      errorMessage: "Enter a valid VAT number format.",
    },
    sources: ["https://www.gov.uk/vat-registration"],
    disclaimer: "Format-only. Not HMRC verification.",
  },
  {
    id: "au_abn",
    countries: ["AU"],
    label: "ABN",
    suggestedType: "text",
    helpText: "11-digit Australian Business Number. Digits only; leading zeros preserved as text.",
    validation: {
      version: 1,
      rules: [
        { type: "safeCharset", charset: "digits", minLength: 11, maxLength: 11 },
      ],
      errorMessage: "Enter an 11-digit ABN (digits only).",
    },
    sources: ["https://abr.business.gov.au/"],
    disclaimer: "Format-only. Not ABR active-status verification.",
  },
  {
    id: "au_acn",
    countries: ["AU"],
    label: "ACN",
    suggestedType: "text",
    helpText: "9-digit Australian Company Number. Digits only.",
    validation: {
      version: 1,
      rules: [
        { type: "safeCharset", charset: "digits", minLength: 9, maxLength: 9 },
      ],
      errorMessage: "Enter a 9-digit ACN (digits only).",
    },
    sources: ["https://asic.gov.au/"],
    disclaimer: "Format-only. Not ASIC registry verification.",
  },
  {
    id: "de_vat",
    countries: ["DE"],
    label: "German VAT ID",
    suggestedType: "tax_id",
    helpText: "DE + 9 digits. Format check only — not BZSt/VIES verification.",
    validation: {
      version: 1,
      rules: [{ type: "safePattern", pattern: "DE#########" }],
      errorMessage: "Enter a German VAT ID like DE123456789.",
    },
    sources: ["https://www.bzst.de/EN/Businesses/VAT_ID/vat_id_node.html"],
    disclaimer: "Format-only. Not official tax-status verification.",
  },
  {
    id: "lk_business_registration",
    countries: ["LK"],
    label: "Business registration number",
    suggestedType: "text",
    helpText: "Sri Lanka business registration identifier (merchant-defined format).",
    // No invented validation — generic text only.
    sources: [],
    disclaimer:
      "No verified universal format preset. Use a generic text field and merchant-defined validation if needed.",
  },
];

export function getCountryRequirementPreset(
  id: string,
): CountryRequirementPreset | null {
  return COUNTRY_REQUIREMENT_PRESETS.find((p) => p.id === id) || null;
}

/** Build a suggested field draft from a preset (merchant must review — not auto-required globally). */
export function draftFieldFromCountryPreset(
  presetId: string,
  opts?: { sortKey?: string; countrySourceFieldKey?: string },
): Record<string, unknown> | null {
  const preset = getCountryRequirementPreset(presetId);
  if (!preset) return null;
  const countryRequirements: CountryRequirementsConfig = {
    schemaVersion: 1,
    enabled: true,
    countries: [...preset.countries],
    requiredWhenMatched: true,
    hideWhenUnmatched: true,
    ...(opts?.countrySourceFieldKey
      ? { countrySourceFieldKey: opts.countrySourceFieldKey }
      : {}),
  };
  return {
    label: preset.label,
    type: preset.suggestedType,
    required: true,
    enabled: true,
    step: 1,
    width: "100",
    helpText: `${preset.helpText} ${preset.disclaimer}`,
    ...(opts?.sortKey ? { sortKey: opts.sortKey } : {}),
    ...(preset.validation ? { validation: preset.validation } : {}),
    countryRequirements,
  };
}
