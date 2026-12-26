import type { HeadersFunction, LoaderFunctionArgs } from "react-router";

import {
  Outlet,
  useLoaderData,
  useLocation,
  useRouteError,
  useSearchParams,
} from "react-router";
import { useCallback, memo, lazy, Suspense, useEffect } from "react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import {
  enforceAppBillingGate,
  resolveHasActiveAppSubscription,
} from "../lib/app-billing-gate.server";
import { runAppInstallSetup } from "../lib/app-install.server";
import { scheduleBackgroundTask } from "../lib/background-task.server";
import { scheduleStorefrontFormSnapshotEnsure } from "../lib/storefront-form-snapshot.server";
import {
  mergeEmbedParamsForAppPath,
} from "../lib/shopify-embed-navigation";
import { loadPolarisStyles } from "../lib/polaris-styles";
import { POLARIS_URL } from "../polaris";
import { authenticate } from "../shopify.server";
import { timeAsync } from "../lib/request-timing.server";

import { AppErrorPage } from "../components/AppErrorPage";
import { ShopifyAuthBoundary } from "../components/ShopifyAuthBoundary";
import { CrispChatWidget } from "../components/CrispChatWidget";
import { shouldUseShopifyBoundary } from "../lib/route-error";
import { getCachedAppSettings } from "../lib/cached-settings.server";
import { resolveAdminUiLanguage } from "../lib/admin-locale.server";
import { getSettingsAppNavUiStrings } from "../lib/settings-app-nav-ui-i18n";
import { normalizeLangCode } from "../lib/languages";

/** Lazy so React Polaris CSS only loads on non–web-component routes. */
const PolarisReactShell = lazy(() =>
  Promise.all([import("../components/PolarisReactShell"), loadPolarisStyles()]).then(([m]) => ({
    default: m.PolarisReactShell,
  })),
);

/** Default Crisp site; override with `CRISP_WEBSITE_ID` in `.env` for staging / white-label. */
const DEFAULT_CRISP_WEBSITE_ID = "37838a46-8fb5-457f-8976-f8ebfca547b1";

const CrispChatWidgetMemo = memo(CrispChatWidget);

export const loader = async ({ request }: LoaderFunctionArgs) =>
  timeAsync("loaderMs", () => loadAppLayout(request));

async function loadAppLayout(request: Request) {
  const { admin, session } = await authenticate.admin(request);

  const hasActiveSubscription = await resolveHasActiveAppSubscription(
    request,
    admin,
    session.shop,
  );
  enforceAppBillingGate(request, hasActiveSubscription);

  scheduleBackgroundTask(
    runAppInstallSetup(admin, session.shop, session.accessToken, session.scope),
    (error) => {
      console.error("[app] install setup failed:", error);
    },
  );
  // Independent of installSetupDone — existing stores get a public Liquid snapshot without a Form Builder save.
  scheduleStorefrontFormSnapshotEnsure(admin, session.shop);

  const crispWebsiteId =
    (process.env.CRISP_WEBSITE_ID || "").trim() || DEFAULT_CRISP_WEBSITE_ID;

  const settingsRow = await getCachedAppSettings(session.shop);
  // Optional merchant override (themeSettings.adminUiLanguage) — independent of storefront defaultLanguage.
  const themeSettings =
    settingsRow?.themeSettings &&
    typeof settingsRow.themeSettings === "object" &&
    !Array.isArray(settingsRow.themeSettings)
      ? (settingsRow.themeSettings as Record<string, unknown>)
      : null;
  const merchantAdminUiLanguage =
    typeof themeSettings?.adminUiLanguage === "string"
      ? normalizeLangCode(themeSettings.adminUiLanguage)
      : null;

  const adminLocale = resolveAdminUiLanguage({
    request,
    merchantAdminUiLanguage,
  });

  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    crispWebsiteId,
    hasActiveSubscription,
    adminUiLanguage: adminLocale.language,
    adminUiLanguageSource: adminLocale.source,
  };
}

/** Revalidate layout only when billing state may have changed (subscription reads are LRU-cached). */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
}: {
  currentUrl: URL;
  nextUrl: URL;
  formMethod?: string;
  defaultShouldRevalidate: boolean;
}) {
  if (formMethod && formMethod !== "GET") return true;
  if (
    nextUrl.searchParams.get("billing") === "callback" ||
    currentUrl.searchParams.get("billing") === "callback"
  ) {
    return true;
  }
  const normalize = (pathname: string) => pathname.replace(/\/+$/, "") || "/";
  const from = normalize(currentUrl.pathname);
  const to = normalize(nextUrl.pathname);
  if (from === "/app/pricing" || to === "/app/pricing") return true;
  // Re-resolve Admin UI language when Shopify injects a different staff locale.
  if (
    currentUrl.searchParams.get("locale") !== nextUrl.searchParams.get("locale") ||
    currentUrl.searchParams.get("lang") !== nextUrl.searchParams.get("lang")
  ) {
    return true;
  }
  // Skip layout authenticate + billing sync on normal in-app navigations.
  return false;
}

