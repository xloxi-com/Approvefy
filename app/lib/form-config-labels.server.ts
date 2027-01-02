/**
 * Build a map from customData key → display label using the same logic as the
 * registration form (app-embed.liquid getFieldName). Used to show real field
 * labels in "Other form fields" on the customer detail page.
 */

import prisma from "../db.server";
import {
  extractFormIdFromCustomData,
  extractFormTypeFromCustomData,
} from "./form-customer-tags";
import { optionsToPlainLabels } from "./translation-option-identity";
import { normalizeFormFieldType } from "./default-form-config";
import {
  collectCompanyTaxCustomDataLabels,
  collectCompanyTaxNoteEligibleKeys,
  getCompanyTaxFieldSubmitName,
  isCompanyTaxInformationType,
  normalizeCountryCode,
  sanitizeCompanyTaxInformationConfig,
} from "./company-tax-information";
import {
  getCustomFieldSubmitName,
  isCustomTranslatableFieldType,
} from "./custom-field-translations";

/** Field types synced to native Shopify customer/company fields — omit from customer Notes. */
export const SHOPIFY_NATIVE_REGISTRATION_FIELD_TYPES = new Set([
  "first_name",
  "last_name",
  "email",
  "phone",
  "company",
  "company_id",
  "tax_id",
  "company_tax_information",
  "password",
  "address",
  "address2",
  "zip_code",
  "city",
  "state",
  "country",
  "heading",
  "newsletter",
]);

/** Fallback when form config is unavailable: never duplicate these customData keys in Notes. */
export const SHOPIFY_NATIVE_CUSTOM_DATA_KEYS = new Set([
  "firstName",
  "lastName",
  "email",
  "phone",
  "company",
  "companyId",
  "company_id",
  "taxId",
  "tax_id",
  "password",
  "address",
  "address2",
  "address_2",
  "addressLine2",
  "address_line_2",
  "zipCode",
  "city",
  "state",
  "country",
]);

/**
 * customData keys that should appear in Shopify Notes (dropdown, radio, custom text, etc.).
 * Excludes phone, company, tax ID, and other native Shopify profile fields.
 */
export function buildNoteEligibleApiKeys(fields: FormFieldForLayout[]): Set<string> {
  const eligible = new Set<string>();
  const enabled = fields.filter((f) => f && f.enabled !== false);
  enabled.forEach((field, index) => {
    if (field.type === "heading" || field.type === "password") return;
    if (field.type === "newsletter") return;
    if (isCompanyTaxInformationType(field.type)) {
      const cfg = sanitizeCompanyTaxInformationConfig(
        (field as { companyTaxInformation?: unknown }).companyTaxInformation ?? field,
      );
      for (const key of collectCompanyTaxNoteEligibleKeys(cfg)) {
        eligible.add(key);
      }
      return;
    }
    if (SHOPIFY_NATIVE_REGISTRATION_FIELD_TYPES.has(field.type)) return;
    if (field.type === "file_upload") return;
    // Canonical / current submit name only — historical indexes may differ after reorder.
    eligible.add(getRegistrationInputName(field, index));
  });
  return eligible;
}

async function loadRegistrationFormFieldsByType(
  shop: string,
  formType: string | null | undefined,
): Promise<FormFieldForLayout[]> {
  const normalized = String(formType ?? "wholesale").trim().toLowerCase() || "wholesale";
  try {
    const config = (await prisma.formConfig.findFirst({
      where: { shop, formType: normalized },
      orderBy: { createdAt: "asc" },
      select: { fields: true },
    } as never)) as { fields?: unknown } | null;
    if (config?.fields && Array.isArray(config.fields)) {
      return config.fields as FormFieldForLayout[];
    }
  } catch {
    /* ignore */
  }
  return [];
}

async function loadRegistrationFormFieldsById(
  shop: string,
  formId: string | null | undefined,
): Promise<FormFieldForLayout[]> {
  const id = String(formId ?? "").trim();
  if (!id) return [];
  try {
    const config = (await prisma.formConfig.findFirst({
      where: { id, shop },
      select: { fields: true },
    } as never)) as { fields?: unknown } | null;
    if (config?.fields && Array.isArray(config.fields)) {
      return config.fields as FormFieldForLayout[];
    }
  } catch {
    /* ignore */
  }
  return [];
}

