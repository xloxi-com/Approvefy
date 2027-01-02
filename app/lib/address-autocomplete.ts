/**
 * Shared address-autocomplete mapping and validation helpers.
 * No API keys, no network, no customer address logging.
 */

import { resolveCountryCode } from "./country-code";

export const ADDRESS_AUTOCOMPLETE_MIN_CHARS = 3;
export const ADDRESS_AUTOCOMPLETE_DEBOUNCE_MS = 350;
export const ADDRESS_AUTOCOMPLETE_MAX_SUGGESTIONS = 5;
export const ADDRESS_AUTOCOMPLETE_TIMEOUT_MS = 4000;

export const GEOPF_COMPLETION_URL = "https://data.geopf.fr/geocodage/completion/";
export const GEOPF_SEARCH_URL = "https://data.geopf.fr/geocodage/search";
export const ADDRESS_AUTOCOMPLETE_COMPLETION_TIMEOUT_MS = 2200;
export const ADDRESS_AUTOCOMPLETE_SEARCH_TIMEOUT_MS = 1800;
export const ADDRESS_AUTOCOMPLETE_SEARCH_LIMIT = 15;

/** ISO 3166-1 codes covered by BAN / Géoplateforme completion. */
export const BAN_COUNTRY_TERR: Readonly<Record<string, string>> = {
  FR: "METROPOLE",
  GP: "971",
  MQ: "972",
  GF: "973",
  RE: "974",
  PM: "975",
  YT: "976",
  BL: "977",
  MF: "978",
  WF: "986",
  PF: "987",
  NC: "988",
};

export type AddressSuggestion = {
  id: string;
  label: string;
  secondary?: string;
  address: MappedAutocompleteAddress;
};

export type MappedAutocompleteAddress = {
  address1: string;
  address2: string;
  city: string;
  zip: string;
  countryCode: string;
  province: string;
};

type GeopfCompletionRow = {
  fulltext?: unknown;
  city?: unknown;
  zipcode?: unknown;
  street?: unknown;
  kind?: unknown;
  country?: unknown;
  metropole?: unknown;
};

/** Native Shopify B2B street field is `address1`; Form Builder stores it as `address`. */
export function isAddressLineFieldType(type: unknown): boolean {
  const key = String(type || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return key === "address" || key === "address1" || key === "address_1" || key === "address_line_1";
}

export function isAddressAutocompleteEnabled(field: unknown): boolean {
  if (!field || typeof field !== "object") return false;
  const row = field as Record<string, unknown>;
  return isAddressLineFieldType(row.type) && row.addressAutocomplete === true;
}

export function sanitizeAutocompleteInput(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "") // eslint-disable-line no-control-regex -- strip C0 controls from merchant input
    .trim()
    .slice(0, 200);
}

export function resolveAutocompleteCountry(raw: unknown): string | null {
  return resolveCountryCode(raw);
}

export function isBanCoveredCountry(iso: string | null): boolean {
  if (!iso) return true;
  return Object.prototype.hasOwnProperty.call(BAN_COUNTRY_TERR, iso);
}

export function geopfTerrForCountry(iso: string | null): string | null {
  if (!iso) return null;
  return BAN_COUNTRY_TERR[iso] || null;
}

/**
 * Géoplateforme search uses BAN department codes, which differ from completion `terr`.
 * Réunion completion uses terr=974, but search depcode=974 returns no hits.
 * Overseas 971–974 addresses are indexed under depcode 97.
 */
export function geopfSearchDepcodeForCountry(iso: string | null): string | null {
  if (!iso) return null;
  if (iso === "FR") return null;
  const terr = BAN_COUNTRY_TERR[iso];
  if (!terr || terr === "METROPOLE" || terr === "DOMTOM") return null;
  if (terr === "971" || terr === "972" || terr === "973" || terr === "974") return "97";
  if (iso === "BL" || iso === "MF") return "97";
  return terr;
}

