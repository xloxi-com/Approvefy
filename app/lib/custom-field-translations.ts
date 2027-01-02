/**
 * Custom form-field translation keys (client + server safe).
 * Built-in fields use fixed keys (first_name, email, …). Custom fields get a
 * stable `translationKey` (custom_field_…) persisted on the field JSON.
 */

import { planOptionIdentityRepairs } from "./translation-option-identity";

/** Field types that already have fixed keys in DEFAULT_TRANSLATIONS_EN. */
export const BUILTIN_TRANSLATION_FIELD_TYPES = new Set([
  "first_name",
  "last_name",
  "email",
  "password",
  "phone",
  "company",
  "company_id",
  "tax_id",
  "address",
  "address2",
  "city",
  "state",
  "zip_code",
  "country",
  "newsletter",
]);

export type CustomFieldTranslationEntry = {
  key: string;
  label: string;
  helpKey?: string;
  helpText?: string;
  placeholderKey?: string;
  placeholder?: string;
};

function normalizeFieldType(raw: unknown): string {
  const key = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (key === "address_2" || key === "address_line_2" || key === "address_line2") return "address2";
  if (key === "state_province" || key === "province") return "state";
  if (key === "zip" || key === "postal_code" || key === "postcode") return "zip_code";
  return key;
}

export function isCustomTranslatableFieldType(type: unknown): boolean {
  const t = normalizeFieldType(type);
  if (!t || t === "heading") return false;
  return !BUILTIN_TRANSLATION_FIELD_TYPES.has(t);
}

/** Headings are display content with a stable custom_field_* key, not submit fields. */
export function isHeadingTranslationFieldType(type: unknown): boolean {
  return normalizeFieldType(type) === "heading";
}

export function fieldNeedsPersistedTranslationKey(type: unknown): boolean {
  return isCustomTranslatableFieldType(type) || isHeadingTranslationFieldType(type);
}

export function newCustomFieldTranslationKey(): string {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `custom_field_${id}`;
}

export function isCustomFieldTranslationKey(key: string): boolean {
  return /^custom_field_[a-z0-9]+$/i.test(String(key || "").trim());
}

/**
 * Deterministic custom_field_* key from a stable seed (sortKey / id / formId).
 * Used for identity repair and Form Builder persistence — never during Settings load alone.
 */
export function deterministicCustomFieldTranslationKey(seed: string): string {
  const s = String(seed || "").trim() || "field";
  let h1 = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h1 ^= s.charCodeAt(i);
    h1 = Math.imul(h1, 16777619);
  }
  let h2 = 0;
  for (let i = 0; i < s.length; i++) {
    h2 = (Math.imul(h2, 31) + s.charCodeAt(i)) >>> 0;
  }
  const body = `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(4, "0")}`;
  return `custom_field_${body.slice(0, 12)}`;
}

export type CustomFieldIdentityIssue = {
  index: number;
  label: string;
  kind: "missing" | "duplicate" | "invalid" | "option" | "nested";
  previousKey: string | null;
  proposedKey: string;
};

type IdentityFieldShape = {
  type?: unknown;
  label?: unknown;
  translationKey?: unknown;
  sortKey?: unknown;
  id?: unknown;
  enabled?: unknown;
  options?: unknown;
  companyTaxInformation?: unknown;
  countries?: unknown;
};

function fieldIdentitySeed(
  field: IdentityFieldShape,
  index: number,
  formId: string,
  disambiguator = "",
): string {
  const sortKey = String(field.sortKey ?? "").trim();
  const id = String(field.id ?? "").trim();
  const type = String(field.type ?? "")
    .trim()
    .toLowerCase();
  const parts = [formId || "form", sortKey || id || `idx${index}`, type || "custom"];
  if (disambiguator) parts.push(disambiguator);
  return parts.join("|");
}

/**
 * Plan unique, deterministic translation identities for custom fields.
 * Does not write to the database — callers persist via Form Builder Save or repair action.
 * Duplicate keys: first occurrence keeps the key; later fields get a new deterministic key
 * (existing translations stay on the original key — never copied into unrelated fields).
 */