/** Form fields for a specific registration row (prefers `_approvefyFormId`, then `_approvefyFormType`). */
export async function getRegistrationFormFieldsForRegistration(
  shop: string,
  customData: unknown,
  admin?: AdminWithGraphql | null,
): Promise<FormFieldForLayout[]> {
  const formId = extractFormIdFromCustomData(customData);
  if (formId) {
    const byId = await loadRegistrationFormFieldsById(shop, formId);
    if (byId.length > 0) return byId;
  }
  const formType = extractFormTypeFromCustomData(customData) ?? "wholesale";
  const typedFields = await loadRegistrationFormFieldsByType(shop, formType);
  if (typedFields.length > 0) return typedFields;
  return getRegistrationFormFieldsForShopWithAdmin(shop, admin);
}

export async function getRegistrationFormFieldsForNote(
  shop: string,
  customData: unknown,
): Promise<FormFieldForLayout[]> {
  const formId = extractFormIdFromCustomData(customData);
  if (formId) {
    const byId = await loadRegistrationFormFieldsById(shop, formId);
    if (byId.length > 0) return byId;
  }
  const formType = extractFormTypeFromCustomData(customData) ?? "wholesale";
  const typedFields = await loadRegistrationFormFieldsByType(shop, formType);
  if (typedFields.length > 0) return typedFields;
  return [];
}

/** Mirrors `getFieldName` in extensions/registration-form/assets/registration-form.js */
const BACKEND_MAP: Record<string, string> = {
  first_name: "firstName",
  last_name: "lastName",
  email: "email",
  phone: "phone",
  company: "company",
  company_id: "companyId",
  tax_id: "taxId",
  password: "password",
  address: "address",
  address2: "address2",
  zip_code: "zipCode",
  city: "city",
  state: "state",
  country: "country",
};

/**
 * Same input name the storefront assigns for a field at its index in the **enabled** fields list
 * (including headings, which consume an index but do not submit a value).
 * Custom fields prefer persistent `translationKey` when present.
 */
export function getRegistrationInputName(
  field: { type: string; label?: string; translationKey?: string },
  index: number,
): string {
  const t = normalizeFormFieldType(field.type);
  if (t === "country") {
    const secondary = getCustomFieldSubmitName({ ...field, type: "country" }, index);
    if (secondary) return secondary;
    return "country";
  }
  if (t && BACKEND_MAP[t]) return BACKEND_MAP[t];
  if (isCustomTranslatableFieldType(t)) {
    const stable = getCustomFieldSubmitName({ ...field, type: t }, index);
    if (stable) return stable;
  }
  const label = (field.label && String(field.label).trim()) || "field";
  const slug = label.toLowerCase().replace(/\s+/g, "_");
  return `custom_${slug}_${index}`;
}

export interface FormFieldForLabels {
  type: string;
  label?: string;
  translationKey?: string;
  enabled?: boolean;
  companyTaxInformation?: unknown;
}

export interface FormFieldForLayout extends FormFieldForLabels {
  helpText?: string;
  options?: Array<string | { id?: string; label?: string; text?: string; value?: string }>;
  newsletterChannels?: unknown;
  newsletterChannelOrder?: unknown;
}

export type RegistrationDetailLayoutItem =
  | { kind: "heading"; label: string; helpText?: string }
  | {
      kind: "field";
      fieldType: string;
      label: string;
      helpText?: string;
      apiKey: string;
      options?: string[];
      newsletterChannels?: unknown;
      newsletterChannelOrder?: unknown;
    };

/**
 * Ordered layout for admin customer detail: only fields with "Show in form" enabled, same order as storefront.
 * Company Tax Information expands into a heading + nested CTI fields (submitted / customer-note).
 */
