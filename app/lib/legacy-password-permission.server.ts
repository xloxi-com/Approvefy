/**
 * Shop-level Classic password collection gate.
 * Fail closed unless the shop granted unauthenticated_write_customers.
 * New Customer Accounts stay passwordless even when the permission exists.
 */

import {
  OPTIONAL_CLASSIC_PASSWORD_ACTIVATION_SCOPES,
} from "./app-scopes.server";
import { shouldCollectRegistrationPassword } from "./storefront-auth";
import { isLegacyPasswordShopAllowed } from "./legacy-password-workflow";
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

export async function shopHasClassicPasswordActivationPermission(
  admin: ScopeAdmin | null | undefined,
): Promise<boolean> {
  if (!admin) return false;
  try {
    const res = await admin.graphql(CURRENT_APP_SCOPES_QUERY);
    const json = (await res.json()) as {
      data?: {
        currentAppInstallation?: {
          accessScopes?: Array<{ handle?: string | null } | null> | null;
        } | null;
      };
      errors?: Array<{ message?: string }>;
    };
    if ((json.errors ?? []).some((error) => error?.message)) return false;
    const handles = (json.data?.currentAppInstallation?.accessScopes ?? []).map(
      (scope) => scope?.handle,
    );
    return grantedScopesIncludeClassicPasswordActivation(handles);
  } catch {
    return false;
  }
}

export async function resolveCollectRegistrationPassword(
  admin: ScopeAdmin | null | undefined,
  shop: string | null | undefined,
  accountVersion: ExtendedCustomerAccountsVersion | null | undefined,
): Promise<boolean> {
  if (!isLegacyPasswordShopAllowed(shop)) return false;
  if (!shouldCollectRegistrationPassword(accountVersion)) return false;
  return shopHasClassicPasswordActivationPermission(admin);
}
