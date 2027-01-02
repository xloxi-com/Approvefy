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
import { registerLiquidDocSkip } from "../lib/liquid-doc.mjs";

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

test("3. International address, Ireland Eircode, merchant rule override protection & Shopify 2026-10 territory/AQ matrix", () => {
  // True no-postal countries vs Ireland (Eircode required on standalone zip_code, optional only in composite CTI block)
  for (const noZip of ["AE", "HK", "MO", "QA", "BS", "PA", "JM", "CW", "AW"]) {
    assert.equal(intlAddrMod.isPostalCodeOptionalForCountry(noZip), true, `${noZip} should allow empty postal code`);
    assert.equal(intlAddrMod.validateInternationalPostalCode("", noZip).ok, true);
  }
  assert.equal(intlAddrMod.isPostalCodeOptionalForCountry("IE"), false, "Standalone required zip_code must require Eircode for IE");
  assert.equal(intlAddrMod.isPostalCodeOptionalForCountry("IE", { compositeBlock: true }), true, "Composite CTI block allows optional Eircode for IE");
  for (const reqZip of ["US", "CA", "GB", "DE", "FR", "JP", "AU", "BR", "IN", "SG", "IE", "KE"]) {
    assert.equal(intlAddrMod.isPostalCodeOptionalForCountry(reqZip), false, `${reqZip} requires postal code when standalone field required`);
  }

  // Optional province countries vs 38 Shopify province-bearing countries (including HK & IE)
  for (const noProv of ["GB", "DE", "FR", "NL", "SG", "QA", "BS", "SE", "DK", "NO", "CH"]) {
    assert.equal(intlAddrMod.isProvinceOptionalForCountry(noProv), true, `${noProv} has no Shopify province`);
  }
  for (const hasProv of ["US", "CA", "AU", "BR", "IN", "JP", "AE", "IE", "HK", "MX", "IT", "ES"]) {
    assert.equal(intlAddrMod.isProvinceOptionalForCountry(hasProv), false, `${hasProv} has Shopify provinces`);
  }

  // Merchant override protection: explicit validation, countryRequirements, or conditionalLogic NEVER get relaxed
  assert.equal(
    intlAddrMod.shouldRelaxAddressFieldRequired({ required: true }, "zip_code", "AE"),
    true,
  );
  assert.equal(
    intlAddrMod.shouldRelaxAddressFieldRequired(
      { required: true, validation: { rules: [{ type: "minLength", value: 3 }] } },
      "zip_code",
      "AE",
    ),
    false,
    "Merchant validation rule on zip_code must not be overridden by AE no-postal relaxation",
  );
  assert.equal(
    intlAddrMod.shouldRelaxAddressFieldRequired(
      { required: true, countryRequirements: { enabled: true, rules: [] } },
      "state",
      "GB",
    ),
    false,
    "Merchant countryRequirements on state must not be overridden by GB no-province relaxation",
  );
  assert.equal(
    intlAddrMod.shouldRelaxAddressFieldRequired(
      { required: true, conditionalLogic: { enabled: true, match: "all", rules: [{ sourceFieldKey: "country", operator: "equals", value: "GB" }] } },
      "state",
      "GB",
    ),
    false,
    "Conditional logic required state must not be overridden by GB no-province relaxation",
  );

  // Postal code validation across international formats (including Irish Eircode)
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
  assert.equal(intlAddrMod.validateInternationalPostalCode("D6W FN24", "IE").ok, true);
  assert.equal(intlAddrMod.validateInternationalPostalCode("12345", "IE").ok, false);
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
      name: "Ireland (Dublin -> D + Eircode D02 X285)",
      reg: { firstName: "Aoife", lastName: "Murphy", company: "Emerald B2B", customData: { address: "2 Grand Canal Square", city: "Dublin", state: "County Dublin", zipCode: "D02 X285", country: "IE" } },
      expectMail: { countryCode: "IE", provinceCode: "D", zip: "D02 X285" },
      expectB2b: { countryCode: "IE", zoneCode: "D", zip: "D02 X285" },
    },
    {
      name: "Hong Kong (Kowloon -> KL, no postal code)",
      reg: { firstName: "Mei", lastName: "Chan", company: "Harbour HK", customData: { address: "1 Austin Road West", city: "Kowloon", state: "Kowloon", zipCode: "", country: "HK" } },
      expectMail: { countryCode: "HK", provinceCode: "KL", zip: undefined },
      expectB2b: { countryCode: "HK", zoneCode: "KL", zip: undefined },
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

  // Verify ALL 8 Shopify-absent US territories/free-association states map to US + subdivision without losing municipality or stripping territory code
  for (const terr of ["AS", "FM", "GU", "MH", "MP", "PR", "PW", "VI"]) {
    const extracted = approvalMod.extractRegistrationAddressFields({
      firstName: "Carlos",
      lastName: "Rivera",
      company: "Island Co",
      customData: { address: "250 Main Rd", city: "", state: "Bayamón", zipCode: "00961", country: terr },
    });
    const mail = approvalMod.buildMailingAddressInputFromRegistrationFields(extracted);
    assert.equal(mail.countryCode, "US", `${terr} -> US`);
    assert.equal(mail.provinceCode, terr, `${terr} -> provinceCode ${terr}`);
    assert.equal(mail.city, "Bayamón", `${terr} preserves municipality when city was blank`);
    const variants = approvalMod.buildAddressSyncVariants(mail);
    assert.equal(
      variants.every((v) => v.provinceCode === terr),
      true,
      `Retry variants must NEVER strip US territory provinceCode ${terr}`,
    );
    const b2b = ctiMod.buildCompanyAddressInputFromCustomData({
      address: "250 Main Rd",
      city: "",
      state: "Bayamón",
      zipCode: "00961",
      country: terr,
    });
    assert.equal(b2b.countryCode, "US");
    assert.equal(b2b.zoneCode, terr);
    assert.equal(b2b.city, "Bayamón");
  }

  // Antarctica (AQ) has no parent country in Shopify's 2026-10 CountryCode enum:
  // must skip address mutation (return null) rather than silently assigning the shop's home country!
  const aqReg = {
    firstName: "Robin",
    lastName: "Scott",
    company: "McMurdo Lab",
    customData: { address: "Building 1", city: "McMurdo", state: "", zipCode: "", country: "AQ" },
  };
  const aqExtracted = approvalMod.extractRegistrationAddressFields(aqReg);
  assert.equal(aqExtracted.country, "AQ", "Raw AQ country preserved in extracted registration fields");
  assert.equal(
    approvalMod.buildMailingAddressInputFromRegistrationFields(aqExtracted),
    null,
    "AQ must return null MailingAddressInput to prevent silent home-country corruption",
  );
  assert.equal(
    ctiMod.buildCompanyAddressInputFromCustomData(aqReg.customData),
    null,
    "AQ must return null CompanyAddressInput to prevent silent home-country corruption",
  );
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
  registerLiquidDocSkip(engine);
  engine.registerFilter("asset_url", (file) => `/ext-assets/${file}`);

  const snapFields = [
    { label: "Company Details", type: "heading", headingLevel: "h2", enabled: true, step: 1, width: "100" },
    { label: "Address Line 1", type: "address", enabled: true, required: true, step: 1, width: "100" },
    { label: "Address Line 2", type: "address2", enabled: true, required: false, step: 1, width: "100" },
    { label: "Zip / Postal Code", type: "zip_code", enabled: true, required: true, step: 1, width: "50", validation: { rules: [{ type: "minLength", value: 3 }] } },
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
  assert.match(html, /name="address"/);
  assert.match(html, /autocomplete="street-address"/);
  assert.match(html, /name="address2"/);
  assert.match(html, /Apartment, suite, etc\./);
  assert.match(html, /autocomplete="address-line2"/);
  assert.match(html, /data-approvefy-merchant-val="1"/);
  assert.match(html, /name="country"/);
  assert.match(html, /name="custom_field_shipcountry1"/);
  assert.match(html, /data-show-all-countries="true"/);

  // Nominatim remains prohibited. Géoplateforme/BAN autocomplete is optional and lazy-loaded.
  const jsSrc = read("extensions-src/registration-form/registration-form.js");
  const jsBuilt = read("extensions/registration-form/assets/registration-form.js");
  assert.doesNotMatch(jsSrc, /nominatim\.openstreetmap\.org|\binitAddressAutocomplete\b|address-autocomplete-wrap/i);
  assert.doesNotMatch(jsBuilt, /nominatim\.openstreetmap\.org|\binitAddressAutocomplete\b|address-autocomplete-wrap/i);
  assert.match(jsSrc, /maybeInitAddressAutocomplete/);
  assert.match(jsSrc, /address-autocomplete\.js/);
  assert.doesNotMatch(jsSrc, /GOOGLE_PLACES_API_KEY/);

  // Verify portaled dropdown CSS stacking & keyboard focus highlight
  const css = read("extensions/registration-form/assets/registration-form.css");
  assert.match(css, /z-index:\s*2147483000/);
  assert.match(css, /\.kb-focus/);
  assert.doesNotMatch(css, /\.address-autocomplete-/);

  // Execute storefront JS runtime helpers in isolated VM context
  const fnCode = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "makeIsoLookup",
    "getFieldName",
    "emitHiddenFieldEvents",
    "toggleDynamicRequiredInput",
    "syncAddressFieldsForCountry",
    "clearKbFocus",
    "focusKbOption",
    "moveKbListFocus",
    "setCountrySelectDropdownUI",
    "parseDateByFormat",
    "formatDateToDisplay",
    "approvefyPositionAnchoredPanel",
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
  const zipWrapAttrs = new Map();
  const stateWrapAttrs = new Map();
  const zipInput = makeStubInput({ name: "zipCode", required: "true", value: "" });
  const stateInput = makeStubInput({ name: "state", required: "true", value: "CA" });
  zipInput._setWrap({
    classList: { contains: () => false },
    querySelector: () => zipStar,
    getAttribute: (k) => zipWrapAttrs.get(k) || null,
  });
  stateInput._setWrap({
    classList: { contains: () => false },
    querySelector: () => stateStar,
    getAttribute: (k) => stateWrapAttrs.get(k) || null,
  });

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

  const dateParseMatch = jsSrc.match(/var DATE_PARSE_MAP = \{[\s\S]*?\n  \};/);
  assert.ok(dateParseMatch, "DATE_PARSE_MAP missing in storefront JS");

  let mockVv = { width: 390, height: 280, offsetTop: 0, offsetLeft: 0 };
  const ctx = vm.createContext({
    Date,
    Math,
    parseInt,
    isNaN,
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
    approvefyFlagSrc: (code) => `/ext-assets/approvefy-flag-${String(code || "us").toLowerCase()}.svg`,
    t: (k) => k,
    getLocalizedCountryName: (c) => c,
    bindCountryFlagFallback: () => {},
    approvefyGetVisualViewportBox: () => mockVv,
    approvefyStickyTopInset: () => 0,
  });

  vm.runInContext(
    `var kbOptionUid = 0;
    var MONTH_NAMES_FULL = ['january','february','march','april','may','june','july','august','september','october','november','december'];
    var MONTH_NAMES_SHORT = MONTH_NAMES_FULL.map(function (m) { return m.slice(0, 3); });
    ${dateParseMatch[0]}
    ${fnCode}
    var NO_POSTAL_ISO = makeIsoLookup('AE,HK,QA,BS,PA');
    var CTI_OPT_POSTAL_ISO = makeIsoLookup('IE');
    var HAS_PROVINCE_ISO = makeIsoLookup('AE,AR,AU,BO,BR,CA,CL,CN,CO,CR,EC,EG,ES,GT,HK,ID,IE,IN,IT,JP,KR,MY,MX,NG,NI,NZ,PA,PE,PH,PT,PY,RO,RU,SV,TH,US,UY,VE,ZA');`,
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

  // Merchant validation override protection on storefront: data-approvefy-merchant-val="1" prevents AE relaxation!
  zipWrapAttrs.set("data-approvefy-merchant-val", "1");
  ctx.syncAddressFieldsForCountry(formStub, "AE", false);
  assert.equal(zipInput.required, true, "Merchant validation rule must keep zipCode required even on AE");
  assert.equal(zipStar.style.display, "");
  zipWrapAttrs.delete("data-approvefy-merchant-val");

  // Keyboard navigation supports ArrowDown, ArrowUp, Home, End + aria-activedescendant
  const activeDescHost = new Map();
  const hostStub = { setAttribute: (k, v) => activeDescHost.set(k, v) };
  const listStub = { querySelectorAll: () => items };
  ctx.moveKbListFocus(listStub, items, 1, hostStub);
  assert.equal(items[0].classList.contains("kb-focus"), true);
  assert.match(activeDescHost.get("aria-activedescendant") || "", /^afy-opt-\d+$/);
  ctx.moveKbListFocus(listStub, items, -1, hostStub);
  assert.equal(items[3].classList.contains("kb-focus"), true);
  ctx.moveKbListFocus(listStub, items, "first", hostStub);
  assert.equal(items[0].classList.contains("kb-focus"), true);
  ctx.moveKbListFocus(listStub, items, "last", hostStub);
  assert.equal(items[3].classList.contains("kb-focus"), true);

  // Mobile virtual-keyboard viewport clamping: usable space = 110px (>= 96) clamps maxHeight <= 110px and never covers trigger!
  const panelStyle = {};
  const panelStub = {
    scrollHeight: 300,
    style: panelStyle,
    classList: { contains: (c) => c === "custom-dropdown-panel", remove: () => {} },
  };
  const triggerStub = {
    isConnected: true,
    getBoundingClientRect: () => ({ left: 16, top: 112, bottom: 152, width: 340, height: 40 }),
  };
  ctx.approvefyPositionAnchoredPanel(panelStub, triggerStub, { matchTrigger: true });
  const clampedMaxH = parseInt(panelStyle.maxHeight, 10);
  const clampedTop = parseInt(panelStyle.top, 10);
  assert.ok(clampedMaxH <= 110, `Expected maxHeight <= 110px under mobile keyboard, got ${panelStyle.maxHeight}`);
  assert.ok(clampedTop >= 152, `Panel top (${clampedTop}) must stay below trigger bottom (152) instead of covering input`);

  // All 15 date formats round-trip cleanly & impossible calendar dates are rejected
  for (const fmt of [
    "dd_slash_mm_yyyy", "mm_slash_dd_yyyy", "yyyy_slash_mm_dd", "yyyy_dash_mm_dd",
    "dd_dash_mm_yyyy", "mm_dash_dd_yy", "dd_dot_mm_yyyy", "yyyymmdd",
    "dd_short_month_yyyy", "d_short_month_yyyy", "short_month_dd_yyyy", "short_month_d_yyyy",
    "dd_dash_short_month_yyyy", "dd_full_month_yyyy", "full_month_dd_yyyy",
    "d_ordinal_full_month_yyyy", "weekday_full_month_d_yyyy",
  ]) {
    const disp = ctx.formatDateToDisplay("2026-03-05", fmt);
    assert.equal(ctx.parseDateByFormat(disp, fmt), "2026-03-05", `Date round-trip failed for ${fmt}: ${disp}`);
  }
  assert.equal(ctx.parseDateByFormat("2026-02-31", "yyyy_dash_mm_dd"), null, "Feb 31 must be rejected");
  assert.equal(ctx.parseDateByFormat("29/02/2025", "dd_slash_mm_yyyy"), null, "Non-leap Feb 29 must be rejected");
  assert.equal(ctx.parseDateByFormat("29/02/2024", "dd_slash_mm_yyyy"), "2024-02-29", "Leap-year Feb 29 must be accepted");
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

test("8. Behavioural end-to-end verification across all 26 active field types (storefront DOM build + valid/invalid submission behaviour)", () => {
  // Build a two-step B2B form containing EVERY ONE of the 26 active field types
  // Note: company_tax_information uses showCompany: false here so standalone `company` is also rendered & validated independently,
  // plus we also test company_tax_information with showCompany: true separately.
  const all26Fields = translationsMod.ensureUniqueFieldTranslationKeys([
    // 1. heading
    { label: "Applicant & Company Profile", type: "heading", headingLevel: "h2", enabled: true, required: false, step: 1 },
    // 2. first_name
    { label: "First Name", type: "first_name", enabled: true, required: true, step: 1 },
    // 3. last_name
    { label: "Last Name", type: "last_name", enabled: true, required: true, step: 1 },
    // 4. email
    { label: "Email", type: "email", enabled: true, required: true, step: 1 },
    // 5. password
    { label: "Password", type: "password", enabled: true, required: true, step: 1 },
    // 6. phone
    { label: "Phone", type: "phone", enabled: true, required: true, step: 1, phoneCountryCode: "IE" },
    // 7. company
    { label: "Company Name", type: "company", enabled: true, required: true, step: 1 },
    // 8. company_id
    { label: "Company Registration ID", type: "company_id", enabled: true, required: true, step: 1 },
    // 9. tax_id
    { label: "VAT / Tax ID", type: "tax_id", enabled: true, required: true, step: 1 },
    // 10. address
    { label: "Street Address", type: "address", enabled: true, required: true, step: 1 },
    // 11. address2
    { label: "Apartment / Suite", type: "address2", enabled: true, required: false, step: 1 },
    // 12. city
    { label: "City", type: "city", enabled: true, required: true, step: 1 },
    // 13. state
    { label: "County / Province", type: "state", enabled: true, required: true, step: 1 },
    // 14. zip_code
    { label: "Postal Code / Eircode", type: "zip_code", enabled: true, required: true, step: 1 },
    // 15. country
    { label: "Country", type: "country", enabled: true, required: true, step: 1, phoneCountryCode: "IE", showAllCountries: true },
    // 16. text
    { label: "Purchase Order Code", type: "text", translationKey: "custom_field_pocode000001", textFormat: "alphanumeric_no_spaces", enabled: true, required: true, step: 2 },
    // 17. textarea
    { label: "Purchasing Notes", type: "textarea", translationKey: "custom_field_notes0000002", enabled: true, required: true, step: 2 },
    // 18. number
    { label: "Annual Order Volume", type: "number", translationKey: "custom_field_volume000003", enabled: true, required: true, step: 2, validation: { rules: [{ type: "nonNegative" }] } },
    // 19. date
    { label: "Incorporation Date", type: "date", translationKey: "custom_field_incdate00004", dateFormat: "yyyy_dash_mm_dd", enabled: true, required: true, step: 2 },
    // 20. url
    { label: "Company Website", type: "url", translationKey: "custom_field_website00005", enabled: true, required: true, step: 2 },
    // 21. dropdown
    { label: "Business Tier", type: "dropdown", translationKey: "custom_field_tier00000006", options: ["Distributor", "Retailer"], enabled: true, required: true, step: 2 },
    // 22. checkbox
    { label: "Product Categories", type: "checkbox", translationKey: "custom_field_cats00000007", options: ["Hardware", "Software", "Services"], minRequired: 2, enabled: true, required: true, step: 2 },
    // 23. radio
    { label: "Billing Cycle", type: "radio", translationKey: "custom_field_cycle0000008", options: ["Net 30", "Net 60"], enabled: true, required: true, step: 2 },
    // 24. file_upload
    { label: "Resale Certificate", type: "file_upload", translationKey: "custom_field_cert00000009", maxFileCount: 2, maxFileSizeMb: 5, enabled: true, required: true, step: 2 },
    // 25. newsletter
    { label: "Marketing Preferences", type: "newsletter", translationKey: "custom_field_news00000010", newsletterChannels: { email: true, sms: true, whatsapp: false }, enabled: true, required: true, step: 2 },
    // 26. company_tax_information
    {
      label: "Company Tax Information",
      type: "company_tax_information",
      enabled: true,
      required: true,
      step: 2,
      companyTaxInformation: {
        showCompany: false,
        address: { enabled: false, showAllCountries: true },
        countries: [
          {
            countryCode: "IE",
            fields: [
              { id: "ie_cro", key: "cro_number", label: "CRO Number", type: "text", required: true },
            ],
          },
        ],
      },
    },
  ]);

  const distinctTypes = new Set(all26Fields.map((f) => f.type));
  assert.equal(distinctTypes.size, 26, `Expected 26 distinct field types, got ${distinctTypes.size}`);

  // A. Execute storefront JS buildFormFieldsHTML in VM across all 26 field types!
  const jsSrc = read("extensions-src/registration-form/registration-form.js");
  const phonesDecl = jsSrc.match(/var COUNTRY_PHONES = \[[^\n;]+\];/)[0];
  const dateParseDecl = jsSrc.match(/var DATE_PARSE_MAP = \{[\s\S]*?\n  \};/)[0];
  const renderFns = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "escapeHtml",
    "explicitTrans",
    "normTransTypeKey",
    "lookupFieldTransSuffix",
    "translateLabel",
    "translateFieldHelpText",
    "readOptionParts",
    "translateFieldOption",
    "translateFieldPlaceholder",
    "getTextFormatSample",
    "getTextFormatPlaceholder",
    "resolveTextFieldPlaceholder",
    "getLocalizedCountryName",
    "resolvePhoneCountrySelection",
    "isoToFlagEmoji",
    "formatPhoneCountryOptionLabel",
    "getPhoneCountrySelectLocale",
    "comparePhoneCountryLabels",
    "getPhoneCountriesSortedForSelect",
    "buildPhoneCountryFaceHTML",
    "buildPhoneNativeSelectHTML",
    "getCountryOptionsForAddressField",
    "pickDefaultCountryForField",
    "getInputType",
    "getFieldName",
    "getConditionalFieldKey",
    "getCompanyTaxSubmitName",
    "sanitizeCompanyTaxConfig",
    "formatDateToDisplay",
    "buildCountryPanelInnerHtml",
    "buildDatePickerTailHtml",
    "shouldCollectPasswordFromConfig",
    "getEnabledFormFields",
  ]);
  const fieldBuilderFns = extractFunctions("extensions-src/registration-form/registration-form-fields.js", [
    "buildCompanyTaxInformationHTML",
    "buildFieldHTML",
    "formHasCtiShowCompany",
    "buildFormFieldsHTML",
  ]);

  const renderCtx = vm.createContext({
    Intl,
    Date,
    Math,
    parseInt,
    window: { __REGISTRATION_FORM_CONFIG__: {} },
    document: {
      createElement: () => {
        let txt = "";
        return {
          set textContent(v) {
            txt = String(v ?? "")
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;");
          },
          get innerHTML() { return txt; },
        };
      },
    },
    locale: "en",
    shopCountryCode: "IE",
    marketCountryCodes: null,
    backendTranslations: null,
    collectRegistrationPasswordFlag: true,
    approvefyFlagSrc: (code) => `/ext-assets/approvefy-flag-${String(code || "us").toLowerCase()}.svg`,
    CHEVRON_SVG_PATH: "M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z",
    CHEVRON_SVG_HTML: "<svg></svg>",
    LABEL_TO_KEY: {},
    FIELD_LABEL_BY_LOCALE: {},
    TEXT_FORMAT_SAMPLES: { alphanumeric_no_spaces: "Abc123" },
    t: (k) => k,
    approvefyRegionDisplayNames: null,
  });

  vm.runInContext(
    `${phonesDecl}
    var COUNTRY_PHONES_BY_ISO = (function () { var m = {}; for (var i = 0; i < COUNTRY_PHONES.length; i++) m[COUNTRY_PHONES[i].c] = COUNTRY_PHONES[i]; return m; })();
    var MONTH_NAMES_FULL = ['january','february','march','april','may','june','july','august','september','october','november','december'];
    var MONTH_NAMES_SHORT = MONTH_NAMES_FULL.map(function (m) { return m.slice(0, 3); });
    ${dateParseDecl}
    ${renderFns}
    ${fieldBuilderFns}
    var DATE_FORMAT_PLACEHOLDERS = (function () { var m = {}; Object.keys(DATE_PARSE_MAP).forEach(function (k) { m[k] = formatDateToDisplay('2026-03-05', k); }); return m; })();`,
    renderCtx,
  );

  const built = renderCtx.buildFormFieldsHTML(all26Fields, {
    customerAuth: { collectRegistrationPassword: true },
  });
  assert.equal(built.steps, 2);
  const newsSubmitName = regValMod.resolveSubmitNameForRegistrationField(all26Fields[24], 24);
  const renderedFields = all26Fields.filter((field) => String(field.type || "") !== "password");
  const htmlNewsIndex = renderedFields.findIndex((field) => String(field.type || "") === "newsletter");
  const htmlNewsSubmitName = regValMod.resolveSubmitNameForRegistrationField(
    renderedFields[htmlNewsIndex],
    htmlNewsIndex,
  );
  for (const expectedFrag of [
    "custom-heading-h2",
    'name="firstName"',
    'name="lastName"',
    'name="email"',
    'name="phone"',
    'name="company"',
    'name="companyId"',
    'name="taxId"',
    'name="address"',
    'autocomplete="street-address"',
    'name="address2"',
    'autocomplete="address-line2"',
    'name="city"',
    'name="state"',
    'name="zipCode"',
    'name="country"',
    'name="custom_field_pocode000001"',
    'name="custom_field_notes0000002"',
    'name="custom_field_volume000003"',
    'name="custom_field_incdate00004"',
    'data-date-format="yyyy_dash_mm_dd"',
    'name="custom_field_website00005"',
    'type="url"',
    'data-field-name="custom_field_tier00000006"',
    'data-field-name="custom_field_cats00000007"',
    'data-min-required="2"',
    'name="custom_field_cycle0000008"',
    'data-field-name="custom_field_cert00000009"',
    `name="${htmlNewsSubmitName}" value="email" data-field-type="newsletter"`,
    "company-tax-information-block",
  ]) {
    assert.ok(built.html.includes(expectedFrag), `Storefront 26-field HTML missing fragment: ${expectedFrag}`);
  }
  assert.equal(built.html.includes('name="password"'), false);

  // B. Behavioural validation on a complete valid payload across all 26 field types!
  const validValues = {
    firstName: "Siobhán",
    lastName: "O'Connor",
    email: "siobhan@dublin-b2b.ie",
    password: "StrongPassword123!",
    phone: "+35312345678",
    company: "Dublin Wholesale Ltd",
    companyId: "CRO-654321",
    taxId: "IE1234567FA",
    address: "15 St Stephen's Green",
    address2: "2nd Floor",
    city: "Dublin",
    state: "County Dublin",
    zipCode: "D02 X285",
    country: "IE",
    customFields: {
      custom_field_pocode000001: "PO2026IE",
      custom_field_notes0000002: "Deliver to loading bay B.",
      custom_field_volume000003: "0",
      custom_field_incdate00004: "2020-06-15",
      custom_field_website00005: "https://dublin-b2b.ie/wholesale",
      custom_field_tier00000006: "Distributor",
      custom_field_cats00000007: JSON.stringify(["Hardware", "Software"]),
      custom_field_cycle0000008: "Net 30",
      custom_field_cert00000009: JSON.stringify([{ name: "cert.pdf", type: "application/pdf", size: 20480 }]),
      [newsSubmitName]: JSON.stringify(["email"]),
      cti_cro_number_ie: "654321",
    },
  };

  const pureOk = regValMod.validateRegistrationSubmissionPure(all26Fields, validValues, {
    allowPassword: true,
  });
  assert.equal(pureOk.ok, true, `Valid 26-field payload failed pure validation: ${JSON.stringify(pureOk.issues)}`);

  const validFileMeta = [
    {
      fieldKey: "custom_field_cert00000009",
      files: [{ name: "cert.pdf", size: 20480, type: "application/pdf" }],
    },
  ];
  const simOk = testModeMod.runTestRegistration({
    source: "draft",
    formType: "company",
    fields: all26Fields,
    values: validValues,
    fileMeta: validFileMeta,
    approvalMode: "manual",
    customerTags: ["b2b-ie"],
    merchantPlan: "premium",
  });
  assert.equal(simOk.ok, true, `Valid 26-field payload failed test registration: ${JSON.stringify(simOk.categories)}`);

  // C. Behavioural negative tests across individual field types (each mutation MUST fail with field-specific issue!)
  const negativeCases = [
    {
      label: "email invalid syntax",
      mutate: (v) => ({ ...v, email: "not-an-email" }),
      expectField: "email",
    },
    {
      label: "password fails minLength 8",
      mutate: (v) => ({ ...v, password: "short" }),
      expectField: "password",
    },
    {
      label: "phone invalid characters",
      mutate: (v) => ({ ...v, phone: "+353ABCDEF" }),
      expectField: "phone",
    },
    {
      label: "zip_code invalid Irish Eircode",
      mutate: (v) => ({ ...v, zipCode: "12345" }),
      expectField: "zipCode",
    },
    {
      label: "zip_code empty for Ireland (standalone required)",
      mutate: (v) => ({ ...v, zipCode: "" }),
      expectField: "zipCode",
    },
    {
      label: "text violates alphanumeric_no_spaces",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_pocode000001: "PO 2026!" } }),
      expectField: "custom_field_pocode000001",
    },
    {
      label: "number non-numeric rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_volume000003: "twelve" } }),
      expectField: "custom_field_volume000003",
    },
    {
      label: "date impossible calendar date 2026-02-31 rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_incdate00004: "2026-02-31" } }),
      expectField: "custom_field_incdate00004",
    },
    {
      label: "url javascript: scheme rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_website00005: "javascript:alert(1)" } }),
      expectField: "custom_field_website00005",
    },
    {
      label: "dropdown unlisted option rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_tier00000006: "HackedOption" } }),
      expectField: "custom_field_tier00000006",
    },
    {
      label: "checkbox fewer than minRequired=2 rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_cats00000007: JSON.stringify(["Hardware"]) } }),
      expectField: "custom_field_cats00000007",
    },
    {
      label: "radio unlisted option rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_cycle0000008: "Net 999" } }),
      expectField: "custom_field_cycle0000008",
    },
    {
      label: "file_upload missing when required rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, custom_field_cert00000009: "" } }),
      expectField: "custom_field_cert00000009",
    },
    {
      label: "newsletter unchecked when required rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, [newsSubmitName]: "[]" } }),
      expectField: newsSubmitName,
    },
    {
      label: "company_tax_information missing required IE CRO sub-field rejected",
      mutate: (v) => ({ ...v, customFields: { ...v.customFields, cti_cro_number_ie: "" } }),
      expectField: "cti_cro_number_ie",
    },
  ];

  for (const nc of negativeCases) {
    const mutated = nc.mutate(validValues);
    const pureRes = regValMod.validateRegistrationSubmissionPure(all26Fields, mutated, {
      allowPassword: true,
    });
    assert.equal(pureRes.ok, false, `Negative case '${nc.label}' unexpectedly passed!`);
    assert.ok(
      pureRes.issues.some((i) => i.field === nc.expectField),
      `Negative case '${nc.label}' expected issue on '${nc.expectField}', got: ${JSON.stringify(pureRes.issues)}`,
    );
    if (nc.expectField !== "password") {
      const simRes = testModeMod.runTestRegistration({
        source: "draft",
        formType: "company",
        fields: all26Fields,
        values: mutated,
        fileMeta: nc.expectField === "custom_field_cert00000009" ? [] : validFileMeta,
        approvalMode: "manual",
        customerTags: [],
        merchantPlan: "premium",
      });
      assert.equal(simRes.ok, false, `Test-mode negative case '${nc.label}' unexpectedly passed!`);
    }
  }
});