export function buildRegistrationAdminLayout(
  fields: FormFieldForLayout[],
  customData?: Record<string, unknown> | null,
): RegistrationDetailLayoutItem[] {
  if (!Array.isArray(fields) || fields.length === 0) return [];
  const enabled = fields.filter((f) => f && f.enabled !== false);
  const cd =
    customData && typeof customData === "object" && !Array.isArray(customData)
      ? customData
      : null;
  const selectedCountry = cd ? normalizeCountryCode(cd.country) : "";
  const out: RegistrationDetailLayoutItem[] = [];
  enabled.forEach((field, index) => {
    const label = (field.label && String(field.label).trim()) || "";
    if (field.type === "heading") {
      out.push({ kind: "heading", label: label || "Section", helpText: field.helpText });
      return;
    }

    if (isCompanyTaxInformationType(field.type)) {
      const cfg = sanitizeCompanyTaxInformationConfig(
        field.companyTaxInformation ?? field,
      );
      const nested: RegistrationDetailLayoutItem[] = [];

      if (cfg.showCompany !== false) {
        nested.push({
          kind: "field",
          fieldType: "company",
          label: "Company",
          apiKey: "company",
        });
      }

      if (cfg.address.enabled) {
        nested.push(
          { kind: "field", fieldType: "address", label: "Address Line 1", apiKey: "address" },
          { kind: "field", fieldType: "text", label: "Address Line 2", apiKey: "address2" },
          { kind: "field", fieldType: "city", label: "City", apiKey: "city" },
          { kind: "field", fieldType: "zip_code", label: "Postal Code", apiKey: "zipCode" },
        );
      }

      // Country always lives in CTI — show it in app Registration details.
      nested.push({
        kind: "field",
        fieldType: "country",
        label: "Country",
        apiKey: "country",
      });

      for (const country of cfg.countries) {
        for (const f of country.fields) {
          const apiKey = getCompanyTaxFieldSubmitName(f.key, country.countryCode);
          const hasValue = Boolean(String(cd?.[apiKey] ?? "").trim());
          const isCustomerNote = f.shopifyMapping === "customer_note";
          const matchesSelectedCountry =
            !selectedCountry || country.countryCode === selectedCountry;
          // Show submitted values always; customer-note fields for the selected country even if empty.
          if (!hasValue && !(isCustomerNote && matchesSelectedCountry)) continue;
          const fieldLabel = `${(f.label && String(f.label).trim()) || f.key} (${country.countryCode})`;
          nested.push({
            kind: "field",
            fieldType:
              f.type === "textarea" ? "textarea" : f.type === "number" ? "number" : "text",
            label: fieldLabel,
            apiKey,
          });
        }
      }

      out.push({
        kind: "heading",
        label: label || "Company Tax Information",
        helpText: field.helpText,
      });
      out.push(...nested);
      return;
    }

    // Avoid duplicate Company / primary Country / address rows when CTI already renders them.
    const normFieldType = normalizeFormFieldType(field.type);
    if (enabled.some((f) => isCompanyTaxInformationType(f.type))) {
      const ctiField = enabled.find((f) => isCompanyTaxInformationType(f.type));
      const ctiCfg = sanitizeCompanyTaxInformationConfig(
        ctiField?.companyTaxInformation ?? ctiField,
      );
      if (normFieldType === "country" && !field.translationKey) return;
      if (ctiCfg.showCompany !== false && normFieldType === "company") return;
      if (
        ctiCfg.address.enabled &&
        (normFieldType === "address" ||
          normFieldType === "address2" ||
          normFieldType === "city" ||
          normFieldType === "zip_code" ||
          normFieldType === "state")
      ) {
        return;
      }
    }

    const apiKey = getRegistrationInputName(field, index);
    const opts = Array.isArray(field.options)
      ? optionsToPlainLabels(field.options)
      : undefined;
    out.push({
      kind: "field",
      fieldType: normFieldType || field.type,
      label: label || apiKey,
      helpText: field.helpText,
      apiKey,
      options: opts && opts.length > 0 ? opts : undefined,
      newsletterChannels: field.newsletterChannels,
      newsletterChannelOrder: field.newsletterChannelOrder,
    });
    if (
      normFieldType === "address" &&
      !enabled.some((f) => normalizeFormFieldType(f.type) === "address2") &&
      Boolean(String(cd?.address2 ?? cd?.address_2 ?? "").trim())
    ) {
      out.push({
        kind: "field",
        fieldType: "address2",
        label: "Address Line 2",
        apiKey: "address2",
      });
    }
  });
  return out;
}

/** JSON note stored on Registration at submit — only custom / dropdown fields (not native profile or newsletter). */
export function buildRegistrationStoredNoteJson(
  fields: FormFieldForLayout[],
  customFields: Record<string, string>,
  extras?: { companyId?: string; taxId?: string },
): string | undefined {
  const eligible = buildNoteEligibleApiKeys(fields);
  const noteObj: Record<string, string> = {};
  for (const key of eligible) {
    const val = customFields[key];
    if (val != null && String(val).trim()) noteObj[key] = String(val);
  }
  const companyId = extras?.companyId?.trim();
  const taxId = extras?.taxId?.trim();
  if (companyId) noteObj.companyId = companyId;
  if (taxId) noteObj.taxId = taxId;
  if (Object.keys(noteObj).length === 0) return undefined;
  return JSON.stringify(noteObj);
}

