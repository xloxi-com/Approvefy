/**
 * Built-in registration form template catalog (code-defined, versioned).
 * Templates are starting configurations only — never mutate merchant forms in place.
 */

import {
  sanitizeConditionalLogic,
  validateConditionalGraph,
  type ConditionalLogic,
} from "./conditional-logic";
import {
  applyCountryRequirementsToFields,
  sanitizeCountryRequirements,
  type CountryRequirementsConfig,
} from "./country-requirements";
import {
  fieldValidationForPersistence,
  validateFieldValidationConfigs,
  type FieldValidationConfig,
} from "./field-validation";
import {
  ensureUniqueFieldTranslationKeys,
  isCustomTranslatableFieldType,
  newCustomFieldTranslationKey,
} from "./custom-field-translations";
import type { MerchantPlanId } from "./merchant-plan";
import { planAllowsFileUpload, planAllowsRegistrationFormTemplates } from "./plan-limits";

export const REGISTRATION_FORM_TEMPLATE_CATALOG_VERSION = 1 as const;

export type TemplateCategoryId =
  | "starter"
  | "wholesale"
  | "b2b"
  | "retail"
  | "trade"
  | "compliance";

export type TemplateFormType = "wholesale" | "multi_step" | "company";

export type TemplateFieldDef = {
  /** Stable within the template only — remapped on instantiate. */
  key: string;
  type: string;
  label: string;
  required?: boolean;
  enabled?: boolean;
  step?: number;
  width?: "30" | "50" | "100";
  isDefault?: boolean;
  helpText?: string;
  placeholder?: string;
  options?: string[];
  textFormat?: string;
  minRequired?: number;
  dateFormat?: string;
  maxFileCount?: number;
  maxFileSizeMb?: number;
  validation?: FieldValidationConfig;
  /**
   * Conditional logic using template field keys in sourceFieldKey.
   * Remapped to new sortKeys on instantiate.
   */
  conditionalLogic?: ConditionalLogic;
  /**
   * Country requirements using template field keys for countrySourceFieldKey.
   * Compiles to conditionalLogic on instantiate.
   */
  countryRequirements?: CountryRequirementsConfig;
};

export type RegistrationFormTemplate = {
  id: string;
  version: number;
  category: TemplateCategoryId;
  formType: TemplateFormType;
  /** English catalog copy (localized via template-ui-i18n). */
  title: string;
  description: string;
  icon: "forms" | "organization" | "product" | "order" | "profile" | "file" | "store" | "tax";
  /** Minimum Approvefy plan to instantiate this template. */
  minPlan: MerchantPlanId;
  requiresPlusB2b?: boolean;
  requiresFileUpload?: boolean;
  showProgressBar?: boolean;
  fields: TemplateFieldDef[];
  /** Merchant-facing notes (format-only VAT, Plus, etc.). */
  guidance?: string[];
};

export type InstantiatedFormConfig = {
  name: string;
  formType: TemplateFormType;
  fields: Array<Record<string, unknown>>;
  showProgressBar: boolean;
  enabled: false;
  isDefault: false;
  templateOrigin: {
    templateId: string;
    templateVersion: number;
    catalogVersion: typeof REGISTRATION_FORM_TEMPLATE_CATALOG_VERSION;
  };
};

function field(
  partial: TemplateFieldDef,
): TemplateFieldDef {
  return {
    enabled: true,
    step: 1,
    width: "100",
    ...partial,
  };
}

const CORE_CONTACT: TemplateFieldDef[] = [
  field({ key: "first_name", type: "first_name", label: "First Name", required: true, isDefault: true, width: "50" }),
  field({ key: "last_name", type: "last_name", label: "Last Name", required: true, isDefault: true, width: "50" }),
  field({ key: "email", type: "email", label: "Email", required: true, isDefault: true }),
  field({ key: "phone", type: "phone", label: "Phone", required: true, width: "50" }),
];

