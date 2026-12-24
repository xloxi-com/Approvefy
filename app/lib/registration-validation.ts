/**
 * Pure registration validation helpers shared by live `api.register` and Test Registration Mode.
 * No Prisma, Shopify, email, Flow, or storage side effects.
 */

import { resolveCountryCode } from "./country-code";
import {
  buildConditionalValueMap,
  evaluateAllVisibility,
  isFieldApplicable,
  normalizeFieldTypeKey,
  resolveFieldKey,
  type ConditionalFieldMeta,
} from "./conditional-logic";
import { getCustomFieldSubmitName } from "./custom-field-translations";
import {
  evaluateFieldValidation,
  fieldValidationForPersistence,
} from "./field-validation";
import {
  isPostalCodeOptionalForCountry,
  isProvinceOptionalForCountry,
  validateInternationalPostalCode,
} from "./international-address";
import {
  buildTextFormatByFieldKey,
  getTextFormatErrorMessage,
  validateTextFormatValue,
} from "./text-format";
import { validateStoredRegistrationPhone } from "./registration-phone";

export type CoreFieldRequirements = {
  firstName: boolean;
  lastName: boolean;
  email: boolean;
  phone: boolean;
  company: boolean;
  companyId: boolean;
  taxId: boolean;
  password: boolean;
};

export type RegistrationFieldIssue = {
  field: string;
  fieldKey?: string;
  message: string;
  ruleType?: string;
  category:
    | "required"
    | "format"
    | "validation"
    | "conditional"
    | "option"
    | "address"
    | "config";
};

const BUILTIN_SKIP_STRIP = new Set([
  "email",
  "first_name",
  "last_name",
  "password",
  "heading",
  "company_tax_information",
]);

export function fieldStorefrontEnabled(raw: unknown): boolean {
  if (raw === false || raw === 0) return false;
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    if (s === "false" || s === "0" || s === "off" || s === "no") return false;
  }
  return true;
}

export function asConditionalFields(fields: unknown): ConditionalFieldMeta[] {
  if (!Array.isArray(fields)) return [];
  return fields.filter((f): f is ConditionalFieldMeta => Boolean(f && typeof f === "object"));
}

export function getCoreFieldRequirementsFromConfig(
  fields: unknown,
  valuesByFieldKey?: Record<string, unknown>,
): CoreFieldRequirements {
  const req: CoreFieldRequirements = {
    firstName: true,
    lastName: true,
    email: true,
    phone: false,
    company: false,
    companyId: false,
    taxId: false,
    password: false,
  };
  if (!Array.isArray(fields) || fields.length === 0) return req;

  const metas = asConditionalFields(fields);
  const visibility =
    valuesByFieldKey != null ? evaluateAllVisibility(metas, valuesByFieldKey) : null;

  const byType = new Map<string, ConditionalFieldMeta>();
  for (const field of metas) {
    const type = normalizeFieldTypeKey(field.type);
    if (!type) continue;
    if (!byType.has(type)) byType.set(type, field);
  }

  const resolveRequired = (types: string[], fallback: boolean): boolean => {
    for (const t of types) {
      const field = byType.get(t);
      if (!field) continue;
      const enabled = t === "password" ? true : fieldStorefrontEnabled(field.enabled);
      if (!enabled || field.required !== true) return false;
      if (visibility) {
        return isFieldApplicable(field, metas, valuesByFieldKey || {}, visibility);
      }
      return true;
    }
    return fallback;
  };

  req.firstName = resolveRequired(["first_name", "firstname"], true);
  req.lastName = resolveRequired(["last_name", "lastname"], true);
  req.email = resolveRequired(["email"], true);
  req.phone = resolveRequired(["phone"], false);
  req.company = resolveRequired(["company"], false);
  req.companyId = resolveRequired(["company_id"], false);
  req.taxId = resolveRequired(["tax_id"], false);
  req.password = resolveRequired(["password"], false);
  return req;
}

