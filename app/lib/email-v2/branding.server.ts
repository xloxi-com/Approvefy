/**
 * Shop branding for email templates.
 * Admin API 2026-10: Shop.brand is not available on the stable channel.
 * Use supported Shop fields only; never request extra scopes for this.
 */

import { getShopDisplayName } from "../liquid-placeholders";
import type { StoreBrandSnapshot } from "./types";
import { safeHex } from "./sanitize";

interface AdminGraphQL {
  graphql: (query: string) => Promise<Response>;
}

type CacheEntry = {
  value: StoreBrandSnapshot;
  expiresAt: number;
};

const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<StoreBrandSnapshot>>();

/** Stable Admin 2026-10 — no shop.brand. */
const SHOP_META_QUERY = `#graphql
  query ApprovefyEmailShopMeta {
    shop {
      name
      contactEmail
      primaryDomain {
        url
        host
      }
    }
  }
`;

function shopKey(shop: string): string {
  return (shop || "").trim().toLowerCase();
}

function emptySnapshot(shop: string): StoreBrandSnapshot {
  return {
    shopName: getShopDisplayName(shop, "Store"),
    contactEmail: "",
    shopUrl: shop ? `https://${shop}` : "",
    logoUrl: "",
    primaryColor: "",
    secondaryColor: "",
    slogan: "",
  };
}

function parseMetaResponse(shop: string, data: unknown): StoreBrandSnapshot {
  const base = emptySnapshot(shop);
  if (!data || typeof data !== "object") return base;
  const root = data as {
    data?: { shop?: Record<string, unknown> };
    errors?: unknown[];
  };
  if (Array.isArray(root.errors) && root.errors.length) return base;
  const row = root.data?.shop;
  if (!row || typeof row !== "object") return base;

  const name = typeof row.name === "string" ? row.name.trim() : "";
  const contactEmail =
    typeof row.contactEmail === "string" ? row.contactEmail.trim() : "";
  const primaryDomain = row.primaryDomain as
    | { url?: string; host?: string }
    | null
    | undefined;
  const shopUrl =
    typeof primaryDomain?.url === "string" && primaryDomain.url.trim()
      ? primaryDomain.url.trim()
      : base.shopUrl;

  return {
    shopName: name ? getShopDisplayName(shop, name) : base.shopName,
    contactEmail,
    shopUrl,
    logoUrl: "",
    primaryColor: "",
    secondaryColor: "",
    slogan: "",
  };
}

/**
 * Optional unstable brand enrich — only if Admin returns data without errors.
 * Never required; never throws; never requests new OAuth scopes.
 */
async function tryUnstableBrandEnrich(
  admin: AdminGraphQL,
  base: StoreBrandSnapshot,
): Promise<StoreBrandSnapshot> {
  try {
    const res = await admin.graphql(`#graphql
      query ApprovefyShopBrandOptional {
        shop {
          brand {
            slogan
            shortDescription
            logo {
              image {
                url
              }
            }
            color {
              primary {
                background
              }
              secondary {
                background
              }
            }
          }
        }
      }
    `);
    const json = (await res.json()) as {
      errors?: unknown[];
      data?: {
        shop?: {
          brand?: {
            slogan?: string | null;
            shortDescription?: string | null;
            logo?: { image?: { url?: string | null } | null } | null;
            color?: {
              primary?: { background?: string | null } | null;
              secondary?: { background?: string | null } | null;
            } | null;
          } | null;
        };
      };
    };
    if (Array.isArray(json.errors) && json.errors.length) return base;
    const brand = json.data?.shop?.brand;
    if (!brand) return base;
    const logoUrl = brand.logo?.image?.url?.trim() || "";
    const primaryColor = safeHex(brand.color?.primary?.background || "", "");
    const secondaryColor = safeHex(brand.color?.secondary?.background || "", "");
    const slogan =
      (typeof brand.slogan === "string" && brand.slogan.trim()) ||
      (typeof brand.shortDescription === "string" && brand.shortDescription.trim()) ||
      "";
    return {
      ...base,
      logoUrl: logoUrl || base.logoUrl,
      primaryColor: primaryColor || base.primaryColor,
      secondaryColor: secondaryColor || base.secondaryColor,
      slogan: slogan || base.slogan,
    };
  } catch {
    return base;
  }
}

export async function fetchStoreBrandSnapshot(
  admin: AdminGraphQL | null | undefined,
  shop: string,
): Promise<StoreBrandSnapshot> {
  const key = shopKey(shop);
  if (!key) return emptySnapshot(shop);

  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.value;

  const pending = inflight.get(key);
  if (pending) return pending;

  const fallback = emptySnapshot(shop);
  if (!admin) return fallback;

  const promise = (async () => {
    try {
      const res = await admin.graphql(SHOP_META_QUERY);
      const json = (await res.json()) as unknown;
      let snapshot = parseMetaResponse(shop, json);
      snapshot = await tryUnstableBrandEnrich(admin, snapshot);
      cache.set(key, { value: snapshot, expiresAt: Date.now() + TTL_MS });
      return snapshot;
    } catch (e) {
      console.warn(
        "[email-v2/branding] Shop meta fetch failed (using fallback):",
        e instanceof Error ? e.message : String(e),
      );
      return fallback;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}

export function invalidateStoreBrandCache(shop: string): void {
  const key = shopKey(shop);
  if (!key) return;
  cache.delete(key);
  inflight.delete(key);
}
