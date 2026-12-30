/**
 * Legacy Customer Accounts password workflow gate.
 * Fail closed unless the dedicated flag and secret are both present.
 * Every shop is eligible at this layer; collection additionally requires
 * Classic accounts and the unauthenticated_write_customers grant.
 * New Customer Accounts stay passwordless.
 */

import {
  isClassicCustomerAccounts,
  type ExtendedCustomerAccountsVersion,
} from "./storefront-auth";

export const LEGACY_PASSWORD_WORKFLOW_FLAG = "APPROVEFY_LEGACY_PASSWORD_WORKFLOW";
export const REGISTRATION_PASSWORD_KEY_ENV = "APPROVEFY_REGISTRATION_PASSWORD_KEY";
export const REGISTRATION_PASSWORD_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const REGISTRATION_PASSWORD_MIN_LENGTH = 5;
export const REGISTRATION_PASSWORD_MAX_LENGTH = 40;

/** Only values with these prefixes belong to this workflow. Older values are never touched. */
export const REGISTRATION_PASSWORD_CIPHER_PREFIX = "enc:regpwd:v3:";
export const REGISTRATION_PASSWORD_CLAIM_PREFIX = "claim:regpwd:v3:";
/** Left on pending rows after expired ciphertext is destroyed. Holds no secret. */
export const REGISTRATION_PASSWORD_EXPIRED_MARKER = "expired:regpwd:v3:";

export const REGISTRATION_PASSWORD_LENGTH_ERROR = "Enter a password between 5 and 40 characters.";
export const REGISTRATION_PASSWORD_STORE_ERROR = "Registration password could not be stored.";
export const REGISTRATION_PASSWORD_UNAVAILABLE_ERROR =
  "We can't accept a password on this form right now. Refresh the page and try again.";
export const REGISTRATION_PASSWORD_RETRY_ERROR =
  "We couldn't verify password registration right now. Please try again shortly.";
export const REGISTRATION_PASSWORD_EXISTING_ACCOUNT_ERROR =
  "You already have an account with this store. Refresh the page and submit without a password.";
export const REGISTRATION_PASSWORD_EMAIL_REQUIRED_ERROR =
  "Enter an email address to register with a password.";

export const REGISTRATION_PASSWORD_STALE_FORM_ERROR =
  "This form now asks for a password. Refresh the page and try again.";

/**
 * Sent by the storefront in the honeypot field alongside a password. Server
 * versions from before this guard silently dropped passwords, but they reject
 * any filled honeypot before saving anything. While old and new versions overlap
 * during a deploy or rollback, the customer is asked to retry instead.
 */
export const REGISTRATION_PASSWORD_ROLLOUT_GUARD = "afy-pw-guard-v1";

/** Removes the rollout guard so the honeypot check only sees real trap values. */
export function consumeRegistrationPasswordRolloutGuard(
  formData: FormData,
  honeypotField: string,
): boolean {
  const values = formData.getAll(honeypotField);
  if (values.length !== 1 || values[0] !== REGISTRATION_PASSWORD_ROLLOUT_GUARD) return false;
  formData.set(honeypotField, "");
  return true;
}

function normalizeShopDomain(shop: string | null | undefined): string {
  return String(shop || "")
    .trim()
    .toLowerCase();
}

export function hasDedicatedRegistrationPasswordKey(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (env[REGISTRATION_PASSWORD_KEY_ENV] || "").trim().length >= 32;
}

export function isLegacyPasswordWorkflowEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    String(env[LEGACY_PASSWORD_WORKFLOW_FLAG] || "").trim() === "1" &&
    hasDedicatedRegistrationPasswordKey(env)
  );
}

/** Any identified shop qualifies; an empty shop fails closed. */
export function isLegacyPasswordWorkflowEnabledForShop(
  shop: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isLegacyPasswordWorkflowEnabled(env) && normalizeShopDomain(shop) !== "";
}

export function shouldCollectLegacyRegistrationPassword(
  accountVersion: ExtendedCustomerAccountsVersion | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
  shop?: string | null,
): boolean {
  return (
    isLegacyPasswordWorkflowEnabledForShop(shop, env) &&
    isClassicCustomerAccounts(accountVersion)
  );
}

export function isRegistrationPasswordShapeValid(password: string): boolean {
  const value = String(password || "");
  return (
    value.length >= REGISTRATION_PASSWORD_MIN_LENGTH &&
    value.length <= REGISTRATION_PASSWORD_MAX_LENGTH
  );
}

export function isStoredRegistrationPassword(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value.startsWith(REGISTRATION_PASSWORD_CIPHER_PREFIX) ||
      value.startsWith(REGISTRATION_PASSWORD_CLAIM_PREFIX) ||
      value === REGISTRATION_PASSWORD_EXPIRED_MARKER)
  );
}

/** Prisma `where` fragment matching only ciphertext written by this workflow. */
export function storedRegistrationPasswordWhere() {
  return {
    OR: [
      { passwordHash: { startsWith: REGISTRATION_PASSWORD_CIPHER_PREFIX } },
      { passwordHash: { startsWith: REGISTRATION_PASSWORD_CLAIM_PREFIX } },
      { passwordHash: { startsWith: REGISTRATION_PASSWORD_EXPIRED_MARKER } },
    ],
  };
}

/** Saved storefront visibility: hidden only when explicitly disabled. */
export function isPasswordFieldVisible(enabled: unknown): boolean {
  if (enabled === false || enabled === 0) return false;
  if (typeof enabled === "string") {
    const s = enabled.trim().toLowerCase();
    if (s === "false" || s === "0" || s === "off" || s === "no") return false;
  }
  return true;
}

export function formHasVisiblePasswordField(fields: unknown): boolean {
  if (!Array.isArray(fields)) return false;
  return fields.some((field) => {
    if (!field || typeof field !== "object") return false;
    const f = field as { type?: unknown; enabled?: unknown };
    return (
      String(f.type ?? "")
        .trim()
        .toLowerCase() === "password" && isPasswordFieldVisible(f.enabled)
    );
  });
}

export type RegistrationPasswordEligibility =
  | "eligible"
  | "workflow_disabled"
  | "not_classic"
  | "permission_missing"
  | "unavailable";

export type RegistrationPasswordSubmission =
  | { ok: true; store: boolean }
  | { ok: false; status: 400 | 409 | 503; error: string };

/**
 * Decide what happens to a submitted password. A non-empty password is either
 * stored or rejected with an explicit error; it is never silently dropped.
 */
export function evaluateRegistrationPasswordSubmission(input: {
  password: string;
  eligibility: RegistrationPasswordEligibility;
  fieldVisible: boolean;
  existingCustomer: boolean;
}): RegistrationPasswordSubmission {
  if (!input.password) return { ok: true, store: false };
  if (input.eligibility === "unavailable") {
    return { ok: false, status: 503, error: REGISTRATION_PASSWORD_RETRY_ERROR };
  }
  if (input.eligibility !== "eligible") {
    return { ok: false, status: 409, error: REGISTRATION_PASSWORD_UNAVAILABLE_ERROR };
  }
  if (input.existingCustomer) {
    return { ok: false, status: 409, error: REGISTRATION_PASSWORD_EXISTING_ACCOUNT_ERROR };
  }
  if (!input.fieldVisible) {
    return { ok: false, status: 409, error: REGISTRATION_PASSWORD_UNAVAILABLE_ERROR };
  }
  if (!isRegistrationPasswordShapeValid(input.password)) {
    return { ok: false, status: 400, error: REGISTRATION_PASSWORD_LENGTH_ERROR };
  }
  return { ok: true, store: true };
}
