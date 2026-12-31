/**
 * Field presentation priority: Form Builder source copy must beat catalog defaults.
 * Production modules and storefront renderers are executed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";
import { loadTsModule, extractFunctions } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const presentation = await loadTsModule("app/lib/field-presentation.ts");
const snapshot = await loadTsModule("app/lib/storefront-form-snapshot.ts");
const admin = await loadTsModule("app/lib/translation-admin.ts");
const catalogs = await loadTsModule("app/lib/translations.server.ts", {
  keepServerModules: ["translations.server"],
});
const languages = await loadTsModule("app/lib/languages.ts");

const catalogEn = catalogs.DEFAULT_TRANSLATIONS_EN;
const catalogByLang = catalogs.DEFAULT_TRANSLATIONS_BY_LANG;
const CORE = languages.CORE_LANGUAGE_CODES;

const BUILTIN_FIELDS = [
  { type: "first_name", label: "Given name" },
  { type: "last_name", label: "Family name" },
  { type: "email", label: "Work email" },
  { type: "phone", label: "Mobile" },
  { type: "password", label: "Account password" },
  { type: "company", label: "Legal entity" },
  { type: "company_id", label: "Numéro de TVA" },
  { type: "tax_id", label: "VAT number" },
  { type: "address", label: "Street" },
  { type: "address2", label: "Suite" },
  { type: "city", label: "Town" },
  { type: "zip_code", label: "Postal code dealer" },
  { type: "state", label: "Region" },
  { type: "country", label: "Market" },
  { type: "text", label: "Dealer code", translationKey: "custom_field_text01" },
  { type: "textarea", label: "Notes", translationKey: "custom_field_area01" },
  { type: "number", label: "Fleet size", translationKey: "custom_field_num001" },
  { type: "url", label: "Website", translationKey: "custom_field_url001" },
  {
    type: "dropdown",
    label: "Account type",
    translationKey: "custom_field_drop01",
    options: ["Dealer", "Workshop"],
    optionIds: ["optDealer1", "optWorkshp"],
  },
  {
    type: "radio",
    label: "Buying group",
    translationKey: "custom_field_radio1",
    options: ["Yes", "No"],
    optionIds: ["optYes0001", "optNo00001"],
  },
  {
    type: "checkbox",
    label: "Services",
    translationKey: "custom_field_check1",
    options: ["Install", "Repair"],
    optionIds: ["optInst001", "optRepair1"],
  },
  { type: "date", label: "Start date", translationKey: "custom_field_date01" },
  { type: "file_upload", label: "Certificate", translationKey: "custom_field_file01" },
  { type: "newsletter", label: "Dealer updates" },
  { type: "heading", label: "Trade desk", translationKey: "custom_field_head01" },
];

function snapshotInput(fields, formTranslations, formId = "dealerform") {
  return {
    revision: "r-fields",
    formId,
    formType: "wholesale",
    heading: "Create Your Account",
    description: "Please fill out the information below to create your account. Your registration will be reviewed by our team.",
    submitButtonText: "Submit",
    headingKey: "create_your_account",
    descriptionKey: "form_description",
    submitBuiltin: true,
    fields: fields.map((field) => ({ ...field, enabled: true, required: false })),
    appearanceMode: "custom",
    appearanceCss: "",
    defaultLanguage: "en",
    languages: [...CORE],
    formTranslations,
    catalogByLang,
    catalogEn,
    messages: { pendingTitle: "", pendingMessage: "", successMessage: "" },
    showAuthTabs: true,
    collectRegistrationPassword: true,
    accountVersion: "classic",
  };
}

function identityFor(field) {
  return presentation.builtinLabelKeyForType(field.type) || field.translationKey;
}

test("French company_id Form Builder label Numéro de TVA is not replaced by ID entreprise", async () => {
  const fields = [
    {
      type: "company_id",
      label: "Numéro de TVA",
      placeholder: "Saisissez votre numéro de TVA",
      enabled: true,
    },
  ];
  const built = snapshot.buildPublicStorefrontFormSnapshot(snapshotInput(fields, {}));
  assert.equal("error" in built, false);
  assert.equal(built.snapshot.fields[0].label, "Numéro de TVA");
  assert.equal(built.snapshot.translations.fr.company_id, "Numéro de TVA");
  assert.notEqual(built.snapshot.translations.fr.company_id, catalogByLang.fr.company_id);
  assert.equal(built.snapshot.translations.fr.company_id_placeholder, "Saisissez votre numéro de TVA");

  const liquidSrc = fs.readFileSync(
    path.join(root, "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid"),
    "utf8",
  );
  const liquid = new Liquid();
  const rendered = await liquid.parseAndRender(liquidSrc, {
    snap_fields: built.snapshot.fields,
    pack: built.snapshot.translations.fr,
    field_id_prefix: "approvefy-field",
    form_id_attr: "approvefy-form",
    id_sfx: "",
    shop: { address: { country_code: "FR" } },
  });
  assert.match(rendered, /Numéro de TVA/);
  assert.doesNotMatch(rendered, /ID entreprise/);
  assert.match(rendered, /Saisissez votre numéro de TVA/);

  const helpers = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "explicitTrans",
    "normTransTypeKey",
    "translateLabel",
    "lookupFieldTransSuffix",
    "translateFieldPlaceholder",
  ]);
  const runtime = new Function(
    "backendTranslations",
    "locale",
    "FIELD_LABEL_BY_LOCALE",
    "LABEL_TO_KEY",
    `${helpers}; return { translateLabel, translateFieldPlaceholder };`,
  )(
    built.snapshot.translations.fr,
    "fr",
    { fr: { "Company ID": "ID entreprise" } },
    { "Company ID": "company_id" },
  );
  assert.equal(runtime.translateLabel("Numéro de TVA", null, "company_id"), "Numéro de TVA");
  assert.equal(
    runtime.translateFieldPlaceholder(
      { type: "company_id", placeholder: "Saisissez votre numéro de TVA" },
      "",
    ),
    "Saisissez votre numéro de TVA",
  );
});

test("unchanged built-in labels still use localized catalog copy", () => {
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Company ID", enabled: true }], {}),
  );
  assert.equal("error" in built, false);
  assert.equal(built.snapshot.translations.fr.company_id, catalogByLang.fr.company_id);
  assert.equal(built.snapshot.translations.de.company_id, catalogByLang.de.company_id);
});

test("unchanged built-in placeholders still use localized catalog copy", () => {
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput(
      [
        {
          type: "company_id",
          label: "Company ID",
          placeholder: catalogEn.enter_company_id,
          enabled: true,
        },
      ],
      {},
    ),
  );
  assert.equal("error" in built, false);
  assert.equal(
    built.snapshot.translations.fr.company_id_placeholder,
    catalogByLang.fr.enter_company_id,
  );
});

test("explicit source-language overrides stay visible when another locale is untranslated", () => {
  const formId = "dealerform";
  const packs = { en: { [`f_${formId}_company_id`]: "VAT number" } };
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Numéro de TVA", enabled: true }], packs, formId),
  );
  assert.equal(built.snapshot.translations.en.company_id, "VAT number");
  assert.equal(built.snapshot.translations.fr.company_id, "VAT number");
});

test("every field category keeps customized source labels across all eight languages", () => {
  const built = snapshot.buildPublicStorefrontFormSnapshot(snapshotInput(BUILTIN_FIELDS, {}));
  assert.equal("error" in built, false);
  for (const lang of CORE) {
    const pack = built.snapshot.translations[lang];
    for (const field of BUILTIN_FIELDS) {
      const identity = identityFor(field);
      assert.equal(
        pack[identity],
        field.label,
        `${lang} ${field.type} should keep Form Builder label`,
      );
    }
  }
});

test("explicit locale translations still win over customized Form Builder labels", () => {
  const formId = "dealerform";
  const packs = {
    fr: {
      [`f_${formId}_company_id`]: "N° TVA FR",
      company_id: "Legacy company id",
    },
  };
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Numéro de TVA", enabled: true }], packs, formId),
  );
  assert.equal(built.snapshot.translations.fr.company_id, "N° TVA FR");
});

test("legacy unscoped translations remain compatible when no scoped override exists", () => {
  const packs = { fr: { company_id: "Identifiant legacy" } };
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Numéro de TVA", enabled: true }], packs),
  );
  assert.equal(built.snapshot.translations.fr.company_id, "Identifiant legacy");
});

test("dealer company_id labeled Tax ID keeps Company ID identity and mapping label", () => {
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Tax ID", enabled: true }], {}),
  );
  assert.equal(built.snapshot.fields[0].type, "company_id");
  assert.equal(built.snapshot.translations.fr.company_id, "Tax ID");
  assert.notEqual(built.snapshot.translations.fr.company_id, catalogByLang.fr.tax_id);
  assert.equal(built.snapshot.translations.fr.tax_id, catalogByLang.fr.tax_id);

  const helpers = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "explicitTrans",
    "normTransTypeKey",
    "translateLabel",
  ]);
  const translateLabel = new Function(
    "backendTranslations",
    "locale",
    "FIELD_LABEL_BY_LOCALE",
    "LABEL_TO_KEY",
    `${helpers}; return translateLabel;`,
  )(
    built.snapshot.translations.fr,
    "fr",
    {},
    { "Tax ID": "tax_id", "Company ID": "company_id" },
  );
  assert.equal(translateLabel("Tax ID", null, "company_id"), "Tax ID");
});

test("two forms keep independent customized builtin labels", () => {
  const a = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Numéro de TVA", enabled: true }], {}, "forma"),
  );
  const b = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Company ID", enabled: true }], {}, "formb"),
  );
  assert.equal(a.snapshot.translations.fr.company_id, "Numéro de TVA");
  assert.equal(b.snapshot.translations.fr.company_id, catalogByLang.fr.company_id);
});

test("blank placeholders stay empty and do not fall back to the field label", async () => {
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput(
      [{ type: "company_id", label: "Numéro de TVA", placeholder: "", enabled: true }],
      {},
    ),
  );
  assert.equal(built.snapshot.fields[0].placeholderEmpty, true);
  const liquidSrc = fs.readFileSync(
    path.join(root, "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid"),
    "utf8",
  );
  const rendered = await new Liquid().parseAndRender(liquidSrc, {
    snap_fields: built.snapshot.fields,
    pack: built.snapshot.translations.fr,
    field_id_prefix: "approvefy-field",
    form_id_attr: "approvefy-form",
    id_sfx: "",
    shop: { address: { country_code: "FR" } },
  });
  assert.match(rendered, /placeholder=""/);
  assert.match(rendered, /aria-label="Numéro de TVA"/);

  const helpers = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "explicitTrans",
    "normTransTypeKey",
    "lookupFieldTransSuffix",
    "translateFieldPlaceholder",
    "getTextFormatPlaceholder",
    "getTextFormatSample",
    "resolveTextFieldPlaceholder",
  ]);
  const runtime = new Function(
    "backendTranslations",
    `${helpers}; return { resolveTextFieldPlaceholder };`,
  )(built.snapshot.translations.fr);
  assert.equal(
    runtime.resolveTextFieldPlaceholder(
      { type: "company_id", placeholderEmpty: true, placeholder: "" },
      "Numéro de TVA",
    ),
    "",
  );
});

test("intentionally empty locale labels stay empty and keep an accessible name", async () => {
  const formId = "dealerform";
  const packs = { fr: { [`f_${formId}_company_id`]: "" } };
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput([{ type: "company_id", label: "Numéro de TVA", enabled: true }], packs, formId),
  );
  assert.equal(built.snapshot.translations.fr.company_id, "");
  const liquidSrc = fs.readFileSync(
    path.join(root, "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid"),
    "utf8",
  );
  const rendered = await new Liquid().parseAndRender(liquidSrc, {
    snap_fields: built.snapshot.fields,
    pack: built.snapshot.translations.fr,
    field_id_prefix: "approvefy-field",
    form_id_attr: "approvefy-form",
    id_sfx: "",
    shop: { address: { country_code: "FR" } },
  });
  assert.match(rendered, /aria-label="Numéro de TVA"/);

  const helpers = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "explicitTrans",
    "normTransTypeKey",
    "translateLabel",
  ]);
  const translateLabel = new Function(
    "backendTranslations",
    "locale",
    "FIELD_LABEL_BY_LOCALE",
    "LABEL_TO_KEY",
    `${helpers}; return translateLabel;`,
  )(built.snapshot.translations.fr, "fr", {}, { "Company ID": "company_id" });
  assert.equal(translateLabel("Numéro de TVA", null, "company_id"), "");
});

test("customized source labels are missing in Settings until the locale is translated", () => {
  const key = "f_dealerform_company_id";
  assert.equal(
    admin.classifyTranslationKey({
      key,
      lang: "fr",
      sourceLang: "en",
      merchantPack: {},
      inheritedValue: "Numéro de TVA",
      sourceText: "Numéro de TVA",
      catalogEn,
      catalogByLang,
    }),
    "missing",
  );
  assert.equal(
    admin.classifyTranslationKey({
      key,
      lang: "fr",
      sourceLang: "en",
      merchantPack: {},
      inheritedValue: catalogByLang.fr.company_id,
      sourceText: "Company ID",
      catalogEn,
      catalogByLang,
    }),
    "inherited",
  );
});

test("CTI nested custom labels stay independent from company_id", () => {
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput(
      [
        { type: "company_id", label: "Numéro de TVA", enabled: true },
        {
          type: "company_tax_information",
          label: "Company Tax Information",
          enabled: true,
          companyTaxInformation: {
            showCompany: true,
            address: { enabled: true },
            countries: [
              {
                countryCode: "FR",
                fields: [
                  {
                    id: "siret",
                    key: "siret",
                    label: "SIRET dealer",
                    type: "text",
                    required: true,
                    translationKey: "custom_field_ctisiret",
                  },
                ],
              },
            ],
          },
        },
      ],
      {},
    ),
  );
  assert.equal(built.snapshot.translations.fr.company_id, "Numéro de TVA");
  assert.equal(built.snapshot.translations.fr.custom_field_ctisiret, "SIRET dealer");
});

test("CTI nested blank placeholders stay empty in the public snapshot", () => {
  const built = snapshot.buildPublicStorefrontFormSnapshot(
    snapshotInput(
      [
        {
          type: "company_tax_information",
          label: "Company Tax Information",
          enabled: true,
          companyTaxInformation: {
            showCompany: true,
            address: { enabled: true },
            countries: [
              {
                countryCode: "FR",
                fields: [
                  {
                    id: "siret",
                    key: "siret",
                    label: "SIRET dealer",
                    type: "text",
                    required: true,
                    placeholder: "",
                    translationKey: "custom_field_ctisiret",
                  },
                ],
              },
            ],
          },
        },
      ],
      {},
    ),
  );
  const nested = built.snapshot.fields[0].companyTaxInformation.countries[0].fields[0];
  assert.equal(nested.placeholderEmpty, true);
  assert.equal(built.snapshot.translations.fr.custom_field_ctisiret_placeholder, "");
});
