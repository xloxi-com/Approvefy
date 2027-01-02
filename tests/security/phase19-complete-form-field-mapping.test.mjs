/**
 * Phase 19 — Complete Form Elements field mapping regression matrix.
 * Synthetic / static only — no live Shopify writes, no production access.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const EXPECTED_FIELD_TYPES = [
  "company",
  "company_id",
  "company_tax_information",
  "tax_id",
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
  "text",
  "textarea",
  "number",
  "date",
  "url",
  "dropdown",
  "checkbox",
  "radio",
  "file_upload",
  "newsletter",
  "heading",
  "password",
];

const {
  getFieldTypeOptions,
  EN_FIELD,
} = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");

const {
  METAFIELD_ELIGIBLE_FIELD_TYPES,
  METAFIELD_EXCLUDED_FIELD_TYPES,
  canMapFieldType,
  isFieldTypeCompatibleWithMetafieldType,
} = await loadTsModule("app/lib/customer-metafield-mapping.ts");

const {
  PROTECTED_CUSTOMER_DATA_FIELD_TYPES,
  isProtectedCustomerDataFieldType,
} = await loadTsModule("app/lib/protected-customer-data-fields.ts");

const { COMPANY_FORM_ONLY_FIELD_TYPES } = await loadTsModule(
  "app/lib/default-form-config.ts",
);

test("1. Form Elements registry includes every required field type", () => {
  const options = getFieldTypeOptions();
  const keys = new Set(options.map((o) => o.value));
  // EN_FIELD is the canonical map; getFieldTypeOptions uses Object.keys(EN_FIELD)
  for (const t of EXPECTED_FIELD_TYPES) {
    assert.ok(keys.has(t), `missing field type in Add field registry: ${t}`);
  }
  assert.equal(options.length, keys.size, "duplicate field type in Add field registry");
  assert.deepEqual(
    [...keys].filter((t) => !EXPECTED_FIELD_TYPES.includes(t)),
    [],
    "unexpected field type in Add field registry; add it to this matrix",
  );
  assert.equal(keys.size, 26);
});

test("2. Protected Customer Data badge covers phone and address fields", () => {
  for (const t of [
    "first_name",
    "last_name",
    "email",
    "phone",
    "address",
    "city",
    "state",
    "zip_code",
    "country",
  ]) {
    assert.equal(
      isProtectedCustomerDataFieldType(t),
      true,
      `${t} must be marked protected customer data`,
    );
  }
  assert.equal(isProtectedCustomerDataFieldType("heading"), false);
  assert.equal(isProtectedCustomerDataFieldType("text"), false);
  assert.equal(isProtectedCustomerDataFieldType("newsletter"), false);
  assert.ok(PROTECTED_CUSTOMER_DATA_FIELD_TYPES.has("phone"));

  const formBuilderSrc = read("app/routes/app.form-builder.tsx");
  assert.ok(
    formBuilderSrc.includes("isProtectedCustomerDataFieldType"),
    "Form Builder must use PCD helper for Protected badge",
  );
});

test("3. Metafield eligibility / exclusions match security rules", () => {
  assert.equal(canMapFieldType("password"), false);
  assert.equal(canMapFieldType("file_upload"), false);
  assert.equal(canMapFieldType("heading"), false);
  assert.equal(canMapFieldType("newsletter"), false);
  assert.equal(canMapFieldType("company_tax_information"), false);
  assert.equal(canMapFieldType("text"), true);
  assert.equal(canMapFieldType("textarea"), true);
  assert.equal(canMapFieldType("number"), true);
  assert.equal(canMapFieldType("url"), true);
  assert.equal(canMapFieldType("checkbox"), true);

  assert.ok(METAFIELD_EXCLUDED_FIELD_TYPES.has("password"));
  assert.ok(METAFIELD_ELIGIBLE_FIELD_TYPES.has("dropdown"));
});

test("4. Metafield type compatibility matrix (custom fields)", () => {
  assert.equal(
    isFieldTypeCompatibleWithMetafieldType("text", "single_line_text_field").ok,
    true,
  );
  assert.equal(
    isFieldTypeCompatibleWithMetafieldType("textarea", "multi_line_text_field")
      .ok,
    true,
  );
  assert.equal(
    isFieldTypeCompatibleWithMetafieldType("number", "number_integer").ok,
    true,
  );
  assert.equal(
    isFieldTypeCompatibleWithMetafieldType("number", "number_decimal").ok,
    true,
  );
  assert.equal(isFieldTypeCompatibleWithMetafieldType("date", "date").ok, true);
  assert.equal(isFieldTypeCompatibleWithMetafieldType("url", "url").ok, true);
  assert.equal(
    isFieldTypeCompatibleWithMetafieldType("checkbox", "list.single_line_text_field")
      .ok,
    true,
  );
  assert.equal(
    isFieldTypeCompatibleWithMetafieldType("file_upload", "single_line_text_field")
      .ok,
    false,
  );
  assert.equal(
    isFieldTypeCompatibleWithMetafieldType("text", "file_reference").ok,
    false,
  );
});

test("5. Company-only fields and tax native destinations", () => {
  assert.ok(COMPANY_FORM_ONLY_FIELD_TYPES.has("company_id"));
  assert.ok(COMPANY_FORM_ONLY_FIELD_TYPES.has("tax_id"));
  assert.ok(COMPANY_FORM_ONLY_FIELD_TYPES.has("company_tax_information"));

  const formBuilderSrc = read("app/routes/app.form-builder.tsx");
  assert.match(
    formBuilderSrc,
    /taxRegistrationId \(does not grant tax exemption\)/,
  );
  assert.match(formBuilderSrc, /Never auto tax-exempt/);

  const companySrc = read("app/lib/shopify-company.server.ts");
  assert.match(companySrc, /b2bTaxSettingToShopifyTaxExempt/);
  assert.match(companySrc, /dont_collect_tax/);
  // Tax registration id must not imply exemption by itself
  assert.ok(!/taxExempt:\s*Boolean\(\s*.*taxRegistration/i.test(companySrc));
});

test("6. Newsletter consent is opt-in only on approval path", () => {
  const approvalSrc = read("app/models/approval.server.ts");
  assert.match(approvalSrc, /explicit_opt_in_only/);
  assert.match(approvalSrc, /full_sync/);
  assert.match(
    approvalSrc,
    /Never push UNSUBSCRIBED for unchecked boxes/,
  );

  // Customer detail Save must NOT force opt-outs via full_sync (preserves existing Shopify consent).
  const customersSrc = read("app/routes/app.customers.$id.tsx");
  assert.match(customersSrc, /mode:\s*"explicit_opt_in_only"/);
  assert.ok(
    !/mode:\s*"full_sync"/.test(customersSrc),
    "customer detail Save must not use marketing full_sync",
  );

  const storefrontSrc = read(
    "extensions-src/registration-form/registration-form-fields.js",
  );
  // Newsletter checkboxes must not ship with checked attribute by default
  const newsletterBlock = storefrontSrc.slice(
    storefrontSrc.indexOf("if (field.type === 'newsletter')"),
    storefrontSrc.indexOf("if (field.type === 'newsletter')") + 2500,
  );
  assert.ok(
    !/type="checkbox"[^>]*checked/.test(newsletterBlock),
    "newsletter checkboxes must be unchecked by default",
  );
});

test("7. Secure file upload mapping exclusions and storage destination copy", () => {
  assert.equal(canMapFieldType("file_upload"), false);
  const formBuilderSrc = read("app/routes/app.form-builder.tsx");
  assert.match(
    formBuilderSrc,
    /Private Approvefy storage only/,
  );
  const supabaseSrc = read("app/lib/supabase.server.ts");
  // V2 tree may still have staging storage helpers; ensure download helper or storage:// awareness exists somewhere
  const downloadSrc = fs.existsSync(path.join(root, "app/routes/app.download-file.ts"))
    ? read("app/routes/app.download-file.ts")
    : "";
  assert.ok(
    supabaseSrc.includes("storage://") ||
      downloadSrc.includes("downloadFileFromStorage") ||
      downloadSrc.includes("storage://"),
    "file download path must support private storage references",
  );
});

test("8. Presentation and password never treated as metafield customer data", () => {
  assert.equal(canMapFieldType("heading"), false);
  assert.equal(canMapFieldType("password"), false);
  assert.ok(METAFIELD_EXCLUDED_FIELD_TYPES.has("heading"));
  assert.ok(METAFIELD_EXCLUDED_FIELD_TYPES.has("password"));
});

test("9. Native CustomerInput / Company destinations stay aligned with GraphQL field names", () => {
  // Static contract from Admin schema 2026-04/2026-10 CustomerInput + CompanyInput
  const formBuilderSrc = read("app/routes/app.form-builder.tsx");
  assert.match(formBuilderSrc, /Customer → firstName/);
  assert.match(formBuilderSrc, /Customer → lastName/);
  assert.match(formBuilderSrc, /Customer → email/);
  assert.match(formBuilderSrc, /Customer → phone/);
  assert.match(formBuilderSrc, /Company → name/);
  assert.match(formBuilderSrc, /Company → externalId/);
  assert.match(formBuilderSrc, /CompanyLocation → taxRegistrationId/);
});

test("10. CustomerCreate never sends invalid CustomerInput.addresses; mailing uses provinceCode only", () => {
  const approvalSrc = read("app/models/approval.server.ts");
  assert.match(
    approvalSrc,
    /CustomerInput \(Admin GraphQL 2026-04\+\) has no `addresses` field/,
  );
  assert.equal(
    /input\.addresses\s*=/.test(approvalSrc),
    false,
    "customerCreate must not set input.addresses (removed from CustomerInput)",
  );
  assert.match(approvalSrc, /MailingAddressInput accepts provinceCode only/);
  assert.equal(
    /addressInput\.province\s*=/.test(approvalSrc),
    false,
    "must not write legacy MailingAddressInput.province",
  );
});

test("11. Export / notes hide password-related customData keys", () => {
  const tagsSrc = read("app/lib/form-customer-tags.ts");
  assert.match(tagsSrc, /password/);
  assert.match(tagsSrc, /Never surface credentials/);
});
