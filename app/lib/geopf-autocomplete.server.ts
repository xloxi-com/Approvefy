/**
 * Server-side Géoplateforme address autocomplete client.
 * Uses the official BAN-backed completion API. No API key and no paid fallback.
 * Customer queries are not logged.
 */

import {
  ADDRESS_AUTOCOMPLETE_MAX_SUGGESTIONS,
  ADDRESS_AUTOCOMPLETE_TIMEOUT_MS,
  GEOPF_COMPLETION_URL,
  geopfTerrForCountry,
  isBanCoveredCountry,
  parseGeopfCompletionSuggestions,
  resolveAutocompleteCountry,
  sanitizeAutocompleteInput,
  type AddressSuggestion,
} from "./address-autocomplete";

export type AutocompleteClientResult<T> =
  | { ok: true; data: T }
  | { ok: false; unavailable: boolean; status: number };

type AutocompleteFetch = typeof fetch;

let autocompleteFetch: AutocompleteFetch = fetch;
let outboundWindowStart = 0;
let outboundCount = 0;
const OUTBOUND_LIMIT_PER_SEC = 8;

export function setAutocompleteFetchForTests(next: AutocompleteFetch | null): void {
  autocompleteFetch = next ?? fetch;
}

export function resetAutocompleteOutboundLimitForTests(): void {
  outboundWindowStart = 0;
  outboundCount = 0;
}

export function isAddressAutocompleteMockEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return String(env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK || "").trim() === "1";
}

function mockSuggestions(input: string, country: string | null): AddressSuggestion[] {
  const iso = country === "RE" || !country ? "RE" : country;
  const city = iso === "RE" ? "Saint-Denis" : "Paris";
  const zip = iso === "RE" ? "97400" : "75004";
  const address1 = input.length >= 3 ? input : "12 Rue de Paris";
  const label = `${address1}, ${zip} ${city}`;
  return [
    {
      id: `${zip}|${city}|mock`,
      label,
      address: {
        address1,
        address2: "",
        city,
        zip,
        countryCode: iso,
        province: "",
      },
    },
  ];
}

function allowOutboundRequest(now = Date.now()): boolean {
  if (now - outboundWindowStart >= 1000) {
    outboundWindowStart = now;
    outboundCount = 0;
  }
  if (outboundCount >= OUTBOUND_LIMIT_PER_SEC) return false;
  outboundCount += 1;
  return true;
}

async function completionRequest(
  url: string,
): Promise<{ ok: true; json: unknown } | { ok: false; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ADDRESS_AUTOCOMPLETE_TIMEOUT_MS);
  try {
    const res = await autocompleteFetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "Approvefy/1.0 (address-autocomplete; Géoplateforme BAN)",
      },
      signal: controller.signal,
    });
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
  country?: unknown;
}): Promise<AutocompleteClientResult<AddressSuggestion[]>> {
  const input = sanitizeAutocompleteInput(opts.input);
  if (input.length < 3) return { ok: true, data: [] };

  const iso = resolveAutocompleteCountry(opts.country);
  if (iso && !isBanCoveredCountry(iso)) {
    return { ok: true, data: [] };
  }

  if (isAddressAutocompleteMockEnabled()) {
    return { ok: true, data: mockSuggestions(input, iso) };
  }

  if (!allowOutboundRequest()) {
    return { ok: false, unavailable: true, status: 429 };
  }

  const params = new URLSearchParams({
    text: input,
    type: "StreetAddress",
    maximumResponses: String(ADDRESS_AUTOCOMPLETE_MAX_SUGGESTIONS),
  });
  const terr = geopfTerrForCountry(iso);
  if (terr) params.set("terr", terr);

  const result = await completionRequest(`${GEOPF_COMPLETION_URL}?${params.toString()}`);
  if (!result.ok) {
    return { ok: false, unavailable: true, status: result.status };
  }
  return { ok: true, data: parseGeopfCompletionSuggestions(result.json, iso) };
}
