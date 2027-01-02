/** Shared optimistic-lock helpers for Settings and translation saves. */

import { createHash } from "node:crypto";
import { CORE_LANGUAGES, normalizeLangCode } from "./languages";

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
