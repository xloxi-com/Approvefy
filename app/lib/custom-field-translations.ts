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

  for (const raw of fields) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    if (!isCustomTranslatableFieldType(f.type)) continue;
    const ensured = ensureFieldTranslationKey(f);
    const key = typeof ensured.translationKey === "string" ? ensured.translationKey : "";
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const label = typeof f.label === "string" && f.label.trim() ? f.label.trim() : "Custom field";
    const helpText = typeof f.helpText === "string" && f.helpText.trim() ? f.helpText.trim() : "";
    const placeholder =
      typeof f.placeholder === "string" && f.placeholder.trim() ? f.placeholder.trim() : "";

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