/** Drop customData keys belonging to conditionally hidden fields (ignore client forge). */
export function stripHiddenCustomFieldValues(
  fields: unknown,
  customFields: Record<string, string>,
  valuesByFieldKey: Record<string, unknown>,
): Record<string, string> {
  const metas = asConditionalFields(fields);
  const visibility = evaluateAllVisibility(metas, valuesByFieldKey);
  const out: Record<string, string> = { ...customFields };
  const fieldList = Array.isArray(fields) ? fields : [];
  for (let i = 0; i < metas.length; i++) {
    const field = metas[i];
    const type = normalizeFieldTypeKey(field.type);
    if (BUILTIN_SKIP_STRIP.has(type)) continue;
    if (isFieldApplicable(field, metas, valuesByFieldKey, visibility)) continue;
    const key = resolveFieldKey(field);
    const tk = String(field.translationKey || "").trim();
    const raw = fieldList[i];
    const submitName =
      raw && typeof raw === "object"
        ? resolveSubmitNameForRegistrationField(raw as Record<string, unknown>, i)
        : "";
    for (const k of Object.keys(out)) {
      if (k === key || k === tk || (submitName && k === submitName)) delete out[k];
    }
  }
  return out;
}

export function resolveSubmitNameForRegistrationField(
  field: Record<string, unknown>,
  index: number,
): string {
  const type = normalizeFieldTypeKey(field.type);
  if (type === "email") return "email";
  if (type === "first_name") return "firstName";
  if (type === "last_name") return "lastName";
  if (type === "phone") return "phone";
  if (type === "company") return "company";
  if (type === "company_id") return "companyId";
  if (type === "tax_id") return "taxId";
  if (type === "address") return "address";
  if (type === "address2") return "address2";
  if (type === "city") return "city";
  if (type === "state") return "state";
  if (type === "zip_code") return "zipCode";
  if (type === "country") {
    const secondary = getCustomFieldSubmitName(field, index);
    return secondary || "country";
  }
  if (type === "password") return "password";
  return (
    getCustomFieldSubmitName(field, index) ||
    resolveFieldKey({
      type,
      sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
      translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
      label: typeof field.label === "string" ? field.label : null,
    })
  );
}

/** Resolve a field value from submit-name or stable field-key aliases. */
export function lookupRegistrationFieldValue(
  field: Record<string, unknown>,
  index: number,
  bag: Record<string, unknown>,
): unknown {
  const submitName = resolveSubmitNameForRegistrationField(field, index);
  const type = normalizeFieldTypeKey(field.type);
  const fieldKey = resolveFieldKey({
    type,
    sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
    translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
    label: typeof field.label === "string" ? field.label : null,
  });
  const tk = String(field.translationKey || "").trim();
  if (Object.prototype.hasOwnProperty.call(bag, submitName)) return bag[submitName];
  if (fieldKey && Object.prototype.hasOwnProperty.call(bag, fieldKey)) return bag[fieldKey];
  if (tk && Object.prototype.hasOwnProperty.call(bag, tk)) return bag[tk];
  return undefined;
}

export type RegistrationSubmissionValues = {
  email?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  company?: string;
  companyId?: string;
  taxId?: string;
  password?: string;
  address?: string;
  address2?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
  customFields?: Record<string, string>;
};

export type PureRegistrationValidationResult = {
  ok: boolean;
  issues: RegistrationFieldIssue[];
  /** Values after hidden-field stripping (safe for simulated downstream checks). */
  applicableValues: Record<string, unknown>;
  visibility: Record<string, boolean>;
  coreRequirements: CoreFieldRequirements;
};

/**
 * Authoritative pure validation stage matching live registration semantics
 * (required, formats, advanced validation, conditional applicability, address/country).
 */
