/**
 * Company Tax Information — single Form Builder element with nested
 * address settings + per-country custom fields.
 * Additive only; does not replace tax_id / address bundle / existing fields.
 */

import { normalizeTextFormat } from "./text-format";
import { ctiNestedFieldTranslationKey } from "./custom-field-translations";

export const COMPANY_TAX_INFORMATION_TYPE = "company_tax_information";

export type CompanyTaxCountrySource = "internal" | "existing";

export type CompanyTaxShopifyMapping =
  | "tax_registration_id"
  | "company_id"
  | "company_metafield"
  | "customer_note"
  | "none";

export type CompanyTaxCustomFieldType = "text" | "textarea" | "number";

export type CompanyTaxCustomField = {
  id: string;
  label: string;
  key: string;
  type: CompanyTaxCustomFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  textFormat?: string;
  shopifyMapping: CompanyTaxShopifyMapping;
  metafieldNamespace?: string;
  metafieldKey?: string;
  /** Stable key for Settings → Translations (custom_field_…). */
  translationKey?: string;
};

export type CompanyTaxCountryConfig = {
  countryCode: string;
  fields: CompanyTaxCustomField[];
};

export type CompanyTaxAddressSettings = {
  /**
   * ON: Address Line 1/2, City, Postal Code + Country.
   * OFF: Country only (still drives matching tax fields).
   */
  enabled: boolean;
  /**
   * Country is always rendered inside this element (`internal`).
   * Kept for backward-compatible saved configs.
   */
  countrySource: CompanyTaxCountrySource;
  showAllCountries?: boolean;
};

export type CompanyTaxInformationConfig = {
  address: CompanyTaxAddressSettings;
  /** ON: render Company name inside this element (required for approve). */
  showCompany: boolean;
  countries: CompanyTaxCountryConfig[];
};

export function isCompanyTaxInformationType(raw: unknown): boolean {
  return (
    String(raw ?? "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_") === COMPANY_TAX_INFORMATION_TYPE
  );
}

