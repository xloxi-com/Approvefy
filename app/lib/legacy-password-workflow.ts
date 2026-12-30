/**
 * Legacy Customer Accounts password workflow gate.
 * Fail closed unless the dedicated flag and secret are both present.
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

export function shouldCollectLegacyRegistrationPassword(
  accountVersion: ExtendedCustomerAccountsVersion | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isLegacyPasswordWorkflowEnabled(env) && isClassicCustomerAccounts(accountVersion);
}

export function isRegistrationPasswordShapeValid(password: string): boolean {
  const value = String(password || "");
  return (
    value.length >= REGISTRATION_PASSWORD_MIN_LENGTH &&
    value.length <= REGISTRATION_PASSWORD_MAX_LENGTH
  );
}