function companyBlock(requiredCompany = true): TemplateFieldDef[] {
  return [
    field({ key: "company", type: "company", label: "Company Name", required: requiredCompany, width: "100" }),
  ];
}

function addressBlock(step = 1): TemplateFieldDef[] {
  return [
    field({ key: "address", type: "address", label: "Street address", required: false, step, width: "100" }),
    field({ key: "city", type: "city", label: "City", required: false, step, width: "50" }),
    field({ key: "state", type: "state", label: "State / Province", required: false, step, width: "50" }),
    field({ key: "zip_code", type: "zip_code", label: "Postal code", required: false, step, width: "50" }),
    field({ key: "country", type: "country", label: "Country", required: false, step, width: "50" }),
  ];
}

/** Authoritative built-in catalog. */
export const REGISTRATION_FORM_TEMPLATES: RegistrationFormTemplate[] = [
  {
    id: "blank",
    version: 1,
    category: "starter",
    formType: "wholesale",
    title: "Blank registration form",
    description: "Start with essential contact fields and customize everything yourself.",
    icon: "forms",
    minPlan: "basic",
    fields: [...CORE_CONTACT],
    guidance: ["You can add fields, validation, and conditional logic after creation."],
  },
  {
    id: "wholesale",
    version: 1,
    category: "wholesale",
    formType: "wholesale",
    title: "Wholesale registration",
    description: "Collect company details, tax ID, and order preferences for wholesale applicants.",
    icon: "store",
    minPlan: "standard",
    fields: [
      ...CORE_CONTACT,
      ...companyBlock(true),
      field({
        key: "tax_id_text",
        type: "text",
        label: "Tax / VAT number",
        required: false,
        helpText: "Format check only — not official VAT verification.",
        validation: {
          version: 1,
          rules: [{ type: "format", value: "vat_like" }],
          errorMessage: "Enter a valid tax or VAT number format.",
        },
      }),
      field({
        key: "business_type",
        type: "dropdown",
        label: "Business type",
        required: true,
        options: ["Retailer", "Distributor", "Online store", "Other"],
      }),
      field({
        key: "est_monthly_orders",
        type: "dropdown",
        label: "Estimated monthly orders",
        required: false,
        options: ["1–10", "11–50", "51–200", "200+"],
      }),
      field({
        key: "notes",
        type: "textarea",
        label: "Additional information",
        required: false,
        validation: { version: 1, rules: [{ type: "maxLength", value: 2000 }] },
      }),
    ],
    guidance: [
      "Map tax fields to customer metafields after creation if needed.",
      "VAT format validation is not government verification.",
    ],
  },
  {
    id: "b2b_customer",
    version: 1,
    category: "b2b",
    formType: "multi_step",
    title: "B2B customer application",
    description: "Multi-step application for business customers with profile, company, and address.",
    icon: "organization",
    minPlan: "standard",
    showProgressBar: true,
    fields: [
      ...CORE_CONTACT.map((f) => ({ ...f, step: 1 })),
      ...companyBlock(true).map((f) => ({ ...f, step: 2 })),
      field({
        key: "job_title",
        type: "text",
        label: "Job title",
        required: false,
        step: 2,
        width: "50",
        validation: { version: 1, rules: [{ type: "maxLength", value: 80 }] },
      }),
      field({
        key: "website",
        type: "url",
        label: "Company website",
        required: false,
        step: 2,
        placeholder: "https://",
        validation: {
          version: 1,
          rules: [
            { type: "urlHttpsOnly" },
            { type: "allowedProtocols", value: ["https", "http"] },
          ],
          errorMessage: "Enter a valid http:// or https:// URL.",
        },
      }),
      ...addressBlock(3),
      field({
        key: "how_heard",
        type: "dropdown",
        label: "How did you hear about us?",
        required: false,
        step: 3,
        options: ["Search", "Referral", "Trade show", "Social media", "Other"],
      }),
    ],
    guidance: ["Progress bar enabled. Review each step before publishing to the storefront."],
  },
  {
    id: "retail",
    version: 1,
    category: "retail",
    formType: "wholesale",
    title: "Retail registration",
    description: "Lightweight signup for retail buyers with optional store details.",
    icon: "product",
    minPlan: "standard",
    fields: [
      ...CORE_CONTACT,
      field({
        key: "store_name",
        type: "text",
        label: "Store name",
        required: false,
        validation: { version: 1, rules: [{ type: "maxLength", value: 120 }] },
      }),
      field({
        key: "preferred_contact",
        type: "radio",
        label: "Preferred contact method",
        required: true,
        options: ["Email", "Phone"],
      }),
      field({
        key: "newsletter_opt",
        type: "checkbox",
        label: "Updates",
        required: false,
        options: ["Send me product updates"],
        minRequired: 0,
      }),
    ],
  },
  {
    id: "distributor",
    version: 1,
    category: "wholesale",
    formType: "multi_step",
    title: "Distributor application",
    description: "Step-by-step distributor intake with territories and volume estimates.",
    icon: "order",
    minPlan: "standard",
    showProgressBar: true,
    fields: [
      ...CORE_CONTACT.map((f) => ({ ...f, step: 1 })),
      ...companyBlock(true).map((f) => ({ ...f, step: 1 })),
      field({
        key: "years_in_business",
        type: "number",
        label: "Years in business",
        required: false,
        step: 2,
        width: "50",
        validation: {
          version: 1,
          rules: [
            { type: "integerOnly" },
            { type: "nonNegative" },
            { type: "maxValue", value: 200 },
          ],
        },
      }),
      field({
        key: "territories",
        type: "textarea",
        label: "Coverage territories",
        required: true,
        step: 2,
        validation: { version: 1, rules: [{ type: "minLength", value: 5 }, { type: "maxLength", value: 1000 }] },
      }),
      field({
        key: "has_warehouse",
        type: "radio",
        label: "Do you operate a warehouse?",
        required: true,
        step: 2,
        options: ["Yes", "No"],
      }),
      field({
        key: "warehouse_capacity",
        type: "text",
        label: "Warehouse capacity",
        required: true,
        step: 2,
        conditionalLogic: {
          version: 1,
          enabled: true,
          action: "show",
          match: "all",
          rules: [{ sourceFieldKey: "has_warehouse", operator: "equals", value: "Yes" }],
        },
      }),
      ...addressBlock(3),
    ],
    guidance: ["Conditional warehouse capacity appears when the applicant selects Yes."],
  },
  {
    id: "vat_business",
    version: 2,
    category: "compliance",
    formType: "wholesale",
    title: "VAT and business registration",
    description:
      "Capture business identifiers with country-based requirements and format-safe validation presets.",
    icon: "tax",
    minPlan: "standard",
    fields: [
      ...CORE_CONTACT,
      ...companyBlock(true),
      field({
        key: "country",
        type: "country",
        label: "Country of registration",
        required: true,
        width: "50",
      }),
      field({
        key: "postal",
        type: "zip_code",
        label: "Business postal code",
        required: false,
        width: "50",
      }),
      field({
        key: "company_reg",
        type: "text",
        label: "Company registration number",
        required: true,
        helpText: "Shown for selected registration countries. Format check only.",
        validation: {
          version: 1,
          rules: [{ type: "format", value: "company_id_like" }, { type: "minLength", value: 4 }],
          errorMessage: "Enter a valid company registration number.",
        },
        countryRequirements: {
          schemaVersion: 1,
          enabled: true,
          countries: ["FR", "GB", "DE", "AU"],
          requiredWhenMatched: true,
          hideWhenUnmatched: true,
          countrySourceFieldKey: "country",
        },
      }),
      field({
        key: "vat_number",
        type: "text",
        label: "VAT number",
        required: true,
        helpText: "Formatting only — not an official VAT registry check.",
        validation: {
          version: 1,
          rules: [{ type: "format", value: "vat_like" }],
          errorMessage: "Enter a valid VAT number format.",
        },
        countryRequirements: {
          schemaVersion: 1,
          enabled: true,
          countries: ["FR", "GB", "DE", "AU"],
          requiredWhenMatched: true,
          hideWhenUnmatched: true,
          countrySourceFieldKey: "country",
        },
      }),
    ],
    guidance: [
      "Identifier validation is format-only — not government verification.",
      "Company registration and VAT fields appear for FR, GB, DE, and AU by default; customize in Advanced settings.",
      "Configure customer metafield mapping after creation for CRM sync.",
    ],
  },
  {
    id: "trade_professional",
    version: 1,
    category: "trade",
    formType: "wholesale",
    title: "Trade professional registration",
    description: "For licensed trade professionals with credential and trade type fields.",
    icon: "profile",
    minPlan: "standard",
    fields: [
      ...CORE_CONTACT,
      ...companyBlock(false),
      field({
        key: "trade",
        type: "dropdown",
        label: "Trade",
        required: true,
        options: ["Electrician", "Plumber", "Builder", "Interior designer", "Other"],
      }),
      field({
        key: "license_number",
        type: "text",
        label: "License / credential number",
        required: true,
        validation: {
          version: 1,
          rules: [
            { type: "minLength", value: 4 },
            { type: "maxLength", value: 40 },
            { type: "safeCharset", charset: "alnum", minLength: 4, maxLength: 40 },
          ],
        },
      }),
      field({
        key: "license_expiry",
        type: "date",
        label: "License expiry",
        required: false,
        validation: {
          version: 1,
          rules: [{ type: "futureOnly" }],
          errorMessage: "Enter a future expiry date.",
        },
      }),
    ],
  },
  {
    id: "document_verification",
    version: 1,
    category: "compliance",
    formType: "wholesale",
    title: "Business document verification",
    description: "Request contact details plus supporting document uploads (Premium).",
    icon: "file",
    minPlan: "premium",
    requiresFileUpload: true,
    fields: [
      ...CORE_CONTACT,
      ...companyBlock(true),
      field({
        key: "doc_type",
        type: "dropdown",
        label: "Document type",
        required: true,
        options: ["Business license", "Resale certificate", "Tax certificate", "Other"],
      }),
      field({
        key: "documents",
        type: "file_upload",
        label: "Upload documents",
        required: true,
        maxFileCount: 3,
        maxFileSizeMb: 10,
      }),
      field({
        key: "notes",
        type: "textarea",
        label: "Notes for reviewers",
        required: false,
        validation: { version: 1, rules: [{ type: "maxLength", value: 1000 }] },
      }),
    ],
    guidance: [
      "Requires Premium for secure file uploads.",
      "Existing file security limits are preserved and cannot be weakened by templates.",
    ],
  },
  {
    id: "shopify_b2b_company",
    version: 1,
    category: "b2b",
    formType: "company",
    title: "Shopify B2B company intake",
    description: "Company registration fields for Shopify Plus B2B company creation on approval.",
    icon: "organization",
    minPlan: "standard",
    requiresPlusB2b: true,
    fields: [
      field({ key: "company", type: "company", label: "Company Name", required: true, isDefault: true }),
      field({ key: "company_id", type: "company_id", label: "Company ID", required: false }),
      field({ key: "first_name", type: "first_name", label: "First Name", required: true, isDefault: true, width: "50" }),
      field({ key: "last_name", type: "last_name", label: "Last Name", required: true, isDefault: true, width: "50" }),
      field({ key: "email", type: "email", label: "Email", required: true, isDefault: true }),
      field({ key: "phone", type: "phone", label: "Phone", required: true }),
      field({ key: "tax_id", type: "tax_id", label: "Tax ID", required: false }),
    ],
    guidance: [
      "Shopify B2B company APIs require a Plus-capable store.",
      "Creating this form does not enable automatic approval or replace your default form.",
    ],
  },
];

