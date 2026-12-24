/**
 * Phase 20 — Complete Form Field Audit & International Country / Address Regression Suite.
 *
 * Covers:
 * 1. All supported field types across registry, snapshot, portable IO, revision history, and admin layout
 * 2. Complete 252 ISO-2 country dataset parity & multi-locale country resolution
 * 3. International address validation, optional postal/province countries, and Shopify GraphQL 2026-10 mapping
 *    (US, CA, GB, DE, FR, JP, AU, BR, IN, AE, HK, SG, IE, QA, BS, PA, PR/VI/GU/AS/MP territories, AQ)
 * 4. Multiple Country fields per form, conditional logic, and preservation of "0" / "false"
 * 5. Liquid-first rendering + storefront JS runtime helpers (country UI sync, event dispatch, stale province reset, keyboard nav)
 * 6. Isolated staging PostgreSQL JSON customData round-trip & cross-shop tenant isolation
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";
import pg from "pg";
import { loadTsModule, extractFunctions } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const countryCodeMod = await loadTsModule("app/lib/country-code.ts");
const intlAddrMod = await loadTsModule("app/lib/international-address.ts");
const defaultCfgMod = await loadTsModule("app/lib/default-form-config.ts");
const categoriesMod = await loadTsModule("app/lib/form-builder-field-categories.ts");
const pcdMod = await loadTsModule("app/lib/protected-customer-data-fields.ts");
const metafieldMod = await loadTsModule("app/lib/customer-metafield-mapping.ts");
const fieldValMod = await loadTsModule("app/lib/field-validation.ts");
const adminI18nMod = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");
const translationsMod = await loadTsModule("app/lib/custom-field-translations.ts");
const condMod = await loadTsModule("app/lib/conditional-logic.ts");
const snapshotMod = await loadTsModule("app/lib/storefront-form-snapshot.ts");
const portableMod = await loadTsModule("app/lib/form-config-portable.ts");
const revisionMod = await loadTsModule("app/lib/form-config-revision-snapshot.ts");
const regValMod = await loadTsModule("app/lib/registration-validation.ts");
const testModeMod = await loadTsModule("app/lib/test-registration-mode.ts");
const approvalMod = await loadTsModule("app/models/approval.server.ts");
const ctiMod = await loadTsModule("app/lib/company-tax-information.server.ts");
const labelsMod = await loadTsModule("app/lib/form-config-labels.server.ts");

test("1. Complete 26-type field catalog + address2 registered across admin, PCD, metafields, and categories", () => {
  const allSupported = [
    // Customer (5)
    "first_name",
    "last_name",
    "email",
    "password",
    "phone",
    // Company (4)
    "company",
    "company_id",
    "tax_id",
    "company_tax_information",
    // Address (6)
    "address",
    "address2",
    "city",
    "state",
    "zip_code",
    "country",
    // Custom (9)
    "text",
    "textarea",
    "number",
    "date",
    "url",
    "dropdown",
    "checkbox",
    "radio",
    "file_upload",
    // Additional (2)
    "newsletter",
    "heading",
  ];

  const optionKeys = new Set(adminI18nMod.getFieldTypeOptions("en").map((o) => o.value));
  for (const ft of allSupported) {
    assert.ok(optionKeys.has(ft), `Missing field type in Admin UI registry: ${ft}`);
  }

  for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const localized = adminI18nMod.getFieldTypeOptions(lang);
    const addr2 = localized.find((o) => o.value === "address2");
    assert.ok(addr2 && addr2.label.length > 3, `address2 label missing for locale ${lang}`);
  }

  assert.equal(categoriesMod.categoryForFieldType("address2"), "address");
  assert.equal(pcdMod.isProtectedCustomerDataFieldType("address2"), true);
  assert.equal(metafieldMod.canMapFieldType("address2"), true);
  assert.equal(
    metafieldMod.isFieldTypeCompatibleWithMetafieldType("address2", "single_line_text_field").ok,
    true,
  );
  assert.equal(defaultCfgMod.isRemovedFormFieldType("vat_number"), true);
});

test("2. 252 ISO-2 countries & territories parity across backend, storefront JS, JSON, and Liquid", () => {
  assert.equal(countryCodeMod.COUNTRY_ENTRIES.length, 252);
  assert.equal(countryCodeMod.SUPPORTED_COUNTRY_CODE_SET.size, 252);

  const jsonPhones = JSON.parse(read("extensions-src/registration-form/country-phones.json"));
  assert.equal(jsonPhones.length, 252);

  const jsSrc = read("extensions-src/registration-form/registration-form.js");
  const m = jsSrc.match(/var COUNTRY_PHONES = (\[[^\n;]+\]);/);
  assert.ok(m, "COUNTRY_PHONES declaration missing");
  const jsPhones = vm.runInNewContext(m[1]);
  assert.equal(jsPhones.length, 252);

  const jsSet = new Set(jsPhones.map((p) => p.c));
  for (const entry of countryCodeMod.COUNTRY_ENTRIES) {
    assert.ok(jsSet.has(entry.code), `Storefront COUNTRY_PHONES missing ISO ${entry.code}`);
  }

  for (const territory of ["PR", "VI", "GU", "AS", "MP", "RE", "GP", "MQ", "BM", "KY", "GI", "GL", "CW", "SX", "BQ", "XK", "AQ"]) {
    assert.ok(countryCodeMod.SUPPORTED_COUNTRY_CODE_SET.has(territory), `Missing ${territory}`);
    assert.equal(countryCodeMod.resolveCountryCode(territory.toLowerCase()), territory);
  }

  // Multi-locale and alias resolution
  assert.equal(countryCodeMod.resolveCountryCode("UK"), "GB");
  assert.equal(countryCodeMod.resolveCountryCode("United Kingdom"), "GB");
  assert.equal(countryCodeMod.resolveCountryCode("United States of America"), "US");
  assert.equal(countryCodeMod.resolveCountryCode("Deutschland"), "DE");
  assert.equal(countryCodeMod.resolveCountryCode("Côte d'Ivoire"), "CI");
  assert.equal(countryCodeMod.resolveCountryCode("Türkiye"), "TR");
  assert.equal(countryCodeMod.resolveCountryCode("Hong Kong SAR"), "HK");
  assert.equal(countryCodeMod.resolveCountryCode("Réunion"), "RE");
  assert.equal(countryCodeMod.resolveCountryCode("Curaçao"), "CW");
  assert.equal(countryCodeMod.resolveCountryCode("UAE"), "AE");
  assert.equal(countryCodeMod.resolveCountryCode("NotACountryXYZ"), null);
});

test("3. International address & Shopify GraphQL 2026-10 MailingAddressInput / CompanyAddressInput matrix", () => {
  // Optional postal code countries
  for (const noZip of ["AE", "HK", "MO", "QA", "BS", "PA", "JM", "IE", "CW", "AW"]) {
    assert.equal(intlAddrMod.isPostalCodeOptionalForCountry(noZip), true, `${noZip} should allow empty postal code`);
    assert.equal(intlAddrMod.validateInternationalPostalCode("", noZip).ok, true);
  }
  for (const reqZip of ["US", "CA", "GB", "DE", "FR", "JP", "AU", "BR", "IN", "SG"]) {
    assert.equal(intlAddrMod.isPostalCodeOptionalForCountry(reqZip), false, `${reqZip} requires postal code when field required`);
  }

  // Optional province countries vs countries with provinces
  for (const noProv of ["GB", "DE", "FR", "NL", "SG", "HK", "QA", "BS", "SE", "DK", "NO", "CH"]) {
    assert.equal(intlAddrMod.isProvinceOptionalForCountry(noProv), true, `${noProv} has no Shopify province`);
  }
  assert.equal(intlAddrMod.isProvinceOptionalForCountry("US"), false);
  assert.equal(intlAddrMod.isProvinceOptionalForCountry("CA"), false);

  // Postal code validation across international formats
  assert.equal(intlAddrMod.validateInternationalPostalCode("90210", "US").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("90210-1234", "US").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("ABCDE", "US").ok, false);
  assert.equal(intlAddrMod.validateInternationalPostalCode("M5V 3L9", "CA").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("m5v3l9", "CA").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("90210", "CA").ok, false);
  assert.equal(intlAddrMod.validateInternationalPostalCode("SW1A 1AA", "GB").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("10115", "DE").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("75008", "FR").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("100-0001", "JP").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("2000", "AU").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("01310-100", "BR").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("400001", "IN").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("018956", "SG").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("D02 X285", "IE").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("10100", "LK").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("1010", "LK").ok, false);

  // Full matrix of MailingAddressInput + CompanyAddressInput normalization
  const matrix = [
    {
      name: "United States (full state name + address2)",
      reg: { firstName: "Jane", lastName: "Doe", company: "Acme US", customData: { address: "742 Evergreen Terrace", address2: "Suite 4B", city: "Los Angeles", state: "California", zipCode: "90210", country: "United States" } },
      expectMail: { countryCode: "US", provinceCode: "CA", zip: "90210", address1: "742 Evergreen Terrace", address2: "Suite 4B" },
      expectB2b: { countryCode: "US", zoneCode: "CA", zip: "90210", address1: "742 Evergreen Terrace", address2: "Suite 4B" },
    },
    {
      name: "Canada (accented province Québec)",
      reg: { firstName: "Jean", lastName: "Tremblay", company: "Nordique Inc", customData: { address: "1000 Rue De La Gauchetière", address2: "Bureau 2400", city: "Montréal", state: "Québec", zipCode: "H3B 4W5", country: "CA" } },
      expectMail: { countryCode: "CA", provinceCode: "QC", zip: "H3B 4W5" },
      expectB2b: { countryCode: "CA", zoneCode: "QC", zip: "H3B 4W5" },
    },
    {
      name: "United Kingdom (omits invalid provinceCode)",
      reg: { firstName: "Oliver", lastName: "Smith", company: "Albion Ltd", customData: { address: "10 Downing Street", address2: "Floor 2", city: "London", state: "Greater London", zipCode: "SW1A 2AA", country: "UK" } },
      expectMail: { countryCode: "GB", provinceCode: undefined, zip: "SW1A 2AA", address2: "Floor 2" },
      expectB2b: { countryCode: "GB", zoneCode: undefined, zip: "SW1A 2AA", address2: "Floor 2" },
    },
    {
      name: "Germany (Unicode street + omits provinceCode)",
      reg: { firstName: "Müller", lastName: "GmbH", company: "Müller Technik", customData: { address: "Friedrichstraße 123", city: "Berlin", state: "Berlin", zipCode: "10117", country: "Deutschland" } },
      expectMail: { countryCode: "DE", provinceCode: undefined, zip: "10117", address1: "Friedrichstraße 123" },
      expectB2b: { countryCode: "DE", zoneCode: undefined, zip: "10117", address1: "Friedrichstraße 123" },
    },
    {
      name: "Japan (Kanji prefecture 東京都 -> JP-13)",
      reg: { firstName: "Taro", lastName: "Yamada", company: "Tokyo Corp", customData: { address: "1-1 Chiyoda", city: "Chiyoda-ku", state: "東京都", zipCode: "100-0001", country: "JP" } },
      expectMail: { countryCode: "JP", provinceCode: "JP-13", zip: "100-0001" },
      expectB2b: { countryCode: "JP", zoneCode: "JP-13", zip: "100-0001" },
    },
    {
      name: "Australia (New South Wales -> NSW)",
      reg: { firstName: "Liam", lastName: "Wilson", company: "Harbour Pty", customData: { address: "1 Macquarie Place", city: "Sydney", state: "New South Wales", zipCode: "2000", country: "AU" } },
      expectMail: { countryCode: "AU", provinceCode: "NSW", zip: "2000" },
      expectB2b: { countryCode: "AU", zoneCode: "NSW", zip: "2000" },
    },
    {
      name: "Brazil (São Paulo -> SP)",
      reg: { firstName: "Ana", lastName: "Silva", company: "Paulista SA", customData: { address: "Av. Paulista 1578", city: "São Paulo", state: "São Paulo", zipCode: "01310-200", country: "BR" } },
      expectMail: { countryCode: "BR", provinceCode: "SP", zip: "01310-200" },
      expectB2b: { countryCode: "BR", zoneCode: "SP", zip: "01310-200" },
    },
    {
      name: "UAE (no postal code + Emirate Dubai -> DU)",
      reg: { firstName: "Omar", lastName: "Al Maktoum", company: "Gulf Trading", customData: { address: "Sheikh Zayed Road", city: "Dubai", state: "Dubai", zipCode: "", country: "AE" } },
      expectMail: { countryCode: "AE", provinceCode: "DU", zip: undefined },
      expectB2b: { countryCode: "AE", zoneCode: "DU", zip: undefined },
    },
    {
      name: "Puerto Rico (mapped to Shopify US + PR subdivision — avoids GraphQL CountryCode error)",
      reg: { firstName: "Carlos", lastName: "Rivera", company: "Borinquen Co", customData: { address: "250 Calle Fortaleza", city: "San Juan", state: "", zipCode: "00901", country: "PR" } },
      expectMail: { countryCode: "US", provinceCode: "PR", zip: "00901" },
      expectB2b: { countryCode: "US", zoneCode: "PR", zip: "00901" },
    },
    {
      name: "Antarctica (AQ absent from Shopify CountryCode enum — safely omits countryCode)",
      reg: { firstName: "Robin", lastName: "Scott", company: "McMurdo Lab", customData: { address: "Building 1", city: "McMurdo", state: "", zipCode: "", country: "AQ" } },
      expectMail: { countryCode: undefined, provinceCode: undefined },
      expectB2b: { countryCode: undefined, zoneCode: undefined },
    },
  ];

  for (const row of matrix) {
    const extracted = approvalMod.extractRegistrationAddressFields(row.reg);
    assert.ok(extracted, `Expected extracted address fields for ${row.name}`);
    const mail = approvalMod.buildMailingAddressInputFromRegistrationFields(extracted);
    assert.ok(mail, `Expected MailingAddressInput for ${row.name}`);
    for (const [k, v] of Object.entries(row.expectMail)) {
      assert.equal(mail[k], v, `${row.name} MailingAddressInput.${k}`);
    }
    const b2b = ctiMod.buildCompanyAddressInputFromCustomData(row.reg.customData);
    assert.ok(b2b, `Expected CompanyAddressInput for ${row.name}`);
    for (const [k, v] of Object.entries(row.expectB2b)) {
      assert.equal(b2b[k], v, `${row.name} CompanyAddressInput.${k}`);
    }
  }
});

test("4. Multiple Country fields, snapshot, portable IO, revision history, and Admin layout round-trips", () => {
  const rawFields = [
    { label: "Section Intro", type: "heading", headingLevel: "h2", enabled: true, required: false, step: 1 },
    { label: "First Name", type: "first_name", enabled: true, required: true, step: 1, isDefault: true },
    { label: "Last Name", type: "last_name", enabled: true, required: true, step: 1, isDefault: true },
    { label: "Email", type: "email", enabled: true, required: true, step: 1, isDefault: true },
    { label: "Address Line 1", type: "address", enabled: true, required: true, step: 1 },
    { label: "Address Line 2", type: "address2", enabled: true, required: false, step: 1, placeholderEmpty: true },
    { label: "Billing Country", type: "country", enabled: true, required: true, step: 1, phoneCountryCode: "GB", showAllCountries: true },
    { label: "Incorporation Country", type: "country", enabled: true, required: true, step: 1, phoneCountryCode: "DE", showAllCountries: true },
    {
      label: "Tax Tier",
      type: "dropdown",
      enabled: true,
      required: false,
      step: 1,
      options: [{ id: "opt_std", label: "Standard Tier" }, { id: "opt_zero", label: "Zero Rated" }],
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "", operator: "equals", value: "DE" }],
      },
    },
    {
      label: "Newsletter",
      type: "newsletter",
      enabled: true,
      required: false,
      step: 1,
      newsletterChannels: { email: true, sms: false, whatsapp: true },
      newsletterChannelOrder: ["whatsapp", "email", "sms"],
    },
    {
      label: "Company Tax Info",
      type: "company_tax_information",
      enabled: true,
      required: true,
      step: 2,
      companyTaxInformation: {
        showCompany: true,
        showCountry: true,
        address: { enabled: true, showAllCountries: true },
        countries: [
          {
            countryCode: "DE",
            fields: [
              {
                id: "ust_id",
                key: "ust_id",
                label: "USt-IdNr.",
                type: "text",
                required: true,
                companyMetafieldNamespace: "secret_ns",
                companyMetafieldKey: "secret_key",
              },
            ],
          },
        ],
      },
    },
  ];

  const keyed = translationsMod.ensureUniqueFieldTranslationKeys(rawFields);
  const countryFields = keyed.filter((f) => f.type === "country");
  assert.equal(countryFields.length, 2);
  assert.equal(countryFields[0].translationKey, undefined);
  assert.match(countryFields[1].translationKey, /^custom_field_[a-f0-9]{12}$/);

  const submit0 = regValMod.resolveSubmitNameForRegistrationField(countryFields[0], 6);
  const submit1 = regValMod.resolveSubmitNameForRegistrationField(countryFields[1], 7);
  assert.equal(submit0, "country");
  assert.equal(submit1, countryFields[1].translationKey);

  // Wire conditional rule onto secondary country field and verify visibility evaluation
  const secondaryCountryKey = condMod.resolveFieldKey(countryFields[1]);
  keyed[8].conditionalLogic.rules[0].sourceFieldKey = secondaryCountryKey;

  const valMapDe = condMod.buildConditionalValueMap(keyed, {
    country: "GB",
    [submit1]: "Deutschland", // localized name normalized to DE!
  });
  const visDe = condMod.evaluateAllVisibility(keyed, valMapDe);
  assert.equal(visDe.get(condMod.resolveFieldKey(keyed[8])), true);

  const valMapFr = condMod.buildConditionalValueMap(keyed, {
    country: "GB",
    [submit1]: "France",
  });
  const visFr = condMod.evaluateAllVisibility(keyed, valMapFr);
  assert.equal(visFr.get(condMod.resolveFieldKey(keyed[8])), false);

  // Public storefront snapshot preserves showAllCountries & CTI without leaking metafield keys
  const snapRes = snapshotMod.buildPublicStorefrontFormSnapshot({
    formId: "form_test",
    formName: "B2B Global",
    formType: "company",
    showProgressBar: true,
    fields: keyed,
    defaultLanguage: "en",
    languages: ["en"],
  });
  assert.ok("snapshot" in snapRes, `Snapshot build failed: ${JSON.stringify(snapRes)}`);
  const snap = snapRes.snapshot;
  const snapCountries = snap.fields.filter((f) => f.type === "country");
  assert.equal(snapCountries.length, 2);
  assert.equal(snapCountries[0].showAllCountries, true);
  assert.equal(snapCountries[1].translationKey, countryFields[1].translationKey);
  const snapCti = snap.fields.find((f) => f.type === "company_tax_information");
  assert.ok(snapCti?.companyTaxInformation);
  assert.equal(snapCti.companyTaxInformation.address.showAllCountries, true);
  assert.equal(
    "companyMetafieldKey" in snapCti.companyTaxInformation.countries[0].fields[0],
    false,
    "Internal metafield destination must not leak into public storefront snapshot",
  );

  // Portable export/import round-trip
  const reimported = portableMod.roundTripPortableForm({
    name: "B2B Global",
    formType: "company",
    showProgressBar: true,
    customerTags: ["b2b"],
    fields: keyed,
  });
  assert.equal(reimported.ok, true);
  assert.ok(reimported.remappedFields.some((f) => f.type === "address2"));
  const reimpCti = reimported.remappedFields.find((f) => f.type === "company_tax_information");
  assert.equal(reimpCti?.companyTaxInformation?.countries?.[0]?.countryCode, "DE");
  const reimpNews = reimported.remappedFields.find((f) => f.type === "newsletter");
  assert.deepEqual(reimpNews?.newsletterChannelOrder, ["whatsapp", "email", "sms"]);
  assert.equal(reimpNews?.newsletterChannels?.sms, false);

  // Revision history snapshot round-trip
  const revSnap = revisionMod.buildFormConfigRevisionSnapshot({
    name: "B2B Global",
    formType: "company",
    enabled: true,
    isDefault: true,
    showProgressBar: true,
    customerTags: ["b2b"],
    fields: keyed,
  });
  const revAddr2 = revSnap.fields.find((f) => f.type === "address2");
  assert.equal(revAddr2?.placeholderEmpty, true);
  const revCountry = revSnap.fields.find((f) => f.type === "country");
  assert.equal(revCountry?.showAllCountries, true);
  assert.equal(revCountry?.phoneCountryCode, "GB");

  // Admin Customer Details layout converts {id, label} options to plain strings (no [object Object])
  const adminLayout = labelsMod.buildRegistrationAdminLayout(keyed, {
    country: "GB",
    address: "10 Downing St",
    address2: "Suite 2",
  });
  const ddItem = adminLayout.find((item) => item.kind === "field" && item.fieldType === "dropdown");
  assert.deepEqual(ddItem?.options, ["Standard Tier", "Zero Rated"]);
  assert.ok(adminLayout.some((item) => item.kind === "field" && item.apiKey === "address2"));
});

test("5. Test Registration sandbox enforces required fields, optional postal codes, and preserves 0 / false", () => {
  const fields = [
    { label: "First Name", type: "first_name", enabled: true, required: true, step: 1 },
    { label: "Last Name", type: "last_name", enabled: true, required: true, step: 1 },
    { label: "Email", type: "email", enabled: true, required: true, step: 1 },
    { label: "Country", type: "country", enabled: true, required: true, step: 1 },
    { label: "Zip / Postal Code", type: "zip_code", enabled: true, required: true, step: 1 },
    { label: "Order Count", type: "number", enabled: true, required: true, step: 1, translationKey: "custom_field_orders000001" },
  ];

  const aeRun = testModeMod.runTestRegistration({
    source: "draft",
    formType: "wholesale",
    fields,
    values: {
      firstName: "Layla",
      lastName: "Hassan",
      email: "layla@example.ae",
      country: "United Arab Emirates",
      zipCode: "", // optional in AE
      customFields: { custom_field_orders000001: "0" }, // "0" must count as non-empty valid number!
    },
    approvalMode: "manual",
    customerTags: [],
    merchantPlan: "premium",
  });
  assert.equal(aeRun.ok, true, `Unexpected AE test issues: ${JSON.stringify(aeRun.issues)}`);
  assert.equal(testModeMod.assertTestModeSideEffectFree(aeRun), true);

  // Conversely, US with empty zipCode when zip_code is required MUST fail
  const usMissingZip = testModeMod.runTestRegistration({
    source: "draft",
    formType: "wholesale",
    fields,
    values: {
      firstName: "John",
      lastName: "Smith",
      email: "john@example.us",
      country: "US",
      zipCode: "",
      customFields: { custom_field_orders000001: "0" },
    },
    approvalMode: "manual",
    customerTags: [],
    merchantPlan: "premium",
  });
  assert.equal(usMissingZip.ok, false);
  assert.ok(usMissingZip.issues.some((i) => i.field === "zipCode"));
});

test("6. Liquid-first rendering + storefront JS Country/Dropdown/Address/Keyboard runtime behavior", async () => {
  const engine = new Liquid({
    root: [
      path.join(repoRoot, "extensions/registration-form/snippets"),
      path.join(repoRoot, "extensions/registration-form/blocks"),
    ],
    extname: ".liquid",
  });

  const snapFields = [
    { label: "Company Details", type: "heading", headingLevel: "h2", enabled: true, step: 1, width: "100" },
    { label: "Address Line 1", type: "address", enabled: true, required: true, step: 1, width: "100" },
    { label: "Address Line 2", type: "address2", enabled: true, required: false, step: 1, width: "100" },
    { label: "Billing Country", type: "country", enabled: true, required: true, step: 1, phoneCountryCode: "US", showAllCountries: true, width: "50" },
    { label: "Shipping Country", type: "country", translationKey: "custom_field_shipcountry1", enabled: true, required: false, step: 1, phoneCountryCode: "DE", showAllCountries: true, width: "50" },
  ];

  const html = await engine.renderFile("approvefy-storefront-form-fields", {
    snap_fields: snapFields,
    pack: { address_line_2: "Apartment, suite, etc." },
    field_id_prefix: "afy-test",
    form_id_attr: "custom-registration-form-blk1",
    id_sfx: "-blk1",
    shop: { address: { country_code: "US" } },
  });

  assert.match(html, /custom-heading-h2/);
  assert.match(html, /name="address2"/);
  assert.match(html, /Apartment, suite, etc\./);
  assert.match(html, /autocomplete="address-line2"/);
  assert.match(html, /name="country"/);
  assert.match(html, /name="custom_field_shipcountry1"/);
  assert.match(html, /data-show-all-countries="true"/);

  // Verify portaled dropdown CSS stacking & keyboard focus highlight
  const css = read("extensions/registration-form/assets/registration-form.css");
  assert.match(css, /z-index:\s*2147483000/);
  assert.match(css, /\.kb-focus/);

  // Execute storefront JS runtime helpers in isolated VM context
  const fnCode = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "makeIsoLookup",
    "getFieldName",
    "emitHiddenFieldEvents",
    "toggleDynamicRequiredInput",
    "syncAddressFieldsForCountry",
    "moveKbListFocus",
    "setCountrySelectDropdownUI",
  ]);

  const eventsFired = [];
  function makeStubInput(attrs = {}) {
    const attrMap = new Map(Object.entries(attrs));
    let wrapRef = null;
    return {
      name: attrs.name || "",
      value: attrs.value || "",
      required: Boolean(attrs.required),
      disabled: false,
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      removeAttribute: (k) => attrMap.delete(k),
      hasAttribute: (k) => attrMap.has(k),
      closest: (sel) => (sel === ".custom-form-field" ? wrapRef : null),
      _setWrap: (w) => { wrapRef = w; },
      dispatchEvent: (ev) => { eventsFired.push(ev.type); return true; },
    };
  }

  const zipStar = { style: { display: "" } };
  const stateStar = { style: { display: "" } };
  const zipInput = makeStubInput({ name: "zipCode", required: "true", value: "" });
  const stateInput = makeStubInput({ name: "state", required: "true", value: "CA" });
  zipInput._setWrap({ classList: { contains: () => false }, querySelector: () => zipStar });
  stateInput._setWrap({ classList: { contains: () => false }, querySelector: () => stateStar });

  const formStub = {
    id: "custom-registration-form",
    _approvefyUserTouched: false,
    _datalist: null,
    querySelectorAll: (sel) => {
      if (sel.includes("zipCode")) return [zipInput];
      if (sel.includes("state")) return [stateInput];
      return [];
    },
    querySelector: (sel) => (sel.includes("state-dl") ? formStub._datalist : null),
    appendChild: (el) => { formStub._datalist = el; },
  };

  const hiddenCountry = makeStubInput({ name: "country", value: "US" });
  const triggerText = {
    textContent: "United States",
    classList: { toggle: () => {} },
  };
  const items = ["US", "CA", "GB", "AE"].map((code) => {
    const classes = new Set(code === "US" ? ["active"] : []);
    const attrs = new Map([["data-value", code], ["data-name", code]]);
    return {
      classList: {
        contains: (c) => classes.has(c),
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      },
      getAttribute: (k) => attrs.get(k) || null,
      setAttribute: (k, v) => attrs.set(k, v),
      scrollIntoView: () => {},
    };
  });
  const countryDd = {
    closest: () => formStub,
    querySelector: (sel) => {
      if (sel === 'input[type="hidden"]') return hiddenCountry;
      if (sel === ".custom-country-select-trigger") {
        return {
          querySelector: (s) => (s === ".custom-country-select-trigger-text" ? triggerText : null),
          insertBefore: () => {},
        };
      }
      return null;
    },
    querySelectorAll: () => items,
  };

  const ctx = vm.createContext({
    Event: class { constructor(type) { this.type = type; } },
    document: {
      createElement: () => ({
        id: "",
        className: "",
        innerHTML: "",
        style: {},
        querySelector: () => null,
        setAttribute: () => {},
      }),
    },
    FLAG_CDN: "https://flagcdn.com/24x18/",
    t: (k) => k,
    getLocalizedCountryName: (c) => c,
    bindCountryFlagFallback: () => {},
  });

  vm.runInContext(
    `${fnCode}
    var NO_POSTAL_ISO = makeIsoLookup('AE,HK,QA,BS,PA,IE');
    var HAS_PROVINCE_ISO = makeIsoLookup('US,CA,AU,BR,IN,AE,JP,IE');
    var SUBDIVISIONS_BY_ISO = { US: 'CA,NY,TX', CA: 'ON,QC,BC', AE: 'AZ,DU,SH' };`,
    ctx,
  );

  // getFieldName supports address2 and secondary country fields
  assert.equal(ctx.getFieldName({ type: "address2", label: "Suite" }, 2), "address2");
  assert.equal(ctx.getFieldName({ type: "country", label: "Country" }, 3), "country");
  assert.equal(
    ctx.getFieldName({ type: "country", translationKey: "custom_field_abc123def456", label: "Origin" }, 4),
    "custom_field_abc123def456",
  );

  // Switching Country US -> GB clears stale US state "CA", relaxes state required, keeps zip required, fires input+change
  assert.equal(ctx.setCountrySelectDropdownUI(countryDd, "GB", true), true);
  assert.equal(hiddenCountry.value, "GB");
  assert.equal(stateInput.value, "", "Stale US state 'CA' must be cleared when switching to GB");
  assert.equal(stateInput.required, false, "GB has no Shopify province — state must not stay required");
  assert.equal(zipInput.required, true, "GB still requires postal code");
  assert.equal(formStub._approvefyUserTouched, true);
  assert.deepEqual(eventsFired, ["input", "change"]);

  // Switching Country GB -> AE relaxes zipCode required and hides zip asterisk
  ctx.setCountrySelectDropdownUI(countryDd, "AE", true);
  assert.equal(zipInput.required, false, "AE has no postal codes — zipCode must relax required");
  assert.equal(zipStar.style.display, "none");
  assert.equal(stateInput.required, true, "AE uses emirates — state required restored");

  // Keyboard navigation focus mover wraps cleanly
  const listStub = { querySelectorAll: () => items };
  ctx.moveKbListFocus(listStub, items, 1);
  assert.equal(items[0].classList.contains("kb-focus"), true);
  ctx.moveKbListFocus(listStub, items, -1);
  assert.equal(items[3].classList.contains("kb-focus"), true);
});

test("7. Isolated staging PostgreSQL customData persistence & cross-shop tenant isolation", async (t) => {
  const stagingUrl =
    process.env.STAGING_DATABASE_URL ||
    "postgresql://postgres:postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

  const pool = new pg.Pool({ connectionString: stagingUrl, connectionTimeoutMillis: 1500 });
  let client = null;
  try {
    client = await pool.connect();
    await client.query("SELECT 1");
  } catch {
    if (client) client.release();
    await pool.end().catch(() => {});
    t.skip("Isolated staging PostgreSQL on 127.0.0.1:55433 not reachable in this environment");
    return;
  }

  const runToken = `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const shopA = `audit-shop-a-${runToken}.myshopify.com`;
  const shopB = `audit-shop-b-${runToken}.myshopify.com`;
  const idA = `reg_a_${runToken}`;
  const idB = `reg_b_${runToken}`;

  try {
    await client.query("BEGIN");
    const customDataA = {
      _approvefyFormId: "form_intl_a",
      address: "Friedrichstraße 123 — 東京",
      address2: "Gebäude B, 4. Etage",
      city: "München",
      state: "",
      zipCode: "80331",
      country: "DE",
      custom_field_origin000001: "JP",
      custom_field_zero_num: "0",
      custom_field_false_bool: "false",
    };
    const customDataB = {
      _approvefyFormId: "form_intl_b",
      address: "Sheikh Zayed Road",
      address2: "Tower 2",
      city: "Dubai",
      state: "DU",
      zipCode: "",
      country: "AE",
    };

    await client.query(
      `INSERT INTO "Registration" ("id", "shop", "email", "firstName", "lastName", "company", "phone", "registrationType", "status", "customData", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9::jsonb, NOW()),
              ($10, $11, $12, $13, $14, $15, $16, $17, 'pending', $18::jsonb, NOW())`,
      [
        idA, shopA, "muller@example.de", "Jürgen", "Müller", "Müller GmbH", "+49891234567", "company", JSON.stringify(customDataA),
        idB, shopB, "omar@example.ae", "Omar", "Khalid", "Gulf Corp", "+97141234567", "company", JSON.stringify(customDataB),
      ],
    );

    // Verify Unicode, address2, secondary country, "0", and "false" round-trip losslessly
    const resA = await client.query(
      `SELECT "shop", "firstName", "lastName", "customData" FROM "Registration" WHERE "shop" = $1 AND "id" = $2`,
      [shopA, idA],
    );
    assert.equal(resA.rows.length, 1);
    assert.equal(resA.rows[0].firstName, "Jürgen");
    assert.equal(resA.rows[0].customData.address, "Friedrichstraße 123 — 東京");
    assert.equal(resA.rows[0].customData.address2, "Gebäude B, 4. Etage");
    assert.equal(resA.rows[0].customData.country, "DE");
    assert.equal(resA.rows[0].customData.custom_field_origin000001, "JP");
    assert.equal(resA.rows[0].customData.custom_field_zero_num, "0");
    assert.equal(resA.rows[0].customData.custom_field_false_bool, "false");

    // Verify strict cross-shop isolation: querying shopA with idB returns 0 rows
    const crossRead = await client.query(
      `SELECT "id" FROM "Registration" WHERE "shop" = $1 AND "id" = $2`,
      [shopA, idB],
    );
    assert.equal(crossRead.rows.length, 0, "Cross-shop registration query must return 0 rows");
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
    await pool.end().catch(() => {});
  }
});