/** Normalize pathname for nav active matching (no trailing slash). */
function navPathname(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

/**
 * Shopify `s-app-nav` highlights the link whose `href` best matches the current URL.
 * Home at `/app` is a prefix of every app route, so it must use `rel="home"` (hidden;
 * the app name links home). Sibling routes (form list vs editor) need the active
 * section's current path in `href` so the correct item stays selected.
 */
function sectionNavHref(
  pathname: string,
  sectionRoot: string,
  aliases: string[] = [],
): string {
  const path = navPathname(pathname);
  const roots = [sectionRoot, ...aliases];
  for (const root of roots) {
    if (path === root || path.startsWith(`${root}/`)) {
      return path;
    }
  }
  return sectionRoot;
}

export default function App() {
  const { apiKey, crispWebsiteId, hasActiveSubscription, adminUiLanguage } =
    useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const appNavUi = getSettingsAppNavUiStrings(adminUiLanguage || "en");

  /** Keep Shopify `shop` / `host` on nav URLs so Pricing + billing stay enabled inside admin. */
  const nav = useCallback(
    (path: string) => mergeEmbedParamsForAppPath(path, searchParams),
    [searchParams],
  );

  /** List is `/app/form-config`; create/edit is `/app/form-builder` — keep Form Builder active on both. */
  const formBuilderHref = nav(
    sectionNavHref(location.pathname, "/app/form-config", ["/app/form-builder"]),
  );

  /** App Home web-component routes — no Polaris React Frame/CSS chrome. */
  const path = navPathname(location.pathname);
  const isWebComponentsPage =
    path === "/app" ||
    path === "/app/customers" ||
    path.startsWith("/app/customers/") ||
    path === "/app/analytics" ||
    path === "/app/form-config" ||
    path === "/app/form-builder" ||
    path === "/app/pricing" ||
    path === "/app/settings" ||
    path.startsWith("/app/settings/");

  /**
   * Polaris React's global stylesheet sets `html, body { font-size: 13px; … }`
   * and stays in the document after visiting React routes, which shrinks the
   * s-* typography. Detect that sheet by its content (works in dev and in
   * hashed production bundles) and disable it on web-component pages.
   */
  useEffect(() => {
    for (const sheet of Array.from(document.styleSheets)) {
      let isPolarisReactCss = false;
      try {
        isPolarisReactCss = Array.from(sheet.cssRules)
          .slice(0, 5)
          .some((rule) => rule.cssText.includes("--polaris-version-number"));
      } catch {
        continue;
      }
      if (isPolarisReactCss) sheet.disabled = isWebComponentsPage;
    }
  }, [isWebComponentsPage]);

  const appNav = (
    <s-app-nav>
      {hasActiveSubscription ? (
        <>
          {/* rel="home" is required so /app is not prefix-matched as active on every route */}
          <s-link href={nav("/app")} {...({ rel: "home" } as Record<string, string>)}>
            {appNavUi.home}
          </s-link>
          <s-link href={nav("/app/customers")}>{appNavUi.customers}</s-link>
          <s-link href={nav("/app/analytics")}>{appNavUi.analytics}</s-link>
          <s-link href={formBuilderHref}>{appNavUi.formBuilder}</s-link>
          <s-link href={nav("/app/pricing")}>{appNavUi.pricing}</s-link>
          <s-link href={nav("/app/settings")}>{appNavUi.settings}</s-link>
        </>
      ) : (
        <s-link href={nav("/app/pricing")}>{appNavUi.pricing}</s-link>
      )}
    </s-app-nav>
  );

  return (
    <AppProvider apiKey={apiKey} polarisUrl={POLARIS_URL}>
      <CrispChatWidgetMemo websiteId={crispWebsiteId} />
      {isWebComponentsPage ? (
        <>
          {appNav}
          <Outlet />
        </>
      ) : (
        <Suspense fallback={null}>
          <PolarisReactShell nav={appNav}>
            <Outlet />
          </PolarisReactShell>
        </Suspense>
      )}
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  const error = useRouteError();

  if (shouldUseShopifyBoundary(error)) {
    return <ShopifyAuthBoundary error={error} />;
  }

  return <AppErrorPage error={error} />;
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
