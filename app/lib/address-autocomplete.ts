/**
 * Shared address-autocomplete mapping and validation helpers.
 * No API keys, no network, no customer address logging.
 */

import { resolveCountryCode } from "./country-code";

export const ADDRESS_AUTOCOMPLETE_MIN_CHARS = 3;
export const ADDRESS_AUTOCOMPLETE_DEBOUNCE_MS = 350;
export const ADDRESS_AUTOCOMPLETE_MAX_SUGGESTIONS = 5;
export const ADDRESS_AUTOCOMPLETE_TIMEOUT_MS = 4000;

export type AddressSuggestion = {
  placeId: string;
  label: string;
  secondary?: string;
};

export type MappedPlaceAddress = {
  address1: string;
  address2: string;
  city: string;
  zip: string;
  countryCode: string;
  province: string;
};

type AddressComponent = {
  longText?: string;
  shortText?: string;
  types?: string[];
};

const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;
const PLACE_ID_RE = /^[A-Za-z0-9_-]{8,256}$/;

export function isAddressAutocompleteEnabled(field: unknown): boolean {
  if (!field || typeof field !== "object") return false;
  const row = field as Record<string, unknown>;
  const type = String(row.type || "").trim().toLowerCase();
  return type === "address" && row.addressAutocomplete === true;
}

export function normalizePlacesRegionCode(countryRaw: unknown): string | null {
  const iso = resolveCountryCode(countryRaw);
  if (!iso) return null;
  // Places includedRegionCodes / regionCode use ccTLD values. UK is "uk", not ISO "GB".
  if (iso === "GB") return "uk";
  return iso.toLowerCase();
}

export function sanitizeAutocompleteInput(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 200);
}

export function isValidPlacesSessionToken(raw: unknown): boolean {
  return SESSION_TOKEN_RE.test(String(raw ?? "").trim());
}

export function isValidPlaceId(raw: unknown): boolean {
  const id = String(raw ?? "").trim().replace(/^places\//, "");
  return PLACE_ID_RE.test(id);
}

export function normalizePlaceId(raw: unknown): string {
  return String(raw ?? "").trim().replace(/^places\//, "");
}

function componentText(
  components: AddressComponent[],
  type: string,
  short = false,
): string {
  const match = components.find((item) => Array.isArray(item.types) && item.types.includes(type));
  if (!match) return "";
  const value = short ? match.shortText || match.longText : match.longText || match.shortText;
  return String(value || "").trim();
}

export function mapPlaceAddressComponents(components: unknown): MappedPlaceAddress {
  const list = Array.isArray(components) ? (components as AddressComponent[]) : [];
  const streetNumber = componentText(list, "street_number");
  const route = componentText(list, "route");
  const premise = componentText(list, "premise");
  const address1 = [streetNumber, route].filter(Boolean).join(" ").trim() || premise;
  const city =
    componentText(list, "locality") ||
    componentText(list, "postal_town") ||
    componentText(list, "sublocality") ||
    componentText(list, "administrative_area_level_2");
  return {
    address1,
    address2: componentText(list, "subpremise"),
    city,
    zip: componentText(list, "postal_code"),
    countryCode: componentText(list, "country", true).toUpperCase(),
    province:
      componentText(list, "administrative_area_level_1") ||
      componentText(list, "administrative_area_level_1", true),
  };
}

export function parseAutocompleteSuggestions(payload: unknown): AddressSuggestion[] {
  if (!payload || typeof payload !== "object") return [];
  const suggestions = (payload as { suggestions?: unknown }).suggestions;
  if (!Array.isArray(suggestions)) return [];
  const out: AddressSuggestion[] = [];
  for (const row of suggestions) {
    if (!row || typeof row !== "object") continue;
    const prediction = (row as { placePrediction?: Record<string, unknown> }).placePrediction;
    if (!prediction) continue;
    const placeId = normalizePlaceId(prediction.placeId || prediction.place);
    if (!isValidPlaceId(placeId)) continue;
    const textObj = prediction.text as { text?: string } | undefined;
    const structured = prediction.structuredFormat as
      | { mainText?: { text?: string }; secondaryText?: { text?: string } }
      | undefined;
    const label = String(structured?.mainText?.text || textObj?.text || "").trim();
    if (!label) continue;
    const secondary = String(structured?.secondaryText?.text || "").trim();
    out.push(secondary ? { placeId, label, secondary } : { placeId, label });
    if (out.length >= ADDRESS_AUTOCOMPLETE_MAX_SUGGESTIONS) break;
  }
  return out;
}
