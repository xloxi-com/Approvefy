/**
 * Field-type categories for the Form Builder "Add field" picker.
 * Labels are resolved via admin UI i18n; values are normalized field types.
 */

export type FormFieldCategoryId =
  | "customer"
  | "company"
  | "address"
  | "custom"
  | "additional";

export const FORM_FIELD_CATEGORY_ORDER: FormFieldCategoryId[] = [
  "customer",
  "company",
  "address",
  "custom",
  "additional",
];

const TYPE_TO_CATEGORY: Record<string, FormFieldCategoryId> = {
  first_name: "customer",
  last_name: "customer",
  email: "customer",
  password: "customer",
  phone: "customer",
  company: "company",
  company_id: "company",
  tax_id: "company",
  company_tax_information: "company",
  address: "address",
  address2: "address",
  city: "address",
  state: "address",
  zip_code: "address",
  country: "address",
  text: "custom",
  textarea: "custom",
  number: "custom",
  date: "custom",
  url: "custom",
  dropdown: "custom",
  checkbox: "custom",
  radio: "custom",
  file_upload: "custom",
  newsletter: "additional",
  heading: "additional",
};

export function categoryForFieldType(type: string): FormFieldCategoryId {
  const key = String(type || "")
    .trim()
    .toLowerCase();
  return TYPE_TO_CATEGORY[key] || "custom";
}

export function groupFieldOptionsByCategory<T extends { value: string }>(
  options: T[],
): Record<FormFieldCategoryId, T[]> {
  const out: Record<FormFieldCategoryId, T[]> = {
    customer: [],
    company: [],
    address: [],
    custom: [],
    additional: [],
  };
  for (const opt of options) {
    out[categoryForFieldType(opt.value)].push(opt);
  }
  return out;
}
