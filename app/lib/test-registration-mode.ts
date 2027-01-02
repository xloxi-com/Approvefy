/**
 * Phase 10 — Side-effect-free Test Registration Mode runner.
 * Never creates customers, registrations, emails, Flow events, uploads, or metafield writes.
 */

import {
  CONDITIONAL_MAX_FIELDS_WITH_RULES,
  normalizeFieldTypeKey,
  resolveFieldKey,
  sanitizeConditionalLogic,
  validateConditionalGraph,
  type ConditionalGraphIssue,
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
} from "./default-form-config";
import { validateFieldValidationConfigs } from "./field-validation";
import type { MerchantPlanId } from "./merchant-plan";
import { sanitizeFormFieldsJsonForPlan } from "./merchant-plan";
import { planAllowsFileUpload, planAllowsMultiStepForm } from "./plan-limits";
import {
  resolveSubmitNameForRegistrationField,
  validateRegistrationSubmissionPure,
  type RegistrationFieldIssue,
  type RegistrationSubmissionValues,
} from "./registration-validation";
import { SYNTHETIC_TEST_PHONE_E164 } from "./registration-phone";
import {
  evaluateAutomaticApprovalRules,
  type AutomaticApprovalDecision,
} from "./automatic-approval-rules";
import {
  getTestRegistrationUiStrings,
  testRegistrationDetailText,
  type TestRegistrationCategoryId,
  type TestRegistrationDetailKey,
  type TestRegistrationDetailParams,
} from "./test-registration-ui-i18n";

/** English copy for API consumers; the admin modal re-renders from `detailKey` in the merchant's language. */
const EN_UI = getTestRegistrationUiStrings("en");

export const TEST_REGISTRATION_MAX_JSON_BYTES = 400_000;
export const TEST_REGISTRATION_MAX_FIELDS = 80;

export type TestResultStatus =
  | "passed"
  | "failed"
  | "warning"
  | "not_tested"
  | "simulated";

/** Why a category is `not_tested`: skipped because an earlier check failed, or nothing to evaluate. */
export type TestResultNotTestedReason = "blocked" | "not_applicable";

export type TestResultCategory = {
  id: TestRegistrationCategoryId;
  label: string;
  status: TestResultStatus;
  detail: string;
  detailKey: TestRegistrationDetailKey;
  detailParams?: TestRegistrationDetailParams;
  reason?: TestResultNotTestedReason;
};

export type TestRegistrationRunInput = {
  fields: unknown[];
  formType?: string;
  showProgressBar?: boolean;
  values: RegistrationSubmissionValues;
  /** When true, values came from unsaved editor draft (label only). */
  source: "draft" | "saved";
  approvalMode?: "auto" | "manual" | "conditional";
  /** Shop-scoped conditional rules (evaluated locally; never executed). */
  automaticApprovalRules?: unknown;
  merchantPlan: MerchantPlanId;
  customerTags?: unknown;
  fileMeta?: Array<{
    fieldKey: string;
    files: Array<{ name: string; size: number; type: string }>;
  }>;
};

export type TestRegistrationRunResult = {
  ok: boolean;
  source: "draft" | "saved";
  issues: RegistrationFieldIssue[];
  categories: TestResultCategory[];
  visibility: Record<string, boolean>;
  sampleHints: Record<string, string>;
  sideEffects: {
    customersCreated: false;
    registrationsWritten: false;
    metafieldsWritten: false;
    emailsSent: false;
    flowEventsEmitted: false;
    filesUploaded: false;
    snapshotsPublished: false;
  };
};