export function countryCodeFromFrenchZip(
  zipRaw: unknown,
  selectedIso: string | null = null,
): string {
  const zip = String(zipRaw ?? "").replace(/\D/g, "");
  if (zip.startsWith("974")) return "RE";
  if (zip === "97133" || zip.startsWith("977")) return "BL";
  if (zip === "97150" || zip.startsWith("978")) return "MF";
  if (zip.startsWith("971")) return "GP";
  if (zip.startsWith("972")) return "MQ";
  if (zip.startsWith("973")) return "GF";
  if (zip.startsWith("975")) return "PM";
  if (zip.startsWith("976")) return "YT";
  if (zip.startsWith("986")) return "WF";
  if (zip.startsWith("987")) return "PF";
  if (zip.startsWith("988")) return "NC";
  if (/^\d{5}$/.test(zip)) return "FR";
  if (selectedIso && isBanCoveredCountry(selectedIso) && selectedIso !== "FR") {
    return selectedIso;
  }
  return selectedIso || "";
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

export function mapGeopfCompletionRow(
  row: unknown,
  selectedIso: string | null = null,
): MappedAutocompleteAddress | null {
  if (!row || typeof row !== "object") return null;
  const item = row as GeopfCompletionRow;
  const kind = text(item.kind).toLowerCase();
  const fulltext = text(item.fulltext);
  const street = text(item.street);
  const city = text(item.city);
  const zip = text(item.zipcode);
  if (!fulltext && !street && !city) return null;
  const first = fulltext.split(",")[0]?.trim() || "";
  const address1 = kind === "municipality" ? "" : first || street;
  return {
    address1,
    address2: "",
    city,
    zip,
    countryCode: countryCodeFromFrenchZip(zip, selectedIso),
    province: "",
  };
}

function suggestionId(address: MappedAutocompleteAddress, label: string): string {
  const raw = `${address.zip}|${address.city}|${label}`.slice(0, 180);
  return raw.replace(/[^\w|:.-]+/g, "_");
}

function pushSuggestion(
  out: AddressSuggestion[],
  address: MappedAutocompleteAddress,
  label: string,
): void {
  const secondary = [address.zip, address.city].filter(Boolean).join(" ");
  out.push({
    id: suggestionId(address, label),
    label,
    secondary: secondary && !label.includes(secondary) ? secondary : undefined,
    address,
  });
}

export function parseGeopfCompletionSuggestions(
  payload: unknown,
  selectedIso: string | null = null,
): AddressSuggestion[] {
  if (!payload || typeof payload !== "object") return [];
  const status = text((payload as { status?: unknown }).status).toUpperCase();
  if (status && status !== "OK") return [];
  const results = (payload as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];
  const out: AddressSuggestion[] = [];
  for (const row of results) {
    const address = mapGeopfCompletionRow(row, selectedIso);
    if (!address) continue;
    if (selectedIso && address.countryCode && address.countryCode !== selectedIso) continue;
    const item = row as GeopfCompletionRow;
    const label = text(item.fulltext) || [address.address1, address.zip, address.city].filter(Boolean).join(", ");
    if (!label) continue;
    pushSuggestion(out, address, label);
    if (out.length >= ADDRESS_AUTOCOMPLETE_MAX_SUGGESTIONS) break;
  }
  return out;
}

type GeopfSearchProperties = {
  label?: unknown;
  name?: unknown;
  city?: unknown;
  postcode?: unknown;
  street?: unknown;
  type?: unknown;
  housenumber?: unknown;
};

export function mapGeopfSearchFeature(
  feature: unknown,
  selectedIso: string | null = null,
): MappedAutocompleteAddress | null {
  if (!feature || typeof feature !== "object") return null;
  const props = (feature as { properties?: unknown }).properties;
  if (!props || typeof props !== "object") return null;
  const item = props as GeopfSearchProperties;
  const kind = text(item.type).toLowerCase();
  const name = text(item.name);
  const street = text(item.street);
  const housenumber = text(item.housenumber);
  const city = text(item.city);
  const zip = text(item.postcode);
  const label = text(item.label);
  if (!label && !name && !street && !city) return null;
  const address1 =
    kind === "municipality"
      ? ""
      : name || [housenumber, street].filter(Boolean).join(" ") || street;
  return {
    address1,
    address2: "",
    city,
    zip,
    countryCode: countryCodeFromFrenchZip(zip, selectedIso),
    province: "",
  };
}

export function parseGeopfSearchSuggestions(
  payload: unknown,
  selectedIso: string | null = null,
): AddressSuggestion[] {
  if (!payload || typeof payload !== "object") return [];
  const features = (payload as { features?: unknown }).features;
  if (!Array.isArray(features)) return [];
  const out: AddressSuggestion[] = [];
  for (const feature of features) {
    const address = mapGeopfSearchFeature(feature, selectedIso);
    if (!address) continue;
    if (selectedIso && address.countryCode && address.countryCode !== selectedIso) continue;
    const props =
      feature && typeof feature === "object"
        ? ((feature as { properties?: GeopfSearchProperties }).properties ?? {})
        : {};
    const label =
      text(props.label) ||
      [address.address1, address.zip, address.city].filter(Boolean).join(" ");
    if (!label) continue;
    pushSuggestion(out, address, label);
    if (out.length >= ADDRESS_AUTOCOMPLETE_MAX_SUGGESTIONS) break;
  }
  return out;
}