export function listRegistrationFormTemplates(): RegistrationFormTemplate[] {
  return REGISTRATION_FORM_TEMPLATES.map((t) => ({
    ...t,
    fields: t.fields.map((f) => ({ ...f })),
  }));
}

export function getRegistrationFormTemplate(id: string): RegistrationFormTemplate | null {
  const tid = String(id || "").trim();
  const found = REGISTRATION_FORM_TEMPLATES.find((t) => t.id === tid);
  if (!found) return null;
  return {
    ...found,
    fields: found.fields.map((f) => ({ ...f, options: f.options ? [...f.options] : undefined })),
  };
}

export function assertTemplateCatalogIntegrity(): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const t of REGISTRATION_FORM_TEMPLATES) {
    if (!t.id || ids.has(t.id)) errors.push(`Duplicate or missing template id: ${t.id}`);
    ids.add(t.id);
    if (!t.title || !t.description) errors.push(`Template ${t.id} missing title/description`);
    if (!Array.isArray(t.fields) || t.fields.length === 0) errors.push(`Template ${t.id} has no fields`);
    const keys = new Set<string>();
    for (const f of t.fields) {
      if (!f.key || keys.has(f.key)) errors.push(`Template ${t.id} duplicate field key ${f.key}`);
      keys.add(f.key);
      if ((f as { customerMetafieldMapping?: unknown }).customerMetafieldMapping) {
        errors.push(`Template ${t.id} must not include customer metafield mappings`);
      }
    }
    // Validate conditional + validation after synthetic instantiate keys
    try {
      const inst = instantiateRegistrationFormTemplate(t.id, { nameSuffix: "" });
      if (!inst.ok) errors.push(`Template ${t.id} instantiate: ${inst.error}`);
    } catch (e) {
      errors.push(`Template ${t.id} threw: ${e instanceof Error ? e.message : "error"}`);
    }
  }
  // Required catalog entries
  for (const required of [
    "blank",
    "wholesale",
    "b2b_customer",
    "retail",
    "distributor",
    "vat_business",
    "trade_professional",
    "document_verification",
  ]) {
    if (!ids.has(required)) errors.push(`Missing required template: ${required}`);
  }
  return errors;
}

function newSortKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fld-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function newOptionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export type TemplatePlanGate =
  | { ok: true }
  | {
      ok: false;
      code: "PLAN_TEMPLATES" | "PLAN_FILE_UPLOAD" | "UNKNOWN_TEMPLATE";
      message: string;
      requiredPlan?: MerchantPlanId;
    };

export function evaluateTemplatePlanAccess(
  templateId: string,
  plan: MerchantPlanId,
): TemplatePlanGate {
  const t = getRegistrationFormTemplate(templateId);
  if (!t) return { ok: false, code: "UNKNOWN_TEMPLATE", message: "Unknown template." };
  if (t.id !== "blank" && !planAllowsRegistrationFormTemplates(plan)) {
    return {
      ok: false,
      code: "PLAN_TEMPLATES",
      message: "Registration form templates require Standard or higher.",
      requiredPlan: "standard",
    };
  }
  if (t.requiresFileUpload && !planAllowsFileUpload(plan)) {
    return {
      ok: false,
      code: "PLAN_FILE_UPLOAD",
      message: "This template requires Premium for secure document uploads.",
      requiredPlan: "premium",
    };
  }
  // minPlan ordering
  const order: MerchantPlanId[] = ["basic", "standard", "premium"];
  if (order.indexOf(plan) < order.indexOf(t.minPlan)) {
    return {
      ok: false,
      code: t.requiresFileUpload ? "PLAN_FILE_UPLOAD" : "PLAN_TEMPLATES",
      message: `This template requires the ${t.minPlan} plan or higher.`,
      requiredPlan: t.minPlan,
    };
  }
  return { ok: true };
}

