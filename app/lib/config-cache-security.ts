import { createHash } from "node:crypto";

/** App proxy JSON — strict private no-store (never stored in browser or shared CDN caches). */
export const CONFIG_JSON_NO_CACHE: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "private, no-cache, no-store, must-revalidate",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  Pragma: "no-cache",
  Vary: "Origin, Cookie, Authorization",
};

/**
 * Safe anonymous storefront config headers:
 * - Only used when shop is App-Proxy-verified AND zero customer/auth/cookie/preview context exists.
 * - Forces `max-age=0, s-maxage=0, must-revalidate` (no `stale-while-revalidate` window) so
 *   shared CDNs cannot serve unvalidated cached responses across approval/settings/quota changes.
 */
export function configJsonCacheHeaders(etag: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, max-age=0, s-maxage=0, must-revalidate",
    "Vercel-CDN-Cache-Control": "public, s-maxage=0, must-revalidate",
    ETag: etag,
    Vary: "Origin, Cookie, Authorization",
  };
}

export interface ConfigCacheBypassInput {
  request: Pick<Request, "headers">;
  url: URL;
  verifiedShop: string;
  pendingCheckDigits: string;
  themeEditorPreview: boolean;
}

/**
 * Determines whether `/api/config` MUST bypass shared/conditional caching (`private, no-store`).
 * Returns `true` whenever:
 * - `verifiedShop` is absent (unverified direct request outside signed App Proxy)
 * - `logged_in_customer_id` is non-empty (approved, pending, rejected, or unrecognized customer)
 * - `Authorization` or `Cookie` request header is present
 * - `themeEditorPreview` is active
 */
export function shouldBypassConfigSharedCache(input: ConfigCacheBypassInput): boolean {
  if (!input.verifiedShop || !input.verifiedShop.trim()) return true;
  if (input.pendingCheckDigits && input.pendingCheckDigits.trim().length > 0) return true;
  if ((input.url.searchParams.get("logged_in_customer_id") || "").trim().length > 0) return true;
  if ((input.request.headers.get("authorization") || "").trim().length > 0) return true;
  if ((input.request.headers.get("cookie") || "").trim().length > 0) return true;
  if (input.themeEditorPreview) return true;
  return false;
}

export interface ConfigEtagDimensions {
  registrationClosed?: boolean;
  guardOnly?: boolean;
  customerAccountsVersion?: string;
  checkoutProtectionMode?: string;
  strictB2bMode?: boolean;
  directUpload?: boolean;
  collectRegistrationPassword?: boolean;
}

/**
 * Builds a deterministic, collision-resistant strong ETag scoped to tenant, locale, form,
 * timestamps, plan, quota state, and storefront auth/guard invariants.
 */
export function buildConfigEtag(
  shop: string,
  locale: string,
  formId: string,
  formType: string,
  settingsUpdatedAt: string | null,
  formUpdatedAt: string | null,
  merchantPlan: string,
  extra?: ConfigEtagDimensions,
): string {
  const normalizedShop = (shop || "").trim().toLowerCase();
  const normalizedLocale = (locale || "en").trim().toLowerCase();
  const canonical = JSON.stringify([
    normalizedShop,
    normalizedLocale,
    (formId || "default").trim(),
    (formType || "any").trim().toLowerCase(),
    settingsUpdatedAt || "0",
    formUpdatedAt || "0",
    (merchantPlan || "standard").trim().toLowerCase(),
    extra?.registrationClosed === true ? "closed" : "open",
    extra?.guardOnly === true ? "guard" : "full",
    extra?.customerAccountsVersion || "unknown",
    extra?.checkoutProtectionMode || "off",
    extra?.strictB2bMode === true ? "strict" : "std",
    extra?.directUpload === true ? "du1" : "du0",
    ...(extra?.collectRegistrationPassword === true ? ["pw1"] : []),
  ]);
  const digest = createHash("sha256").update(canonical, "utf8").digest("hex").slice(0, 24);
  return `"${normalizedShop}-${normalizedLocale}-${digest}"`;
}

/**
 * Evaluates RFC 9110 `If-None-Match` header against a strong ETag.
 * Never matches when `configNoStore` is true.
 */
export function matchesConfigIfNoneMatch(
  ifNoneMatchHeader: string | null,
  computedEtag: string,
  configNoStore: boolean,
): boolean {
  if (configNoStore || !ifNoneMatchHeader || !computedEtag) return false;
  const normalizeTag = (t: string) => t.trim().replace(/^W\//i, "");
  const target = normalizeTag(computedEtag);
  const candidates = ifNoneMatchHeader
    .split(",")
    .map((part) => normalizeTag(part))
    .filter(Boolean);
  return candidates.includes(target);
}
