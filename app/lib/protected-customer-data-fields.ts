/**
 * Form field types that collect Shopify Protected Customer Data (name, contact, address).
 * Used for Admin Form Builder badges and documentation — not a substitute for Partner PCD approvals.
 *
 * Shopify PCD requirements apply to apps that read/write these customer attributes via Admin API.
 * Phone is Level-2 contact data and must never be labeled unprotected in the Form Builder.
 */

/** Normalize form field type keys (matches Form Builder conventions). */
export function normalizeProtectedFieldTypeKey(value: unknown): string {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (raw === "zip" || raw === "postal" || raw === "postcode" || raw === "postal_code") return "zip_code";
  if (raw === "province" || raw === "state_province") return "state";
  if (raw === "address_2" || raw === "address_line_2" || raw === "address_line2") return "address2";
  if (raw === "firstname") return "first_name";
  if (raw === "lastname") return "last_name";
  return raw;
}

/**
 * Field types that collect protected customer information on the registration form.
 * Presentation-only types (heading) and non-PCD custom fields are excluded.
 */
export const PROTECTED_CUSTOMER_DATA_FIELD_TYPES = new Set([
  "first_name",
  "last_name",
  "email",
  "phone",
  "address",
  "address2",
  "city",
  "state",
  "zip_code",
  "country",
]);

export function isProtectedCustomerDataFieldType(fieldType: unknown): boolean {
  return PROTECTED_CUSTOMER_DATA_FIELD_TYPES.has(
    normalizeProtectedFieldTypeKey(fieldType),
  );
}
