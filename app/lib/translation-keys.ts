/**
 * Stable translation key aliases and locale validation (client + server safe).
 * Persistent identifiers are field/option IDs and catalog keys — never labels or indexes.
 */

import { isCoreLanguageCode, normalizeLangCode } from "./languages";

export const TRANSLATION_SOURCES_PACK = "_sources";
/** Per-language reviewed source snapshots. Saving one language must not clear another. */
export const TRANSLATION_REVIEW_PACK = "_review";

/** Canonical catalog key for Address Line 2. Legacy packs may still store `address2`. */
export const ADDRESS_LINE_2_KEY = "address_line_2";
export const ADDRESS_LINE_2_LEGACY_KEY = "address2";
export const ADDRESS_LINE_1_KEY = "address";

const KEY_ALIASES: Record<string, string> = {
  address1: ADDRESS_LINE_1_KEY,
  address_1: ADDRESS_LINE_1_KEY,
  address_line_1: ADDRESS_LINE_1_KEY,
  address_line1: ADDRESS_LINE_1_KEY,
  address2: ADDRESS_LINE_2_KEY,
  address2_help: "address_line_2_help",
  address2_placeholder: "address_line_2_placeholder",
};

/** Form-specific catalog identities overlaid onto storefront keys for one form. */
export const FORM_SCOPED_CATALOG_KEYS = [
  "first_name",
  "last_name",
  "email",
  "password",
  "phone",
  "company",
  "company_id",
  "tax_id",
  "address",
  "address_line_2",
  "city",
  "state",
  "zip_code",
  "country",
  "newsletter_label",
  "newsletter_option_email",
  "newsletter_option_sms",
  "newsletter_option_whatsapp",
  "create_your_account",
  "b2b_company_heading",
  "form_description",
  "b2b_company_description",
  "submit",
] as const;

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
  statusBadgePending: "status_badge_pending",
  statusBadgeProcessing: "status_badge_processing",
  statusBadgeApproved: "status_badge_approved",
  statusBadgeRejected: "status_badge_rejected",
  statusBadgeRevoked: "status_badge_revoked",
  statusBadgeVerifying: "status_badge_verifying",
  statusStepSignedIn: "status_step_signed_in",
  statusStepSubmitted: "status_step_submitted",
  statusStepValidation: "status_step_validation",
  statusStepComplete: "status_step_complete",
  statusStepCurrent: "status_step_current",
  statusStepUpcoming: "status_step_upcoming",
  statusAccountLabel: "status_account_label",
  statusSignedIn: "status_signed_in",
  statusB2bLabel: "status_b2b_label",
  statusB2bAfterApproval: "status_b2b_after_approval",
  statusB2bRestricted: "status_b2b_restricted",
  statusB2bAuthorized: "status_b2b_authorized",
  emailApprovalRemovedContactSupport: "email_approval_removed_contact_support",
  returnToStore: "return_to_store",
  refreshStatus: "refresh_status",
  accountLogout: "account_logout",
  statusVerificationHeading: "status_verification_heading",
  statusVerificationMessage: "status_verification_message",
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
  if (canonical === ADDRESS_LINE_1_KEY) {
    out.add("address1");
    out.add("address_1");
    out.add("address_line_1");
    out.add("address_line1");
  }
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
  const address1 = readPackValue(out, ADDRESS_LINE_1_KEY);
  if (address1) {
    if (!String(out[ADDRESS_LINE_1_KEY] || "").trim()) out[ADDRESS_LINE_1_KEY] = address1;
    if (!String(out.address1 || "").trim()) out.address1 = address1;
    if (!String(out.address_1 || "").trim()) out.address_1 = address1;
  }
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
  const raw = String(code || "").trim();
  return (
    raw === TRANSLATION_SOURCES_PACK ||
    raw === TRANSLATION_REVIEW_PACK ||
    normalizeLangCode(raw) === TRANSLATION_SOURCES_PACK
  );
}

export function sanitizeFormIdForTranslationKey(formId: unknown): string {
  return String(formId ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 40);
}

export function formScopedTranslationKey(formId: unknown, identity: string): string {
  const fid = sanitizeFormIdForTranslationKey(formId);
  const id = String(identity || "").trim();
  if (!fid || !id) return id;
  return `f_${fid}_${id}`;
}

export function isFormScopedTranslationKey(key: string): boolean {
  return /^f_[a-z0-9]+_/.test(String(key || "").trim());
}

export function formScopedCatalogIdentity(key: string): string | null {
  const raw = String(key || "").trim();
  const m = raw.match(/^f_[a-z0-9]+_(.+)$/);
  return m ? m[1] : null;
}

export function reviewSnapshotKey(lang: string, key: string): string {
  return `${normalizeLangCode(lang) || "en"}::${String(key || "").trim()}`;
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