export function planCustomFieldIdentityRepairs<T extends IdentityFieldShape>(
  fields: T[],
  opts?: { formId?: string },
): { fields: T[]; issues: CustomFieldIdentityIssue[]; changed: boolean } {
  if (!Array.isArray(fields)) return { fields: [], issues: [], changed: false };
  const formId = String(opts?.formId ?? "").trim();
  const issues: CustomFieldIdentityIssue[] = [];
  const seen = new Set<string>();
  let seenPrimaryCountry = false;
  let changed = false;

  const nextFields = fields.map((field, index) => {
    const type = normalizeFieldType(field.type);

    // Nested Company Tax Information fields (even when the parent isn't a "custom" type key).
    if (type === "company_tax_information") {
      const repairedNested = repairNestedCtiIdentities(field, formId, index, seen, issues);
      if (repairedNested.changed) {
        changed = true;
        return repairedNested.field;
      }
      return field;
    }

    const isSecondaryCountry = type === "country" && seenPrimaryCountry;
    if (type === "country" && !seenPrimaryCountry) {
      seenPrimaryCountry = true;
    }

    if (
      !isCustomTranslatableFieldType(field.type) &&
      !isHeadingTranslationFieldType(field.type) &&
      !isSecondaryCountry
    ) {
      if (field.translationKey != null) {
        const cleaned = { ...field } as T & { translationKey?: string };
        delete cleaned.translationKey;
        changed = true;
        return cleaned;
      }
      return field;
    }

    const label =
      typeof field.label === "string" && field.label.trim() ? field.label.trim() : "Custom field";
    const raw = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
    const valid = raw && isCustomFieldTranslationKey(raw) ? raw : "";

    let nextField: T = field;
    let fieldKey = valid;

    if (valid && !seen.has(valid)) {
      seen.add(valid);
    } else {
      let kind: CustomFieldIdentityIssue["kind"] = "missing";
      if (raw && !valid) kind = "invalid";
      else if (valid && seen.has(valid)) kind = "duplicate";

      let proposed = "";
      let attempt = 0;
      do {
        const seed = fieldIdentitySeed(
          field,
          index,
          formId,
          kind === "duplicate" || attempt > 0 ? `r${index}x${attempt}` : "",
        );
        proposed = deterministicCustomFieldTranslationKey(seed);
        attempt += 1;
      } while (seen.has(proposed) && attempt < 16);
      if (seen.has(proposed)) {
        proposed = deterministicCustomFieldTranslationKey(
          seedFallback(formId, index) + `|x${attempt}`,
        );
      }
      seen.add(proposed);
      fieldKey = proposed;
      issues.push({
        index,
        label,
        kind,
        previousKey: raw || null,
        proposedKey: proposed,
      });
      changed = true;
      nextField = { ...field, translationKey: proposed };
    }

    if (
      type === "select" ||
      type === "radio" ||
      type === "checkbox" ||
      type === "dropdown"
    ) {
      const optPlan = planOptionIdentityRepairs(nextField.options, {
        fieldKey: fieldKey || `idx${index}`,
        formId,
        fieldIndex: index,
      });
      if (optPlan.changed) {
        changed = true;
        nextField = { ...nextField, options: optPlan.options };
        if (optPlan.issueCount > 0) {
          issues.push({
            index,
            label: `${label} · options`,
            kind: "option",
            previousKey: null,
            proposedKey: fieldKey || "",
          });
        }
      }
    }

    return nextField;
  });

  return { fields: nextFields, issues, changed };
}

function repairNestedCtiIdentities<T extends IdentityFieldShape>(
  field: T,
  formId: string,
  parentIndex: number,
  seen: Set<string>,
  issues: CustomFieldIdentityIssue[],
): { field: T; changed: boolean } {
  const cfgRaw =
    field.companyTaxInformation &&
    typeof field.companyTaxInformation === "object" &&
    !Array.isArray(field.companyTaxInformation)
      ? (field.companyTaxInformation as Record<string, unknown>)
      : (field as Record<string, unknown>);
  const countries = Array.isArray(cfgRaw.countries) ? cfgRaw.countries : null;
  if (!countries) return { field, changed: false };

  let changed = false;
  const nextCountries = countries.map((cr, countryIndex) => {
    if (!cr || typeof cr !== "object" || Array.isArray(cr)) return cr;
    const country = cr as Record<string, unknown>;
    const nestedFields = Array.isArray(country.fields) ? country.fields : null;
    if (!nestedFields) return cr;
    const countryCode = String(country.countryCode ?? country.code ?? countryIndex);
    const nextNested = nestedFields.map((nf, nestedIndex) => {
      if (!nf || typeof nf !== "object" || Array.isArray(nf)) return nf;
      const nested = nf as Record<string, unknown>;
      const label =
        typeof nested.label === "string" && nested.label.trim()
          ? nested.label.trim()
          : "Custom field";
      const existingTk =
        typeof nested.translationKey === "string" ? nested.translationKey.trim() : "";
      const existingId = String(nested.id ?? "")
        .replace(/[^a-z0-9]/gi, "")
        .slice(0, 16);
      let tk = existingTk && isCustomFieldTranslationKey(existingTk) ? existingTk : "";
      if (tk && !seen.has(tk)) {
        seen.add(tk);
        return nested;
      }
      if (!tk && existingId) {
        const fromId = ctiNestedFieldTranslationKey({ id: existingId });
        if (fromId && !seen.has(fromId)) {
          seen.add(fromId);
          if (existingTk !== fromId) {
            changed = true;
            issues.push({
              index: parentIndex,
              label: `${label} (CTI)`,
              kind: existingTk ? "invalid" : "nested",
              previousKey: existingTk || null,
              proposedKey: fromId,
            });
            return { ...nested, translationKey: fromId };
          }
          return nested;
        }
        tk = fromId;
      }
      let proposed = "";
      let attempt = 0;
      do {
        proposed = deterministicCustomFieldTranslationKey(
          `${formId}|cti|${countryCode}|${nestedIndex}|${existingId || label}|a${attempt}`,
        );
        attempt += 1;
      } while (seen.has(proposed) && attempt < 16);
      seen.add(proposed);
      changed = true;
      issues.push({
        index: parentIndex,
        label: `${label} (CTI)`,
        kind: tk && seen.has(tk) ? "duplicate" : "nested",
        previousKey: existingTk || null,
        proposedKey: proposed,
      });
      return {
        ...nested,
        id: existingId || proposed.replace(/^custom_field_/i, "").slice(0, 16),
        translationKey: proposed,
      };
    });
    return { ...country, fields: nextNested };
  });

  if (!changed) return { field, changed: false };
  if (
    field.companyTaxInformation &&
    typeof field.companyTaxInformation === "object" &&
    !Array.isArray(field.companyTaxInformation)
  ) {
    return {
      field: {
        ...field,
        companyTaxInformation: { ...(field.companyTaxInformation as object), countries: nextCountries },
      },
      changed: true,
    };
  }
  return { field: { ...field, countries: nextCountries }, changed: true };
}

