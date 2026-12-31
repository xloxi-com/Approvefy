/** Default wholesale registration form seeded for new shops. */
export const DEFAULT_CUSTOMER_B2B_FORM_NAME = "Customer B2B";

export type DefaultFormField = {
    label: string;
    type: string;
    required: boolean;
    enabled: boolean;
    step: number;
    isDefault?: boolean;
};

export const DEFAULT_CUSTOMER_B2B_FORM_FIELDS: DefaultFormField[] = [
    { label: "First Name", type: "first_name", required: true, enabled: true, step: 1, isDefault: true },
    { label: "Last Name", type: "last_name", required: true, enabled: true, step: 1, isDefault: true },
    { label: "Email", type: "email", required: true, enabled: true, step: 1, isDefault: true },
    { label: "Phone", type: "phone", required: true, enabled: true, step: 1 },
];

export const DEFAULT_CUSTOMER_B2B_FORM_TYPE = "wholesale" as const;

/** Default Shopify B2B company registration form. */
export const DEFAULT_COMPANY_B2B_FORM_NAME = "Shopify B2B Company";

export const DEFAULT_COMPANY_B2B_FORM_FIELDS: DefaultFormField[] = [
    { label: "Company Name", type: "company", required: true, enabled: true, step: 1, isDefault: true },
    { label: "Company ID", type: "company_id", required: false, enabled: true, step: 1 },
    { label: "First Name", type: "first_name", required: true, enabled: true, step: 1, isDefault: true },
    { label: "Last Name", type: "last_name", required: true, enabled: true, step: 1, isDefault: true },
    { label: "Email", type: "email", required: true, enabled: true, step: 1, isDefault: true },
    { label: "Phone", type: "phone", required: true, enabled: true, step: 1 },
    { label: "Tax ID", type: "tax_id", required: false, enabled: true, step: 1 },
];

export const DEFAULT_COMPANY_B2B_FORM_TYPE = "company" as const;

const MULTI_STEP_CAPABLE_FORM_TYPES = new Set(["wholesale", "multi_step", "company"]);

/** Wholesale, multi-step, and Shopify B2B company forms support step fields + progress bar. */
export function formSupportsMultiStepSettings(formType: string | null | undefined): boolean {
    return MULTI_STEP_CAPABLE_FORM_TYPES.has(String(formType ?? "wholesale").trim().toLowerCase());
}

export function readShowProgressBarForForm(
    formType: string | null | undefined,
    raw: boolean | null | undefined,
): boolean {
    if (!formSupportsMultiStepSettings(formType)) return false;
    return raw !== false;
}

/** Field types exclusive to Shopify B2B company forms — not shown on wholesale / multi-step. */
export const COMPANY_FORM_ONLY_FIELD_TYPES = new Set([
    "company_id",
    "tax_id",
    "company_tax_information",
]);

/** Field types previously blocked on company forms (kept empty so Password matches wholesale). */
export const COMPANY_FORM_EXCLUDED_FIELD_TYPES = new Set<string>();

/** Retired field types — strip from saved forms (load, save, storefront). */
export const REMOVED_FORM_FIELD_TYPES = new Set(["vat_number"]);

export function normalizeFormFieldType(raw: unknown): string {
    const key = String(raw ?? "")
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, "_")
        .replace(/_\/_/g, "_");
    if (key === "address1" || key === "address_1" || key === "address_line_1" || key === "address_line1") return "address";
    if (key === "address_2" || key === "address_line_2" || key === "address_line2") return "address2";
    if (key === "state_province" || key === "province") return "state";
    if (key === "zip" || key === "postal_code" || key === "postcode" || key === "zip_postal_code") return "zip_code";
    return key;
}

export function isCompanyFormOnlyFieldType(raw: unknown): boolean {
    return COMPANY_FORM_ONLY_FIELD_TYPES.has(normalizeFormFieldType(raw));
}

export function isCompanyFormExcludedFieldType(raw: unknown): boolean {
    return COMPANY_FORM_EXCLUDED_FIELD_TYPES.has(normalizeFormFieldType(raw));
}

export function isRemovedFormFieldType(raw: unknown): boolean {
    return REMOVED_FORM_FIELD_TYPES.has(normalizeFormFieldType(raw));
}

export function omitCompanyFormOnlyFields(fields: unknown[]): unknown[] {
    if (!Array.isArray(fields)) return [];
    return fields.filter((f) => {
        if (!f || typeof f !== "object") return true;
        return !isCompanyFormOnlyFieldType((f as Record<string, unknown>).type);
    });
}

export function omitCompanyFormExcludedFields(fields: unknown[]): unknown[] {
    if (!Array.isArray(fields)) return [];
    return fields.filter((f) => {
        if (!f || typeof f !== "object") return true;
        return !isCompanyFormExcludedFieldType((f as Record<string, unknown>).type);
    });
}

export function omitRemovedFormFields(fields: unknown[]): unknown[] {
    if (!Array.isArray(fields)) return [];
    return fields.filter((f) => {
        if (!f || typeof f !== "object") return true;
        return !isRemovedFormFieldType((f as Record<string, unknown>).type);
    });
}

/** Storefront + validation: scope fields by form type (company vs wholesale / multi-step). */
export function filterFieldsForFormType(fields: unknown[], formType: string | null | undefined): unknown[] {
    const ft = String(formType ?? "wholesale").trim().toLowerCase();
    const list = omitRemovedFormFields(Array.isArray(fields) ? fields : []);
    if (ft === "company") return omitCompanyFormExcludedFields(list);
    return omitCompanyFormOnlyFields(list);
}