export function generateSyntheticSampleValues(fields: unknown[]): RegistrationSubmissionValues {
  const values: RegistrationSubmissionValues = {
    email: "test@example.com",
    firstName: "Alex",
    lastName: "Example",
    phone: SYNTHETIC_TEST_PHONE_E164,
    company: "Example Trading Ltd.",
    companyId: "12345678",
    taxId: "GB123456789",
    address: "100 High Street",
    address2: "Suite 200",
    city: "London",
    state: "",
    zipCode: "SW1A 1AA",
    country: "GB",
    customFields: {},
  };

  if (!Array.isArray(fields)) return values;
  for (let i = 0; i < fields.length; i++) {
    const raw = fields[i];
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    if (f.enabled === false) continue;
    const type = normalizeFieldTypeKey(f.type);
    const key = resolveFieldKey({
      type,
      sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
      label: typeof f.label === "string" ? f.label : null,
    });
    if (!key) continue;

    if (type === "country") {
      const tk = typeof f.translationKey === "string" ? f.translationKey.trim() : "";
      if (tk && /^custom_field_[a-z0-9]+$/i.test(tk) && values.customFields) {
        values.customFields[tk] = "DE";
        if (key !== tk) values.customFields[key] = "DE";
      }
    } else if (type === "dropdown" || type === "radio") {
      const opts = Array.isArray(f.options) ? f.options : [];
      const first = opts[0];
      const label =
        typeof first === "string"
          ? first
          : first && typeof first === "object"
            ? String(
                (first as { label?: string; text?: string; value?: string }).label ??
                  (first as { text?: string }).text ??
                  (first as { value?: string }).value ??
                  "",
              )
            : "";
      if (label && values.customFields) values.customFields[key] = label;
    } else if (type === "checkbox") {
      const opts = Array.isArray(f.options) ? f.options : [];
      if (opts.length && values.customFields) {
        const labels = opts
          .map((o) =>
            typeof o === "string"
              ? o
              : o && typeof o === "object"
                ? String(
                    (o as { label?: string; text?: string; value?: string }).label ??
                      (o as { text?: string }).text ??
                      (o as { value?: string }).value ??
                      "",
                  )
                : "",
          )
          .filter(Boolean);
        if (labels[0]) values.customFields[key] = JSON.stringify([labels[0]]);
      }
    } else if (type === "number" && values.customFields) {
      values.customFields[key] = "10";
    } else if (type === "date" && values.customFields) {
      const d = new Date();
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      values.customFields[key] = d.toISOString().slice(0, 10);
    } else if ((type === "text" || type === "textarea" || type === "url") && values.customFields) {
      if (type === "url") values.customFields[key] = "https://example.com";
      else values.customFields[key] = "Example value";
    }
  }
  return values;
}

function sampleHintsFromFields(fields: unknown[]): Record<string, string> {
  const samples = generateSyntheticSampleValues(fields);
  const hints: Record<string, string> = {
    email: samples.email || "",
    firstName: samples.firstName || "",
    lastName: samples.lastName || "",
    phone: samples.phone || "",
    company: samples.company || "",
  };
  for (const [k, v] of Object.entries(samples.customFields || {})) {
    hints[k] = v;
  }
  return hints;
}

function pushCategory(
  categories: TestResultCategory[],
  id: TestRegistrationCategoryId,
  status: TestResultStatus,
  detailKey: TestRegistrationDetailKey,
  detailParams?: TestRegistrationDetailParams,
  reason?: TestResultNotTestedReason,
) {
  const category: TestResultCategory = {
    id,
    label: EN_UI.categories[id],
    status,
    detail: testRegistrationDetailText(EN_UI, detailKey, detailParams),
    detailKey,
  };
  if (detailParams) category.detailParams = detailParams;
  if (reason) category.reason = reason;
  categories.push(category);
}

/** Merchant field labels by every key an issue or graph check may reference. */
function fieldLabelsByKey(fields: unknown[]): Map<string, string> {
  const labels = new Map<string, string>();
  fields.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const f = raw as Record<string, unknown>;
    const label = typeof f.label === "string" ? f.label.trim() : "";
    if (!label) return;
    const keys = [
      resolveSubmitNameForRegistrationField(f, index),
      resolveFieldKey({
        type: normalizeFieldTypeKey(f.type),
        sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
        translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
        label,
      }),
      typeof f.translationKey === "string" ? f.translationKey.trim() : "",
    ];
    for (const key of keys) if (key && !labels.has(key)) labels.set(key, label);
  });
  return labels;
}

