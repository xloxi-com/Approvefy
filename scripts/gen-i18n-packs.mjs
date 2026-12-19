/**
 * One-off generator for large admin i18n packs. Run: node scripts/gen-i18n-packs.mjs
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = (rel, body) => fs.writeFileSync(path.join(root, rel), body, "utf8");

const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];

const fieldTypes = {
  first_name: "First Name",
  last_name: "Last Name",
  email: "Email",
  password: "Password",
  phone: "Phone",
  company: "Company",
  company_id: "Company ID",
  tax_id: "Tax ID",
  company_tax_information: "Company Tax Information",
  address: "Address",
  city: "City",
  state: "State / Province",
  zip_code: "Zip / Postal Code",
  country: "Country",
  text: "Text",
  textarea: "Text Area",
  number: "Number",
  date: "Date",
  dropdown: "Dropdown",
  checkbox: "Multiple Checkbox",
  newsletter: "Newsletter subscription",
  radio: "Radio",
  heading: "Heading",
  file_upload: "File Upload",
};

const dateFormatValues = [
  "dd_slash_mm_yyyy",
  "mm_slash_dd_yyyy",
  "yyyy_slash_mm_dd",
  "yyyy_dash_mm_dd",
  "dd_dash_mm_yyyy",
  "mm_dash_dd_yy",
  "dd_dot_mm_yyyy",
  "yyyymmdd",
  "dd_short_month_yyyy",
  "d_short_month_yyyy",
  "short_month_dd_yyyy",
  "short_month_d_yyyy",
  "dd_dash_short_month_yyyy",
  "dd_full_month_yyyy",
  "full_month_dd_yyyy",
  "d_ordinal_full_month_yyyy",
  "weekday_full_month_d_yyyy",
];

const dateFormatEn = {
  dd_slash_mm_yyyy: "DD/MM/YYYY (e.g. 05/03/2026)",
  mm_slash_dd_yyyy: "MM/DD/YYYY (e.g. 03/05/2026)",
  yyyy_slash_mm_dd: "YYYY/MM/DD (e.g. 2026/03/05)",
  yyyy_dash_mm_dd: "YYYY-MM-DD (e.g. 2026-03-05)",
  dd_dash_mm_yyyy: "DD-MM-YYYY (e.g. 05-03-2026)",
  mm_dash_dd_yy: "MM-DD-YY (e.g. 03-05-26)",
  dd_dot_mm_yyyy: "DD.MM.YYYY (e.g. 05.03.2026)",
  yyyymmdd: "YYYYMMDD (e.g. 20260305)",
  dd_short_month_yyyy: "DD Mon YYYY (e.g. 05 Mar 2026)",
  d_short_month_yyyy: "D Mon YYYY (e.g. 5 Mar 2026)",
  short_month_dd_yyyy: "Mon DD, YYYY (e.g. Mar 05, 2026)",
  short_month_d_yyyy: "Mon D, YYYY (e.g. Mar 5, 2026)",
  dd_dash_short_month_yyyy: "DD-Mon-YYYY (e.g. 05-Mar-2026)",
  dd_full_month_yyyy: "DD Month YYYY (e.g. 05 March 2026)",
  full_month_dd_yyyy: "Month DD, YYYY (e.g. March 05, 2026)",
  d_ordinal_full_month_yyyy: "Dth Month YYYY (e.g. 5th March 2026)",
  weekday_full_month_d_yyyy: "Weekday, Month D, YYYY (e.g. Thursday, March 5, 2026)",
};

const chromeEn = {
  newField: "New Field",
  formName: "Form name",
  storefrontHeading: "Heading",
  storefrontDescription: "Description",
  buttonText: "Button text",
  customerTags: "Customer tags",
  showProgressBar: "Show progress bar",
  sectionStandardPremium: "Standard & Premium",
  sectionPremium: "Premium",
  headingText: "Heading text",
  helpText: "Help text",
  fieldWidth: "Field width",
  headingLevel: "Heading level",
  placeholder: "Placeholder",
  label: "Label",
  optionsOnePerLine: "Options (one per line)",
  minimumRequired: "Minimum required",
  defaultCountry: "Default country",
  defaultCountryCode: "Default country code",
  showAllCountries: "Show all countries",
  dateFormat: "Date format",
  format: "Format",
  maxFileUploadCount: "Max file upload count",
  maxFileSizeMb: "Max file size (MB)",
  required: "Required",
  step: "Step",
  addField: "Add field",
  dragReorderField: "Drag to reorder field",
  unsavedLeave: "You have unsaved changes. Leave anyway?",
  leave: "Leave",
  stay: "Stay",
};

function q(s) {
  return JSON.stringify(s);
}

let fb = `import { normalizeLangCode } from "./languages";

export type FormBuilderFieldLabels = Record<string, string>;
export type FormBuilderDateFormatLabels = Record<string, string>;

export type FormBuilderAdminUiStrings = {
  newField: string;
  formName: string;
  storefrontHeading: string;
  storefrontDescription: string;
  buttonText: string;
  customerTags: string;
  showProgressBar: string;
  sectionStandardPremium: string;
  sectionPremium: string;
  headingText: string;
  helpText: string;
  fieldWidth: string;
  headingLevel: string;
  placeholder: string;
  label: string;
  optionsOnePerLine: string;
  minimumRequired: string;
  defaultCountry: string;
  defaultCountryCode: string;
  showAllCountries: string;
  dateFormat: string;
  format: string;
  maxFileUploadCount: string;
  maxFileSizeMb: string;
  required: string;
  step: string;
  addField: string;
  dragReorderField: string;
  unsavedLeave: string;
  leave: string;
  stay: string;
  fieldLabels: FormBuilderFieldLabels;
  dateFormatLabels: FormBuilderDateFormatLabels;
};

const EN_FIELD: FormBuilderFieldLabels = ${JSON.stringify(fieldTypes, null, 2)};

const EN_DATE: FormBuilderDateFormatLabels = ${JSON.stringify(dateFormatEn, null, 2)};

const EN_CHROME = ${JSON.stringify(chromeEn, null, 2)};

const EN: FormBuilderAdminUiStrings = {
  ...EN_CHROME,
  fieldLabels: EN_FIELD,
  dateFormatLabels: EN_DATE,
};

type Lang = ${LANGS.map((l) => q(l)).join(" | ")};

`;

// Minimal translated field labels per lang (common types); rest fall back to EN via merge
const fieldFr = {
  ...fieldTypes,
  first_name: "Prénom",
  last_name: "Nom",
  password: "Mot de passe",
  company: "Entreprise",
  address: "Adresse",
  city: "Ville",
  country: "Pays",
  text: "Texte",
  textarea: "Zone de texte",
  dropdown: "Liste déroulante",
  file_upload: "Téléversement de fichier",
};

const langFieldPartial = { fr: fieldFr };

for (const lang of LANGS) {
  const partial = langFieldPartial[lang] ?? {};
  fb += `const ${lang.toUpperCase()}_FIELD: FormBuilderFieldLabels = { ...EN_FIELD, ...${JSON.stringify(partial)} };\n`;
}

fb += `
const BY_LANG: Record<Lang, FormBuilderAdminUiStrings> = {
${LANGS.map(
  (lang) => `  ${lang}: {
    ...EN,
    addField: ${lang === "fr" ? q("Ajouter un champ") : lang === "de" ? q("Feld hinzufügen") : q(chromeEn.addField)},
    newField: ${lang === "fr" ? q("Nouveau champ") : q(chromeEn.newField)},
    fieldLabels: ${lang.toUpperCase()}_FIELD,
    dateFormatLabels: EN_DATE,
  },`,
).join("\n")}
};

export const FORM_BUILDER_DATE_FORMAT_VALUES = ${JSON.stringify(dateFormatValues)} as const;

export function getFormBuilderAdminUiStrings(lang: string): FormBuilderAdminUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}

export function getFieldTypeOptions(lang: string): { label: string; value: string }[] {
  const ui = getFormBuilderAdminUiStrings(lang);
  return Object.keys(EN_FIELD).map((value) => ({
    value,
    label: ui.fieldLabels[value] ?? EN_FIELD[value] ?? value,
  }));
}

export function getDateFormatOptions(lang: string): { label: string; value: string }[] {
  const ui = getFormBuilderAdminUiStrings(lang);
  return FORM_BUILDER_DATE_FORMAT_VALUES.map((value) => ({
    value,
    label: ui.dateFormatLabels[value] ?? EN_DATE[value] ?? value,
  }));
}

export function fieldTypeLabel(type: string, lang: string): string {
  const ui = getFormBuilderAdminUiStrings(lang);
  return ui.fieldLabels[type] ?? EN_FIELD[type] ?? ui.newField;
}
`;

out("app/lib/form-builder-admin-ui-i18n.ts", fb);
console.log("Wrote form-builder-admin-ui-i18n.ts");