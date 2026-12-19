/**
 * Format customer note for display: shorten base64 file/image data
 * so the UI doesn't show huge raw strings.
 */
import { isInternalRegistrationNoteKey } from "./form-customer-tags";

const FILE_PLACEHOLDER = "[File attached]";

/** Returns true if the value looks like a file upload JSON (single object or array). */
export function isFileUploadValue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.length > 0 && typeof parsed[0] === "object" && parsed[0] !== null && ("data" in parsed[0] || "url" in parsed[0]);
    }
    if (typeof parsed === "object" && parsed !== null) {
      return "data" in parsed || "url" in parsed;
    }
  } catch {
    // not JSON
  }
  return false;
}

function shortenFileUploadValue(value: unknown): string {
  if (typeof value !== "string") return String(value);
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed)) {
      // If this is an array of primitive values (e.g. ["Option 1","Option 2"]),
      // format as a human-readable list instead of raw JSON.
      const allPrimitive = parsed.every(
        (item) =>
          item == null ||
          typeof item === "string" ||
          typeof item === "number" ||
          typeof item === "boolean"
      );
      if (allPrimitive) {
        return parsed.map((item) => String(item)).join(" | ");
      }

      // Otherwise, assume it's a file upload JSON (objects with name/data/url).
      const count = parsed.length;
      if (count === 0) return "[]";
      if (count === 1 && parsed[0] && typeof parsed[0] === "object" && "name" in (parsed[0] as object)) {
        return `[File: ${(parsed[0] as { name?: string }).name ?? "file"}]`;
      }
      return `[${count} files attached]`;
    }
    const obj = parsed as Record<string, unknown>;
    if (obj && typeof obj === "object" && "data" in obj) {
      const data = obj.data;
      const name = (obj.name as string) || "file";
      if (typeof data === "string" && /^data:([^;]+);base64,/.test(data)) {
        return `[File: ${name}]`;
      }
    }
  } catch {
    // not JSON or invalid
  }
  if (value.length > 200 && /^data:[^;]+;base64,/.test(value)) {
    return FILE_PLACEHOLDER;
  }
  return value;
}

/** Known key -> readable label for Shopify customer note (custom fields only). */
const NOTE_LABELS: Record<string, string> = {
  address: "Address",
  city: "City",
  state: "State",
  zipCode: "ZIP Code",
};

const SHOPIFY_NOTE_OMIT_API_KEYS = new Set([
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
  "zipCode",
  "zip",
  "zipcode",
  "city",
  "state",
  "country",
  "language",
]);

const SHOPIFY_NOTE_OMIT_LABELS = new Set([
  "address",
  "city",
  "state",
  "country",
  "company",
  "zip code",
  "zipcode",
  "phone",
  "email",
  "first name",
  "last name",
  "language",
]);

/** Keys or labels that must not appear in the Shopify customer note field. */
export function shouldOmitFromShopifyCustomerNote(key: string): boolean {
  if (!key || isInternalRegistrationNoteKey(key)) return true;
  const lower = key.toLowerCase();
  if (lower.includes("newsletter") || lower.includes("marketing")) return true;
  if (SHOPIFY_NOTE_OMIT_API_KEYS.has(key) || SHOPIFY_NOTE_OMIT_API_KEYS.has(lower)) return true;
  const labelNorm = lower.replace(/_/g, " ").trim();
  if (SHOPIFY_NOTE_OMIT_LABELS.has(labelNorm)) return true;
  return false;
}

function keyToLabel(key: string): string {
  if (NOTE_LABELS[key]) return NOTE_LABELS[key];
  const lower = key.toLowerCase();
  const match = lower.match(/^custom_(text|text_area|number|date|dropdown|radio|file_upload|new_field|multible_checkbox|multiple_checkbox)_(\d+)$/);
  if (match) {
    const type = match[1];
    const num = match[2];
    const typeLabel =
      type === "text" ? "Text" :
      type === "text_area" ? "Text Area" :
      type === "number" ? "Number" :
      type === "date" ? "Date" :
      type === "dropdown" ? "Dropdown" :
      type === "radio" ? "Radio" :
      type === "file_upload" ? "File Upload" :
      type === "new_field" ? "New Field" :
      (type === "multible_checkbox" || type === "multiple_checkbox") ? "Multiple Checkbox" : type;
    return `Custom ${typeLabel} ${num}`;
  }
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const NOTE_KEY_ORDER: string[] = [];

/**
 * Format note for Shopify customer note field: JSON → readable lines.
 * Example: {"company":"XLOXI","city":"Vavuniya"} → "Company: XLOXI\nCity: Vavuniya"
 */
export function formatNoteForShopify(note: string | null | undefined): string {
  if (note == null || note === "") return "";

  try {
    const parsed = JSON.parse(note) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const lines: string[] = [];
      const keys = Object.keys(parsed).filter(
        (k) => !shouldOmitFromShopifyCustomerNote(k),
      );
      const ordered = [
        ...NOTE_KEY_ORDER.filter((k) => keys.includes(k)),
        ...keys.filter((k) => !NOTE_KEY_ORDER.includes(k)).sort(),
      ];
      for (const key of ordered) {
        const value = parsed[key];
        if (value == null || value === "") continue;
        const label = keyToLabel(key);
        const displayValue =
          typeof value === "string" ? shortenFileUploadValue(value) : String(value);
        lines.push(`${label}: ${displayValue}`);
      }
      if (lines.length === 0) return "";
      const heading = "=== APPROVEFY ===";
      // Add an extra blank line after the heading for readability
      return `${heading}\n\n${lines.join("\n")}`;
    }
  } catch {
    // not JSON
  }
  return note;
}
