/**
 * Shared locale normalization for Settings + storefront translation resolution.
 * Admin UI chrome uses resolveAdminUiLanguage / useAdminUiLanguage independently
 * of merchant storefront defaultLanguage and formTranslations packs.
 */

import {
  CORE_LANGUAGE_CODES,
  CORE_LANGUAGES,
  isCoreLanguageCode,
  mapShopLocaleToAppLanguage,
  normalizeLangCode,
  type LanguageOption,
} from "./languages";

export {
  CORE_LANGUAGE_CODES,
  CORE_LANGUAGES,
  isCoreLanguageCode,
  mapShopLocaleToAppLanguage,
  normalizeLangCode,
  type LanguageOption,
};

/** BCP47-ish parse: primary lower, optional region upper (e.g. pt-BR). */
export type NormalizedLocale = {
  raw: string;
  primary: string;
  region: string | null;
  /** language[-REGION] */
  bcp47: string;
  /** Approvefy catalog / settings code (core or custom primary). */
  appLanguage: string;
};

export function parseLocaleTag(input: unknown): NormalizedLocale {
  const raw = String(input ?? "")
    .trim()
    .replace(/_/g, "-");
  if (!raw) {
    return { raw: "", primary: "en", region: null, bcp47: "en", appLanguage: "en" };
  }
  const parts = raw.split("-").filter(Boolean);
  const primary = (parts[0] || "en").toLowerCase();
  const region =
    parts.length > 1 && /^[a-z]{2}$/i.test(parts[1]) ? parts[1].toUpperCase() : null;
  const bcp47 = region ? `${primary}-${region}` : primary;
  const appLanguage = mapShopLocaleToAppLanguage(bcp47);
  return { raw, primary, region, bcp47, appLanguage };
}

/**
 * Resolve storefront request locale to an enabled Approvefy language code.
 * Prefer exact enabled match, then primary subtag, then shop default, then en.
 */
export function resolveEnabledStorefrontLocale(opts: {
  requestLocale: unknown;
  enabledCodes: readonly string[];
  defaultLanguage?: unknown;
}): string {
  const enabled = new Set(
    opts.enabledCodes.map((c) => normalizeLangCode(c)).filter(Boolean),
  );
  if (enabled.size === 0) enabled.add("en");

  const parsed = parseLocaleTag(opts.requestLocale);
  const candidates = [
    normalizeLangCode(parsed.bcp47),
    parsed.primary,
    mapShopLocaleToAppLanguage(parsed.bcp47),
    normalizeLangCode(opts.defaultLanguage) || "en",
    "en",
  ];
  for (const c of candidates) {
    if (c && enabled.has(c)) return c;
  }
  return [...enabled][0] || "en";
}

export function isSupportedCatalogLanguage(code: string): boolean {
  return isCoreLanguageCode(code);
}