export function validateRegistrationSubmissionPure(
  fields: unknown[],
  values: RegistrationSubmissionValues,
  opts?: { allowPassword?: boolean },
): PureRegistrationValidationResult {
  const issues: RegistrationFieldIssue[] = [];
  const email = String(values.email || "").trim();
  const firstName = String(values.firstName || "").trim();
  const lastName = String(values.lastName || "").trim();
  const phone = String(values.phone || "").trim();
  const company = String(values.company || "").trim();
  const companyId = String(values.companyId || "").trim();
  const taxId = String(values.taxId || "").trim();
  const password = String(values.password || "");
  const address = String(values.address || "").trim();
  const address2 = String(values.address2 || "").trim();
  const city = String(values.city || "").trim();
  const state = String(values.state || "").trim();
  const zipCode = String(values.zipCode || "").trim();
  const rawCountry = String(values.country || "").trim();
  const resolvedCountry = rawCountry ? resolveCountryCode(rawCountry) : null;
  if (rawCountry && !resolvedCountry) {
    issues.push({
      field: "country",
      message: "Select a valid country.",
      category: "option",
    });
  }
  const country = resolvedCountry || rawCountry;
  let customFields: Record<string, string> = { ...(values.customFields || {}) };
  if (address2 && !customFields.address2) {
    customFields.address2 = address2;
  }

  for (let fi = 0; fi < fields.length; fi++) {
    const rf = fields[fi];
    if (!rf || typeof rf !== "object") continue;
    const fObj = rf as Record<string, unknown>;
    if (normalizeFieldTypeKey(fObj.type) !== "country") continue;
    const sn = resolveSubmitNameForRegistrationField(fObj, fi);
    if (sn === "country") continue;
    const fk = resolveFieldKey({
      type: "country",
      sortKey: typeof fObj.sortKey === "string" ? fObj.sortKey : null,
      translationKey: typeof fObj.translationKey === "string" ? fObj.translationKey : null,
      label: typeof fObj.label === "string" ? fObj.label : null,
    });
    const rawSecondary = String(customFields[sn] ?? (fk ? customFields[fk] : "") ?? "").trim();
    if (!rawSecondary) continue;
    const normSecondary = resolveCountryCode(rawSecondary);
    if (!normSecondary) {
      issues.push({
        field: sn,
        fieldKey: fk,
        message: "Select a valid country.",
        category: "option",
      });
    } else {
      customFields[sn] = normSecondary;
      if (fk && Object.prototype.hasOwnProperty.call(customFields, fk)) {
        customFields[fk] = normSecondary;
      }
    }
  }

  const payloadForConditions: Record<string, unknown> = {
    email,
    firstName,
    lastName,
    phone,
    company,
    companyId,
    taxId,
    password,
    address,
    address2: customFields.address2 || address2,
    city,
    state,
    zipCode,
    country,
    ...customFields,
  };

  const metas = asConditionalFields(fields);
  const conditionalValues = buildConditionalValueMap(metas, payloadForConditions);
  customFields = stripHiddenCustomFieldValues(fields, customFields, conditionalValues);

  const visibilityMap = evaluateAllVisibility(metas, conditionalValues);
  const visibility: Record<string, boolean> = {};
  for (const m of metas) {
    const key = resolveFieldKey(m);
    visibility[key] = visibilityMap.get(key) !== false;
  }

  const coreReq = getCoreFieldRequirementsFromConfig(fields, conditionalValues);
  if (coreReq.email && !email) {
    issues.push({
      field: "email",
      message: "Email is required.",
      category: "required",
    });
  }
  if (coreReq.firstName && !firstName) {
    issues.push({
      field: "firstName",
      message: "First name is required.",
      category: "required",
    });
  }
  if (coreReq.lastName && !lastName) {
    issues.push({
      field: "lastName",
      message: "Last name is required.",
      category: "required",
    });
  }
  if (coreReq.phone && !phone) {
    issues.push({
      field: "phone",
      message: "Phone number is required.",
      category: "required",
    });
  }
  if (coreReq.company && !company) {
    issues.push({
      field: "company",
      message: "Company is required.",
      category: "required",
    });
  }
  if (coreReq.companyId && !companyId) {
    issues.push({
      field: "companyId",
      message: "Company ID is required.",
      category: "required",
    });
  }
  if (coreReq.taxId && !taxId) {
    issues.push({
      field: "taxId",
      message: "Tax ID is required.",
      category: "required",
    });
  }
  if (opts?.allowPassword !== false && coreReq.password && !password) {
    issues.push({
      field: "password",
      message: "Password is required.",
      category: "required",
    });
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    issues.push({
      field: "email",
      message: "Enter a valid email address.",
      category: "format",
    });
  }
  if (phone) {
    const phoneError = validateStoredRegistrationPhone(phone);
    if (phoneError) {
      issues.push({
        field: "phone",
        message: phoneError,
        category: "format",
      });
    }
  }

  const textFormatByKey = buildTextFormatByFieldKey(fields);
  for (const [fieldKey, formatKey] of textFormatByKey) {
    let rawValue: unknown = customFields[fieldKey];
    let resolvedKeyForIssue = fieldKey;
    if (rawValue === undefined) {
      for (let fi = 0; fi < fields.length; fi++) {
        const rf = fields[fi];
        if (!rf || typeof rf !== "object") continue;
        const fObj = rf as Record<string, unknown>;
        if (resolveSubmitNameForRegistrationField(fObj, fi) === fieldKey) {
          rawValue = lookupRegistrationFieldValue(fObj, fi, customFields);
          resolvedKeyForIssue = resolveFieldKey({
            type: normalizeFieldTypeKey(fObj.type),
            sortKey: typeof fObj.sortKey === "string" ? fObj.sortKey : null,
            translationKey: typeof fObj.translationKey === "string" ? fObj.translationKey : null,
            label: typeof fObj.label === "string" ? fObj.label : null,
          });
          break;
        }
      }
    }
    if (typeof rawValue !== "string") continue;
    const trimmed = rawValue.trim();
    if (!trimmed) continue;
    if (!validateTextFormatValue(trimmed, formatKey)) {
      issues.push({
        field: fieldKey,
        fieldKey: resolvedKeyForIssue,
        message: getTextFormatErrorMessage(formatKey),
        category: "format",
      });
    }
  }

  const builtinSubmit: Record<string, unknown> = {
    email,
    firstName,
    lastName,
    phone,
    company,
    companyId,
    taxId,
    password,
    address,
    address2: customFields.address2 || address2,
    city,
    state,
    zipCode,
    country,
    ...customFields,
  };

  for (let fi = 0; fi < fields.length; fi++) {
    const rawField = fields[fi];
    if (!rawField || typeof rawField !== "object") continue;
    const field = rawField as Record<string, unknown>;
    const type = normalizeFieldTypeKey(field.type);
    const meta = metas.find(
      (m) =>
        resolveFieldKey(m) ===
        resolveFieldKey({
          type,
          sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
          translationKey:
            typeof field.translationKey === "string" ? field.translationKey : null,
          label: typeof field.label === "string" ? field.label : null,
        }),
    );
    const applicable = meta
      ? isFieldApplicable(meta, metas, conditionalValues, visibilityMap)
      : field.enabled !== false;
    if (!applicable) continue;

    const validation = fieldValidationForPersistence(field.validation);
    if (!validation && type !== "checkbox" && field.required !== true) continue;

    const submitName = resolveSubmitNameForRegistrationField(field, fi);
    const rawVal = lookupRegistrationFieldValue(field, fi, builtinSubmit);

    const fieldKeyForIssue =
      meta != null
        ? resolveFieldKey(meta)
        : resolveFieldKey({
            type,
            sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
            translationKey:
              typeof field.translationKey === "string" ? field.translationKey : null,
            label: typeof field.label === "string" ? field.label : null,
          });

    const effectiveRequired =
      field.required === true &&
      !(type === "zip_code" && isPostalCodeOptionalForCountry(country)) &&
      !(type === "state" && isProvinceOptionalForCountry(country));

    if (effectiveRequired) {
      const empty =
        rawVal == null ||
        (typeof rawVal === "string" && !rawVal.trim()) ||
        (Array.isArray(rawVal) && rawVal.length === 0);
      if (empty && type !== "checkbox") {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: `${String(field.label || submitName)} is required.`,
          category: "required",
        });
        continue;
      }
    }

    if (type === "zip_code" && typeof rawVal === "string" && rawVal.trim()) {
      const zipCheck = validateInternationalPostalCode(rawVal, country);
      if (!zipCheck.ok) {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: zipCheck.message,
          category: "format",
        });
        continue;
      }
    }

    if (!validation && type !== "checkbox") continue;

    const result = evaluateFieldValidation(validation, rawVal, {
      fieldType: type,
      required: effectiveRequired,
      textFormat: typeof field.textFormat === "string" ? field.textFormat : undefined,
      minRequired: typeof field.minRequired === "number" ? field.minRequired : undefined,
      options: Array.isArray(field.options) ? field.options : undefined,
      applicable: true,
    });
    if (!result.ok) {
      issues.push({
        field: submitName,
        fieldKey: fieldKeyForIssue,
        message: result.issues[0]?.message || "Validation failed",
        ruleType: result.issues[0]?.ruleType,
        category: "validation",
      });
    }
  }

  const effectiveAddress2 = String(customFields.address2 || address2 || "").trim();
  const hasAnyAddressField = [address, effectiveAddress2, city, state, zipCode].some((v) => v !== "");
  if (hasAnyAddressField && !country) {
    issues.push({
      field: "country",
      message: "Country is required when address is provided.",
      category: "address",
    });
  }

  return {
    ok: issues.length === 0,
    issues,
    applicableValues: {
      email,
      firstName,
      lastName,
      phone,
      company,
      companyId,
      taxId,
      address,
      ...(effectiveAddress2 ? { address2: effectiveAddress2 } : {}),
      city,
      state,
      zipCode,
      country,
      ...customFields,
    },
    visibility,
    coreRequirements: coreReq,
  };
}
