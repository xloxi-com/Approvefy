/**
 * Phase 04: Shopify B2B Plan Capabilities, Customer Accounts Version & Opt-In Strict B2B Mode Validation.
 *
 * Security & Compatibility guarantees:
 * - Strict B2B Mode remains strictly opt-in (`false` by default) for all existing and new merchants.
 * - Never changes production OAuth scopes or API version.
 * - Validates shop B2B capability before allowing Strict B2B Mode configuration.
 * - Does NOT activate or advertise native Shopify Cart & Checkout Validation Function enforcement
 *   in Phase 04 (native checkout enforcement belongs to Phase 05).
 */

import prisma from "../db.server";
import {
  DEFAULT_B2B_ACCESS_SETTINGS,
  getB2bAccessSettingsForShop,
  normalizeTenantShop,
  saveB2bAccessSettingsForShop,
  type B2bAccessSettings,
  type CustomerAccountsVersion,
} from "./b2b-persistence.server";
import { classifyAndSanitizeShopifyError } from "./b2b-approval-state";
import { dedupeRequestInflight } from "./request-inflight.server";

export type CapabilityAdminGraphQL = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export interface ShopB2bCapabilities {
  shopifyPlus: boolean;
  planDisplayName: string | null;
  b2bCompaniesAccessible: boolean;
  customerAccountsVersion: CustomerAccountsVersion;
  loginRequiredAtCheckout: boolean;
  supportedForStrictB2bMode: boolean;
  errorCode?: string;
  reason?: string;
}

/**
 * Inspects a merchant's Shopify plan, Customer Accounts version (`customerAccountsV2`),
 * and read access to B2B Companies without performing any mutation.
 */
export async function inspectShopB2bCapabilities(
  admin: CapabilityAdminGraphQL,
  shop: string,
  opts?: { persistCustomerAccountsVersion?: boolean; db?: typeof prisma },
): Promise<ShopB2bCapabilities> {
  const normalizedShop = normalizeTenantShop(shop);
  return dedupeRequestInflight(
    "b2b-capabilities",
    `${normalizedShop}:${opts?.persistCustomerAccountsVersion === true ? "persist" : "read"}`,
    () => inspectShopB2bCapabilitiesOnce(admin, normalizedShop, opts),
  );
}

async function inspectShopB2bCapabilitiesOnce(
  admin: CapabilityAdminGraphQL,
  shop: string,
  opts?: { persistCustomerAccountsVersion?: boolean; db?: typeof prisma },
): Promise<ShopB2bCapabilities> {
  const normalizedShop = normalizeTenantShop(shop);
  let shopifyPlus = false;
  let planDisplayName: string | null = null;
  let customerAccountsVersion: CustomerAccountsVersion = "unknown";
  let loginRequiredAtCheckout = false;
  let b2bCompaniesAccessible = false;
  let errorCode: string | undefined;
  let reason: string | undefined;

  try {
    const res = await admin.graphql(
      `#graphql
      query ShopB2bCapabilities {
        shop {
          plan {
            shopifyPlus
            publicDisplayName
          }
          customerAccountsV2 {
            customerAccountsVersion
            loginRequiredAtCheckout
          }
        }
      }`,
    );
    const json = (await res.json()) as {
      data?: {
        shop?: {
          plan?: { shopifyPlus?: boolean; publicDisplayName?: string };
          customerAccountsV2?: {
            customerAccountsVersion?: string;
            loginRequiredAtCheckout?: boolean;
          };
        };
      };
      errors?: Array<{ message?: string }>;
    };

    if (json.errors?.length) {
      const classified = classifyAndSanitizeShopifyError(
        json.errors.map((e) => e.message).filter(Boolean).join("; "),
      );
      errorCode = classified.code;
      reason = classified.safeMessage;
    } else {
      const shopNode = json.data?.shop;
      shopifyPlus = shopNode?.plan?.shopifyPlus === true;
      planDisplayName = shopNode?.plan?.publicDisplayName?.trim() || null;
      const versionRaw = (shopNode?.customerAccountsV2?.customerAccountsVersion || "")
        .trim()
        .toUpperCase();
      if (versionRaw === "CLASSIC") {
        customerAccountsVersion = "classic";
      } else if (versionRaw === "NEW_CUSTOMER_ACCOUNTS") {
        customerAccountsVersion = "new";
      }
      loginRequiredAtCheckout = shopNode?.customerAccountsV2?.loginRequiredAtCheckout === true;
    }
  } catch (err) {
    const classified = classifyAndSanitizeShopifyError(err);
    errorCode = classified.code;
    reason = classified.safeMessage;
  }

  // Lightweight read-only probe of B2B Companies availability (does not mutate Shopify).
  try {
    const probeRes = await admin.graphql(
      `#graphql
      query ProbeShopB2bCompaniesAccess {
        companies(first: 1) {
          nodes {
            id
          }
        }
      }`,
    );
    const probeJson = (await probeRes.json()) as {
      data?: { companies?: { nodes?: Array<{ id?: string }> } };
      errors?: Array<{ message?: string }>;
    };
    if (!probeJson.errors?.length && probeJson.data?.companies) {
      b2bCompaniesAccessible = true;
    } else if (probeJson.errors?.length) {
      const classified = classifyAndSanitizeShopifyError(
        probeJson.errors.map((e) => e.message).filter(Boolean).join("; "),
      );
      errorCode = errorCode ?? classified.code;
      reason = reason ?? classified.safeMessage;
    }
  } catch (err) {
    const classified = classifyAndSanitizeShopifyError(err);
    errorCode = errorCode ?? classified.code;
    reason = reason ?? classified.safeMessage;
  }

  const supportedForStrictB2bMode =
    shopifyPlus && b2bCompaniesAccessible && customerAccountsVersion === "new";

  if (!supportedForStrictB2bMode && !reason) {
    if (!shopifyPlus || !b2bCompaniesAccessible) {
      reason =
        "Strict B2B Mode requires Shopify Plus with B2B Companies access enabled on this store.";
      errorCode = errorCode ?? "UNSUPPORTED_B2B_PLAN";
    } else if (customerAccountsVersion !== "new") {
      reason =
        "Strict B2B Mode requires Shopify New Customer Accounts (not Classic Customer Accounts).";
      errorCode = errorCode ?? "UNSUPPORTED_B2B_PLAN";
    }
  }

  if (opts?.persistCustomerAccountsVersion) {
    await saveB2bAccessSettingsForShop(
      normalizedShop,
      { customerAccountsVersion },
      opts.db ?? prisma,
    );
  }

  return {
    shopifyPlus,
    planDisplayName,
    b2bCompaniesAccessible,
    customerAccountsVersion,
    loginRequiredAtCheckout,
    supportedForStrictB2bMode,
    ...(errorCode ? { errorCode } : {}),
    ...(reason ? { reason } : {}),
  };
}

