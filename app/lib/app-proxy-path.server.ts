/**
 * Storefront App Proxy path helpers.
 * Trust path_prefix only after Shopify App Proxy authentication.
 */

export const PRODUCTION_APP_PROXY_BASE = "/apps/customer-approval";
export const PREVIEW_APP_PROXY_BASE = "/apps/customer-approval-preview";

const APP_PROXY_BASE_RE = /^\/(?:apps|a|community|tools)\/[A-Za-z0-9_-]{1,30}$/;

export function normalizeAppProxyBase(raw: string | null | undefined): string {
  const value = String(raw || "").trim();
  if (!value) return PRODUCTION_APP_PROXY_BASE;
  const withSlash = value.startsWith("/") ? value : `/${value}`;
  if (!APP_PROXY_BASE_RE.test(withSlash)) return PRODUCTION_APP_PROXY_BASE;
  return withSlash;
}

export function resolveAppProxyBaseFromRequest(request: Request): string {
  try {
    const pathPrefix = new URL(request.url).searchParams.get("path_prefix");
    return normalizeAppProxyBase(pathPrefix);
  } catch {
    return PRODUCTION_APP_PROXY_BASE;
  }
}

export function appProxyLeafPath(base: string, leaf: string): string {
  const safeBase = normalizeAppProxyBase(base);
  const safeLeaf = String(leaf || "")
    .trim()
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
  return safeLeaf ? `${safeBase}/${safeLeaf}` : safeBase;
}
