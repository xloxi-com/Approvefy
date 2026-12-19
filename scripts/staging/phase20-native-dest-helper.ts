/**
 * Mirrors Form Builder native destination copy for Phase 20 STATIC UI checks.
 * Keep aligned with getNativeShopifyDestinationDescription in app/routes/app.form-builder.tsx.
 */
export function getNativeShopifyDestinationDescription(
  fieldType: string,
  formType: string,
): string | null {
  const t = String(fieldType || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  switch (t) {
    case "first_name":
      return "Shopify Customer → firstName (on approval).";
    case "last_name":
      return "Shopify Customer → lastName (on approval).";
    case "email":
      return "Shopify Customer → email (verified identity).";
    case "phone":
      return "Shopify Customer → phone when valid (invalid values retained securely; not force-written).";
    case "company":
      return formType === "company"
        ? "Shopify Company → name (B2B) and customer address company."
        : "Shopify customer address → company.";
    case "company_id":
      return formType === "company"
        ? "Shopify Company → externalId (never auto-merge by name alone)."
        : "Stored for notes / customer metafield mapping (Company.externalId only on company forms).";
    case "tax_id":
      return formType === "company"
        ? "Shopify CompanyLocation → taxRegistrationId (does not grant tax exemption)."
        : "Stored for notes / customer metafield mapping.";
    case "address":
      return "Shopify customer address → address1 (B2B location address when company form).";
    case "file_upload":
      return "Private Approvefy storage only — not uploaded to public Shopify Files.";
    case "newsletter":
      return "Shopify marketing consent APIs (email / SMS / WhatsApp when configured).";
    default:
      return null;
  }
}
