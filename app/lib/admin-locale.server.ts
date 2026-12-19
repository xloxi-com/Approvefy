/**
 * Resolve Shopify Admin staff locale for Admin UI chrome.
 *
 * Precedence (documented):
 * 1. Explicit `locale` query param (Shopify Admin injects this on embedded GET requests)
 * 2. Optional merchant preference `adminUiLanguage` on AppSettings (when set)
 * 3. `Accept-Language` header (approximation)
 * 4. English
 *
 * Storefront customer language (formTranslations / Markets) stays independent.
 */
import { mapShopLocaleToAppLanguage, normalizeLangCode } from "./languages";

export type AdminLocaleResolution = {
  language: string;
  source: "query" | "merchant_preference" | "accept_language" | "fallback_en";
  rawLocale: string | null;
};

export function resolveAdminUiLanguage(opts: {
  request: Request;
  /** Optional merchant override stored on AppSettings (core language code). */
  merchantAdminUiLanguage?: string | null;
}): AdminLocaleResolution {
  const url = new URL(opts.request.url);
  const fromQuery = url.searchParams.get("locale") || url.searchParams.get("lang");
  if (fromQuery && String(fromQuery).trim()) {
    return {
      language: mapShopLocaleToAppLanguage(fromQuery),
      source: "query",
      rawLocale: String(fromQuery).trim(),
    };
  }

  const pref = normalizeLangCode(opts.merchantAdminUiLanguage || "");
  if (pref) {
    return {
      language: mapShopLocaleToAppLanguage(pref),
      source: "merchant_preference",
      rawLocale: pref,
    };
  }

  const accept = opts.request.headers.get("accept-language");
  if (accept) {
    const first = accept.split(",")[0]?.trim() || "";
    if (first) {
      return {
        language: mapShopLocaleToAppLanguage(first),
        source: "accept_language",
        rawLocale: first,
      };
    }
  }

  return { language: "en", source: "fallback_en", rawLocale: null };
}
