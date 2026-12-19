/**
 * Polaris React chrome for routes that still use @shopify/polaris.
 * Only official Polaris React CSS — no custom layout.css overrides.
 */
import type { ReactNode } from "react";
import { AppProvider as PolarisAppProvider, Frame } from "@shopify/polaris";
import translations from "@shopify/polaris/locales/en.json";

import { polarisStylesHref } from "../lib/polaris-styles";

export function PolarisReactShell({
  nav,
  children,
}: {
  nav: ReactNode;
  children: ReactNode;
}) {
  return (
    <PolarisAppProvider i18n={translations}>
      <link rel="stylesheet" href={polarisStylesHref} />
      {nav}
      <Frame>{children}</Frame>
    </PolarisAppProvider>
  );
}
