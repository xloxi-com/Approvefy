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
export const LEGACY_PASSWORD_SHOPS_ENV = "APPROVEFY_LEGACY_PASSWORD_SHOPS";
export const DEFAULT_LEGACY_PASSWORD_SHOPS = ["shopravi-nl.myshopify.com"] as const;
export const REGISTRATION_PASSWORD_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const REGISTRATION_PASSWORD_MIN_LENGTH = 5;
export const REGISTRATION_PASSWORD_MAX_LENGTH = 40;

function normalizeShopDomain(shop: string | null | undefined): string {
  return String(shop || "")
    .trim()
    .toLowerCase();
}

export function resolveLegacyPasswordShopAllowlist(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const raw = String(env[LEGACY_PASSWORD_SHOPS_ENV] || "").trim();
  const source = raw
    ? raw.split(",")
    : [...DEFAULT_LEGACY_PASSWORD_SHOPS];
  return [
    ...new Set(
      source
        .map((shop) => normalizeShopDomain(shop))
        .filter(Boolean),
    ),
  ];
}

export function isLegacyPasswordShopAllowed(
  shop: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const shopDomain = normalizeShopDomain(shop);
  if (!shopDomain) return false;
  return resolveLegacyPasswordShopAllowlist(env).includes(shopDomain);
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

export function isLegacyPasswordWorkflowEnabledForShop(
  shop: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isLegacyPasswordWorkflowEnabled(env) && isLegacyPasswordShopAllowed(shop, env);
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
