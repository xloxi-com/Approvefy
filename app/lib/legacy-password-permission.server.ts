/**
 * Shop-level Classic password collection gate.
 * Fail closed unless the shop granted unauthenticated_write_customers.
 * New Customer Accounts stay passwordless even when the permission exists.
 */

import {
  OPTIONAL_CLASSIC_PASSWORD_ACTIVATION_SCOPES,
} from "./app-scopes.server";
import { isClassicCustomerAccounts } from "./storefront-auth";
import {
  isLegacyPasswordWorkflowEnabledForShop,
  type RegistrationPasswordEligibility,
} from "./legacy-password-workflow";
import type { ExtendedCustomerAccountsVersion } from "./storefront-auth";

export const CLASSIC_PASSWORD_ACTIVATION_SCOPE =
  OPTIONAL_CLASSIC_PASSWORD_ACTIVATION_SCOPES[0];

type ScopeAdmin = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

const CURRENT_APP_SCOPES_QUERY = `#graphql
  query ApprovefyClassicPasswordActivationScopes {
    currentAppInstallation {
      accessScopes {
        handle
      }
    }
    shop {
      customerAccountsV2 {
        customerAccountsVersion
      }
    }
  }
`;

export function grantedScopesIncludeClassicPasswordActivation(
  scopes: Array<string | null | undefined> | null | undefined,
): boolean {
  if (!Array.isArray(scopes)) return false;
  return scopes.some(
    (scope) => String(scope || "").trim().toLowerCase() === CLASSIC_PASSWORD_ACTIVATION_SCOPE,
  );
}

type InstallationCheck = {
  granted: boolean;
  liveAccountVersion: string;
};

/** Returns null when Shopify could not confirm the installation's scopes. */
async function readInstallationCheck(
  admin: ScopeAdmin | null | undefined,
): Promise<InstallationCheck | null> {
  if (!admin) return null;
  try {
    const res = await admin.graphql(CURRENT_APP_SCOPES_QUERY);
    const json = (await res.json()) as {
      data?: {
        currentAppInstallation?: {
          accessScopes?: Array<{ handle?: string | null } | null> | null;
        } | null;
        shop?: {
          customerAccountsV2?: { customerAccountsVersion?: string | null } | null;
        } | null;
      };
      errors?: Array<{ message?: string }>;
    };
    if (Array.isArray(json.errors) ? json.errors.length > 0 : Boolean(json.errors)) return null;
    const scopes = json.data?.currentAppInstallation?.accessScopes;
    if (!Array.isArray(scopes)) return null;
    return {
      granted: grantedScopesIncludeClassicPasswordActivation(scopes.map((scope) => scope?.handle)),
      liveAccountVersion: String(
        json.data?.shop?.customerAccountsV2?.customerAccountsVersion || "",
      )
        .trim()
        .toUpperCase(),
    };
  } catch {
    return null;
  }
}

export async function shopHasClassicPasswordActivationPermission(
  admin: ScopeAdmin | null | undefined,
): Promise<boolean> {
  return (await readInstallationCheck(admin))?.granted === true;
}

export async function resolveRegistrationPasswordEligibility(
  admin: ScopeAdmin | null | undefined,
  shop: string | null | undefined,
  accountVersion: ExtendedCustomerAccountsVersion | null | undefined,
): Promise<RegistrationPasswordEligibility> {
  if (!isLegacyPasswordWorkflowEnabledForShop(shop)) return "workflow_disabled";
  if (!isClassicCustomerAccounts(accountVersion)) {
    return !accountVersion || accountVersion === "unknown" ? "unavailable" : "not_classic";
  }
  const check = await readInstallationCheck(admin);
  if (!check) return "unavailable";
  // The stored version can lag behind a migration to New Customer Accounts.
  if (check.liveAccountVersion && check.liveAccountVersion !== "CLASSIC") return "not_classic";
  return check.granted ? "eligible" : "permission_missing";
}

export async function resolveCollectRegistrationPassword(
  admin: ScopeAdmin | null | undefined,
  shop: string | null | undefined,
  accountVersion: ExtendedCustomerAccountsVersion | null | undefined,
): Promise<boolean> {
  return (await resolveRegistrationPasswordEligibility(admin, shop, accountVersion)) === "eligible";
}
