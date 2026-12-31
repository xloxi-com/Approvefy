import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { appProxyAuthFailure } from "../lib/app-proxy-rejection";
import { checkAddressAutocompleteRateLimit } from "../lib/rate-limit-durable.server";
import {
  fetchAddressSuggestions,
  fetchPlaceAddressDetails,
} from "../lib/google-places.server";
import {
  isValidPlaceId,
  isValidPlacesSessionToken,
  sanitizeAutocompleteInput,
} from "../lib/address-autocomplete";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "private, no-cache, no-store, must-revalidate",
  "CDN-Cache-Control": "no-store",
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

async function authorize(request: Request): Promise<{ shop: string } | Response> {
  const auth = await authenticate.public.appProxy(request).catch((error: unknown) => {
    const rejected = appProxyAuthFailure(
      error,
      {
        unauthorized: { suggestions: [], error: "Unauthorized" },
        unavailable: { suggestions: [], unavailable: true },
        unavailableStatus: 200,
      },
      JSON_HEADERS,
    );
    if (rejected) return rejected;
    throw error;
  });
  if (auth instanceof Response) return auth;
  const shop = auth.session?.shop?.trim() || "";
  if (!shop) return json({ suggestions: [], error: "Unauthorized" }, 401);
  return { shop };
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const parsed = await request.json().catch(() => ({}));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  }
  const form = await request.formData().catch(() => null);
  if (!form) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const auth = await authorize(request);
  if (auth instanceof Response) return auth;
  return json({ suggestions: [], error: "Use POST for address suggestions." }, 405);
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const auth = await authorize(request);
  if (auth instanceof Response) return auth;

  const rate = await checkAddressAutocompleteRateLimit({ shop: auth.shop });
  if (!rate.allowed) {
    return json({ suggestions: [], address: null, unavailable: true });
  }

  const body = await readBody(request);
  const intent = String(body.intent || "suggest").trim();
  const sessionToken = String(body.sessionToken || "").trim();
  const country = String(body.country || "").trim();
  const language = String(body.language || body.locale || "en").trim();

  if (!isValidPlacesSessionToken(sessionToken)) {
    return json({ suggestions: [], address: null });
  }

  if (intent === "details") {
    if (!isValidPlaceId(body.placeId)) return json({ address: null });
    const details = await fetchPlaceAddressDetails({
      placeId: body.placeId,
      sessionToken,
      country,
      language,
    });
    if (!details.ok) return json({ address: null, unavailable: true });
    return json({ address: details.data });
  }

  const input = sanitizeAutocompleteInput(body.input);
  if (input.length < 3) return json({ suggestions: [] });
  const suggestions = await fetchAddressSuggestions({
    input,
    sessionToken,
    country,
    language,
  });
  if (!suggestions.ok) return json({ suggestions: [], unavailable: true });
  return json({ suggestions: suggestions.data });
};
