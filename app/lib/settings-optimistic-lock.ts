/** Shared optimistic-lock helpers for Settings and translation saves. */

import { createHash } from "node:crypto";
import { CORE_LANGUAGES, normalizeLangCode } from "./languages";
import {
  SETTINGS_BACKGROUND_CAS_KEYS,
  SETTINGS_SECTION_CAS_KEYS,
  SETTINGS_SECTION_IDS,
  type SettingsSectionId,
} from "./settings-section-keys";

export {
  SETTINGS_BACKGROUND_CAS_KEYS,
  SETTINGS_SECTION_CAS_KEYS,
  SETTINGS_SECTION_IDS,
  type SettingsSectionId,
};

export function isStaleSettingsRevision(
  storedUpdatedAt: Date | string | null | undefined,
  clientRevision: string,
): boolean {
  const client = String(clientRevision || "").trim();
  if (!client || storedUpdatedAt == null) return false;
  const stored =
    storedUpdatedAt instanceof Date ? storedUpdatedAt.toISOString() : String(storedUpdatedAt);
  return stored !== client;
}

export function optimisticLockHeld(updatedCount: number): boolean {
  return updatedCount === 1;
}

function canonicalizeTranslationValue(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeTranslationValue(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalizeTranslationValue(obj[key])}`)
    .join(",")}}`;
}

/** Match Settings persistence: keep reserved packs and ensure core language keys exist. */
export function sanitizeStoredFormTranslations(input: unknown): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    for (const core of CORE_LANGUAGES) out[core.code] = {};
    return out;
  }
  let sourcesPack: Record<string, string> | null = null;
  let reviewPack: Record<string, string> | null = null;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if ((k === "_sources" || normalizeLangCode(k) === "_sources") && v && typeof v === "object" && !Array.isArray(v)) {
      sourcesPack = v as Record<string, string>;
      continue;
    }
    if (k === "_review" && v && typeof v === "object" && !Array.isArray(v)) {
      reviewPack = v as Record<string, string>;
      continue;
    }
    const code = normalizeLangCode(k);
    if (!code || !v || typeof v !== "object" || Array.isArray(v)) continue;
    out[code] = v as Record<string, string>;
  }
  for (const core of CORE_LANGUAGES) {
    if (!out[core.code]) out[core.code] = {};
  }
  if (sourcesPack) out._sources = sourcesPack;
  if (reviewPack) out._review = reviewPack;
  return out;
}

function dropEmptyTranslationPacks(packs: unknown): Record<string, unknown> {
  if (!packs || typeof packs !== "object" || Array.isArray(packs)) return {};
  const out: Record<string, unknown> = {};
  for (const [lang, pack] of Object.entries(packs as Record<string, unknown>)) {
    if (!pack || typeof pack !== "object" || Array.isArray(pack)) continue;
    if (Object.keys(pack as Record<string, unknown>).length === 0) continue;
    out[lang] = pack;
  }
  return out;
}

/** Stable fingerprint of the persisted translation document. Unrelated AppSettings writes do not change it. */
export function translationDocumentRevision(packs: unknown): string {
  return createHash("sha256")
    .update(canonicalizeTranslationValue(dropEmptyTranslationPacks(packs)))
    .digest("hex")
    .slice(0, 32);
}

export function isStaleTranslationRevision(storedPacks: unknown, clientRevision: string): boolean {
  const client = String(clientRevision || "").trim();
  if (!client) return false;
  return translationDocumentRevision(storedPacks) !== client;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function fingerprint(value: unknown): string {
  return createHash("sha256")
    .update(canonicalizeTranslationValue(value))
    .digest("hex")
    .slice(0, 32);
}

function pickKeys(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key];
  }
  return out;
}

export type SettingsRevisionRow = {
  defaultLanguage?: unknown;
  languageOptions?: unknown;
  customerApprovalSettings?: unknown;
};

export function settingsSectionRevision(
  section: SettingsSectionId,
  row: SettingsRevisionRow | null | undefined,
): string {
  if (section === "language") {
    return fingerprint({
      defaultLanguage: row?.defaultLanguage ?? "en",
      languageOptions: row?.languageOptions ?? [],
    });
  }
  return fingerprint(pickKeys(asRecord(row?.customerApprovalSettings), SETTINGS_SECTION_CAS_KEYS[section]));
}