export type InstantiateResult =
  | { ok: true; config: InstantiatedFormConfig }
  | { ok: false; error: string };

/**
 * Deep-copy a built-in template into a merchant form configuration with fresh identities.
 */
export function instantiateRegistrationFormTemplate(
  templateId: string,
  opts?: { nameSuffix?: string; uniqueName?: string },
): InstantiateResult {
  const template = getRegistrationFormTemplate(templateId);
  if (!template) return { ok: false, error: "Unknown template." };

  const keyToSortKey = new Map<string, string>();
  const fields: Array<Record<string, unknown>> = [];

  for (const def of template.fields) {
    const sortKey = newSortKey();
    keyToSortKey.set(def.key, sortKey);
    const row: Record<string, unknown> = {
      type: def.type,
      label: def.label,
      required: def.required === true,
      enabled: def.enabled !== false,
      step: Math.max(1, Number(def.step) || 1),
      width: def.width || "100",
      sortKey,
    };
    const protectedTypes =
      template.formType === "company"
        ? new Set(["company", "first_name", "last_name", "email"])
        : new Set(["first_name", "last_name", "email"]);
    if (def.isDefault || protectedTypes.has(def.type)) {
      row.isDefault = true;
      if (protectedTypes.has(def.type)) row.required = true;
    }
    if (def.helpText) row.helpText = def.helpText;
    if (def.placeholder) row.placeholder = def.placeholder;
    if (def.textFormat) row.textFormat = def.textFormat;
    if (def.dateFormat) row.dateFormat = def.dateFormat;
    if (def.minRequired != null) row.minRequired = def.minRequired;
    if (def.maxFileCount != null) row.maxFileCount = def.maxFileCount;
    if (def.maxFileSizeMb != null) row.maxFileSizeMb = def.maxFileSizeMb;
    if (Array.isArray(def.options)) {
      row.options = def.options.map((label) => ({ id: newOptionId(), label }));
    }
    if (isCustomTranslatableFieldType(def.type)) {
      row.translationKey = newCustomFieldTranslationKey();
    }
    const validation = fieldValidationForPersistence(def.validation);
    if (validation) row.validation = validation;
    const countryRequirements = sanitizeCountryRequirements(def.countryRequirements);
    if (countryRequirements?.enabled) {
      const srcKey = countryRequirements.countrySourceFieldKey
        ? keyToSortKey.get(countryRequirements.countrySourceFieldKey)
        : undefined;
      row.countryRequirements = {
        ...countryRequirements,
        ...(srcKey ? { countrySourceFieldKey: srcKey } : {}),
      };
    }
    // Never copy metafield mappings from templates
    fields.push(row);
  }

  // Remap conditionals
  template.fields.forEach((def, index) => {
    if (!def.conditionalLogic) return;
    const logic = sanitizeConditionalLogic(def.conditionalLogic);
    if (!logic?.enabled || !logic.rules.length) return;
    const remappedRules = logic.rules
      .map((rule) => {
        const newSource = keyToSortKey.get(rule.sourceFieldKey);
        if (!newSource) return null;
        return { ...rule, sourceFieldKey: newSource };
      })
      .filter((r): r is NonNullable<typeof r> => r != null);
    if (remappedRules.length === 0) return;
    const nextLogic: ConditionalLogic = {
      ...logic,
      rules: remappedRules,
    };
    const clean = sanitizeConditionalLogic(nextLogic);
    if (clean?.enabled && clean.rules.length > 0) {
      fields[index].conditionalLogic = clean;
    }
  });

  let uniqueFields = ensureUniqueFieldTranslationKeys(fields as never[]) as Array<
    Record<string, unknown>
  >;
  {
    const applied = applyCountryRequirementsToFields(uniqueFields);
    if (
      applied.issues.some((i) =>
        ["invalid_config", "protected_target", "empty_countries", "missing_country_source"].includes(
          i.code,
        ),
      )
    ) {
      return {
        ok: false,
        error: applied.issues[0]?.message || "Template country requirements are invalid.",
      };
    }
    uniqueFields = applied.fields as Array<Record<string, unknown>>;
  }
  const graph = validateConditionalGraph(
    uniqueFields.map((f) => ({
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
    return { ok: false, error: "Template conditional logic is invalid." };
  }
  for (const f of uniqueFields) {
    const key = String(f.sortKey || "");
    const cleaned = graph.byFieldKey.get(key);
    if (cleaned) f.conditionalLogic = cleaned.enabled ? cleaned : undefined;
  }

  const valErrors = validateFieldValidationConfigs(uniqueFields as never[]);
  if (valErrors.length) {
    return { ok: false, error: valErrors[0] };
  }

  const baseName = opts?.uniqueName?.trim() || template.title;
  const suffix = opts?.nameSuffix ?? "";
  const name = `${baseName}${suffix}`.slice(0, 120);

  return {
    ok: true,
    config: {
      name,
      formType: template.formType,
      fields: uniqueFields,
      showProgressBar: template.showProgressBar === true,
      enabled: false,
      isDefault: false,
      templateOrigin: {
        templateId: template.id,
        templateVersion: template.version,
        catalogVersion: REGISTRATION_FORM_TEMPLATE_CATALOG_VERSION,
      },
    },
  };
}

/** Public catalog cards for Admin UI (no full field payloads unless requested). */
export function getTemplateCatalogSummaries(): Array<{
  id: string;
  version: number;
  category: TemplateCategoryId;
  formType: TemplateFormType;
  title: string;
  description: string;
  icon: RegistrationFormTemplate["icon"];
  minPlan: MerchantPlanId;
  requiresPlusB2b?: boolean;
  requiresFileUpload?: boolean;
  fieldCount: number;
  requiredCount: number;
  multiStep: boolean;
  guidance: string[];
}> {
  return REGISTRATION_FORM_TEMPLATES.map((t) => ({
    id: t.id,
    version: t.version,
    category: t.category,
    formType: t.formType,
    title: t.title,
    description: t.description,
    icon: t.icon,
    minPlan: t.minPlan,
    requiresPlusB2b: t.requiresPlusB2b,
    requiresFileUpload: t.requiresFileUpload,
    fieldCount: t.fields.length,
    requiredCount: t.fields.filter((f) => f.required).length,
    multiStep: t.fields.some((f) => (f.step || 1) > 1) || t.formType === "multi_step",
    guidance: t.guidance || [],
  }));
}

export function getTemplatePreviewPayload(templateId: string): {
  template: ReturnType<typeof getTemplateCatalogSummaries>[number];
  fields: Array<{
    key: string;
    type: string;
    label: string;
    required: boolean;
    step: number;
    hasValidation: boolean;
    hasConditional: boolean;
    options: string[];
    placeholder: string;
    helpText: string;
    width: "30" | "50" | "100";
  }>;
} | null {
  const t = getRegistrationFormTemplate(templateId);
  if (!t) return null;
  const summary = getTemplateCatalogSummaries().find((s) => s.id === t.id)!;
  return {
    template: summary,
    fields: t.fields.map((f) => ({
      key: f.key,
      type: f.type,
      label: f.label,
      required: f.required === true,
      step: Math.max(1, Number(f.step) || 1),
      hasValidation: Boolean(f.validation?.rules?.length),
      hasConditional: Boolean(f.conditionalLogic?.enabled && f.conditionalLogic.rules?.length),
      options: Array.isArray(f.options) ? [...f.options] : [],
      placeholder: typeof f.placeholder === "string" ? f.placeholder : "",
      helpText: typeof f.helpText === "string" ? f.helpText : "",
      width: f.width === "30" || f.width === "50" || f.width === "100" ? f.width : "100",
    })),
  };
}
