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
  asStringList,
  evaluateFieldValidation,
  fieldValidationForPersistence,
} from "./field-validation";
import {
  shouldRelaxAddressFieldRequired,
  validateInternationalPostalCode,
} from "./international-address";
import {
  buildTextFormatByFieldKey,
  getTextFormatErrorMessage,
  validateTextFormatValue,
} from "./text-format";
import {
  findCompanyTaxConfigInFields,
  getCompanyTaxFieldSubmitName,
  getCompanyTaxFieldsForCountry,
  normalizeCountryCode,
} from "./company-tax-information";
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
  /** Stable message id for localized display (see `test-registration-ui-i18n`). */
  code?: string;
  /** True when `message` is merchant-authored validation text. */
  custom?: boolean;
  /** Label for sub-fields that are not top-level form fields (company tax inputs). */
  fieldLabel?: string;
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
      const enabled = fieldStorefrontEnabled(field.enabled);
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
    if (type === "company_tax_information") {
      if (!isFieldApplicable(field, metas, valuesByFieldKey, visibility)) {
        for (const k of Object.keys(out)) {
          if (k.startsWith("cti_")) delete out[k];
        }
      }
      continue;
    }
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
  if (type === "company_tax_information") return "companyTaxInformation";
  if (type === "newsletter") {
    const tk = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
    if (tk && /^custom_field_[a-z0-9]+$/i.test(tk)) return tk;
    const label = String(field.label ?? "").trim() || "newsletter";
    const slug = label.toLowerCase().replace(/\s+/g, "_");
    return `custom_${slug}_${index}`;
  }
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
  const liquidFallback = `custom_${index}`;
  if (Object.prototype.hasOwnProperty.call(bag, submitName)) return bag[submitName];
  if (fieldKey && Object.prototype.hasOwnProperty.call(bag, fieldKey)) return bag[fieldKey];
  if (tk && Object.prototype.hasOwnProperty.call(bag, tk)) return bag[tk];
  if (Object.prototype.hasOwnProperty.call(bag, liquidFallback)) return bag[liquidFallback];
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
  /** How many checks actually ran, so summaries never report unevaluated categories as passed. */
  checks: {
    required: number;
    advanced: number;
    /** Applicable fields whose advanced checks were skipped because a required value was missing. */
    advancedBlocked: number;
  };
};

/**
 * Authoritative pure validation stage matching live registration semantics
 * (required, formats, advanced validation, conditional applicability, address/country).
 */
