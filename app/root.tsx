import { Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError } from "react-router";
import { AppErrorPage } from "./components/AppErrorPage";
import { ShopifyAuthBoundary } from "./components/ShopifyAuthBoundary";
import { shouldUseShopifyBoundary } from "./lib/route-error";
import { POLARIS_URL } from "./polaris";

/**
 * No global app stylesheet. Polaris React CSS is loaded only by PolarisReactShell.
 * App Home and shared error pages use Shopify Polaris web components (s-*).
 */
export default function App() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://cdn.shopify.com" />
        <Meta />
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();

  if (shouldUseShopifyBoundary(error)) {
    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <Meta />
          <Links />
        </head>
        <body>
          <ShopifyAuthBoundary error={error} />
          <Scripts />
        </body>
      </html>
    );
  }

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://cdn.shopify.com" />
        <script src={POLARIS_URL} />
        <Meta />
        <Links />
      </head>
      <body>
        <AppErrorPage error={error} homePath="/" pageTitle="Approvefy" />
        <Scripts />
      </body>
    </html>
  );
}
