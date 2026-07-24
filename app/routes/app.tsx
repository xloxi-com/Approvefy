import type { HeadersFunction, LoaderFunctionArgs } from "react-router";

import {
  Outlet,
  useLoaderData,
  useLocation,
  useRouteError,
  useSearchParams,
} from "react-router";
import { useCallback, memo } from "react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { AppProvider as PolarisAppProvider, Frame } from "@shopify/polaris";
import translations from "@shopify/polaris/locales/en.json";

import {
  enforceAppBillingGate,
  resolveHasActiveAppSubscription,
} from "../lib/app-billing-gate.server";
import { runAppInstallSetup } from "../lib/app-install.server";
import {
  mergeEmbedParamsForAppPath,
} from "../lib/shopify-embed-navigation";
import { authenticate } from "../shopify.server";

import { AppErrorPage } from "../components/AppErrorPage";
import { CrispChatWidget } from "../components/CrispChatWidget";
import { shouldUseShopifyBoundary } from "../lib/route-error";

import "../styles/layout.css";

/** Default Crisp site; override with `CRISP_WEBSITE_ID` in `.env` for staging / white-label. */
const DEFAULT_CRISP_WEBSITE_ID = "37838a46-8fb5-457f-8976-f8ebfca547b1";

const CrispChatWidgetMemo = memo(CrispChatWidget);

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);

  const hasActiveSubscription = await resolveHasActiveAppSubscription(
    request,
    admin,
    session.shop,
  );
  enforceAppBillingGate(request, hasActiveSubscription);

  void runAppInstallSetup(admin, session.shop, session.accessToken, session.scope);

  const crispWebsiteId =
    (process.env.CRISP_WEBSITE_ID || "").trim() || DEFAULT_CRISP_WEBSITE_ID;

  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    crispWebsiteId,
    hasActiveSubscription,
  };
};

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
  const { apiKey, crispWebsiteId, hasActiveSubscription } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const location = useLocation();

  /** Keep Shopify `shop` / `host` on nav URLs so Pricing + billing stay enabled inside admin. */
  const nav = useCallback(
    (path: string) => mergeEmbedParamsForAppPath(path, searchParams),
    [searchParams],
  );

  /** List is `/app/form-config`; create/edit is `/app/form-builder` — keep Form Builder active on both. */
  const formBuilderHref = nav(
    sectionNavHref(location.pathname, "/app/form-config", ["/app/form-builder"]),
  );

  return (
    <AppProvider embedded apiKey={apiKey}>
      <CrispChatWidgetMemo websiteId={crispWebsiteId} />
      <PolarisAppProvider i18n={translations}>
        <s-app-nav>
          {hasActiveSubscription ? (
            <>
              {/* rel="home": designates /app as home and hides this item (app name = Home). */}
              <s-link href={nav("/app")} rel="home">
                Home
              </s-link>
              <s-link href={nav("/app/customers")}>Customers</s-link>
              <s-link href={formBuilderHref}>Form Builder</s-link>
              <s-link href={nav("/app/pricing")}>Pricing</s-link>
              <s-link href={nav("/app/settings")}>Settings</s-link>
            </>
          ) : (
            <s-link href={nav("/app/pricing")}>Pricing</s-link>
          )}
        </s-app-nav>
        <Frame>
          <Outlet />
        </Frame>
      </PolarisAppProvider>
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  const error = useRouteError();

  if (shouldUseShopifyBoundary(error)) {
    return boundary.error(error);
  }

  return <AppErrorPage error={error} />;
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
