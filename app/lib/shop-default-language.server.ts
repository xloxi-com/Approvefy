/**
 * On install: set AppSettings.defaultLanguage from the Shopify shop primary locale
 * when that language is in CORE_LANGUAGES; otherwise English.
 * Does not overwrite merchants who already configured language options.
 */

import prisma from "../db.server";
import { invalidateCache, shopKey } from "./cache.server";
import {
  CORE_LANGUAGES,
  mapShopLocaleToAppLanguage,
  normalizeLangCode,
} from "./languages";
import { toDbJson } from "./prisma-json.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

async function fetchShopifyPrimaryLocale(admin: AdminGraphqlClient): Promise<string | null> {
  try {
    const res = await admin.graphql(
      `#graphql
      query ShopPrimaryLocale {
        shopLocales(published: true) {
          locale
          primary
        }
      }`,
    );
    const json = (await res.json()) as {
      data?: { shopLocales?: Array<{ locale?: string; primary?: boolean }> };
      errors?: unknown;
    };
    if (json.errors) {
      console.warn("[AppInstall] shopLocales GraphQL errors:", json.errors);
    }
    const locales = json.data?.shopLocales;
    if (!Array.isArray(locales) || locales.length === 0) return null;
    const primary = locales.find((l) => l.primary) || locales[0];
    const locale = typeof primary?.locale === "string" ? primary.locale.trim() : "";
    return locale || null;
  } catch (err) {
    console.warn(
      "[AppInstall] Failed to fetch shop primary locale:",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

function languageOptionsUnconfigured(raw: unknown): boolean {
  if (raw == null) return true;
  if (!Array.isArray(raw)) return true;
  return raw.length === 0;
}

/**
 * Seed default language + core language options from the Shopify store locale.
 * Safe to call on every install/re-auth — skips when language options were already saved.
 */
export async function ensureDefaultLanguageFromShopifyStore(
  admin: AdminGraphqlClient,
  shop: string,
): Promise<string> {
  const key = (shop || "").trim();
  if (!key) return "en";

  const existing = await prisma.appSettings.findUnique({
    where: { shop: key },
    select: { defaultLanguage: true, languageOptions: true },
  });

  if (existing && !languageOptionsUnconfigured(existing.languageOptions)) {
    return normalizeLangCode(existing.defaultLanguage) || "en";
  }

  const shopLocale = await fetchShopifyPrimaryLocale(admin);
  const defaultLanguage = mapShopLocaleToAppLanguage(shopLocale);
  const languageOptions = [...CORE_LANGUAGES];

  await prisma.appSettings.upsert({
    where: { shop: key },
    create: {
      shop: key,
      defaultLanguage,
      languageOptions: toDbJson(languageOptions),
    },
    update: {
      defaultLanguage,
      languageOptions: toDbJson(languageOptions),
      updatedAt: new Date(),
    },
  });
  invalidateCache(shopKey(key, "appSettings"));

  console.info("[AppInstall] Default language seeded from Shopify store", {
    shop: key,
    shopLocale: shopLocale || "(none)",
    defaultLanguage,
  });

  return defaultLanguage;
}
