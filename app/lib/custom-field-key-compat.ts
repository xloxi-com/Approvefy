/**
 * Backward-compatible custom-field key resolution.
 *
 * New registrations store values under stable `custom_field_*` keys.
 * Legacy registrations used `custom_${labelSlug}_${index}` (enabled-list index
 * at submit time — which may no longer match the current form order).
 *
 * Rules:
 * - Prefer the canonical (stable) key when the key is present (including "").
 * - Never assume current field indexes match historical registration indexes.
 * - Unique-label slug fallback only when mapping is unambiguous.
 * - Never guess when identical labels make slug→field mapping ambiguous.
 * - Never delete legacy keys (hydration only adds canonical copies in memory).
 * - Intentionally empty canonical values must not restore outdated legacy values.
 */

import {
  getCustomFieldSubmitName,
  isCustomFieldTranslationKey,
  isCustomTranslatableFieldType,
} from "./custom-field-translations";

export type CompatFormField = {
  type?: unknown;
  label?: unknown;
  translationKey?: unknown;
  enabled?: unknown;
};

export type CustomFieldHydrateMeta = {
  /** Legacy keys copied onto a canonical key during this hydrate pass. */
  claimedLegacyKeys: Set<string>;
};

function hasOwnKey(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function trimStored(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value).trim();
  return "";
}

/** Legacy submit name helper (historical shape only — not a safe current-index resolver). */
export function legacyCustomFieldSubmitName(
  field: { label?: unknown },
  index: number,
): string {
  const label = String(field.label ?? "").trim() || "field";
  const slug = label.toLowerCase().replace(/\s+/g, "_");
  return `custom_${slug}_${index}`;
}

export function labelSlugForCompat(label: unknown): string {
  return (String(label ?? "").trim() || "field").toLowerCase().replace(/\s+/g, "_");
}

/** True for historical `custom_${slug}_${index}` keys (not stable custom_field_*). */
export function isUnresolvedLegacyCustomDataKey(key: string): boolean {
  const k = String(key || "").trim();
  if (!k || isCustomFieldTranslationKey(k)) return false;
  return /^custom_.+_\d+$/i.test(k);
}

/**
 * Canonical key aliases for export column identity.
 * Stable fields expose only the canonical key — current-index legacy is not an alias
 * because form reorder invalidates historical indexes.
 */
export function listCustomFieldKeyAliases(
  field: CompatFormField,
  index: number,
): string[] {
  if (!isCustomTranslatableFieldType(field.type)) return [];
  const primary = getCustomFieldSubmitName(field, index);
  if (!primary) return [];
  return [primary];
}

function listUniqueSlugLegacyCandidates(
  customData: Record<string, unknown>,
  slug: string,
  claimedLegacy: Set<string>,
): string[] {
  const prefix = `custom_${slug}_`;
  return Object.keys(customData).filter((k) => {
    if (!k.startsWith(prefix)) return false;
    if (isCustomFieldTranslationKey(k)) return false;
    if (!isUnresolvedLegacyCustomDataKey(k)) return false;
    if (claimedLegacy.has(k)) return false;
    return Boolean(trimStored(customData[k]));
  });
}

/**
 * Resolve stored value without mutating customData.
 * - If canonical key is present (even ""), that wins — no legacy restore.
 * - Otherwise unique-label slug fallback only (never current-index assumption).
 */
export function resolveCustomFieldStoredValue(
  customData: Record<string, unknown> | null | undefined,
  field: CompatFormField,
  index: number,
  fieldsForAmbiguity?: CompatFormField[],
): string {
  if (!customData || typeof customData !== "object") return "";
  if (!isCustomTranslatableFieldType(field.type)) return "";

  const primary = getCustomFieldSubmitName(field, index);
  if (!primary) return "";

  if (hasOwnKey(customData, primary)) {
    return trimStored(customData[primary]);
  }

  if (!isCustomFieldTranslationKey(primary)) return "";

  const enabled = (
    Array.isArray(fieldsForAmbiguity) ? fieldsForAmbiguity : [field]
  ).filter((f) => f && f.enabled !== false);

  const slug = labelSlugForCompat(field.label);
  const slugCount = enabled.filter(
    (f) => isCustomTranslatableFieldType(f.type) && labelSlugForCompat(f.label) === slug,
  ).length;
  if (slugCount !== 1) return "";

  const candidates = listUniqueSlugLegacyCandidates(customData, slug, new Set());
  if (candidates.length !== 1) return "";
  return trimStored(customData[candidates[0]]);
}

/**
 * In-memory, non-destructive hydrate for admin display / note building.
 * Does not write to the database. Original legacy keys are preserved.
 *
 * Intentionally empty canonical keys (key present, value "") are left alone.
 * Index-based legacy lookup is not used — reorder would map the wrong history.
 */