/**
 * Validates merchant B2B capabilities before allowing opt-in `strictB2bMode` activation.
 * Disabling Strict B2B Mode is always allowed so merchants can safely remain on legacy wholesale.
 */
export async function validateAndSaveB2bAccessSettings(
  admin: CapabilityAdminGraphQL,
  shop: string,
  desired: Partial<B2bAccessSettings>,
  db: typeof prisma = prisma,
): Promise<{
  ok: boolean;
  settings: B2bAccessSettings;
  customerAccountsVersion: CustomerAccountsVersion;
  capabilities?: ShopB2bCapabilities;
  error?: string;
  errorCode?: string;
  phase05CheckoutValidationActive: false;
}> {
  const normalizedShop = normalizeTenantShop(shop);
  const current = await getB2bAccessSettingsForShop(normalizedShop, db);
  const nextStrict =
    typeof desired.strictB2bMode === "boolean"
      ? desired.strictB2bMode
      : current.settings.strictB2bMode;

  if (nextStrict) {
    const capabilities = await inspectShopB2bCapabilities(admin, normalizedShop, {
      persistCustomerAccountsVersion: true,
      db,
    });
    if (!capabilities.supportedForStrictB2bMode) {
      return {
        ok: false,
        settings: { ...DEFAULT_B2B_ACCESS_SETTINGS, ...current.settings, strictB2bMode: false },
        customerAccountsVersion: capabilities.customerAccountsVersion,
        capabilities,
        error:
          capabilities.reason ||
          "Strict B2B Mode cannot be enabled until Shopify Plus B2B and New Customer Accounts are verified.",
        errorCode: capabilities.errorCode || "UNSUPPORTED_B2B_PLAN",
        phase05CheckoutValidationActive: false,
      };
    }

    const saved = await saveB2bAccessSettingsForShop(
      normalizedShop,
      {
        b2bAccessSettings: {
          ...desired,
          strictB2bMode: true,
          requireCompanyAssociation: desired.requireCompanyAssociation ?? true,
          requireOrderingPermission: desired.requireOrderingPermission ?? true,
        },
        customerAccountsVersion: capabilities.customerAccountsVersion,
      },
      db,
    );

    return {
      ok: true,
      settings: saved.settings,
      customerAccountsVersion: saved.customerAccountsVersion,
      capabilities,
      phase05CheckoutValidationActive: false,
    };
  }

  const saved = await saveB2bAccessSettingsForShop(
    normalizedShop,
    {
      b2bAccessSettings: {
        ...desired,
        strictB2bMode: false,
      },
    },
    db,
  );
  return {
    ok: true,
    settings: saved.settings,
    customerAccountsVersion: saved.customerAccountsVersion,
    phase05CheckoutValidationActive: false,
  };
}
