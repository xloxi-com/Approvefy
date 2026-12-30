/**
 * Phase 06: Shared Storefront Authentication, Safe Return URL Policy, Official Shopify OTP
 * Login Handoff, Password Collection Policy & Customer Experience State Classifier.
 *
 * Pure module (safe for both server routes and client Admin UI).
 *
 * Security Invariants:
 * 1. NEVER collects, transmits, stores, or verifies Shopify OTP codes.
 * 2. Collects a Classic registration password only when the gated Legacy password
 *    workflow is enabled. New Customer Accounts stay passwordless.
 * 3. NEVER trusts arbitrary client-submitted return_to URLs — strictly allows validated relative
 *    storefront paths and blocks external hosts, protocol-relative URLs, encoded bypasses,
 *    executable schemes, and login redirect loops.
 * 4. NEVER discloses account existence or approval status to unauthenticated guests.
 */

import type { CustomerAccountsVersion } from "./b2b-persistence.server";
import type { CheckoutProtectionMode } from "./checkout-validation-config";
import { normalizeApprovalState, readWorkflowMeta } from "./b2b-approval-state";

export type ExtendedCustomerAccountsVersion =
  | CustomerAccountsVersion
  | "disabled";

export type CustomerExperienceState =
  | "guest"
  | "authenticated_unregistered"
  | "registration_pending"
  | "approval_processing"
  | "manual_review_required"
  | "approved_wholesale"
  | "approved_b2b_verified"
  | "rejected"
  | "revocation_incomplete";

const MAX_RETURN_TO_LENGTH = 2048;

/** Auth/login routes that MUST NOT be used as `return_to` destinations (prevents redirect loops). */
const AUTH_LOOP_PATH_RE =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:account\/(?:login|logout|authorize|refresh|recover)|customer_authentication(?:\/.*)?)(?:\/|$)/i;

/**
 * Validates and sanitizes a storefront `return_to` path.
 *
 * - Accepts ONLY relative storefront paths (starting with a single `/`), preserving
 *   supported market/locale prefixes (e.g. `/fr/products/widget`, `/en-ca/cart`, `/checkout`).
 * - Rejects external URLs (`https://...`), protocol-relative (`//evil.com`), backslashes
 *   (`/\evil.com`), control characters, encoded slash/backslash/scheme bypasses
 *   (`%2f%2f`, `%5c`, `%252f`, `javascript:`), and auth loop paths (`/account/login`,
 *   `/customer_authentication/login`).
 * - Falls back safely to `fallback` (default `"/"`).
 */
export function sanitizeSafeReturnToPath(
  raw: string | null | undefined,
  options: { fallback?: string; allowAccountHome?: boolean } = {},
): string {
  const fallback = options.fallback && options.fallback.startsWith("/") ? options.fallback : "/";
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_RETURN_TO_LENGTH) return fallback;

  // Reject any ASCII control characters (tabs, CR, LF, NUL)
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return fallback;
  }

  // Reject backslashes anywhere (browsers normalize `\` to `/` in URLs)
  if (trimmed.includes("\\")) return fallback;

  // Must start with a single leading `/` (rejects `//evil.com`, `http://`, `https://`, `javascript:`)
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return fallback;

  // Reject encoded redirect bypasses in the path portion (single or double encoded `//`, `\`, `:`)
  const pathOnly = trimmed.split(/[?#]/, 1)[0];
  let decodedOnce = pathOnly;
  let decodedTwice = pathOnly;
  try {
    decodedOnce = decodeURIComponent(pathOnly);
    decodedTwice = decodeURIComponent(decodedOnce);
  } catch {
    return fallback;
  }
  for (const candidate of [pathOnly, decodedOnce, decodedTwice]) {
    if (
      candidate.includes("\\") ||
      candidate.startsWith("//") ||
      /^[a-z][a-z0-9+.-]*:/i.test(candidate) ||
      candidate.includes("..")
    ) {
      return fallback;
    }
  }

  // Verify browser URL parser resolves to the exact same synthetic origin
  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://storefront.approvefy.invalid");
  } catch {
    return fallback;
  }
  if (parsed.origin !== "https://storefront.approvefy.invalid") {
    return fallback;
  }
  if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
    return fallback;
  }

  // Prevent redirect loops back into login / auth callback endpoints
  if (AUTH_LOOP_PATH_RE.test(parsed.pathname)) {
    return fallback;
  }

  // Strip any nested `return_to` query param to prevent nested redirect chains
  if (parsed.searchParams.has("return_to")) {
    parsed.searchParams.delete("return_to");
  }

  const normalizedSearch = parsed.searchParams.toString();
  const normalized =
    parsed.pathname + (normalizedSearch ? `?${normalizedSearch}` : "") + (parsed.hash || "");

  if (normalized.length > MAX_RETURN_TO_LENGTH) return fallback;
  return normalized;
}