export function hydrateCustomDataAliasesOntoCanonicalKeys(
  customData: Record<string, unknown> | null | undefined,
  fields: CompatFormField[],
  meta?: CustomFieldHydrateMeta,
): Record<string, unknown> {
  const src: Record<string, unknown> =
    customData && typeof customData === "object" && !Array.isArray(customData)
      ? { ...customData }
      : {};

  const claimedLegacy = meta?.claimedLegacyKeys ?? new Set<string>();
  if (meta) meta.claimedLegacyKeys = claimedLegacy;

  if (!Array.isArray(fields) || fields.length === 0) return src;

  const enabled = fields.filter((f) => f && f.enabled !== false);

  const slugCounts = new Map<string, number>();
  enabled.forEach((field) => {
    if (!isCustomTranslatableFieldType(field.type)) return;
    const slug = labelSlugForCompat(field.label);
    slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
  });

  enabled.forEach((field, index) => {
    if (!isCustomTranslatableFieldType(field.type)) return;
    const primary = getCustomFieldSubmitName(field, index);
    if (!primary || !isCustomFieldTranslationKey(primary)) return;

    // Key present (including "") = intentional; do not restore outdated legacy.
    if (hasOwnKey(src, primary)) return;

    const slug = labelSlugForCompat(field.label);
    if ((slugCounts.get(slug) || 0) !== 1) return;

    const candidates = listUniqueSlugLegacyCandidates(src, slug, claimedLegacy);
    if (candidates.length !== 1) return;

    src[primary] = src[candidates[0]];
    claimedLegacy.add(candidates[0]);
  });

  return src;
}

/**
 * Collapse raw customData keys for CSV/export:
 * - Prefer canonical form-field keys.
 * - Map unambiguous unique-slug legacy keys onto canonical columns.
 * - Keep unresolved legacy / orphan keys as their own columns.
 */
export function collapseCustomDataKeysForExport(
  allKeys: string[],
  fields: CompatFormField[],
  isInternalKey?: (key: string) => boolean,
): string[] {
  const enabled = Array.isArray(fields) ? fields.filter((f) => f && f.enabled !== false) : [];
  const canonicalOrdered: string[] = [];
  const slugCounts = new Map<string, number>();

  enabled.forEach((field, index) => {
    if (!isCustomTranslatableFieldType(field.type)) return;
    const primary = getCustomFieldSubmitName(field, index);
    if (!primary) return;
    if (!canonicalOrdered.includes(primary)) canonicalOrdered.push(primary);
    if (isCustomFieldTranslationKey(primary)) {
      const slug = labelSlugForCompat(field.label);
      slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
    }
  });

  const keySet = new Set(allKeys.filter((k) => !(isInternalKey?.(k))));
  const result: string[] = [];
  const used = new Set<string>();

  for (const primary of canonicalOrdered) {
    const relatedLegacy: string[] = [];
    if (isCustomFieldTranslationKey(primary)) {
      const field = enabled.find((f, i) => getCustomFieldSubmitName(f, i) === primary);
      if (field) {
        const slug = labelSlugForCompat(field.label);
        if ((slugCounts.get(slug) || 0) === 1) {
          for (const k of keySet) {
            if (
              isUnresolvedLegacyCustomDataKey(k) &&
              k.startsWith(`custom_${slug}_`)
            ) {
              relatedLegacy.push(k);
            }
          }
        }
      }
    }

    if (keySet.has(primary) || relatedLegacy.length > 0) {
      result.push(primary);
      used.add(primary);
      for (const k of relatedLegacy) used.add(k);
    }
  }

  const leftovers = [...keySet].filter((k) => !used.has(k)).sort();
  return [...result, ...leftovers];
}

/**
 * Read a value for an export column key.
 * Present canonical keys (including "") win — never restore legacy over empty.
 */
export function resolveCustomDataValueForExportKey(
  customData: Record<string, unknown> | null | undefined,
  columnKey: string,
  fields: CompatFormField[],
): unknown {
  if (!customData || typeof customData !== "object") return undefined;

  if (hasOwnKey(customData, columnKey)) {
    return customData[columnKey];
  }

  const enabled = Array.isArray(fields) ? fields.filter((f) => f && f.enabled !== false) : [];
  for (let index = 0; index < enabled.length; index++) {
    const field = enabled[index];
    if (!isCustomTranslatableFieldType(field.type)) continue;
    const primary = getCustomFieldSubmitName(field, index);
    if (primary !== columnKey) continue;
    return resolveCustomFieldStoredValue(customData, field, index, enabled) || undefined;
  }

  return undefined;
}
