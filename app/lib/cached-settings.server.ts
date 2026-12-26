/**
 * Shop-scoped cached reads for hot paths (api.config, admin loaders).
 */
import prisma from "../db.server";
import { CACHE_TTL, getCache, setCache, shopKey } from "./cache.server";
import { dedupeRequestInflight } from "./request-inflight.server";

/** Coalesce concurrent identical reads. Workers keep this request-scoped. */
function dedupeInflight<T>(key: string, load: () => Promise<T>): Promise<T> {
  return dedupeRequestInflight("cached-settings", key, load);
}

export type CachedAppSettingsRow = {
  updatedAt: Date;
  defaultLanguage: string;
  shopCountryCode: string | null;
  formTranslations: unknown;
  languageOptions: unknown;
  customCss: string | null;
  themeSettings: unknown;
  customerApprovalSettings: unknown;
  privacySettings: unknown;
  customerAccountsVersion: string | null;
  b2bAccessSettings: unknown;
  merchantPlan: string;
};

export type CachedFormConfigRow = {
  id: string;
  fields: unknown;
  name: string;
  formType: string;
  isDefault: boolean;
  enabled: boolean;
  showProgressBar: boolean;
  storefrontHeading: string | null;
  storefrontDescription: string | null;
  storefrontSubmitButtonText: string | null;
  customerTags: unknown;
  saveGeneration: number;
  updatedAt: Date;
};

const appSettingsSelect = {
  updatedAt: true,
  defaultLanguage: true,
  shopCountryCode: true,
  formTranslations: true,
  languageOptions: true,
  customCss: true,
  themeSettings: true,
  customerApprovalSettings: true,
  privacySettings: true,
  customerAccountsVersion: true,
  b2bAccessSettings: true,
  merchantPlan: true,
} as const;

const formConfigSelect = {
  id: true,
  fields: true,
  name: true,
  formType: true,
  isDefault: true,
  enabled: true,
  showProgressBar: true,
  storefrontHeading: true,
  storefrontDescription: true,
  storefrontSubmitButtonText: true,
  customerTags: true,
  saveGeneration: true,
  updatedAt: true,
} as const;

export async function getCachedAppSettings(shop: string): Promise<CachedAppSettingsRow | null> {
  const key = shopKey(shop, "appSettings");
  const cached = getCache<CachedAppSettingsRow | null>(key);
  if (cached !== undefined) return cached;

  return dedupeInflight(key, async () => {
    const hit = getCache<CachedAppSettingsRow | null>(key);
    if (hit !== undefined) return hit;
    try {
      const row = await prisma.appSettings.findUnique({
        where: { shop },
        select: appSettingsSelect,
      });
      setCache(key, row, row ? CACHE_TTL.appSettings : 15_000);
      return row;
    } catch {
      return null;
    }
  });
}

export async function getCachedFormConfig(
  shop: string,
  opts?: { formId?: string | null; formType?: string | null },
): Promise<CachedFormConfigRow | null> {
  const formId = opts?.formId?.trim() || "";
  const formType = opts?.formType?.trim() || "";
  const cacheKey = shopKey(
    shop,
    formId ? `formConfig:${formId}` : formType ? `formConfig:type:${formType}` : "formConfig",
  );
  const cached = getCache<CachedFormConfigRow>(cacheKey);
  if (cached) return cached;

  return dedupeInflight(cacheKey, async () => {
    const hit = getCache<CachedFormConfigRow>(cacheKey);
    if (hit) return hit;
    try {
      let row: CachedFormConfigRow | null = null;
      if (formId) {
        row = await prisma.formConfig.findFirst({
          where: { id: formId, shop },
          select: formConfigSelect,
        });
        if (row) setCache(cacheKey, row, CACHE_TTL.formConfig);
        return row;
      }
      if (formType) {
        row = (await prisma.formConfig.findFirst({
          where: { shop, formType },
          select: formConfigSelect,
        } as never)) as CachedFormConfigRow | null;
        if (row) {
          setCache(cacheKey, row, CACHE_TTL.formConfig);
          return row;
        }
      }
      // Same resolution as the storefront snapshot publisher: enabled default first.
      row = (await prisma.formConfig.findFirst({
        where: { shop },
        orderBy: [{ enabled: "desc" }, { isDefault: "desc" }, { createdAt: "asc" }],
        select: formConfigSelect,
      } as never)) as CachedFormConfigRow | null;
      if (row) setCache(cacheKey, row, CACHE_TTL.formConfig);
      return row;
    } catch {
      return null;
    }
  });
}