export function validateRegistrationSubmissionPure(
  fields: unknown[],
  values: RegistrationSubmissionValues,
  opts?: { allowPassword?: boolean; locale?: string },
): PureRegistrationValidationResult {
  const issues: RegistrationFieldIssue[] = [];
  const checks = { required: 0, advanced: 0, advancedBlocked: 0 };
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
  if (rawCountry) checks.advanced++;
  if (rawCountry && !resolvedCountry) {
    issues.push({
      field: "country",
      message: "Select a valid country.",
      code: "invalidCountry",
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
    checks.advanced++;
    const normSecondary = resolveCountryCode(rawSecondary);
    if (!normSecondary) {
      issues.push({
        field: sn,
        fieldKey: fk,
        message: "Select a valid country.",
        code: "invalidCountry",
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
  for (const [coreKey, isRequired] of Object.entries(coreReq)) {
    if (isRequired && (coreKey !== "password" || opts?.allowPassword !== false)) checks.required++;
  }
  if (email) checks.advanced++;
  if (phone) checks.advanced++;
  if (password && opts?.allowPassword !== false) checks.advanced++;
  if (coreReq.email && !email) {
    issues.push({
      field: "email",
      message: "Email is required.",
      code: "required",
      category: "required",
    });
  }
  if (coreReq.firstName && !firstName) {
    issues.push({
      field: "firstName",
      message: "First name is required.",
      code: "required",
      category: "required",
    });
  }
  if (coreReq.lastName && !lastName) {
    issues.push({
      field: "lastName",
      message: "Last name is required.",
      code: "required",
      category: "required",
    });
  }
  if (coreReq.phone && !phone) {
    issues.push({
      field: "phone",
      message: "Phone number is required.",
      code: "required",
      category: "required",
    });
  }
  if (coreReq.company && !company) {
    issues.push({
      field: "company",
      message: "Company is required.",
      code: "required",
      category: "required",
    });
  }
  if (coreReq.companyId && !companyId) {
    issues.push({
      field: "companyId",
      message: "Company ID is required.",
      code: "required",
      category: "required",
    });
  }
  if (coreReq.taxId && !taxId) {
    issues.push({
      field: "taxId",
      message: "Tax ID is required.",
      code: "required",
      category: "required",
    });
  }
  if (opts?.allowPassword !== false && coreReq.password && !password) {
    issues.push({
      field: "password",
      message: "Password is required.",
      code: "required",
      category: "required",
    });
  } else if (
    opts?.allowPassword !== false &&
    password &&
    (password.length < 8 || password.length > 256)
  ) {
    issues.push({
      field: "password",
      message: "Password must be between 8 and 256 characters.",
      code: "passwordLength",
      category: "format",
    });
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    issues.push({
      field: "email",
      message: "Enter a valid email address.",
      code: "invalidEmail",
      category: "format",
    });
  }
  if (phone) {
    const phoneError = validateStoredRegistrationPhone(phone);
    if (phoneError) {
      issues.push({
        field: "phone",
        message: phoneError,
        code: "invalidPhone",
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
    checks.advanced++;
    if (!validateTextFormatValue(trimmed, formatKey)) {
      issues.push({
        field: fieldKey,
        fieldKey: resolvedKeyForIssue,
        message: getTextFormatErrorMessage(formatKey),
        code: "textFormat",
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
    if (!type || type === "heading" || type === "company_tax_information") continue;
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
    const hasBuiltinTypeCheck =
      type === "zip_code" ||
      type === "number" ||
      type === "date" ||
      type === "url" ||
      type === "dropdown" ||
      type === "radio";
    if (!validation && !hasBuiltinTypeCheck && type !== "checkbox" && field.required !== true) continue;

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

    const isCoreField =
      type === "email" ||
      type === "first_name" ||
      type === "last_name" ||
      type === "phone" ||
      type === "company" ||
      type === "company_id" ||
      type === "tax_id" ||
      type === "password";
    const effectiveRequired =
      field.required === true && !shouldRelaxAddressFieldRequired(field, type, country);
    const hasAdvancedRules = Boolean(validation && validation.rules.length > 0);

    if (effectiveRequired && !isCoreField && type !== "checkbox") {
      checks.required++;
      let missing: boolean;
      if (type === "newsletter") {
        const rawStr = typeof rawVal === "string" ? rawVal.trim() : "";
        let hasChan = false;
        if (rawStr) {
          try {
            const parsed = JSON.parse(rawStr) as unknown;
            hasChan = Array.isArray(parsed)
              ? parsed.some((x) => String(x || "").trim() !== "")
              : rawStr !== "[]" && rawStr !== "false";
          } catch {
            hasChan = rawStr !== "false";
          }
        } else if (Array.isArray(rawVal)) {
          hasChan = rawVal.some((x) => String(x || "").trim() !== "");
        }
        missing = !hasChan;
      } else {
        missing =
          rawVal == null ||
          (typeof rawVal === "string" && !rawVal.trim()) ||
          (Array.isArray(rawVal) && rawVal.length === 0);
      }
      if (missing) {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: `${String(field.label || submitName)} is required.`,
          code: "required",
          category: "required",
        });
        if (hasAdvancedRules) checks.advancedBlocked++;
        continue;
      }
    }
    if (type === "checkbox" && (effectiveRequired || Number(field.minRequired) > 0)) {
      checks.required++;
    }

    const trimmedScalar =
      typeof rawVal === "string"
        ? rawVal.trim()
        : typeof rawVal === "number" || typeof rawVal === "boolean"
          ? String(rawVal)
          : "";
    if (trimmedScalar && hasBuiltinTypeCheck) checks.advanced++;

    if (trimmedScalar && type === "zip_code") {
      const zipCheck = validateInternationalPostalCode(trimmedScalar, country, opts?.locale);
      if (!zipCheck.ok) {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: zipCheck.message,
          code: "invalidPostalCode",
          category: "format",
        });
        continue;
      }
    }
    if (trimmedScalar && type === "number") {
      if (!/^-?\d+(?:\.\d+)?$/.test(trimmedScalar) || !Number.isFinite(Number(trimmedScalar))) {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: "Enter a valid number.",
          code: "invalidNumber",
          category: "format",
        });
        continue;
      }
    }
    if (trimmedScalar && type === "date") {
      const isoMatch = trimmedScalar.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
      const normalizedIso = isoMatch
        ? `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`
        : "";
      const dt = normalizedIso ? new Date(`${normalizedIso}T00:00:00Z`) : null;
      if (!dt || Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== normalizedIso) {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: "Enter a valid date (YYYY-MM-DD).",
          code: "invalidDate",
          category: "format",
        });
        continue;
      }
    }
    if (trimmedScalar && type === "url") {
      let validHttpUrl = false;
      try {
        const parsedUrl = new URL(trimmedScalar);
        const proto = parsedUrl.protocol.replace(/:$/, "").toLowerCase();
        validHttpUrl = proto === "http" || proto === "https";
      } catch {
        validHttpUrl = false;
      }
      if (!validHttpUrl) {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: "Enter a valid http:// or https:// URL.",
          code: "invalidUrl",
          category: "format",
        });
        continue;
      }
    }
    if (trimmedScalar && (type === "dropdown" || type === "radio") && Array.isArray(field.options) && field.options.length > 0) {
      const allowedOpts = new Set<string>();
      for (const opt of field.options) {
        if (typeof opt === "string") allowedOpts.add(opt.trim());
        else if (opt && typeof opt === "object") {
          const rec = opt as Record<string, unknown>;
          for (const k of ["id", "value", "label", "text"]) {
            if (typeof rec[k] === "string" && rec[k].trim()) allowedOpts.add(rec[k].trim());
          }
        }
      }
      if (allowedOpts.size > 0 && !allowedOpts.has(trimmedScalar)) {
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message: "Select a valid option.",
          code: "invalidOption",
          category: "option",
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
    const requiredIssue = result.ok
      ? undefined
      : result.issues.find((i) => i.category === "required");
    if (requiredIssue) {
      if (hasAdvancedRules) checks.advancedBlocked++;
      // Core fields already reported their own required issue above.
      const alreadyReported = issues.some(
        (i) =>
          i.category === "required" && (i.field === submitName || i.fieldKey === fieldKeyForIssue),
      );
      if (!alreadyReported) {
        const selectedCount = asStringList(rawVal).filter((s) => s.trim()).length;
        issues.push({
          field: submitName,
          fieldKey: fieldKeyForIssue,
          message:
            selectedCount === 0
              ? `${String(field.label || submitName)} is required.`
              : requiredIssue.message,
          code: selectedCount === 0 ? "required" : requiredIssue.code,
          custom: selectedCount === 0 ? false : requiredIssue.custom,
          ruleType: requiredIssue.ruleType,
          category: "required",
        });
      }
      continue;
    }
    if (hasAdvancedRules && (type === "checkbox" || trimmedScalar)) checks.advanced++;
    if (!result.ok) {
      issues.push({
        field: submitName,
        fieldKey: fieldKeyForIssue,
        message: result.issues[0]?.message || "Validation failed",
        code: result.issues[0]?.code,
        custom: result.issues[0]?.custom,
        ruleType: result.issues[0]?.ruleType,
        category: "validation",
      });
    }
  }

  const ctiFieldIdx = fields.findIndex((rf) => {
    if (!rf || typeof rf !== "object") return false;
    const o = rf as Record<string, unknown>;
    return normalizeFieldTypeKey(o.type) === "company_tax_information" && o.enabled !== false;
  });
  if (ctiFieldIdx >= 0) {
    const ctiRaw = fields[ctiFieldIdx] as Record<string, unknown>;
    const ctiKey = resolveFieldKey({
      type: "company_tax_information",
      sortKey: typeof ctiRaw.sortKey === "string" ? ctiRaw.sortKey : null,
      translationKey: typeof ctiRaw.translationKey === "string" ? ctiRaw.translationKey : null,
      label: typeof ctiRaw.label === "string" ? ctiRaw.label : null,
    });
    const ctiMeta = metas.find((m) => resolveFieldKey(m) === ctiKey);
    const ctiApplicable = ctiMeta
      ? isFieldApplicable(ctiMeta, metas, conditionalValues, visibilityMap)
      : true;
    const ctiConfig = ctiApplicable ? findCompanyTaxConfigInFields([ctiRaw]) : null;
    if (ctiConfig) {
      if (ctiConfig.address.enabled && zipCode) {
        checks.advanced++;
        const zipCheck = validateInternationalPostalCode(zipCode, country, opts?.locale);
        if (!zipCheck.ok && !issues.some((i) => i.field === "zipCode")) {
          issues.push({
            field: "zipCode",
            message: zipCheck.message,
            code: "invalidPostalCode",
            category: "format",
          });
        }
      }
      const cc = normalizeCountryCode(country);
      if (cc) {
        for (const subField of getCompanyTaxFieldsForCountry(ctiConfig, cc)) {
          if (!subField.required) continue;
          checks.required++;
          const subKey = getCompanyTaxFieldSubmitName(subField.key, cc);
          const subVal = customFields[subKey];
          if (!subVal || !String(subVal).trim()) {
            issues.push({
              field: subKey,
              fieldKey: subKey,
              message: `${subField.label || subKey} is required.`,
              code: "required",
              fieldLabel: subField.label || subKey,
              category: "required",
            });
          }
        }
      }
    }
  }

  const effectiveAddress2 = String(customFields.address2 || address2 || "").trim();
  const hasAnyAddressField = [address, effectiveAddress2, city, state, zipCode].some((v) => v !== "");
  if (hasAnyAddressField) checks.required++;
  if (hasAnyAddressField && !country) {
    issues.push({
      field: "country",
      message: "Country is required when address is provided.",
      code: "countryRequiredForAddress",
      category: "required",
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
    checks,
  };
}