function issueFieldLabels(issues: RegistrationFieldIssue[], labels: Map<string, string>): string[] {
  const out: string[] = [];
  for (const issue of issues) {
    const label =
      labels.get(issue.field) ||
      (issue.fieldKey ? labels.get(issue.fieldKey) : undefined) ||
      issue.fieldLabel ||
      issue.field;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

function conditionalIssueDetail(
  issue: ConditionalGraphIssue,
  labels: Map<string, string>,
): { key: TestRegistrationDetailKey; params?: TestRegistrationDetailParams } {
  const field = "fieldKey" in issue ? labels.get(issue.fieldKey) || issue.fieldKey : "";
  switch (issue.code) {
    case "SELF_REFERENCE":
      return { key: "conditionalSelfReference", params: { field } };
    case "MISSING_SOURCE":
      return { key: "conditionalMissingSource", params: { field } };
    case "UNSUPPORTED_SOURCE":
      return { key: "conditionalUnsupportedSource", params: { field, sourceType: issue.sourceType } };
    case "PROTECTED_TARGET":
      return { key: "conditionalProtectedTarget", params: { type: issue.type } };
    case "INVALID_OPERATOR":
      return { key: "conditionalInvalidOperator", params: { field, operator: issue.operator } };
    case "FORWARD_REFERENCE":
      return { key: "conditionalForwardReference", params: { field } };
    case "CROSS_STEP_FORWARD":
      return { key: "conditionalCrossStepForward", params: { field } };
    case "CYCLE":
      return { key: "conditionalCycle" };
    case "TOO_MANY_RULED_FIELDS":
      return { key: "conditionalTooManyRuled", params: { max: CONDITIONAL_MAX_FIELDS_WITH_RULES } };
  }
}

/** Test mode never uploads: simulated file metadata stands in for the uploaded-file value. */
function withSimulatedFileValues(
  fields: unknown[],
  values: RegistrationSubmissionValues,
  fileMeta: TestRegistrationRunInput["fileMeta"],
): RegistrationSubmissionValues {
  if (!fileMeta?.length) return values;
  const customFields = { ...(values.customFields || {}) };
  fields.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const f = raw as Record<string, unknown>;
    if (normalizeFieldTypeKey(f.type) !== "file_upload") return;
    const key = resolveFieldKey({
      type: "file_upload",
      sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
      label: typeof f.label === "string" ? f.label : null,
    });
    const files = fileMeta.find((m) => m.fieldKey === key)?.files || [];
    if (!files.length) return;
    const submitName = resolveSubmitNameForRegistrationField(f, index);
    if (String(customFields[submitName] ?? "").trim()) return;
    customFields[submitName] = JSON.stringify(
      files.map((file) => ({ name: file.name, size: file.size, type: file.type })),
    );
  });
  return { ...values, customFields };
}

/**
 * Run a complete side-effect-free test registration evaluation.
 */
