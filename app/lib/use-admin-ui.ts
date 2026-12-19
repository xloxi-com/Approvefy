/**
 * Admin UI chrome language + strings.
 * Independent of storefront defaultLanguage / formTranslations.
 */
import { useRouteLoaderData } from "react-router";
import { getAdminUiStrings, type AdminUiStrings } from "./admin-ui-i18n";
import { normalizeLangCode } from "./languages";

type AppLayoutLoaderData = {
  adminUiLanguage?: string;
  adminUiLanguageSource?: string;
};

export function useAdminUiLanguage(): string {
  const data = useRouteLoaderData("routes/app") as AppLayoutLoaderData | undefined;
  return normalizeLangCode(data?.adminUiLanguage || "") || "en";
}

export function useAdminUiStrings(): AdminUiStrings {
  return getAdminUiStrings(useAdminUiLanguage());
}

export function useAdminUi(): {
  language: string;
  strings: AdminUiStrings;
  source?: string;
} {
  const data = useRouteLoaderData("routes/app") as AppLayoutLoaderData | undefined;
  const language = normalizeLangCode(data?.adminUiLanguage || "") || "en";
  return {
    language,
    strings: getAdminUiStrings(language),
    source: data?.adminUiLanguageSource,
  };
}
