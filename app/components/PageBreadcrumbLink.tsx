import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { mergeEmbedParamsForAppPath } from "../lib/shopify-embed-navigation";

/**
 * `s-page` breadcrumb to the parent page. The slot accepts links only (buttons trigger a Polaris
 * warning), and App Bridge already guards link clicks against unsaved save-bar changes.
 */
export function PageBreadcrumbLink({ to, children }: { to: string; children: ReactNode }) {
  const [searchParams] = useSearchParams();
  return (
    <s-link slot="breadcrumb-actions" href={mergeEmbedParamsForAppPath(to, searchParams)}>
      {children}
    </s-link>
  );
}