function seedFallback(formId: string, index: number): string {
  return `${formId}|fallback|${index}`;
}

/**
 * Stable translation key for nested Company Tax Information fields.
 * Uses persisted translationKey when present; otherwise derives from field id
 * (deterministic — never mint a random key during discovery/read paths).
 * Returns "" when neither a valid key nor id exists (caller should skip or assign on Form Builder save).
 */
export function ctiNestedFieldTranslationKey(field: {
  id?: unknown;
  translationKey?: unknown;
}): string {
  const existing = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (existing && isCustomFieldTranslationKey(existing)) return existing;
  const id = String(field.id ?? "")
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 16);
  if (id) return `custom_field_cti${id}`;
  return "";
}

/** Ensure a custom field has a stable translationKey (returns a shallow copy). */
export function ensureFieldTranslationKey<
  T extends { type?: unknown; translationKey?: unknown; sortKey?: unknown; id?: unknown },
>(field: T, opts?: { formId?: string; index?: number }): T & { translationKey?: string } {
  if (!fieldNeedsPersistedTranslationKey(field.type)) {
    const next = { ...field } as T & { translationKey?: string };
    delete next.translationKey;
    return next;
  }
  const existing = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (existing && isCustomFieldTranslationKey(existing)) {
    return { ...field, translationKey: existing };
  }
  const seed = fieldIdentitySeed(
    field,
    opts?.index ?? 0,
    String(opts?.formId ?? "").trim(),
  );
  const hasStable =
    String(field.sortKey ?? "").trim() || String(field.id ?? "").trim() || String(opts?.formId ?? "").trim();
  if (hasStable) {
    return { ...field, translationKey: deterministicCustomFieldTranslationKey(seed) };
  }
  return { ...field, translationKey: newCustomFieldTranslationKey() };
}

/**
 * Ensure every custom field has a unique translationKey across the form.
 * Prefers deterministic seeds (sortKey/id); collisions get a disambiguated deterministic key.
 */
export function ensureUniqueFieldTranslationKeys<
  T extends { type?: unknown; translationKey?: unknown; sortKey?: unknown; id?: unknown },
>(fields: T[], opts?: { formId?: string }): T[] {
  return planCustomFieldIdentityRepairs(fields, opts).fields;
}

/**
 * Storefront / registration submit name for a field.
 * Custom fields prefer persistent `translationKey` (`custom_field_…`).
 * Legacy fallback: `custom_${labelSlug}_${index}` (enabled-list index).
 */
export function getCustomFieldSubmitName(
  field: { type?: unknown; label?: unknown; translationKey?: unknown },
  index: number,
): string | null {
  const tk = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (normalizeFieldType(field.type) === "country") {
    return tk && isCustomFieldTranslationKey(tk) ? tk : null;
  }
  if (!isCustomTranslatableFieldType(field.type)) return null;
  if (tk && isCustomFieldTranslationKey(tk)) return tk;
  const label = String(field.label ?? "").trim() || "field";
  const slug = label.toLowerCase().replace(/\s+/g, "_");
  return `custom_${slug}_${index}`;
}

/**
 * Duplicate a form field with fresh UI + translation + option identities.
 * Labels may stay identical; identities must not.
 */
