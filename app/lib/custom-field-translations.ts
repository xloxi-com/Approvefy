/**
 * Custom form-field translation keys (client + server safe).
 * Built-in fields use fixed keys (first_name, email, …). Custom fields get a
 * stable `translationKey` (custom_field_…) persisted on the field JSON.
 */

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
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

export function isCustomTranslatableFieldType(type: unknown): boolean {
  const t = normalizeFieldType(type);
  if (!t || t === "heading") return false;
  return !BUILTIN_TRANSLATION_FIELD_TYPES.has(t);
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
 * Stable translation key for nested Company Tax Information fields.
 * Uses persisted translationKey when present; otherwise derives from field id
 * so Settings search works before the next Form Builder save.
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
  return newCustomFieldTranslationKey();
}

/** Ensure a custom field has a stable translationKey (returns a shallow copy). */
export function ensureFieldTranslationKey<T extends { type?: unknown; translationKey?: unknown }>(
  field: T,
): T & { translationKey?: string } {
  if (!isCustomTranslatableFieldType(field.type)) {
    const next = { ...field } as T & { translationKey?: string };
    delete next.translationKey;
    return next;
  }
  const existing = typeof field.translationKey === "string" ? field.translationKey.trim() : "";
  if (existing && isCustomFieldTranslationKey(existing)) {
    return { ...field, translationKey: existing };
  }
  return { ...field, translationKey: newCustomFieldTranslationKey() };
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

  for (const raw of fields) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    const type = normalizeFieldType(f.type);

    if (isCustomTranslatableFieldType(f.type)) {
      const ensured = ensureFieldTranslationKey(f);
      const key = typeof ensured.translationKey === "string" ? ensured.translationKey : "";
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
