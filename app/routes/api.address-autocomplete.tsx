import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { appProxyAuthFailure } from "../lib/app-proxy-rejection";
import {
  checkAddressAutocompleteRateLimit,
  checkGeopfOutboundRateLimit,
} from "../lib/rate-limit-durable.server";
import { fetchAddressSuggestions } from "../lib/geopf-autocomplete.server";
import {
  isBanCoveredCountry,
  resolveAutocompleteCountry,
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
    return json({ suggestions: [], unavailable: true });
  }

  const body = await readBody(request);
  const country = String(body.country || "").trim();
  const input = sanitizeAutocompleteInput(body.input);
  if (input.length < 3) return json({ suggestions: [] });
  const iso = resolveAutocompleteCountry(country);
  if (iso && !isBanCoveredCountry(iso)) {
    return json({ suggestions: [] });
  }
  const outbound = await checkGeopfOutboundRateLimit();
  if (!outbound.allowed) {
    return json({ suggestions: [], unavailable: true });
  }
  const suggestions = await fetchAddressSuggestions({
    input,
    country,
  });
  if (!suggestions.ok) return json({ suggestions: [], unavailable: true });
  return json({ suggestions: suggestions.data });
};