/**
 * Returns a map from customData key (e.g. custom_field_*) to the form's label.
 * Does not invent current-index legacy aliases — reorder would mis-label historical keys.
 */
export function buildCustomDataLabels(fields: FormFieldForLabels[]): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(fields)) return map;
  const enabled = fields.filter((f) => f && f.enabled !== false);
  enabled.forEach((field, index) => {
    if (field.type === "heading") return;
    if (isCompanyTaxInformationType(field.type)) {
      Object.assign(
        map,
        collectCompanyTaxCustomDataLabels(
          sanitizeCompanyTaxInformationConfig(field.companyTaxInformation ?? field),
        ),
      );
      return;
    }
    const key = getRegistrationInputName(field, index);
    const label = (field.label && String(field.label).trim()) || key.replace(/_/g, " ");
    map[key] = label;
  });
  return map;
}

/** Admin API for metafield fallback when no form config in DB */
interface AdminWithGraphql {
  graphql: (query: string) => Promise<Response>;
}

/**
 * Per-shop cache for registration form fields. Read on every customer detail page,
 * customers list approve action, and CSV export. Fields only change when a merchant
 * saves the Form Builder, so a 60s TTL is safe and saves a DB hop on every page render.
 *
 * Cache is also bounded (LRU-ish by insertion order) so multi-shop deployments do not leak.
 */
const FORM_FIELDS_CACHE_TTL_MS = 60_000;
const FORM_FIELDS_CACHE_MAX = 200;
const formFieldsCache = new Map<string, { value: FormFieldForLayout[]; at: number }>();

/** Bust the cache after a Form Builder save. */
export function invalidateFormFieldsCache(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  formFieldsCache.delete(key);
}

/**
 * Raw registration form fields for a shop: default FormConfig in DB, else oldest, else app metafield.
 *
 * Single query with composite ordering (`isDefault` desc, `createdAt` asc) is cheaper than two
 * sequential round-trips for the same row set; @@index([shop, isDefault]) keeps it fast.
 */
export async function getRegistrationFormFieldsForShopWithAdmin(
  shop: string,
  admin?: AdminWithGraphql | null
): Promise<FormFieldForLayout[]> {
  const cacheKey = (shop || "").trim().toLowerCase();
  if (cacheKey) {
    const cached = formFieldsCache.get(cacheKey);
    if (cached && Date.now() - cached.at < FORM_FIELDS_CACHE_TTL_MS) {
      return cached.value;
    }
  }
  try {
    const config = (await prisma.formConfig.findFirst({
      where: { shop },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { fields: true },
    } as never)) as { fields?: unknown } | null;
    let configFields: FormFieldForLayout[] = [];
    if (config?.fields && Array.isArray(config.fields)) {
      configFields = config.fields as unknown as FormFieldForLayout[];
    }
    if (configFields.length === 0 && admin) {
      const res = await admin.graphql(
        `#graphql
        query getAppConfig {
          currentAppInstallation {
            metafield(namespace: "custom", key: "registration_form") { value }
          }
        }`
      );
      const metaData = await res.json();
      const configJson = (metaData as { data?: { currentAppInstallation?: { metafield?: { value?: string } } } })?.data?.currentAppInstallation?.metafield?.value;
      if (configJson) {
        try {
          const parsed = JSON.parse(configJson) as { fields?: FormFieldForLayout[] };
          if (Array.isArray(parsed.fields)) configFields = parsed.fields;
        } catch {
          /* ignore */
        }
      }
    }
    if (cacheKey) {
      formFieldsCache.set(cacheKey, { value: configFields, at: Date.now() });
      if (formFieldsCache.size > FORM_FIELDS_CACHE_MAX) {
        const oldest = formFieldsCache.keys().next().value;
        if (oldest != null) formFieldsCache.delete(oldest);
      }
    }
    return configFields;
  } catch {
    return [];
  }
}

/**
 * Load custom data labels for a shop: DB form config first, then app metafield fallback.
 * Pass admin to avoid duplicate auth when metafield fallback is needed.
 */
export async function getCustomDataLabelsForShopWithAdmin(
  shop: string,
  admin?: AdminWithGraphql | null
): Promise<Record<string, string>> {
  const configFields = await getRegistrationFormFieldsForShopWithAdmin(shop, admin);
  return buildCustomDataLabels(configFields);
}