export function duplicateCustomFormField<
  T extends {
    type?: unknown;
    translationKey?: unknown;
    sortKey?: unknown;
    options?: unknown;
    isDefault?: unknown;
  },
>(field: T, newSortKey: () => string): T {
  const base = { ...field, isDefault: undefined } as T & {
    translationKey?: string;
    sortKey?: string;
    options?: unknown;
  };
  delete base.isDefault;
  base.sortKey = newSortKey();
  if (
    fieldNeedsPersistedTranslationKey(base.type) ||
    normalizeFieldType(base.type) === "country"
  ) {
    base.translationKey = newCustomFieldTranslationKey();
  } else {
    delete base.translationKey;
  }
  if (Array.isArray(base.options)) {
    base.options = base.options.map((opt) => {
      if (typeof opt === "string") {
        return { id: newOptionIdLocal(), label: opt };
      }
      if (!opt || typeof opt !== "object" || Array.isArray(opt)) return opt;
      const o = opt as Record<string, unknown>;
      const text = String(o.label ?? o.text ?? o.value ?? "").trim();
      return { id: newOptionIdLocal(), label: text || "Option" };
    });
  }
  return base as T;
}

function newOptionIdLocal(): string {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return id;
}

export function collectCustomFieldTranslationEntries(
  fields: unknown[],
): CustomFieldTranslationEntry[] {
  const out: CustomFieldTranslationEntry[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(fields)) return out;

  const pushEntry = (
    key: string,
    label: string,
    helpText?: string,
    placeholder?: string,
  ) => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    const entry: CustomFieldTranslationEntry = { key, label };
    if (helpText) {
      entry.helpKey = `${key}_help`;
      entry.helpText = helpText;
    }
    if (placeholder) {
      entry.placeholderKey = `${key}_placeholder`;
      entry.placeholder = placeholder;
    }
    out.push(entry);
  };

  const uniqued = ensureUniqueFieldTranslationKeys(
    fields.filter((raw): raw is Record<string, unknown> => !!raw && typeof raw === "object" && !Array.isArray(raw)),
  );

  for (const f of uniqued) {
    const type = normalizeFieldType(f.type);

    if (
      isCustomTranslatableFieldType(f.type) ||
      (type === "country" &&
        typeof f.translationKey === "string" &&
        isCustomFieldTranslationKey(f.translationKey))
    ) {
      const key = typeof f.translationKey === "string" ? f.translationKey.trim() : "";
      const label =
        typeof f.label === "string" && f.label.trim() ? f.label.trim() : "Custom field";
      const helpText =
        typeof f.helpText === "string" && f.helpText.trim() ? f.helpText.trim() : "";
      const placeholder =
        typeof f.placeholder === "string" && f.placeholder.trim() ? f.placeholder.trim() : "";
      pushEntry(key, label, helpText || undefined, placeholder || undefined);
    }

    // Nested Company Tax Information country fields → Settings translations.
    if (type === "company_tax_information") {
      const cfgRaw =
        f.companyTaxInformation &&
        typeof f.companyTaxInformation === "object" &&
        !Array.isArray(f.companyTaxInformation)
          ? (f.companyTaxInformation as Record<string, unknown>)
          : f;
      const countries = Array.isArray(cfgRaw.countries) ? cfgRaw.countries : [];
      for (const cr of countries) {
        if (!cr || typeof cr !== "object" || Array.isArray(cr)) continue;
        const country = cr as Record<string, unknown>;
        const nestedFields = Array.isArray(country.fields) ? country.fields : [];
        for (const nf of nestedFields) {
          if (!nf || typeof nf !== "object" || Array.isArray(nf)) continue;
          const nested = nf as Record<string, unknown>;
          const tkRaw = ctiNestedFieldTranslationKey(nested);
          if (!tkRaw || seen.has(tkRaw)) continue;
          const label =
            typeof nested.label === "string" && nested.label.trim()
              ? nested.label.trim()
              : "Custom field";
          const helpText =
            typeof nested.helpText === "string" && nested.helpText.trim()
              ? nested.helpText.trim()
              : "";
          const placeholder =
            typeof nested.placeholder === "string" && nested.placeholder.trim()
              ? nested.placeholder.trim()
              : "";
          pushEntry(tkRaw, label, helpText || undefined, placeholder || undefined);
        }
      }
    }
  }
  return out;
}

/** English defaults map for Settings UI (key → English source string). */
export function customFieldEntriesToEnglishDefaults(
  entries: CustomFieldTranslationEntry[],
): Record<string, string> {
  const defaults: Record<string, string> = {};
  for (const e of entries) {
    defaults[e.key] = e.label;
    if (e.helpKey && e.helpText) defaults[e.helpKey] = e.helpText;
    if (e.placeholderKey && e.placeholder) defaults[e.placeholderKey] = e.placeholder;
  }
  return defaults;
}
