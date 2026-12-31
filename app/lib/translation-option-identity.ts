/**
 * Persistent option identities for translation keys.
 * Prefer `${fieldKey}_opt_${optionId}` over index-based `${fieldKey}_option_${N}`.
 */

export type NormalizedOption = { id: string; text: string };

const LEGACY_OPTION_RE = /^(custom_field_[a-z0-9]+)_option_(\d+)$/i;
const STABLE_OPTION_RE = /^(custom_field_[a-z0-9]+)_opt_([a-z0-9]+)$/i;

export function newOptionId(): string {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return id;
}

export function optionTranslationKey(fieldTranslationKey: string, optionId: string): string {
  return `${fieldTranslationKey}_opt_${optionId}`;
}

export function legacyOptionTranslationKey(fieldTranslationKey: string, index: number): string {
  return `${fieldTranslationKey}_option_${index}`;
}

export function parseLegacyOptionKey(
  key: string,
): { fieldKey: string; index: number } | null {
  const m = String(key || "").trim().match(LEGACY_OPTION_RE);
  if (!m) return null;
  return { fieldKey: m[1], index: Number(m[2]) };
}

export function parseStableOptionKey(
  key: string,
): { fieldKey: string; optionId: string } | null {
  const m = String(key || "").trim().match(STABLE_OPTION_RE);
  if (!m) return null;
  return { fieldKey: m[1], optionId: m[2] };
}

