/**
 * Phase 06: Tenant-Scoped Shopify Customer Account Version Detection Service.
 *
 * Uses existing Phase 03C `AppSettings.customerAccountsVersion` with safe in-memory caching,
 * Shopify Admin GraphQL (`shop.customerAccountsV2`) refresh, and graceful error handling.
 *
 * Guarantees:
 * - Strictly tenant-scoped (`shop`).
 * - Never trusts client-side values to determine account version.
 * - Never automatically changes a merchant's Shopify customer account settings.
 * - Never silently falls back to password collection when account version is unknown.
 */

import prisma from "../db.server";
import {
  normalizeTenantShop,
  type CustomerAccountsVersion,
} from "./b2b-persistence.server";
import { sanitizeDiagnosticMessage } from "./b2b-approval-state";
import type { ExtendedCustomerAccountsVersion } from "./storefront-auth";

export type CustomerAccountsAdminGraphQL = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export interface CustomerAccountsConfigSnapshot {
  shop: string;
  version: ExtendedCustomerAccountsVersion;
  loginLinksVisibleOnStorefrontAndCheckout: boolean | null;
  loginRequiredAtCheckout: boolean | null;
  accountUrl: string | null;
  source: "shopify_live" | "cache" | "database" | "fallback_unknown";
  refreshedAt: string | null;
  error?: string;
}

const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 500;
const accountVersionCache = new Map<
  string,
  { snapshot: CustomerAccountsConfigSnapshot; expiresAt: number }
>();

export function clearCustomerAccountsVersionCache(shop?: string): void {
  if (shop) {
    accountVersionCache.delete(normalizeTenantShop(shop));
  } else {
    accountVersionCache.clear();
  }
}

function normalizePersistedVersion(raw: string | null | undefined): ExtendedCustomerAccountsVersion {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "new" || s === "new_customer_accounts") return "new";
  if (s === "classic") return "classic";
  if (s === "disabled") return "disabled";
  return "unknown";
}

function toDbColumnValue(v: ExtendedCustomerAccountsVersion): string {
  return v === "new" || v === "classic" || v === "disabled" ? v : "unknown";
}

/**
 * Queries Shopify Admin GraphQL (`2026-10`) for the merchant's official `customerAccountsV2`
 * configuration, persists it to `AppSettings.customerAccountsVersion` (when `persist !== false`),
 * and caches it per-tenant.
 */
