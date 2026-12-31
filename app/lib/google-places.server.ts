/**
 * Server-side Google Places API (New) client.
 * The API key never leaves the server. Customer queries are not logged.
 */

import {
  ADDRESS_AUTOCOMPLETE_TIMEOUT_MS,
  isValidPlaceId,
  isValidPlacesSessionToken,
  mapPlaceAddressComponents,
  normalizePlaceId,
  normalizePlacesRegionCode,
  parseAutocompleteSuggestions,
  sanitizeAutocompleteInput,
  type AddressSuggestion,
  type MappedPlaceAddress,
} from "./address-autocomplete";
import { resolveCountryCode } from "./country-code";

const AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";
const AUTOCOMPLETE_FIELD_MASK =
  "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat";
const DETAILS_FIELD_MASK = "id,addressComponents,formattedAddress";

export type PlacesClientResult<T> =
  | { ok: true; data: T }
  | { ok: false; unavailable: boolean; status: number };

type PlacesFetch = typeof fetch;

let placesFetch: PlacesFetch = fetch;

export function setPlacesFetchForTests(next: PlacesFetch | null): void {
  placesFetch = next ?? fetch;
}

export function readGooglePlacesApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.GOOGLE_PLACES_API_KEY || "").trim();
}

export function isGooglePlacesMockEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.APPROVEFY_PLACES_MOCK || "").trim() === "1";
}

function mockSuggestions(input: string, country: string | null): AddressSuggestion[] {
  const city = country === "RE" ? "Saint-Denis" : "Sample City";
  const label = `${input} 12 Example Street`;
  return [
    {
      placeId: "mockPlaceExampleStreet1",
      label,
      secondary: `${city}${country ? `, ${country}` : ""}`,
    },
  ];
}

function mockPlace(country: string | null): MappedPlaceAddress {
  const code = country || "FR";
  return {
    address1: "12 Example Street",
    address2: "Building B",
    city: code === "RE" ? "Saint-Denis" : "Sample City",
    zip: code === "RE" ? "97400" : code === "US" ? "10001" : "75001",
    countryCode: code,
    province: "",
  };
}

async function placesRequest(
  url: string,
  init: RequestInit,
): Promise<{ ok: true; json: unknown } | { ok: false; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ADDRESS_AUTOCOMPLETE_TIMEOUT_MS);
  try {
    const res = await placesFetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, json: await res.json() };
  } catch {
    return { ok: false, status: 504 };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAddressSuggestions(opts: {
  input: unknown;
  sessionToken: unknown;
  country?: unknown;
  language?: unknown;
}): Promise<PlacesClientResult<AddressSuggestion[]>> {
  const input = sanitizeAutocompleteInput(opts.input);
  const sessionToken = String(opts.sessionToken || "").trim();
  if (input.length < 3 || !isValidPlacesSessionToken(sessionToken)) {
    return { ok: true, data: [] };
  }
  const country = normalizePlacesRegionCode(opts.country);
  const iso = resolveCountryCode(opts.country);
  if (isGooglePlacesMockEnabled() || !readGooglePlacesApiKey()) {
    if (!isGooglePlacesMockEnabled() && !readGooglePlacesApiKey()) {
      return { ok: true, data: [] };
    }
    return { ok: true, data: mockSuggestions(input, iso) };
  }

  const language = String(opts.language || "en")
    .trim()
    .slice(0, 16);
  const body: Record<string, unknown> = {
    input,
    sessionToken,
    languageCode: language || "en",
    includedPrimaryTypes: ["street_address", "premise", "subpremise"],
  };
  if (country) {
    body.includedRegionCodes = [country];
    body.regionCode = country;
  }

  const result = await placesRequest(AUTOCOMPLETE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": readGooglePlacesApiKey(),
      "X-Goog-FieldMask": AUTOCOMPLETE_FIELD_MASK,
    },
    body: JSON.stringify(body),
  });
  if (!result.ok) {
    return { ok: false, unavailable: true, status: result.status };
  }
  return { ok: true, data: parseAutocompleteSuggestions(result.json) };
}

export async function fetchPlaceAddressDetails(opts: {
  placeId: unknown;
  sessionToken: unknown;
  country?: unknown;
  language?: unknown;
}): Promise<PlacesClientResult<MappedPlaceAddress | null>> {
  const placeId = normalizePlaceId(opts.placeId);
  const sessionToken = String(opts.sessionToken || "").trim();
  if (!isValidPlaceId(placeId) || !isValidPlacesSessionToken(sessionToken)) {
    return { ok: true, data: null };
  }
  const iso = resolveCountryCode(opts.country);
  if (isGooglePlacesMockEnabled() || !readGooglePlacesApiKey()) {
    if (!isGooglePlacesMockEnabled() && !readGooglePlacesApiKey()) {
      return { ok: true, data: null };
    }
    return { ok: true, data: mockPlace(iso) };
  }

  const language = String(opts.language || "en")
    .trim()
    .slice(0, 16);
  const params = new URLSearchParams({ sessionToken });
  if (language) params.set("languageCode", language);
  const region = normalizePlacesRegionCode(opts.country);
  if (region) params.set("regionCode", region);

  const result = await placesRequest(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?${params.toString()}`,
    {
      method: "GET",
      headers: {
        "X-Goog-Api-Key": readGooglePlacesApiKey(),
        "X-Goog-FieldMask": DETAILS_FIELD_MASK,
      },
    },
  );
  if (!result.ok) {
    return { ok: false, unavailable: true, status: result.status };
  }
  const json = result.json as { addressComponents?: unknown };
  return { ok: true, data: mapPlaceAddressComponents(json.addressComponents) };
}