function newStableId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return `cti${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function sanitizeInternalKey(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

export function deriveInternalKeyFromLabel(label: unknown): string {
  const fromLabel = sanitizeInternalKey(label);
  return fromLabel || "field";
}

export function normalizeCountryCode(raw: unknown): string {
  const code = String(raw ?? "")
    .trim()
    .toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "";
}

const VALID_FIELD_TYPES = new Set<CompanyTaxCustomFieldType>(["text", "textarea", "number"]);
const VALID_MAPPINGS = new Set<CompanyTaxShopifyMapping>([
  "tax_registration_id",
  "company_id",
  "company_metafield",
  "customer_note",
  "none",
]);

export function createDefaultCompanyTaxInformationConfig(): CompanyTaxInformationConfig {
  return {
    address: {
      enabled: true,
      countrySource: "internal",
      showAllCountries: false,
    },
    showCompany: true,
    countries: [],
  };
}

export function createEmptyCompanyTaxCustomField(label = "Custom field"): CompanyTaxCustomField {
  const id = newStableId();
  return {
    id,
    label,
    key: deriveInternalKeyFromLabel(label),
    type: "text",
    required: false,
    placeholder: "",
    helpText: "",
    textFormat: "text",
    shopifyMapping: "none",
    metafieldNamespace: "custom",
    metafieldKey: deriveInternalKeyFromLabel(label),
    translationKey: ctiNestedFieldTranslationKey({ id }),
  };
}

function sanitizeCustomField(raw: unknown, preserveId?: string): CompanyTaxCustomField | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const label = typeof o.label === "string" && o.label.trim() ? o.label.trim() : "Custom field";
  const existingId = typeof o.id === "string" ? o.id.trim() : "";
  const id = existingId || preserveId || newStableId();
  const keyRaw = sanitizeInternalKey(o.key) || deriveInternalKeyFromLabel(label);
  const type = VALID_FIELD_TYPES.has(o.type as CompanyTaxCustomFieldType)
    ? (o.type as CompanyTaxCustomFieldType)
    : "text";
  const shopifyMapping = VALID_MAPPINGS.has(o.shopifyMapping as CompanyTaxShopifyMapping)
    ? (o.shopifyMapping as CompanyTaxShopifyMapping)
    : "none";
  const metafieldNamespace =
    typeof o.metafieldNamespace === "string" && o.metafieldNamespace.trim()
      ? o.metafieldNamespace.trim().slice(0, 64)
      : "custom";
  const metafieldKey =
    sanitizeInternalKey(o.metafieldKey) || keyRaw;
  const translationKey = ctiNestedFieldTranslationKey({ id, translationKey: o.translationKey });

  return {
    id,
    label,
    key: keyRaw,
    type,
    required: o.required === true,
    placeholder: typeof o.placeholder === "string" ? o.placeholder : "",
    helpText: typeof o.helpText === "string" ? o.helpText : "",
    textFormat: type === "number" ? "numbers" : normalizeTextFormat(o.textFormat),
    shopifyMapping,
    metafieldNamespace,
    metafieldKey,
    translationKey,
  };
}

function sanitizeCountryConfig(raw: unknown): CompanyTaxCountryConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const countryCode = normalizeCountryCode(o.countryCode);
  if (!countryCode) return null;
  const fieldsRaw = Array.isArray(o.fields) ? o.fields : [];
  const fields: CompanyTaxCustomField[] = [];
  const seenKeys = new Set<string>();
  const seenUniqueMappings = new Set<CompanyTaxShopifyMapping>();
  for (const fr of fieldsRaw) {
    const field = sanitizeCustomField(fr);
    if (!field) continue;
    let key = field.key;
    if (seenKeys.has(key)) {
      let n = 2;
      while (seenKeys.has(`${key}_${n}`)) n += 1;
      key = `${key}_${n}`;
    }
    seenKeys.add(key);
    let shopifyMapping = field.shopifyMapping;
    if (COMPANY_TAX_UNIQUE_SHOPIFY_MAPPINGS.has(shopifyMapping)) {
      if (seenUniqueMappings.has(shopifyMapping)) {
        shopifyMapping = "none";
      } else {
        seenUniqueMappings.add(shopifyMapping);
      }
    }
    fields.push({ ...field, key, shopifyMapping });
  }
  return { countryCode, fields };
}

/** Validate / normalize nested config for Form Builder persist. */
export function sanitizeCompanyTaxInformationConfig(raw: unknown): CompanyTaxInformationConfig {
  const base = createDefaultCompanyTaxInformationConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const o = raw as Record<string, unknown>;

  const addressRaw =
    o.address && typeof o.address === "object" && !Array.isArray(o.address)
      ? (o.address as Record<string, unknown>)
      : {};
  const addressEnabled = addressRaw.enabled !== false && addressRaw.enabled !== 0;
  // Default ON so company registrations can be approved without a separate Company field.
  const showCompany = o.showCompany !== false && o.showCompany !== 0;

  const countriesRaw = Array.isArray(o.countries) ? o.countries : [];
  const countries: CompanyTaxCountryConfig[] = [];
  const seenCountries = new Set<string>();
  for (const cr of countriesRaw) {
    const country = sanitizeCountryConfig(cr);
    if (!country || seenCountries.has(country.countryCode)) continue;
    seenCountries.add(country.countryCode);
    countries.push(country);
  }

  return {
    address: {
      enabled: addressEnabled,
      // Country selector always lives inside CTI (ON = address+country, OFF = country only).
      countrySource: "internal",
      showAllCountries: addressRaw.showAllCountries === true,
    },
    showCompany,
    countries,
  };
}

/** Stable FormData / customData key for a per-country custom field. */
export function getCompanyTaxFieldSubmitName(fieldKey: string, countryCode: string): string {
  const key = sanitizeInternalKey(fieldKey) || "field";
  const cc = normalizeCountryCode(countryCode).toLowerCase() || "xx";
  return `cti_${key}_${cc}`;
}

export function findCompanyTaxConfigInFields(fields: unknown): CompanyTaxInformationConfig | null {
  if (!Array.isArray(fields)) return null;
  for (const raw of fields) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    if (!isCompanyTaxInformationType(o.type)) continue;
    if (o.enabled === false || o.enabled === 0 || o.enabled === "false") continue;
    return sanitizeCompanyTaxInformationConfig(o.companyTaxInformation ?? o);
  }
  return null;
}

export function getCompanyTaxFieldsForCountry(
  config: CompanyTaxInformationConfig,
  countryCode: string,
): CompanyTaxCustomField[] {
  const cc = normalizeCountryCode(countryCode);
  if (!cc) return [];
  const row = config.countries.find((c) => c.countryCode === cc);
  return row?.fields ?? [];
}

/**
 * Apply submitted CTI values into customData (mutate).
 * - Country always from CTI country selector
 * - When Show Address ON → address / address2 / city / zipCode
 * - Mapped tax registration → taxId (existing taxRegistrationId path)
 * - Custom values → cti_* keys only for the selected country
 */
export function applyCompanyTaxSubmissionToCustomData(
  customData: Record<string, unknown>,
  config: CompanyTaxInformationConfig,
  input: {
    country: string;
    address1?: string;
    address2?: string;
    city?: string;
    zipCode?: string;
    /** Map of submitName → value for all cti_* fields present in the request. */
    ctiValues: Record<string, string>;
  },
): void {
  const country = normalizeCountryCode(input.country);
  // Country always comes from the CTI country selector.
  if (country) customData.country = country;
  if (config.address.enabled) {
    if (input.address1?.trim()) customData.address = input.address1.trim();
    if (input.address2?.trim()) customData.address2 = input.address2.trim();
    if (input.city?.trim()) customData.city = input.city.trim();
    if (input.zipCode?.trim()) customData.zipCode = input.zipCode.trim();
  }

  // Drop any previously stored CTI keys that don't match selected country.
  for (const key of Object.keys(customData)) {
    if (key.startsWith("cti_")) delete customData[key];
  }

  if (!country) return;
  const fields = getCompanyTaxFieldsForCountry(config, country);
  for (const field of fields) {
    const submitName = getCompanyTaxFieldSubmitName(field.key, country);
    const value = String(input.ctiValues[submitName] ?? "").trim();
    if (!value) continue;
    customData[submitName] = value;
    if (field.shopifyMapping === "tax_registration_id") {
      customData.taxId = value;
    }
    if (field.shopifyMapping === "company_id") {
      customData.companyId = value;
    }
  }
}

export const COMPANY_TAX_UNIQUE_SHOPIFY_MAPPINGS = new Set<CompanyTaxShopifyMapping>([
  "tax_registration_id",
  "company_id",
]);

export const COMPANY_TAX_SHOPIFY_MAPPING_OPTIONS: {
  label: string;
  value: CompanyTaxShopifyMapping;
}[] = [
  { label: "None", value: "none" },
  { label: "Customer note", value: "customer_note" },
  { label: "Tax Registration ID", value: "tax_registration_id" },
  { label: "Company ID", value: "company_id" },
  { label: "Company Metafield", value: "company_metafield" },
];

/** Labels for app customer detail / exports (all nested CTI fields). */
export function collectCompanyTaxCustomDataLabels(
  config: CompanyTaxInformationConfig,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const country of config.countries) {
    for (const field of country.fields) {
      const submitName = getCompanyTaxFieldSubmitName(field.key, country.countryCode);
      const base = field.label?.trim() || field.key || submitName;
      map[submitName] = `${base} (${country.countryCode})`;
    }
  }
  return map;
}

/** customData keys that should sync into Shopify customer notes. */
export function collectCompanyTaxNoteEligibleKeys(
  config: CompanyTaxInformationConfig,
): string[] {
  const keys: string[] = [];
  for (const country of config.countries) {
    for (const field of country.fields) {
      if (field.shopifyMapping !== "customer_note") continue;
      keys.push(getCompanyTaxFieldSubmitName(field.key, country.countryCode));
    }
  }
  return keys;
}

export const COMPANY_TAX_FIELD_TYPE_OPTIONS: {
  label: string;
  value: CompanyTaxCustomFieldType;
}[] = [
  { label: "Text", value: "text" },
  { label: "Text area", value: "textarea" },
  { label: "Number", value: "number" },
];