export async function detectShopifyCustomerAccountsVersion(
  admin: CustomerAccountsAdminGraphQL,
  shop: string,
  options: {
    forceRefresh?: boolean;
    persist?: boolean;
    db?: typeof prisma;
    now?: () => Date;
  } = {},
): Promise<CustomerAccountsConfigSnapshot> {
  const normalizedShop = normalizeTenantShop(shop);
  const db = options.db ?? prisma;
  const nowFn = options.now ?? (() => new Date());
  const nowMs = nowFn().getTime();

  if (!options.forceRefresh) {
    const cached = accountVersionCache.get(normalizedShop);
    if (cached && cached.expiresAt > nowMs) {
      return { ...cached.snapshot, source: "cache" };
    }
  }

  try {
    const res = await admin.graphql(
      `#graphql
      query ApprovefyShopCustomerAccountsConfig {
        shop {
          customerAccountsV2 {
            customerAccountsVersion
            loginLinksVisibleOnStorefrontAndCheckout
            loginRequiredAtCheckout
            url
          }
        }
      }`,
    );
    const json = (await res.json()) as {
      data?: {
        shop?: {
          customerAccountsV2?: {
            customerAccountsVersion?: string | null;
            loginLinksVisibleOnStorefrontAndCheckout?: boolean | null;
            loginRequiredAtCheckout?: boolean | null;
            url?: string | null;
          } | null;
        } | null;
      };
      errors?: Array<{ message?: string }>;
    };

    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      throw new Error(topErr);
    }

    const v2 = json.data?.shop?.customerAccountsV2;
    let version: ExtendedCustomerAccountsVersion = "unknown";
    if (!v2) {
      version = "disabled";
    } else {
      const enumRaw = (v2.customerAccountsVersion || "").trim().toUpperCase();
      const visible = v2.loginLinksVisibleOnStorefrontAndCheckout;
      const hasUrl = Boolean(v2.url && v2.url.trim());
      if (visible === false && !hasUrl) {
        version = "disabled";
      } else if (enumRaw === "NEW_CUSTOMER_ACCOUNTS") {
        version = "new";
      } else if (enumRaw === "CLASSIC") {
        version = "classic";
      } else {
        version = "unknown";
      }
    }

    const snapshot: CustomerAccountsConfigSnapshot = {
      shop: normalizedShop,
      version,
      loginLinksVisibleOnStorefrontAndCheckout:
        typeof v2?.loginLinksVisibleOnStorefrontAndCheckout === "boolean"
          ? v2.loginLinksVisibleOnStorefrontAndCheckout
          : null,
      loginRequiredAtCheckout:
        typeof v2?.loginRequiredAtCheckout === "boolean"
          ? v2.loginRequiredAtCheckout
          : null,
      accountUrl: v2?.url?.trim() || null,
      source: "shopify_live",
      refreshedAt: nowFn().toISOString(),
    };

    if (options.persist !== false) {
      const dbVal = toDbColumnValue(version) as CustomerAccountsVersion;
      await db.appSettings
        .upsert({
          where: { shop: normalizedShop },
          create: {
            shop: normalizedShop,
            customerAccountsVersion: dbVal,
          },
          update: {
            customerAccountsVersion: dbVal,
          },
        })
        .catch(() => {});
    }

    accountVersionCache.set(normalizedShop, {
      snapshot,
      expiresAt: nowMs + CACHE_TTL_MS,
    });
    if (accountVersionCache.size > CACHE_MAX_ENTRIES) {
      const oldest = accountVersionCache.keys().next().value;
      if (oldest) accountVersionCache.delete(oldest);
    }

    return snapshot;
  } catch (err) {
    const safeErr = sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err));

    // Graceful fallback to last persisted DB value (never defaults to "classic"!)
    try {
      const row = await db.appSettings.findUnique({
        where: { shop: normalizedShop },
        select: { customerAccountsVersion: true },
      });
      const persisted = normalizePersistedVersion(row?.customerAccountsVersion);
      if (persisted !== "unknown") {
        return {
          shop: normalizedShop,
          version: persisted,
          loginLinksVisibleOnStorefrontAndCheckout: null,
          loginRequiredAtCheckout: null,
          accountUrl: null,
          source: "database",
          refreshedAt: null,
          error: safeErr,
        };
      }
    } catch {
      // ignore secondary DB error
    }

    return {
      shop: normalizedShop,
      version: "unknown",
      loginLinksVisibleOnStorefrontAndCheckout: null,
      loginRequiredAtCheckout: null,
      accountUrl: null,
      source: "fallback_unknown",
      refreshedAt: null,
      error: safeErr,
    };
  }
}

/**
 * Fast read-only lookup for storefront App Proxy routes (`api.config`, `api.register`)
 * from tenant-scoped `AppSettings.customerAccountsVersion`.
 */
export async function readPersistedCustomerAccountsVersion(
  shop: string,
  db: typeof prisma = prisma,
): Promise<ExtendedCustomerAccountsVersion> {
  const normalizedShop = normalizeTenantShop(shop);
  const cached = accountVersionCache.get(normalizedShop);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.snapshot.version;
  }
  const row = await db.appSettings.findUnique({
    where: { shop: normalizedShop },
    select: { customerAccountsVersion: true },
  });
  return normalizePersistedVersion(row?.customerAccountsVersion);
}

/**
 * Storefront password policy: a missing DB value is unknown, not "new".
 * When persisted state is unknown, confirm the live Shopify account version
 * before deciding whether a password field may be collected.
 * Never persist from this storefront path, and never collect passwords unless
 * classic accounts are confirmed.
 */
export async function resolveStorefrontCustomerAccountsVersion(
  admin: CustomerAccountsAdminGraphQL | null | undefined,
  shop: string,
): Promise<ExtendedCustomerAccountsVersion> {
  const persisted = await readPersistedCustomerAccountsVersion(shop);
  if (persisted !== "unknown" || !admin || !shop) return persisted;
  try {
    const detected = await detectShopifyCustomerAccountsVersion(admin, shop, { persist: false });
    if (
      detected.version === "classic" ||
      detected.version === "new" ||
      detected.version === "disabled"
    ) {
      return detected.version;
    }
  } catch {
    /* Keep unknown. */
  }
  return "unknown";
}