export function settingsSectionRevisions(
  row: SettingsRevisionRow | null | undefined,
): Record<SettingsSectionId, string> {
  return {
    store: settingsSectionRevision("store", row),
    checkout: settingsSectionRevision("checkout", row),
    language: settingsSectionRevision("language", row),
    approval: settingsSectionRevision("approval", row),
    email: settingsSectionRevision("email", row),
  };
}

/** Fingerprint of merchant-editable Settings fields. Unrelated AppSettings columns are ignored. */
export function settingsDocumentRevision(row: SettingsRevisionRow | null | undefined): string {
  return fingerprint(settingsSectionRevisions(row));
}

export function parseSettingsSectionRevisions(raw: unknown): Partial<Record<SettingsSectionId, string>> {
  const source =
    typeof raw === "string"
      ? asRecord(raw)
      : raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
  const out: Partial<Record<SettingsSectionId, string>> = {};
  for (const section of SETTINGS_SECTION_IDS) {
    const value = source[section];
    if (typeof value === "string" && value.trim()) out[section] = value.trim();
  }
  return out;
}

export function parseDirtySettingsSections(raw: unknown): SettingsSectionId[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  const allowed = new Set<string>(SETTINGS_SECTION_IDS);
  const out: SettingsSectionId[] = [];
  for (const item of list) {
    const id = String(item || "").trim();
    if (allowed.has(id) && !out.includes(id as SettingsSectionId)) {
      out.push(id as SettingsSectionId);
    }
  }
  return out;
}

export function isStaleSettingsSectionRevision(
  storedRevision: string,
  clientRevision: string,
): boolean {
  const client = String(clientRevision || "").trim();
  if (!client) return false;
  return storedRevision !== client;
}

export function staleDirtySettingsSections(
  stored: SettingsRevisionRow | null | undefined,
  clientRevisions: Partial<Record<SettingsSectionId, string>>,
  dirtySections: SettingsSectionId[],
): SettingsSectionId[] {
  const current = settingsSectionRevisions(stored);
  const sections = dirtySections.length > 0 ? dirtySections : [...SETTINGS_SECTION_IDS];
  return sections.filter((section) =>
    isStaleSettingsSectionRevision(current[section], clientRevisions[section] || ""),
  );
}

export function mergeSettingsSectionsForSave(args: {
  latestCas: unknown;
  incomingCas: Record<string, unknown>;
  dirtySections: SettingsSectionId[];
}): Record<string, unknown> {
  const latest = asRecord(args.latestCas);
  const dirty = new Set(args.dirtySections);
  const merged: Record<string, unknown> = { ...latest };
  const writeAll = dirty.size === 0;
  for (const section of SETTINGS_SECTION_IDS) {
    if (section === "language") continue;
    if (!writeAll && !dirty.has(section)) continue;
    for (const key of SETTINGS_SECTION_CAS_KEYS[section]) {
      if (Object.prototype.hasOwnProperty.call(args.incomingCas, key)) {
        merged[key] = args.incomingCas[key];
      }
    }
  }
  for (const key of SETTINGS_BACKGROUND_CAS_KEYS) {
    if (Object.prototype.hasOwnProperty.call(latest, key)) merged[key] = latest[key];
  }
  return merged;
}

export function settingsLockPayload(row: SettingsRevisionRow & { updatedAt?: Date | string | null; formTranslations?: unknown } | null | undefined) {
  const updatedAt =
    row?.updatedAt instanceof Date
      ? row.updatedAt.toISOString()
      : row?.updatedAt
        ? String(row.updatedAt)
        : null;
  return {
    settingsUpdatedAt: updatedAt,
    settingsRevision: settingsDocumentRevision(row),
    settingsSectionRevisions: settingsSectionRevisions(row),
    emailSectionRevision: settingsSectionRevision("email", row),
    translationsRevision: translationDocumentRevision(sanitizeStoredFormTranslations(row?.formTranslations)),
  };
}