/**
 * Practical RFC-safe email syntax validation for local pre-flight check before redirecting
 * to Shopify's official hosted sign-in flow.
 */
export function isValidLoginHintEmail(raw: string | null | undefined): boolean {
  if (typeof raw !== "string") return false;
  const email = raw.trim();
  if (!email || email.length > 254) return false;
  if (/[\s\r\n\t\0<>()[\]\\,;:]/.test(email)) return false;
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || !domain || domain.length > 253) return false;
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/**
 * Extracts a safe locale prefix (e.g. `/fr`, `/en-ca`) from a storefront pathname if present.
 */
export function extractLocalePrefix(pathname: string | null | undefined): string {
  if (typeof pathname !== "string") return "";
  const m = pathname.trim().match(/^(\/[a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i);
  return m ? m[1].toLowerCase() : "";
}

/**
 * Builds an official Shopify-hosted login URL for either New Customer Accounts (passwordless OTP)
 * or Classic Customer Accounts, using validated `return_to` and safely encoded `login_hint`.
 *
 * Official Shopify routes used:
 * - New Customer Accounts: `/customer_authentication/login?return_to=...&login_hint=...`
 *   (or `routes.storefront_login_url` with sanitized `return_to` & `login_hint`)
 * - Classic Customer Accounts: `/account/login?return_to=...`
 *   (or `routes.account_login_url` with sanitized `return_to`)
 */
export function buildOfficialShopifyLoginUrl(input: {
  accountVersion: ExtendedCustomerAccountsVersion;
  email?: string | null;
  returnTo?: string | null;
  storefrontLoginUrl?: string | null;
  accountLoginUrl?: string | null;
  localePrefix?: string | null;
}): string {
  const safeReturnTo = sanitizeSafeReturnToPath(input.returnTo, { fallback: "/" });
  const localePrefix =
    typeof input.localePrefix === "string" && /^\/[a-z]{2}(?:-[a-z]{2})?$/i.test(input.localePrefix.trim())
      ? input.localePrefix.trim().toLowerCase()
      : "";
  const cleanEmail = isValidLoginHintEmail(input.email) ? input.email!.trim() : "";

  if (input.accountVersion === "classic") {
    const rawBase = (input.accountLoginUrl || "").trim();
    const safeBase =
      rawBase && rawBase.startsWith("/") && !rawBase.startsWith("//")
        ? rawBase.split(/[?#]/, 1)[0]
        : `${localePrefix}/account/login`;
    const params = new URLSearchParams();
    params.set("return_to", safeReturnTo);
    return `${safeBase}?${params.toString()}`;
  }

  // New Customer Accounts (and safe default when version is unknown/disabled):
  // Use Shopify's official `/customer_authentication/login` endpoint (or `routes.storefront_login_url`).
  let basePath = `${localePrefix}/customer_authentication/login`;
  const params = new URLSearchParams();

  const rawStorefrontLogin = (input.storefrontLoginUrl || "").trim();
  if (rawStorefrontLogin && rawStorefrontLogin.startsWith("/") && !rawStorefrontLogin.startsWith("//")) {
    try {
      const parsed = new URL(rawStorefrontLogin, "https://storefront.approvefy.invalid");
      if (parsed.pathname.includes("/customer_authentication/login")) {
        basePath = parsed.pathname;
        // Preserve Shopify-supplied locale / region_country / ui_hint params
        for (const [k, v] of parsed.searchParams.entries()) {
          if (k === "locale" || k === "region_country" || k === "ui_hint") {
            params.set(k, v);
          }
        }
      }
    } catch {
      // keep default basePath
    }
  }

  params.set("return_to", safeReturnTo);
  if (cleanEmail) {
    params.set("login_hint", cleanEmail);
  }
  return `${basePath}?${params.toString()}`;
}

/**
 * Classic accounts stay detectable for Shopify activation, independently of
 * whether the registration form collects a password.
 */
export function isClassicCustomerAccounts(
  accountVersion: ExtendedCustomerAccountsVersion | null | undefined,
): boolean {
  return accountVersion === "classic";
}

/**
 * Collect a registration password only for Classic stores when the gated
 * Legacy password workflow is enabled. Server collection also requires the
 * shop to have granted unauthenticated_write_customers. New Customer Accounts
 * stay passwordless.
 */
export function shouldCollectRegistrationPassword(
  accountVersion: ExtendedCustomerAccountsVersion | null | undefined,
): boolean {
  const flag = String(process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW || "").trim() === "1";
  const key = String(process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY || "").trim();
  return flag && key.length >= 32 && isClassicCustomerAccounts(accountVersion);
}

/**
 * Classifies the customer's verified storefront experience state strictly from server-verified
 * Shopify App Proxy identity + tenant-scoped PostgreSQL registration state.
 */
export function deriveCustomerExperienceState(input: {
  isAuthenticated: boolean;
  hasApprovedTag: boolean;
  registration: {
    status?: string | null;
    approvalState?: string | null;
    registrationType?: string | null;
    shopifyCompanyId?: string | null;
    shopifyCompanyLocationId?: string | null;
    shopifyCompanyContactId?: string | null;
    customData?: unknown;
  } | null;
  checkoutProtectionMode?: CheckoutProtectionMode;
}): CustomerExperienceState {
  if (!input.isAuthenticated) {
    return "guest";
  }

  const reg = input.registration;
  if (!reg) {
    return input.hasApprovedTag ? "approved_wholesale" : "authenticated_unregistered";
  }

  const meta = readWorkflowMeta(reg.customData);
  const normState = normalizeApprovalState(reg.approvalState, reg.status);
  const pubStatus = (reg.status || "").trim().toLowerCase();

  if (normState === "revocation_failed" || meta.checkoutGrantRevocationIncomplete === true) {
    return "revocation_incomplete";
  }
  if (normState === "revocation_in_progress" || normState === "revocation_completed" || pubStatus === "denied") {
    return "rejected";
  }
  if (normState === "manual_review_required") {
    return "manual_review_required";
  }
  if (
    normState === "approval_in_progress" ||
    normState === "verification_in_progress" ||
    normState === "grant_sync_pending" ||
    // Recoverable approval failures stay in a neutral processing state — never "approved".
    normState === "recoverable_failure"
  ) {
    return "approval_processing";
  }
  if (normState === "verified_approved" || pubStatus === "approved") {
    const isCompany = (reg.registrationType || "").trim().toLowerCase() === "company";
    const hasCompanyTuple = Boolean(
      reg.shopifyCompanyId && reg.shopifyCompanyLocationId && reg.shopifyCompanyContactId,
    );
    if (isCompany && hasCompanyTuple && meta.checkoutGrantSynced !== false) {
      return "approved_b2b_verified";
    }
    return "approved_wholesale";
  }

  return "registration_pending";
}

/**
 * Returns whether the merchant's current Shopify Customer Accounts version is deprecated
 * or incompatible with native B2B features, for Admin UI notices.
 */
export function describeCustomerAccountsCompatibility(
  version: ExtendedCustomerAccountsVersion,
): {
  label: string;
  tone: "success" | "warning" | "critical" | "info";
  supportsOtpHandoff: boolean;
  supportsStrictB2b: boolean;
  summary: string;
  deprecationNotice: string | null;
} {
  switch (version) {
    case "new":
      return {
        label: "New Customer Accounts",
        tone: "success",
        supportsOtpHandoff: true,
        supportsStrictB2b: true,
        summary:
          "Customers sign in with Shopify’s one-time code. Approvefy never collects passwords.",
        deprecationNotice: null,
      };
    case "classic":
      return {
        label: "Classic Customer Accounts",
        tone: "warning",
        supportsOtpHandoff: false,
        supportsStrictB2b: false,
        summary: "Customers sign in on Shopify’s login page. Approvefy never stores passwords.",
        deprecationNotice:
          "Classic accounts are deprecated for B2B. Switch to New Customer Accounts in Shopify Admin → Settings → Customer accounts.",
      };
    case "disabled":
      return {
        label: "Accounts off",
        tone: "critical",
        supportsOtpHandoff: false,
        supportsStrictB2b: false,
        summary:
          "Turn on New Customer Accounts in Shopify Admin → Settings → Customer accounts.",
        deprecationNotice: null,
      };
    case "unknown":
    default:
      return {
        label: "Unknown — refresh",
        tone: "info",
        supportsOtpHandoff: true,
        supportsStrictB2b: false,
        summary: "Account type not confirmed yet. Click Refresh.",
        deprecationNotice: null,
      };
  }
}
