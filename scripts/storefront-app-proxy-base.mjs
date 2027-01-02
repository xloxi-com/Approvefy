/**
 * Authoritative storefront App Proxy resolution contract.
 * Production and Preview packages share validation rules; only the default path differs.
 * Environment identity is never inferred from a URL parameter.
 */

export const PRODUCTION_APP_PROXY_BASE = "/apps/customer-approval";
export const PREVIEW_APP_PROXY_BASE = "/apps/customer-approval-preview";

const APP_PROXY_BASE_RE = /^\/(?:apps|a|community|tools)\/[A-Za-z0-9_-]{1,30}$/;

export function defaultAppProxyBase(env) {
  return env === "preview" ? PREVIEW_APP_PROXY_BASE : PRODUCTION_APP_PROXY_BASE;
}

export function normalizeStorefrontAppProxyBase(raw) {
  let value = String(raw || "").trim();
  if (!value) return "";
  if (value.charAt(0) !== "/") value = `/${value}`;
  if (value.length > 42 || value.length < 4) return "";
  if (
    value.includes("//") ||
    value.includes("..") ||
    value.includes("?") ||
    value.includes("#") ||
    value.includes(":")
  ) {
    return "";
  }
  if (!APP_PROXY_BASE_RE.test(value)) return "";
  return value;
}

export function resolveLiquidAppProxyBase({ env, proxyBase }) {
  const fallback = defaultAppProxyBase(env);
  const candidate = normalizeStorefrontAppProxyBase(proxyBase);
  if (!candidate) return fallback;
  if (env === "preview" && candidate === PRODUCTION_APP_PROXY_BASE) return fallback;
  return candidate;
}

export function resolveStorefrontAppProxyBase({ env, base, fallback }) {
  const envFallback = defaultAppProxyBase(env);
  const injectedFallback = normalizeStorefrontAppProxyBase(fallback);
  let resolvedFallback = envFallback;
  if (injectedFallback) {
    if (env === "preview" && injectedFallback === PRODUCTION_APP_PROXY_BASE) {
      resolvedFallback = envFallback;
    } else {
      resolvedFallback = injectedFallback;
    }
  }
  const raw = normalizeStorefrontAppProxyBase(base);
  if (!raw) return resolvedFallback;
  if (env === "preview" && raw === PRODUCTION_APP_PROXY_BASE) return resolvedFallback;
  return raw;
}

export function storefrontAppProxyUrl(base, leaf, query) {
  const path = `${base}/${String(leaf || "").replace(/^\/+/, "")}`;
  return query ? `${path}${query}` : path;
}

export const PREVIEW_RESOLVER_JS = `  function approvefyNormalizeAppProxyBase(value) {
    var raw = '';
    try {
      raw = String(value || '').trim();
    } catch (eNorm) {
      void eNorm;
      raw = '';
    }
    if (!raw) return '';
    if (raw.charAt(0) !== '/') raw = '/' + raw;
    if (raw.length > 42 || raw.length < 4) return '';
    if (
      raw.indexOf('//') !== -1 ||
      raw.indexOf('..') !== -1 ||
      raw.indexOf('?') !== -1 ||
      raw.indexOf('#') !== -1 ||
      raw.indexOf(':') !== -1
    ) {
      return '';
    }
    if (!/^\\/(?:apps|a|community|tools)\\/[A-Za-z0-9_-]{1,30}$/.test(raw)) return '';
    return raw;
  }
  function approvefyResolveAppProxyBase() {
    var fallback = '/apps/customer-approval-preview';
    var injectedFallback = '';
    var raw = '';
    try {
      injectedFallback = approvefyNormalizeAppProxyBase(window.__APPROVEFY_APP_PROXY_FALLBACK__);
    } catch (eFb) {
      void eFb;
    }
    if (injectedFallback && injectedFallback !== '/apps/customer-approval') fallback = injectedFallback;
    try {
      raw = approvefyNormalizeAppProxyBase(window.__APPROVEFY_APP_PROXY_BASE__);
    } catch (eProxy) {
      void eProxy;
    }
    if (!raw || raw === '/apps/customer-approval') return fallback;
    return raw;
  }`;
