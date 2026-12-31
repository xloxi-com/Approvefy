/**
 * Stable translation key aliases and locale validation (client + server safe).
 * Persistent identifiers are field/option IDs and catalog keys — never labels or indexes.
 */

import { isCoreLanguageCode, normalizeLangCode } from "./languages";

export const TRANSLATION_SOURCES_PACK = "_sources";

/** Canonical catalog key for Address Line 2. Legacy packs may still store `address2`. */
export const ADDRESS_LINE_2_KEY = "address_line_2";
export const ADDRESS_LINE_2_LEGACY_KEY = "address2";

const KEY_ALIASES: Record<string, string> = {
  address2: ADDRESS_LINE_2_KEY,
  address2_help: "address_line_2_help",
  address2_placeholder: "address_line_2_placeholder",
};

/** Storefront JS camelCase UI keys → catalog snake_case keys. */
export const STOREFRONT_UI_KEY_ALIASES: Record<string, string> = {
  selectPlaceholder: "select_placeholder",
  selectCountry: "select_country",
  searchCountry: "search_country",
  noCountryFound: "no_country_found",
  phonePlaceholder: "phone_placeholder",
  addressPlaceholder: "address_placeholder",
  uploadClickOrDrag: "upload_click_or_drag",
  uploadHintMax: "upload_hint_max",
  openCalendar: "open_calendar",
  chooseDate: "choose_date",
  logInTab: "log_in_tab",
  registerTab: "sign_up_tab",
  newsletterOptionEmail: "newsletter_option_email",
  newsletterOptionSms: "newsletter_option_sms",
  newsletterOptionWhatsapp: "newsletter_option_whatsapp",
  newsletterOptionYes: "newsletter_option_yes",
  invalidEmail: "invalid_email_format",
  invalidPhone: "invalid_phone",
  invalidPostalCode: "invalid_postal_code",
  phoneRequired: "phone_required",
  phoneTooLong: "phone_too_long",
};

const CUSTOM_LOCALE_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/;

export function canonicalTranslationKey(key: string): string {
  const raw = String(key || "").trim();
  if (!raw) return "";
  return KEY_ALIASES[raw] || raw;
}

export function translationKeyAliases(key: string): string[] {
  const canonical = canonicalTranslationKey(key);
  const out = new Set<string>([canonical, String(key || "").trim()].filter(Boolean));
  if (canonical === ADDRESS_LINE_2_KEY) out.add(ADDRESS_LINE_2_LEGACY_KEY);
  if (canonical === "address_line_2_help") out.add("address2_help");
  if (canonical === "address_line_2_placeholder") out.add("address2_placeholder");
  const camel = Object.entries(STOREFRONT_UI_KEY_ALIASES).find(([, snake]) => snake === canonical)?.[0];
  if (camel) out.add(camel);
  const snake = STOREFRONT_UI_KEY_ALIASES[canonical];
  if (snake) out.add(snake);
  return [...out];
}

export function readPackValue(
  pack: Record<string, string> | null | undefined,
  key: string,
): string {
  if (!pack) return "";
  for (const alias of translationKeyAliases(key)) {
    const v = pack[alias];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

/** Copy alias values onto canonical + camelCase keys without overwriting existing values. */
export function applyTranslationKeyAliases(pack: Record<string, string>): Record<string, string> {
  const out = { ...pack };
  const address = readPackValue(out, ADDRESS_LINE_2_KEY);
  if (address) {
    if (!String(out[ADDRESS_LINE_2_KEY] || "").trim()) out[ADDRESS_LINE_2_KEY] = address;
    if (!String(out[ADDRESS_LINE_2_LEGACY_KEY] || "").trim()) out[ADDRESS_LINE_2_LEGACY_KEY] = address;
  }
  for (const [camel, snake] of Object.entries(STOREFRONT_UI_KEY_ALIASES)) {
    const snakeVal = typeof out[snake] === "string" ? out[snake].trim() : "";
    const camelVal = typeof out[camel] === "string" ? out[camel].trim() : "";
    if (snakeVal && !camelVal) out[camel] = snakeVal;
    if (camelVal && !snakeVal) out[snake] = camelVal;
  }
  return out;
}

export function isReservedTranslationPackCode(code: string): boolean {
  return normalizeLangCode(code) === TRANSLATION_SOURCES_PACK;
}

export function isValidCustomLanguageCode(code: unknown): boolean {
  const raw = String(code ?? "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
  if (!raw || isReservedTranslationPackCode(raw)) return false;
  if (!CUSTOM_LOCALE_RE.test(raw)) return false;
  // Exact built-in codes stay reserved. Regional variants such as pt-BR remain distinct custom packs.
  if (isCoreLanguageCode(raw)) return false;
  return true;
}

export function normalizeCustomLanguageCode(code: unknown): string {
  return String(code ?? "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
}

export function languageCodesEqual(a: unknown, b: unknown): boolean {
  return normalizeLangCode(a).replace(/_/g, "-") === normalizeLangCode(b).replace(/_/g, "-");
}