/** Deterministic option id from a stable seed (repair / Form Builder persist — not Settings load). */
export function deterministicOptionId(seed: string): string {
  const s = String(seed || "").trim() || "opt";
  let h1 = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h1 ^= s.charCodeAt(i);
    h1 = Math.imul(h1, 16777619);
  }
  let h2 = 0;
  for (let i = 0; i < s.length; i++) {
    h2 = (Math.imul(h2, 31) + s.charCodeAt(i)) >>> 0;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16)}`.slice(0, 10);
}

/**
 * Read-only: options that already have unique persisted ids.
 * Never mints random ids — used by Translation discovery / Settings load.
 */
export function readPersistedFormOptions(raw: unknown): NormalizedOption[] {
  if (!Array.isArray(raw)) return [];
  const out: NormalizedOption[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const text = String(o.label ?? o.text ?? o.value ?? "").trim();
    if (!text) continue;
    const id = String(o.id ?? "")
      .trim()
      .replace(/[^a-z0-9]/gi, "");
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({ id, text });
  }
  return out;
}

/** Normalize Form Builder options (string or {id,label|text|value}) into stable ids. */
export function normalizeFormOptions(raw: unknown): NormalizedOption[] {
  if (!Array.isArray(raw)) return [];
  const out: NormalizedOption[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const text = item; // preserve trailing spaces historically used in FB
      const trimmed = text.trim();
      if (!trimmed && text === "") continue;
      let id = newOptionId();
      while (seenIds.has(id)) id = newOptionId();
      seenIds.add(id);
      out.push({ id, text: trimmed || text });
      continue;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const text = String(o.label ?? o.text ?? o.value ?? "").trim();
    if (!text) continue;
    let id = String(o.id ?? "").trim().replace(/[^a-z0-9]/gi, "");
    if (!id || seenIds.has(id)) {
      id = newOptionId();
      while (seenIds.has(id)) id = newOptionId();
    }
    seenIds.add(id);
    out.push({ id, text });
  }
  return out;
}

/**
 * Deterministic option identity repair — assigns missing/duplicate ids without random mint.
 * Returns remapped options suitable for Form Builder / explicit repair persist.
 */
export function planOptionIdentityRepairs(
  raw: unknown,
  opts: { fieldKey: string; formId?: string; fieldIndex?: number },
): { options: Array<{ id: string; label: string }>; changed: boolean; issueCount: number } {
  if (!Array.isArray(raw)) {
    return { options: [], changed: false, issueCount: 0 };
  }
  const fieldKey = String(opts.fieldKey || "").trim() || "field";
  const formId = String(opts.formId || "").trim() || "form";
  const fieldIndex = typeof opts.fieldIndex === "number" ? opts.fieldIndex : 0;
  const seenIds = new Set<string>();
  let changed = false;
  let issueCount = 0;
  const options: Array<{ id: string; label: string }> = [];

  raw.forEach((item, optIndex) => {
    let text = "";
    let existingId = "";
    if (typeof item === "string") {
      text = item.trim() || item;
      if (!text && item === "") return;
      issueCount += 1;
      changed = true;
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      const o = item as Record<string, unknown>;
      text = String(o.label ?? o.text ?? o.value ?? "").trim();
      if (!text) return;
      existingId = String(o.id ?? "")
        .trim()
        .replace(/[^a-z0-9]/gi, "");
      if (!existingId || seenIds.has(existingId)) {
        issueCount += 1;
        changed = true;
      }
    } else {
      return;
    }

    let id = existingId && !seenIds.has(existingId) ? existingId : "";
    if (!id) {
      let attempt = 0;
      do {
        id = deterministicOptionId(
          `${formId}|${fieldKey}|${fieldIndex}|${optIndex}|${text}|a${attempt}`,
        );
        attempt += 1;
      } while (seenIds.has(id) && attempt < 16);
      if (seenIds.has(id)) {
        id = deterministicOptionId(`${formId}|${fieldKey}|${optIndex}|x${attempt}|${text}|final`);
      }
      changed = true;
    }
    seenIds.add(id);
    options.push({ id, label: text });
  });

  return { options, changed, issueCount };
}

/**
 * Sync options from leftover one-per-line text.
 * Unchanged labels keep IDs across reorder. A deleted option never donates its ID
 * to a replacement line. Per-option Form Builder editing is the stable path.
 */
export function syncOptionsFromText(
  previous: unknown,
  text: string,
  parseLines: (raw: string) => string[],
): NormalizedOption[] {
  const prev = normalizeFormOptions(previous);
  const lines = parseLines(text);
  const used = new Set<string>();
  const assigned: Array<NormalizedOption | null> = lines.map(() => null);

  lines.forEach((line, index) => {
    const byText = prev.find((p) => p.text === line && !used.has(p.id));
    if (!byText) return;
    used.add(byText.id);
    assigned[index] = { id: byText.id, text: line };
  });

  return lines.map((line, index) => {
    if (assigned[index]) return assigned[index] as NormalizedOption;
    let id = newOptionId();
    while (used.has(id)) id = newOptionId();
    used.add(id);
    return { id, text: line };
  });
}

/** Read option rows for Form Builder editing, keeping IDs even when the label is temporarily empty. */
export function readEditableFormOptions(raw: unknown): NormalizedOption[] {
  if (!Array.isArray(raw)) return [];
  const out: NormalizedOption[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const text = item.trim() || item;
      if (!text && item === "") continue;
      let id = newOptionId();
      while (seenIds.has(id)) id = newOptionId();
      seenIds.add(id);
      out.push({ id, text });
      continue;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const text = String(o.label ?? o.text ?? o.value ?? "");
    let id = String(o.id ?? "")
      .trim()
      .replace(/[^a-z0-9]/gi, "");
    if (!id || seenIds.has(id)) {
      id = newOptionId();
      while (seenIds.has(id)) id = newOptionId();
    }
    seenIds.add(id);
    out.push({ id, text });
  }
  return out;
}

/** Rename or edit one option without changing its persisted identity. */
export function updateOptionText(
  previous: unknown,
  optionId: string,
  text: string,
): NormalizedOption[] {
  const id = String(optionId || "").trim();
  return readEditableFormOptions(previous).map((option) =>
    option.id === id ? { id: option.id, text: String(text ?? "") } : option,
  );
}

export function removeOptionById(previous: unknown, optionId: string): NormalizedOption[] {
  const id = String(optionId || "").trim();
  return readEditableFormOptions(previous).filter((option) => option.id !== id);
}

export function addFormOption(previous: unknown, text = "Option"): NormalizedOption[] {
  const next = readEditableFormOptions(previous);
  const used = new Set(next.map((option) => option.id));
  let id = newOptionId();
  while (used.has(id)) id = newOptionId();
  next.push({ id, text: String(text ?? "Option") });
  return next;
}

export function optionsToPlainLabels(options: unknown): string[] {
  return normalizeFormOptions(options).map((o) => o.text);
}

/** Non-destructive: copy legacy index keys into stable keys when stable missing. */
export function migrateLegacyOptionKeysInPacks(
  formTranslations: Record<string, Record<string, string>>,
  migrations: Array<{ legacyKey: string; newKey: string }>,
): { formTranslations: Record<string, Record<string, string>>; changed: boolean } {
  if (!migrations.length) return { formTranslations, changed: false };
  let changed = false;
  const next: Record<string, Record<string, string>> = {};
  for (const [lang, pack] of Object.entries(formTranslations)) {
    const block = { ...(pack || {}) };
    for (const { legacyKey, newKey } of migrations) {
      const legacyVal = typeof block[legacyKey] === "string" ? block[legacyKey].trim() : "";
      const stableVal = typeof block[newKey] === "string" ? block[newKey].trim() : "";
      if (legacyVal && !stableVal) {
        block[newKey] = legacyVal;
        changed = true;
      }
    }
    next[lang] = block;
  }
  return { formTranslations: changed ? next : formTranslations, changed };
}

/** Reserved pack storing last-known English/source snapshots for outdated detection. */
export const TRANSLATION_SOURCES_PACK = "_sources";

export function readSourceSnapshots(
  formTranslations: Record<string, Record<string, string>>,
): Record<string, string> {
  const pack = formTranslations[TRANSLATION_SOURCES_PACK];
  if (!pack || typeof pack !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(pack)) {
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

export function writeSourceSnapshots(
  formTranslations: Record<string, Record<string, string>>,
  sources: Record<string, string>,
): Record<string, Record<string, string>> {
  const previous = readSourceSnapshots(formTranslations);
  return {
    ...formTranslations,
    [TRANSLATION_SOURCES_PACK]: { ...previous, ...sources },
  };
}
