/**
 * Phase 11 — Smart Form Health Check engine.
 * Deterministic, side-effect-free configuration diagnostics.
 * Reuses Phase 05–07 / plan / metafield validators. Never mutates Shopify or DB.
 */

import {
  describeConditionalIssues,
  normalizeFieldTypeKey,
  resolveFieldKey,
  sanitizeConditionalLogic,
  validateConditionalGraph,
  type ConditionalFieldMeta,
} from "./conditional-logic";
import {
  canMapFieldType,
  findDuplicateCustomerMetafieldDestinations,
  isReservedCustomerMetafieldDestination,
  sanitizeCustomerMetafieldMapping,
  validateFieldMappingAgainstType,
} from "./customer-metafield-mapping";
import {
  filterFieldsForFormType,
  formSupportsMultiStepSettings,
  isRemovedFormFieldType,
  normalizeFormFieldType,
} from "./default-form-config";
import { validateFieldValidationConfigs, canHaveAdvancedValidation } from "./field-validation";
import { FORM_CREATE_IDEMPOTENCY_TAG_PREFIX } from "./form-create-concurrency-tags";
import { PORTABLE_SUPPORTED_FIELD_TYPES } from "./form-config-portable";
import type { MerchantPlanId } from "./merchant-plan";
import { sanitizeFormFieldsJsonForPlan } from "./merchant-plan";
import { planAllowsFileUpload, planAllowsMultiStepForm } from "./plan-limits";
import {
  sanitizeAutomaticApprovalRules,
  validateAutomaticApprovalRulesConfig,
} from "./automatic-approval-rules";
import {
  findDefaultCountrySourceFieldKey,
  sanitizeCountryRequirements,
  validateCountryRequirementsGraph,
} from "./country-requirements";
import { resolveCountryCode } from "./country-code";

export const FORM_HEALTH_MAX_FIELDS = 80;
export const FORM_HEALTH_MAX_JSON_BYTES = 400_000;
export const FORM_HEALTH_MAX_DIAGNOSTICS = 200;

export type HealthSeverity =
  | "pass"
  | "warning"
  | "error"
  | "not_checked"
  | "not_applicable";

export type HealthOverallStatus =
  | "ready_for_review"
  | "needs_attention"
  | "configuration_errors"
  | "not_checked";

export type HealthCheckSource = "local" | "simulated" | "live";

export type HealthDiagnostic = {
  id: string;
  category: string;
  severity: HealthSeverity;
  messageKey: string;
  message: string;
  resolution: string;
  fieldKey?: string;
  configPath?: string;
  source: HealthCheckSource;
};

export type FormHealthCheckInput = {
  fields: unknown[];
  formType?: string;
  showProgressBar?: boolean;
  source: "draft" | "saved";
  merchantPlan: MerchantPlanId;
  customerTags?: unknown;
  approvalMode?: "auto" | "manual" | "conditional" | string | null;
  /** Shop-scoped conditional automatic approval rules (Phase 13C). */
  automaticApprovalRules?: unknown;
  /** Optional snapshot sync hint from last save response (never fetched live here). */
  snapshotHint?: {
    published?: boolean | null;
    error?: string | null;
    known?: boolean;
  };
};

export type FormHealthCheckResult = {
  overallStatus: HealthOverallStatus;
  source: "draft" | "saved";
  counts: {
    pass: number;
    warning: number;
    error: number;
    not_checked: number;
    not_applicable: number;
  };
  diagnostics: HealthDiagnostic[];
  durationMs: number;
  sideEffects: {
    customersCreated: false;
    registrationsWritten: false;
    metafieldsWritten: false;
    emailsSent: false;
    flowEventsEmitted: false;
    filesUploaded: false;
    snapshotsPublished: false;
    configurationSaved: false;
  };
};

const SINGLETON_TYPES = new Set([
  "email",
  "first_name",
  "last_name",
  "phone",
  "company",
  "company_id",
  "tax_id",
  "password",
  "newsletter",
  "company_tax_information",
  "address",
  "city",
  "state",
  "zip_code",
  "country",
]);

const PROTECTED_TYPES = new Set(["email", "first_name", "last_name"]);

const VALID_WIDTHS = new Set(["30", "50", "100"]);

function asField(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  return raw as Record<string, unknown>;
}

function fieldKeyOf(field: Record<string, unknown>): string {
  const type = normalizeFieldTypeKey(field.type);
  return resolveFieldKey({
    type,
    sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
    translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
    label: typeof field.label === "string" ? field.label : null,
  });
}

function pushDiag(
  out: HealthDiagnostic[],
  diag: HealthDiagnostic,
) {
  if (out.length >= FORM_HEALTH_MAX_DIAGNOSTICS) return;
  out.push(diag);
}

function countSeverities(diagnostics: HealthDiagnostic[]) {
  const counts = {
    pass: 0,
    warning: 0,
    error: 0,
    not_checked: 0,
    not_applicable: 0,
  };
  for (const d of diagnostics) {
    if (d.severity === "pass") counts.pass += 1;
    else if (d.severity === "warning") counts.warning += 1;
    else if (d.severity === "error") counts.error += 1;
    else if (d.severity === "not_checked") counts.not_checked += 1;
    else counts.not_applicable += 1;
  }
  return counts;
}