export function runTestRegistration(input: TestRegistrationRunInput): TestRegistrationRunResult {
  const categories: TestResultCategory[] = [];
  const sideEffects = {
    customersCreated: false as const,
    registrationsWritten: false as const,
    metafieldsWritten: false as const,
    emailsSent: false as const,
    flowEventsEmitted: false as const,
    filesUploaded: false as const,
    snapshotsPublished: false as const,
  };

  const formType = String(input.formType || "wholesale");
  let fields = Array.isArray(input.fields) ? input.fields : [];
  if (fields.length > TEST_REGISTRATION_MAX_FIELDS) {
    pushCategory(categories, "config", "failed", "tooManyFields", {
      max: TEST_REGISTRATION_MAX_FIELDS,
    });
    return {
      ok: false,
      source: input.source,
      issues: [
        {
          field: "config",
          message: EN_UI.issues.tooManyFields,
          code: "tooManyFields",
          category: "config",
        },
      ],
      categories,
      visibility: {},
      sampleHints: {},
      sideEffects,
    };
  }

  fields = filterFieldsForFormType(
    sanitizeFormFieldsJsonForPlan(fields as unknown[], input.merchantPlan),
    formType,
  ) as unknown[];

  // Config graph checks
  const graph = validateConditionalGraph(
    fields.map((f) => {
      const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
      return {
        type: String(o.type || ""),
        sortKey: String(o.sortKey || ""),
        translationKey: String(o.translationKey || ""),
        label: String(o.label || ""),
        step: Number(o.step) || 1,
        enabled: o.enabled !== false,
        required: o.required === true,
        conditionalLogic: sanitizeConditionalLogic(o.conditionalLogic),
        options: o.options,
      };
    }),
  );
  const labels = fieldLabelsByKey(fields);
  const firstGraphIssue = graph.ok ? undefined : graph.issues[0];
  if (firstGraphIssue) {
    const { key, params } = conditionalIssueDetail(firstGraphIssue, labels);
    pushCategory(categories, "conditional", "failed", key, params);
  } else {
    pushCategory(categories, "conditional", "passed", "conditionalValid");
  }

  const valCfgErrors = validateFieldValidationConfigs(fields as never[]);
  if (valCfgErrors.length) {
    pushCategory(categories, "validationConfig", "failed", "validationConfigInvalid", {
      count: valCfgErrors.length,
    });
  }

  if (
    (formType === "multi_step" ||
      fields.some((f) => Number((f as { step?: number })?.step) > 1)) &&
    !planAllowsMultiStepForm(input.merchantPlan)
  ) {
    pushCategory(categories, "plan", "failed", "planMultiStep");
  }

  const hasFile = fields.some(
    (f) => normalizeFieldTypeKey((f as { type?: string })?.type) === "file_upload",
  );
  if (hasFile && !planAllowsFileUpload(input.merchantPlan)) {
    pushCategory(categories, "planFile", "failed", "planFileUpload");
  }

  // Create-idempotency markers may exist on FormConfig for durable concurrency.
  // They are stripped from merchant-facing tag lists elsewhere and are never applied
  // as customer tags — do not surface a Test Registration warning when present in input.
  const validation = validateRegistrationSubmissionPure(
    fields,
    withSimulatedFileValues(fields, input.values, input.fileMeta),
    { allowPassword: false },
  );

  // Every issue lands in exactly one bucket: required, or advanced (rules, formats, options).
  const reqIssues = validation.issues.filter((i) => i.category === "required");
  const advIssues = validation.issues.filter(
    (i) => i.category !== "required" && i.category !== "config",
  );
  const { checks } = validation;
  if (reqIssues.length) {
    pushCategory(categories, "required", "failed", "requiredFailed", {
      fields: issueFieldLabels(reqIssues, labels),
    });
  } else if (checks.required > 0) {
    pushCategory(categories, "required", "passed", "requiredPassed");
  } else {
    pushCategory(categories, "required", "not_tested", "requiredNotApplicable", undefined, "not_applicable");
  }
  if (advIssues.length) {
    pushCategory(categories, "advanced", "failed", "advancedFailed", {
      fields: issueFieldLabels(advIssues, labels),
    });
  } else if (valCfgErrors.length) {
    pushCategory(categories, "advanced", "failed", "advancedConfigInvalid", {
      count: valCfgErrors.length,
    });
  } else if (checks.advancedBlocked > 0) {
    pushCategory(
      categories,
      "advanced",
      "not_tested",
      "advancedBlocked",
      { count: checks.advancedBlocked },
      "blocked",
    );
  } else if (checks.advanced > 0) {
    pushCategory(categories, "advanced", "passed", "advancedPassed");
  } else {
    pushCategory(categories, "advanced", "not_tested", "advancedNotApplicable", undefined, "not_applicable");
  }

  // Multi-step
  const steps = new Set(
    fields.map((f) => Math.max(1, Number((f as { step?: number })?.step) || 1)),
  );
  if (formSupportsMultiStepSettings(formType) && steps.size > 1) {
    pushCategory(
      categories,
      "multistep",
      "simulated",
      input.showProgressBar !== false ? "multistepWithProgress" : "multistepSteps",
      { steps: steps.size },
    );
  } else {
    pushCategory(categories, "multistep", "not_tested", "multistepSingle");
  }

  // Metafield simulation (local compatibility only — no Shopify writes/reads)
  let mapped = 0;
  let unresolved = 0;
  let mappingWarnings = 0;
  for (const raw of fields) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    const mapping = sanitizeCustomerMetafieldMapping(f.customerMetafieldMapping);
    if (!mapping?.enabled) {
      const pending = f.customerMetafieldMapping as { namespace?: string; key?: string } | undefined;
      if (pending && typeof pending === "object" && (pending.namespace || pending.key)) {
        unresolved += 1;
      }
      continue;
    }
    const type = normalizeFieldTypeKey(f.type);
    const key = resolveFieldKey({
      type,
      sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
      label: typeof f.label === "string" ? f.label : null,
    });
    const visible = validation.visibility[key] !== false;
    if (!visible) continue;
    if (!canMapFieldType(type)) {
      mappingWarnings += 1;
      continue;
    }
    if (isReservedCustomerMetafieldDestination(mapping.namespace, mapping.key)) {
      mappingWarnings += 1;
      continue;
    }
    const compat = validateFieldMappingAgainstType(type, mapping);
    if (!compat.ok) {
      mappingWarnings += 1;
      continue;
    }
    mapped += 1;
  }
  const dupes = findDuplicateCustomerMetafieldDestinations(
    fields.map((f) => (f && typeof f === "object" ? f : {})) as never[],
  );
  if (dupes.length) mappingWarnings += dupes.length;

  const metafieldStatus = unresolved || mappingWarnings ? "warning" : mapped ? "simulated" : "not_tested";
  if (unresolved) {
    pushCategory(categories, "metafields", metafieldStatus, "metafieldsUnresolved", { count: unresolved });
  } else if (mapped) {
    pushCategory(categories, "metafields", metafieldStatus, "metafieldsMapped", { count: mapped });
  } else if (mappingWarnings) {
    pushCategory(categories, "metafields", metafieldStatus, "metafieldsWarnings");
  } else {
    pushCategory(categories, "metafields", metafieldStatus, "metafieldsNone");
  }

  // Approval prediction (local settings only — same evaluator as live registration)
  const mode =
    input.approvalMode === "auto"
      ? "auto"
      : input.approvalMode === "conditional"
        ? "conditional"
        : "manual";
  let simulatedDecision: AutomaticApprovalDecision | null = null;
  if (!validation.ok) {
    pushCategory(categories, "approval", "not_tested", "approvalBlocked", undefined, "blocked");
  } else if (mode === "auto") {
    simulatedDecision = evaluateAutomaticApprovalRules(null, { valuesByFieldKey: {} }, { approvalMode: "auto" });
    pushCategory(categories, "approval", "simulated", "approvalAuto");
  } else if (mode === "conditional") {
    const fieldsByKey: Record<string, { type: string; enabled?: boolean | null }> = {};
    for (const f of fields) {
      if (!f || typeof f !== "object") continue;
      const rec = f as Record<string, unknown>;
      const key = resolveFieldKey({
        type: normalizeFieldTypeKey(rec.type),
        sortKey: typeof rec.sortKey === "string" ? rec.sortKey : null,
        translationKey: typeof rec.translationKey === "string" ? rec.translationKey : null,
        label: typeof rec.label === "string" ? rec.label : null,
      });
      if (!key) continue;
      fieldsByKey[key] = {
        type: normalizeFieldTypeKey(rec.type),
        enabled: rec.enabled !== false,
      };
    }
    const values = input.values || {};
    const custom = (values.customFields && typeof values.customFields === "object"
      ? values.customFields
      : {}) as Record<string, unknown>;
    simulatedDecision = evaluateAutomaticApprovalRules(
      input.automaticApprovalRules,
      {
        country: typeof values.country === "string" ? values.country : null,
        email: typeof values.email === "string" ? values.email : null,
        company: typeof values.company === "string" ? values.company : null,
        taxId: typeof values.taxId === "string" ? values.taxId : null,
        valuesByFieldKey: { ...custom, ...values },
        visibilityByFieldKey: validation.visibility,
        fieldsByKey,
      },
      { approvalMode: "conditional" },
    );
    const matched = simulatedDecision.details.filter((d) => d.matched).map((d) => d.sourceKey);
    const unmatched = simulatedDecision.details.filter((d) => !d.matched).map((d) => `${d.sourceKey}:${d.reasonCode}`);
    pushCategory(
      categories,
      "approval",
      "simulated",
      simulatedDecision.outcome === "approve" ? "approvalConditionalApprove" : "approvalConditionalPending",
      { matched, unmatched, reason: simulatedDecision.reasonCode },
    );
  } else {
    simulatedDecision = evaluateAutomaticApprovalRules(null, { valuesByFieldKey: {} }, { approvalMode: "manual" });
    pushCategory(categories, "approval", "simulated", "approvalManual");
  }

  // Flow eligibility simulation (no delivery)
  if (!validation.ok) {
    pushCategory(categories, "flow", "not_tested", "flowBlocked", undefined, "blocked");
  } else {
    const wouldAuto =
      mode === "auto" ||
      (mode === "conditional" && simulatedDecision?.outcome === "approve");
    pushCategory(categories, "flow", "simulated", wouldAuto ? "flowSubmittedThenApproved" : "flowSubmitted");
  }

  // File metadata simulation
  if (hasFile) {
    const metas = input.fileMeta || [];
    let fileOk = true;
    let fileDetail: { key: TestRegistrationDetailKey; params?: TestRegistrationDetailParams } = {
      key: "filesSimulated",
    };
    for (const raw of fields) {
      if (!raw || typeof raw !== "object") continue;
      const f = raw as Record<string, unknown>;
      if (normalizeFieldTypeKey(f.type) !== "file_upload") continue;
      const key = resolveFieldKey({
        type: "file_upload",
        sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
        translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
        label: typeof f.label === "string" ? f.label : null,
      });
      if (validation.visibility[key] === false) continue;
      const entry = metas.find((m) => m.fieldKey === key);
      const maxCount = typeof f.maxFileCount === "number" ? f.maxFileCount : 1;
      const maxMb = typeof f.maxFileSizeMb === "number" ? f.maxFileSizeMb : 5;
      const files = entry?.files || [];
      const field = String(f.label || key);
      if (f.required === true && files.length === 0) {
        fileOk = false;
        fileDetail = { key: "filesMissing", params: { field } };
        break;
      }
      if (files.length > maxCount) {
        fileOk = false;
        fileDetail = { key: "filesTooMany", params: { field, max: maxCount } };
        break;
      }
      if (files.some((file) => file.size > maxMb * 1024 * 1024)) {
        fileOk = false;
        fileDetail = { key: "filesTooLarge", params: { field, maxMb } };
        break;
      }
    }
    pushCategory(categories, "files", fileOk ? "simulated" : "failed", fileDetail.key, fileDetail.params);
  } else {
    pushCategory(categories, "files", "not_tested", "filesNone");
  }

  pushCategory(categories, "isolation", "passed", "isolationPassed");

  pushCategory(
    categories,
    "config",
    graph.ok && !valCfgErrors.length ? "passed" : "failed",
    input.source === "draft" ? "configDraft" : "configSaved",
  );

  const ok =
    validation.ok &&
    graph.ok &&
    valCfgErrors.length === 0 &&
    categories.every((c) => c.status !== "failed");

  return {
    ok,
    source: input.source,
    issues: validation.issues,
    categories,
    visibility: validation.visibility,
    sampleHints: sampleHintsFromFields(fields),
    sideEffects,
  };
}

/** Assert helper for tests: runner never claims side effects. */
export function assertTestModeSideEffectFree(result: TestRegistrationRunResult): boolean {
  const s = result.sideEffects;
  return (
    s.customersCreated === false &&
    s.registrationsWritten === false &&
    s.metafieldsWritten === false &&
    s.emailsSent === false &&
    s.flowEventsEmitted === false &&
    s.filesUploaded === false &&
    s.snapshotsPublished === false
  );
}