function overallFromCounts(counts: ReturnType<typeof countSeverities>): HealthOverallStatus {
  if (counts.error > 0) return "configuration_errors";
  if (counts.warning > 0) return "needs_attention";
  if (counts.pass === 0 && counts.not_checked > 0) return "not_checked";
  return "ready_for_review";
}

function optionLabels(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return options
    .map((o) => {
      if (typeof o === "string") return o.trim();
      if (o && typeof o === "object") {
        const r = o as { label?: unknown; text?: unknown; id?: unknown };
        return String(r.label || r.text || r.id || "").trim();
      }
      return "";
    })
    .filter(Boolean);
}

function optionIdentities(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return options
    .map((o, i) => {
      if (typeof o === "string") return `label:${o.trim().toLowerCase()}`;
      if (o && typeof o === "object") {
        const r = o as { id?: unknown; label?: unknown };
        const id = String(r.id || "").trim();
        if (id) return `id:${id}`;
        const label = String(r.label || "").trim().toLowerCase();
        if (label) return `label:${label}`;
      }
      return `idx:${i}`;
    })
    .filter(Boolean);
}

/**
 * Run a complete side-effect-free form health check.
 */
export function runFormHealthCheck(input: FormHealthCheckInput): FormHealthCheckResult {
  const started = Date.now();
  const diagnostics: HealthDiagnostic[] = [];
  const sideEffects = {
    customersCreated: false as const,
    registrationsWritten: false as const,
    metafieldsWritten: false as const,
    emailsSent: false as const,
    flowEventsEmitted: false as const,
    filesUploaded: false as const,
    snapshotsPublished: false as const,
    configurationSaved: false as const,
  };

  const formType = String(input.formType || "wholesale");
  let fields = Array.isArray(input.fields) ? input.fields : [];

  // Inspect raw fields for removed/unknown types before storefront filtering strips them.
  for (const raw of fields) {
    const field = asField(raw);
    if (!field) continue;
    const type = normalizeFieldTypeKey(field.type) || normalizeFormFieldType(field.type);
    if (!type) continue;
    if (isRemovedFormFieldType(type) || !PORTABLE_SUPPORTED_FIELD_TYPES.has(type)) {
      const key = fieldKeyOf(field) || type;
      pushDiag(diagnostics, {
        id: `fields.unsupported_type.${key}`,
        category: "fields",
        severity: "error",
        messageKey: "health.unsupportedFieldType",
        message: `Unsupported field type “${type}”.`,
        resolution: "Replace the field with a supported type.",
        fieldKey: key,
        configPath: `fields.${key}.type`,
        source: "local",
      });
    }
  }

  if (fields.length > FORM_HEALTH_MAX_FIELDS) {
    pushDiag(diagnostics, {
      id: "config.too_many_fields",
      category: "configuration",
      severity: "error",
      messageKey: "health.tooManyFields",
      message: `Too many fields (max ${FORM_HEALTH_MAX_FIELDS}).`,
      resolution: "Reduce the number of fields before checking again.",
      configPath: "fields",
      source: "local",
    });
    const counts = countSeverities(diagnostics);
    return {
      overallStatus: overallFromCounts(counts),
      source: input.source,
      counts,
      diagnostics,
      durationMs: Date.now() - started,
      sideEffects,
    };
  }

  fields = filterFieldsForFormType(
    sanitizeFormFieldsJsonForPlan(fields as unknown[], input.merchantPlan),
    formType,
  ) as unknown[];

  const records = fields.map(asField).filter((f): f is Record<string, unknown> => Boolean(f));

  // --- Field configuration ---
  const keyCounts = new Map<string, number>();
  const typeCounts = new Map<string, number>();
  let missingProtected = 0;
  for (const type of PROTECTED_TYPES) {
    const present = records.some(
      (f) => normalizeFieldTypeKey(f.type) === type && f.enabled !== false,
    );
    if (!present) {
      missingProtected += 1;
      pushDiag(diagnostics, {
        id: `fields.missing_protected.${type}`,
        category: "fields",
        severity: "error",
        messageKey: "health.missingProtectedField",
        message: `Protected field “${type}” is missing or disabled.`,
        resolution: "Add or re-enable the protected field. It is required for registration.",
        configPath: `fields.${type}`,
        source: "local",
      });
    }
  }
  if (missingProtected === 0) {
    pushDiag(diagnostics, {
      id: "fields.protected_present",
      category: "fields",
      severity: "pass",
      messageKey: "health.protectedFieldsPresent",
      message: "Protected fields (email, first name, last name) are present.",
      resolution: "",
      source: "local",
    });
  }

  for (const field of records) {
    const type = normalizeFieldTypeKey(field.type) || normalizeFormFieldType(field.type);
    const key = fieldKeyOf(field);
    if (!key) {
      pushDiag(diagnostics, {
        id: "fields.invalid_identity",
        category: "fields",
        severity: "error",
        messageKey: "health.invalidFieldIdentity",
        message: "A field has no stable identity (sortKey / translationKey / type).",
        resolution: "Re-add the field so it receives a stable identity.",
        configPath: "fields",
        source: "local",
      });
      continue;
    }
    keyCounts.set(key, (keyCounts.get(key) || 0) + 1);
    typeCounts.set(type, (typeCounts.get(type) || 0) + 1);

    const label = String(field.label || "").trim();
    if (type !== "heading" && !label) {
      pushDiag(diagnostics, {
        id: `fields.empty_label.${key}`,
        category: "fields",
        severity: "warning",
        messageKey: "health.emptyLabel",
        message: "A field is missing a label.",
        resolution: "Add a clear label so shoppers understand the field.",
        fieldKey: key,
        configPath: `fields.${key}.label`,
        source: "local",
      });
    } else if (type === "heading" && !label) {
      pushDiag(diagnostics, {
        id: `fields.empty_heading.${key}`,
        category: "fields",
        severity: "warning",
        messageKey: "health.emptyHeading",
        message: "A heading field has empty text.",
        resolution: "Enter heading text or remove the heading.",
        fieldKey: key,
        configPath: `fields.${key}.label`,
        source: "local",
      });
    }

    const width = field.width == null ? "100" : String(field.width);
    if (!VALID_WIDTHS.has(width)) {
      pushDiag(diagnostics, {
        id: `fields.invalid_width.${key}`,
        category: "fields",
        severity: "warning",
        messageKey: "health.invalidWidth",
        message: `Field width “${width}” is not supported (use 30, 50, or 100).`,
        resolution: "Choose a supported field width.",
        fieldKey: key,
        configPath: `fields.${key}.width`,
        source: "local",
      });
    }

    if (type === "dropdown" || type === "radio" || type === "checkbox") {
      const labels = optionLabels(field.options);
      if (labels.length === 0) {
        pushDiag(diagnostics, {
          id: `fields.missing_options.${key}`,
          category: "fields",
          severity: "error",
          messageKey: "health.missingOptions",
          message: `“${label || key}” has no options.`,
          resolution: "Add at least one option.",
          fieldKey: key,
          configPath: `fields.${key}.options`,
          source: "local",
        });
      } else {
        const ids = optionIdentities(field.options);
        const seen = new Set<string>();
        for (const id of ids) {
          if (seen.has(id)) {
            pushDiag(diagnostics, {
              id: `fields.duplicate_option.${key}`,
              category: "fields",
              severity: "warning",
              messageKey: "health.duplicateOption",
              message: `“${label || key}” has duplicate option identities.`,
              resolution: "Make each option unique.",
              fieldKey: key,
              configPath: `fields.${key}.options`,
              source: "local",
            });
            break;
          }
          seen.add(id);
        }
      }
    }
  }

  for (const [key, count] of keyCounts) {
    if (count > 1) {
      pushDiag(diagnostics, {
        id: `fields.duplicate_identity.${key}`,
        category: "fields",
        severity: "error",
        messageKey: "health.duplicateIdentity",
        message: `Duplicate field identity “${key}”.`,
        resolution: "Remove or re-create duplicate fields so each has a unique identity.",
        fieldKey: key,
        configPath: `fields.${key}`,
        source: "local",
      });
    }
  }

  for (const [type, count] of typeCounts) {
    if (SINGLETON_TYPES.has(type) && count > 1) {
      pushDiag(diagnostics, {
        id: `fields.duplicate_singleton.${type}`,
        category: "fields",
        severity: "error",
        messageKey: "health.duplicateSingleton",
        message: `More than one “${type}” field is configured.`,
        resolution: "Keep a single field of this type.",
        configPath: `fields.${type}`,
        source: "local",
      });
    }
  }

  // --- Country requirements (compiles to conditional; diagnose source of truth) ---
  {
    const countrySource = findDefaultCountrySourceFieldKey(records);
    const countryReqIssues = validateCountryRequirementsGraph(records);
    const anyCountryReq = records.some((f) => {
      const cfg = sanitizeCountryRequirements(f.countryRequirements);
      return Boolean(cfg?.enabled);
    });
    if (!anyCountryReq) {
      pushDiag(diagnostics, {
        id: "country_requirements.not_configured",
        category: "fields",
        severity: "not_applicable",
        messageKey: "health.countryRequirementsNotConfigured",
        message: "No country-based field requirements are configured.",
        resolution: "",
        source: "local",
      });
    } else {
      if (!countrySource) {
        pushDiag(diagnostics, {
          id: "country_requirements.missing_source",
          category: "fields",
          severity: "error",
          messageKey: "health.countryRequirementsMissingSource",
          message:
            "Country requirements are enabled but no enabled Country field exists. Business country is never inferred from phone dial code or browser locale.",
          resolution: "Add an enabled Country field, or disable country requirements.",
          source: "local",
        });
      } else {
        pushDiag(diagnostics, {
          id: "country_requirements.source_ok",
          category: "fields",
          severity: "pass",
          messageKey: "health.countryRequirementsSourceOk",
          message: `Country requirements use source field “${countrySource}” (ISO registration country).`,
          resolution: "",
          source: "local",
        });
      }
      for (const issue of countryReqIssues.slice(0, 40)) {
        const severity =
          issue.code === "conditional_drift" || issue.code === "invalid_iso"
            ? "warning"
            : "error";
        pushDiag(diagnostics, {
          id: `country_requirements.${issue.code}.${issue.fieldKey || "cfg"}`,
          category: "fields",
          severity,
          messageKey: `health.countryRequirements.${issue.code}`,
          message: issue.message,
          resolution:
            issue.code === "conditional_drift"
              ? "Re-save the form to recompile country requirements into conditional logic."
              : "Fix the country requirements configuration in Advanced settings.",
          fieldKey: issue.fieldKey,
          source: "local",
        });
      }
      for (const f of records) {
        const cfg = sanitizeCountryRequirements(f.countryRequirements);
        if (!cfg?.enabled) continue;
        for (const code of cfg.countries) {
          if (!resolveCountryCode(code)) {
            pushDiag(diagnostics, {
              id: `country_requirements.iso.${code}`,
              category: "fields",
              severity: "error",
              messageKey: "health.countryRequirementsInvalidIso",
              message: `Invalid ISO country code “${code}” in country requirements.`,
              resolution: "Use ISO 3166-1 alpha-2 codes (e.g. FR, GB, AU).",
              fieldKey: fieldKeyOf(f),
              source: "local",
            });
          }
        }
      }
      pushDiag(diagnostics, {
        id: "country_requirements.legal_disclaimer",
        category: "fields",
        severity: "warning",
        messageKey: "health.countryRequirementsLegal",
        message:
          "Country requirements are merchant-configured. They do not prove legal compliance, tax status, or official business verification.",
        resolution: "Keep sensitive approvals on manual review when official verification is required.",
        source: "local",
      });
    }
  }

  // --- Conditional logic ---
  const metas: ConditionalFieldMeta[] = records.map((f) => ({
    type: String(f.type || ""),
    sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
    translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
    label: typeof f.label === "string" ? f.label : null,
    step: Number(f.step) || 1,
    enabled: f.enabled !== false,
    required: f.required === true,
    conditionalLogic: sanitizeConditionalLogic(f.conditionalLogic),
    options: f.options,
  }));
  const graph = validateConditionalGraph(metas);
  const hasConditional = metas.some((m) => {
    const logic = sanitizeConditionalLogic(m.conditionalLogic);
    return Boolean(logic?.enabled && logic.rules.length);
  });
  if (!hasConditional) {
    pushDiag(diagnostics, {
      id: "conditional.not_configured",
      category: "conditional",
      severity: "not_applicable",
      messageKey: "health.conditionalNotConfigured",
      message: "No conditional logic is configured.",
      resolution: "",
      source: "local",
    });
  } else if (!graph.ok) {
    for (const issue of graph.issues) {
      const msgs = describeConditionalIssues([issue]);
      pushDiag(diagnostics, {
        id: `conditional.${issue.code}.${"fieldKey" in issue ? String(issue.fieldKey || "") : "graph"}`,
        category: "conditional",
        severity: "error",
        messageKey: "health.conditionalError",
        message: msgs[0] || `Conditional issue: ${issue.code}`,
        resolution: "Fix the conditional dependency in Advanced settings.",
        fieldKey: "fieldKey" in issue ? String(issue.fieldKey || "") || undefined : undefined,
        configPath: "fields.conditionalLogic",
        source: "local",
      });
    }
  } else {
    const soft = graph.issues.filter((i) =>
      ["MISSING_SOURCE", "FORWARD_REFERENCE", "UNSUPPORTED_SOURCE", "INVALID_OPERATOR", "SELF_REFERENCE", "CROSS_STEP_FORWARD"].includes(
        i.code,
      ),
    );
    if (soft.length) {
      for (const issue of soft.slice(0, 20)) {
        const msgs = describeConditionalIssues([issue]);
        pushDiag(diagnostics, {
          id: `conditional.warn.${issue.code}.${"fieldKey" in issue ? String(issue.fieldKey || "") : ""}`,
          category: "conditional",
          severity: "warning",
          messageKey: "health.conditionalWarning",
          message: msgs[0] || `Conditional warning: ${issue.code}`,
          resolution: "Review the rule; invalid references are ignored at runtime.",
          fieldKey: "fieldKey" in issue ? String(issue.fieldKey || "") || undefined : undefined,
          configPath: "fields.conditionalLogic",
          source: "local",
        });
      }
    } else {
      pushDiag(diagnostics, {
        id: "conditional.valid",
        category: "conditional",
        severity: "pass",
        messageKey: "health.conditionalValid",
        message: "Conditional logic graph is valid.",
        resolution: "",
        source: "local",
      });
    }

    // Disabled source references (soft warning)
    for (const field of records) {
      const logic = sanitizeConditionalLogic(field.conditionalLogic);
      if (!logic?.enabled) continue;
      const key = fieldKeyOf(field);
      for (const rule of logic.rules) {
        const src = records.find((f) => fieldKeyOf(f) === rule.sourceFieldKey);
        if (src && src.enabled === false) {
          pushDiag(diagnostics, {
            id: `conditional.disabled_source.${key}.${rule.sourceFieldKey}`,
            category: "conditional",
            severity: "warning",
            messageKey: "health.conditionalDisabledSource",
            message: `Conditional rule on “${key}” references disabled source “${rule.sourceFieldKey}”.`,
            resolution: "Enable the source field or update the rule.",
            fieldKey: key,
            configPath: `fields.${key}.conditionalLogic`,
            source: "local",
          });
        }
        if (src) {
          const srcType = normalizeFieldTypeKey(src.type);
          if (srcType === "dropdown" || srcType === "radio" || srcType === "checkbox") {
            const labels = optionLabels(src.options).map((l) => l.toLowerCase());
            const cmp = String(rule.value || "").trim().toLowerCase();
            if (
              cmp &&
              ["equals", "not_equals", "includes", "not_includes"].includes(rule.operator) &&
              labels.length &&
              !labels.includes(cmp)
            ) {
              pushDiag(diagnostics, {
                id: `conditional.missing_option.${key}.${rule.sourceFieldKey}`,
                category: "conditional",
                severity: "warning",
                messageKey: "health.conditionalMissingOption",
                message: `Rule compares to option “${rule.value}” which is not on the source field.`,
                resolution: "Update the comparison value or restore the option.",
                fieldKey: key,
                configPath: `fields.${key}.conditionalLogic`,
                source: "local",
              });
            }
          }
        }
      }
    }
  }

  // --- Advanced validation ---
  const valErrors = validateFieldValidationConfigs(records as never[]);
  if (valErrors.length) {
    for (const err of valErrors.slice(0, 30)) {
      pushDiag(diagnostics, {
        id: `validation.config.${err.slice(0, 40)}`,
        category: "validation",
        severity: "error",
        messageKey: "health.validationConfigError",
        message: err,
        resolution: "Fix the advanced validation rules for the affected field.",
        configPath: "fields.validation",
        source: "local",
      });
    }
  } else {
    const anyVal = records.some((f) => f.validation != null);
    pushDiag(diagnostics, {
      id: anyVal ? "validation.config_ok" : "validation.not_configured",
      category: "validation",
      severity: anyVal ? "pass" : "not_applicable",
      messageKey: anyVal ? "health.validationConfigOk" : "health.validationNotConfigured",
      message: anyVal
        ? "Advanced validation configuration is valid."
        : "No advanced validation rules are configured.",
      resolution: "",
      source: "local",
    });
  }

  for (const field of records) {
    const type = normalizeFieldTypeKey(field.type);
    const key = fieldKeyOf(field);
    if (field.validation && !canHaveAdvancedValidation(type)) {
      pushDiag(diagnostics, {
        id: `validation.unsupported_combo.${key}`,
        category: "validation",
        severity: "error",
        messageKey: "health.validationUnsupportedType",
        message: `Validation rules are not allowed on type “${type}”.`,
        resolution: "Remove validation rules from this field.",
        fieldKey: key,
        configPath: `fields.${key}.validation`,
        source: "local",
      });
    }
  }

  // --- Multi-step ---
  const multiSupported = formSupportsMultiStepSettings(formType);
  const stepsUsed = new Set(
    records.map((f) => Math.max(1, Number(f.step) || 1)),
  );
  if (!multiSupported) {
    pushDiag(diagnostics, {
      id: "multistep.not_applicable",
      category: "multistep",
      severity: "not_applicable",
      messageKey: "health.multistepNotApplicable",
      message: "This form type does not use multi-step settings.",
      resolution: "",
      source: "local",
    });
  } else if (!planAllowsMultiStepForm(input.merchantPlan) && (formType === "multi_step" || [...stepsUsed].some((s) => s > 1))) {
    pushDiag(diagnostics, {
      id: "plan.multistep",
      category: "plan",
      severity: "error",
      messageKey: "health.planMultistep",
      message: "Multi-step forms require Standard or higher.",
      resolution: "Upgrade the plan or switch to a single-step form type.",
      configPath: "formType",
      source: "local",
    });
  } else {
    const maxStep = Math.max(1, ...stepsUsed);
    for (let s = 1; s <= maxStep; s++) {
      const onStep = records.filter((f) => Math.max(1, Number(f.step) || 1) === s);
      if (!onStep.length) {
        pushDiag(diagnostics, {
          id: `multistep.empty_step.${s}`,
          category: "multistep",
          severity: "warning",
          messageKey: "health.emptyStep",
          message: `Step ${s} has no fields.`,
          resolution: "Move fields onto this step or remove the gap in step numbering.",
          configPath: `fields.step.${s}`,
          source: "local",
        });
      }
    }
    for (const field of records) {
      const step = Number(field.step);
      if (field.step != null && (!Number.isFinite(step) || step < 1 || Math.floor(step) !== step)) {
        pushDiag(diagnostics, {
          id: `multistep.invalid_step.${fieldKeyOf(field)}`,
          category: "multistep",
          severity: "error",
          messageKey: "health.invalidStep",
          message: `Field “${fieldKeyOf(field)}” has an invalid step number.`,
          resolution: "Assign a positive integer step.",
          fieldKey: fieldKeyOf(field),
          configPath: `fields.${fieldKeyOf(field)}.step`,
          source: "local",
        });
      }
    }
    // Protected fields should remain reachable on step 1 typically
    for (const type of PROTECTED_TYPES) {
      const f = records.find((r) => normalizeFieldTypeKey(r.type) === type);
      if (f && Math.max(1, Number(f.step) || 1) > 1) {
        pushDiag(diagnostics, {
          id: `multistep.protected_later.${type}`,
          category: "multistep",
          severity: "warning",
          messageKey: "health.protectedOnLaterStep",
          message: `Protected field “${type}” is on step ${f.step}.`,
          resolution: "Consider keeping protected fields on step 1 for clearer registration.",
          fieldKey: fieldKeyOf(f),
          configPath: `fields.${fieldKeyOf(f)}.step`,
          source: "local",
        });
      }
    }
    if (maxStep === 1) {
      pushDiag(diagnostics, {
        id: "multistep.single",
        category: "multistep",
        severity: "pass",
        messageKey: "health.multistepSingle",
        message: "Form uses a single step.",
        resolution: "",
        source: "local",
      });
    } else {
      pushDiag(diagnostics, {
        id: "multistep.structure_ok",
        category: "multistep",
        severity: "pass",
        messageKey: "health.multistepOk",
        message: `Multi-step structure uses ${maxStep} steps` +
          (input.showProgressBar !== false ? " with progress bar enabled." : "."),
        resolution: "",
        source: "local",
      });
    }
  }

  // --- Metafield mappings ---
  let mapped = 0;
  let unresolved = 0;
  for (const field of records) {
    const key = fieldKeyOf(field);
    const rawMap = field.customerMetafieldMapping;
    const rawObj =
      rawMap && typeof rawMap === "object" ? (rawMap as Record<string, unknown>) : null;
    if (
      rawObj &&
      rawObj.enabled === true &&
      typeof rawObj.namespace === "string" &&
      typeof rawObj.key === "string" &&
      isReservedCustomerMetafieldDestination(rawObj.namespace, rawObj.key)
    ) {
      pushDiag(diagnostics, {
        id: `metafield.reserved.${key}`,
        category: "metafields",
        severity: "error",
        messageKey: "health.metafieldReserved",
        message: `Mapping uses reserved destination ${rawObj.namespace}.${rawObj.key}.`,
        resolution: "Choose a different namespace/key.",
        fieldKey: key,
        configPath: `fields.${key}.customerMetafieldMapping`,
        source: "local",
      });
      continue;
    }
    const mapping = sanitizeCustomerMetafieldMapping(rawMap);
    if (!mapping?.enabled) {
      if (rawObj && (rawObj.namespace || rawObj.key || rawObj.enabled === true)) {
        unresolved += 1;
        pushDiag(diagnostics, {
          id: `metafield.unresolved.${key}`,
          category: "metafields",
          severity: "warning",
          messageKey: "health.metafieldUnresolved",
          message: `Metafield mapping on “${key}” is incomplete or disabled.`,
          resolution: "Complete destination definition/namespace/key or clear the mapping.",
          fieldKey: key,
          configPath: `fields.${key}.customerMetafieldMapping`,
          source: "local",
        });
      }
      continue;
    }
    const type = normalizeFieldTypeKey(field.type);
    if (!canMapFieldType(type)) {
      pushDiag(diagnostics, {
        id: `metafield.unsupported_source.${key}`,
        category: "metafields",
        severity: "error",
        messageKey: "health.metafieldUnsupportedSource",
        message: `Field type “${type}” cannot be mapped to a customer metafield.`,
        resolution: "Disable mapping or change the field type.",
        fieldKey: key,
        configPath: `fields.${key}.customerMetafieldMapping`,
        source: "local",
      });
      continue;
    }
    if (isReservedCustomerMetafieldDestination(mapping.namespace, mapping.key)) {
      pushDiag(diagnostics, {
        id: `metafield.reserved.${key}`,
        category: "metafields",
        severity: "error",
        messageKey: "health.metafieldReserved",
        message: `Mapping uses reserved destination ${mapping.namespace}.${mapping.key}.`,
        resolution: "Choose a different namespace/key.",
        fieldKey: key,
        configPath: `fields.${key}.customerMetafieldMapping`,
        source: "local",
      });
      continue;
    }
    const compat = validateFieldMappingAgainstType(type, mapping);
    if (!compat.ok) {
      pushDiag(diagnostics, {
        id: `metafield.incompatible.${key}`,
        category: "metafields",
        severity: "error",
        messageKey: "health.metafieldIncompatible",
        message:
          (!compat.ok && compat.reason) ||
          "Metafield mapping is incompatible with the field type.",
        resolution: "Adjust the Shopify metafield type or source field.",
        fieldKey: key,
        configPath: `fields.${key}.customerMetafieldMapping`,
        source: "local",
      });
      continue;
    }
    mapped += 1;
  }
  const dupes = findDuplicateCustomerMetafieldDestinations(records as never[]);
  for (const d of dupes) {
    pushDiag(diagnostics, {
      id: `metafield.duplicate.${d.namespace}.${d.key}`,
      category: "metafields",
      severity: "error",
      messageKey: "health.metafieldDuplicate",
      message: `Duplicate metafield destination ${d.namespace}.${d.key}.`,
      resolution: "Map each destination only once.",
      configPath: "fields.customerMetafieldMapping",
      source: "local",
    });
  }
  if (!mapped && !unresolved && !dupes.length) {
    pushDiag(diagnostics, {
      id: "metafield.not_configured",
      category: "metafields",
      severity: "not_applicable",
      messageKey: "health.metafieldNotConfigured",
      message: "No customer metafield mappings are configured.",
      resolution: "",
      source: "local",
    });
  } else if (mapped && !dupes.length) {
    pushDiag(diagnostics, {
      id: "metafield.local_compat",
      category: "metafields",
      severity: "pass",
      messageKey: "health.metafieldLocalCompat",
      message: `${mapped} mapping(s) are locally compatible. Live Shopify definition existence was not verified.`,
      resolution: "",
      source: "local",
    });
  }
  pushDiag(diagnostics, {
    id: "metafield.live_definition",
    category: "metafields",
    severity: "not_checked",
    messageKey: "health.metafieldLiveNotChecked",
    message: "Live Shopify metafield definition verification was not performed.",
    resolution: "Use definition discovery in Advanced settings when you need a live check.",
    source: "live",
  });

  // --- Approval / Flow ---
  const mode =
    input.approvalMode === "auto"
      ? "auto"
      : input.approvalMode === "manual"
        ? "manual"
        : input.approvalMode === "conditional"
          ? "conditional"
          : null;
  if (!mode) {
    pushDiag(diagnostics, {
      id: "approval.unknown",
      category: "approval",
      severity: "not_checked",
      messageKey: "health.approvalUnknown",
      message: "Approval mode was not available for this check.",
      resolution: "Open Settings to confirm approval mode.",
      source: "local",
    });
  } else {
    pushDiag(diagnostics, {
      id: "approval.mode",
      category: "approval",
      severity: "pass",
      messageKey: "health.approvalMode",
      message: `Approval mode is “${mode}” (local setting only; approval was not executed).`,
      resolution: "",
      source: "local",
    });
  }

  if (mode === "conditional") {
    const rulesConfig = sanitizeAutomaticApprovalRules(input.automaticApprovalRules);
    const knownFieldKeys = new Set(
      records
        .map((f) => fieldKeyOf(f))
        .filter((k): k is string => Boolean(k)),
    );
    const fieldsByKey: Record<string, { type: string; enabled?: boolean | null }> = {};
    for (const f of records) {
      const k = fieldKeyOf(f);
      if (!k) continue;
      fieldsByKey[k] = {
        type: normalizeFieldTypeKey(f.type),
        enabled: f.enabled !== false,
      };
    }
    if (!rulesConfig) {
      pushDiag(diagnostics, {
        id: "approval.rules.invalid",
        category: "approval",
        severity: "error",
        messageKey: "health.approvalRulesInvalid",
        message:
          "Conditional automatic approval rules configuration is invalid or unsupported. Registrations will remain pending.",
        resolution: "Open Settings → Approval and repair or recreate the conditions.",
        source: "local",
      });
    } else {
      const issues = validateAutomaticApprovalRulesConfig(
        { ...rulesConfig, enabled: true },
        { knownFieldKeys, fieldsByKey },
      );
      if (!issues.length) {
        pushDiag(diagnostics, {
          id: "approval.rules.ok",
          category: "approval",
          severity: "pass",
          messageKey: "health.approvalRulesOk",
          message: `Conditional approval has ${rulesConfig.rules.length} rule(s) with valid local references. Static checks cannot prove business-rule correctness or official verification.`,
          resolution: "",
          source: "local",
        });
      }
      for (const issue of issues.slice(0, 25)) {
        const severity =
          issue.code === "empty_rules" || issue.code === "missing_source_field"
            ? "error"
            : issue.code === "disabled_source_field" || issue.code === "unsupported_field_type"
              ? "warning"
              : "error";
        pushDiag(diagnostics, {
          id: `approval.rules.${issue.code}.${issue.ruleIndex ?? "cfg"}`,
          category: "approval",
          severity,
          messageKey: `health.approvalRules.${issue.code}`,
          message: issue.message,
          resolution:
            issue.code === "empty_rules"
              ? "Add at least one condition, or switch to Manual / Automatic approval."
              : "Update the rule to reference a valid enabled field, or remove the condition.",
          source: "local",
          fieldKey: issue.ruleIndex != null ? `rule:${issue.ruleIndex}` : undefined,
        });
      }
      pushDiag(diagnostics, {
        id: "approval.rules.verification_disclaimer",
        category: "approval",
        severity: "warning",
        messageKey: "health.approvalRulesVerification",
        message:
          "Conditional rules match merchant-configured field values only. They do not perform official company, VAT, document authenticity, or email-ownership verification.",
        resolution: "Keep sensitive approvals on Manual review when official verification is required.",
        source: "local",
      });
    }
  }
  pushDiag(diagnostics, {
    id: "flow.presence",
    category: "flow",
    severity: "not_checked",
    messageKey: "health.flowNotChecked",
    message:
      "Shopify Flow trigger extensions exist in code and durable FlowOutbox is configured locally, but live workflow execution and production scheduler activation were not verified.",
    resolution: "Confirm Flow workflows in the Shopify admin when ready.",
    source: "live",
  });

  // --- File uploads ---
  const fileFields = records.filter((f) => normalizeFieldTypeKey(f.type) === "file_upload");
  if (!fileFields.length) {
    pushDiag(diagnostics, {
      id: "files.not_configured",
      category: "files",
      severity: "not_applicable",
      messageKey: "health.filesNotConfigured",
      message: "No file upload fields are configured.",
      resolution: "",
      source: "local",
    });
  } else {
    if (!planAllowsFileUpload(input.merchantPlan)) {
      pushDiag(diagnostics, {
        id: "plan.file_upload",
        category: "plan",
        severity: "error",
        messageKey: "health.planFileUpload",
        message: "Document upload fields require Premium.",
        resolution: "Upgrade to Premium or remove file upload fields.",
        source: "local",
      });
    }
    for (const field of fileFields) {
      const key = fieldKeyOf(field);
      const maxCount = Number(field.maxFileCount);
      const maxMb = Number(field.maxFileSizeMb);
      if (field.maxFileCount != null && (!Number.isFinite(maxCount) || maxCount < 1 || maxCount > 10)) {
        pushDiag(diagnostics, {
          id: `files.invalid_count.${key}`,
          category: "files",
          severity: "error",
          messageKey: "health.invalidFileCount",
          message: `Invalid max file count on “${key}”.`,
          resolution: "Use a count between 1 and 10.",
          fieldKey: key,
          configPath: `fields.${key}.maxFileCount`,
          source: "local",
        });
      }
      if (field.maxFileSizeMb != null && (!Number.isFinite(maxMb) || maxMb < 1 || maxMb > 25)) {
        pushDiag(diagnostics, {
          id: `files.invalid_size.${key}`,
          category: "files",
          severity: "error",
          messageKey: "health.invalidFileSize",
          message: `Invalid max file size on “${key}”.`,
          resolution: "Use a size within the supported upload security limits.",
          fieldKey: key,
          configPath: `fields.${key}.maxFileSizeMb`,
          source: "local",
        });
      }
    }
    pushDiag(diagnostics, {
      id: "files.malware_not_checked",
      category: "files",
      severity: "not_checked",
      messageKey: "health.filesMalwareNotChecked",
      message: "Malware scanning and file signature verification were not performed.",
      resolution: "",
      source: "local",
    });
  }

  // --- Appearance / a11y (static only) ---
  const unlabeled = records.filter((f) => {
    const type = normalizeFieldTypeKey(f.type);
    return type !== "heading" && !String(f.label || "").trim() && f.enabled !== false;
  });
  if (unlabeled.length) {
    // already warned per-field; summary pass skip
  } else {
    pushDiag(diagnostics, {
      id: "a11y.labels",
      category: "accessibility",
      severity: "pass",
      messageKey: "health.a11yLabels",
      message: "All enabled interactive fields have labels (static check).",
      resolution: "",
      source: "local",
    });
  }
  pushDiag(diagnostics, {
    id: "a11y.manual",
    category: "accessibility",
    severity: "not_checked",
    messageKey: "health.a11yManual",
    message:
      "Keyboard, screen-reader, and rendered layout accessibility require manual verification. WCAG compliance is not claimed from static checks.",
    resolution: "Review the form with keyboard and assistive technology.",
    source: "live",
  });

  // --- Snapshot / publishing ---
  if (input.source === "draft") {
    pushDiag(diagnostics, {
      id: "snapshot.draft",
      category: "snapshot",
      severity: "warning",
      messageKey: "health.snapshotDraft",
      message: "Checking unsaved draft configuration. It is not published to the storefront.",
      resolution: "Save the form when you are ready to publish a snapshot.",
      source: "local",
    });
  } else if (input.snapshotHint?.known) {
    if (input.snapshotHint.published) {
      pushDiag(diagnostics, {
        id: "snapshot.published_hint",
        category: "snapshot",
        severity: "pass",
        messageKey: "health.snapshotPublishedHint",
        message: "Last known save reported snapshot publish success (not re-verified live).",
        resolution: "",
        source: "simulated",
      });
    } else {
      pushDiag(diagnostics, {
        id: "snapshot.publish_failed_hint",
        category: "snapshot",
        severity: "warning",
        messageKey: "health.snapshotPublishFailedHint",
        message:
          input.snapshotHint.error ||
          "Last known save reported snapshot publish failure. Live storefront sync was not re-checked.",
        resolution: "Save again or review snapshot sync status.",
        source: "simulated",
      });
    }
  } else {
    pushDiag(diagnostics, {
      id: "snapshot.unknown",
      category: "snapshot",
      severity: "not_checked",
      messageKey: "health.snapshotUnknown",
      message: "Live storefront snapshot synchronization status is unknown for this check.",
      resolution: "Save the form to refresh snapshot status, or verify on the storefront.",
      source: "live",
    });
  }

  // --- Idempotency markers ---
  const tagsJson = JSON.stringify(input.customerTags ?? []);
  if (tagsJson.includes(FORM_CREATE_IDEMPOTENCY_TAG_PREFIX)) {
    pushDiag(diagnostics, {
      id: "idem.marker_present",
      category: "configuration",
      severity: "warning",
      messageKey: "health.idemMarker",
      message: "Internal create-idempotency markers are present on tags and must not be applied to customers.",
      resolution: "Markers are stripped from merchant-facing tag lists; avoid exposing them in exports.",
      configPath: "customerTags",
      source: "local",
    });
  }

  // --- Isolation summary ---
  pushDiag(diagnostics, {
    id: "isolation.side_effect_free",
    category: "isolation",
    severity: "pass",
    messageKey: "health.isolation",
    message:
      "Health check did not create customers, registrations, metafields, emails, Flow events, uploads, or snapshots, and did not save configuration.",
    resolution: "",
    source: "local",
  });

  pushDiag(diagnostics, {
    id: "config.source",
    category: "configuration",
    severity: "pass",
    messageKey: "health.configSource",
    message: `Checked ${input.source === "draft" ? "unsaved draft" : "last saved"} configuration. This is not a production-ready certification.`,
    resolution: "",
    source: "local",
  });

  const counts = countSeverities(diagnostics);
  return {
    overallStatus: overallFromCounts(counts),
    source: input.source,
    counts,
    diagnostics,
    durationMs: Date.now() - started,
    sideEffects,
  };
}

export function assertHealthCheckSideEffectFree(result: FormHealthCheckResult): boolean {
  const s = result.sideEffects;
  return (
    s.customersCreated === false &&
    s.registrationsWritten === false &&
    s.metafieldsWritten === false &&
    s.emailsSent === false &&
    s.flowEventsEmitted === false &&
    s.filesUploaded === false &&
    s.snapshotsPublished === false &&
    s.configurationSaved === false
  );
}

export function overallStatusLabel(status: HealthOverallStatus): string {
  if (status === "configuration_errors") return "Configuration errors";
  if (status === "needs_attention") return "Needs attention";
  if (status === "not_checked") return "Not checked";
  return "Ready for configuration review";
}
