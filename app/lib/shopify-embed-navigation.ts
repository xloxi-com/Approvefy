/**
 * Embedded Shopify admin URLs must keep `shop` and `host` (and related params)
 * across in-app navigations; dropping them triggers OAuth / login again.
 */

export const SHOPIFY_EMBED_HOST_STORAGE_KEY = "approvefy_shopify_embed_host";

/** Set before Shopify billing confirmation; cleared after redirect to Home. */
export const BILLING_RETURN_PENDING_STORAGE_KEY = "approvefy_billing_return_pending";

/** Home dashboard — available after an active subscription is confirmed. */
export const APP_EMBED_ENTRY_PATH = "/app";

/** First screen after install / OAuth — plan required before other app areas. */
export const APP_PRICING_PATH = "/app/pricing";

export function markBillingReturnPending(): void {
    if (typeof window === "undefined") return;
    try {
        sessionStorage.setItem(BILLING_RETURN_PENDING_STORAGE_KEY, "1");
    } catch {
        /* ignore */
    }
}

export function readBillingReturnPending(): boolean {
    if (typeof window === "undefined") return false;
    try {
        return sessionStorage.getItem(BILLING_RETURN_PENDING_STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

export function clearBillingReturnPending(): void {
    if (typeof window === "undefined") return;
    try {
        sessionStorage.removeItem(BILLING_RETURN_PENDING_STORAGE_KEY);
    } catch {
        /* ignore */
    }
}

/** Root `/` must not render the public landing page when Shopify opens the embedded app. */
export function isEmbeddedShopifyAdminEntry(request: Request, url: URL): boolean {
    if (url.searchParams.get("shop")?.trim()) return true;
    if (url.searchParams.get("host")?.trim()) return true;
    if (url.searchParams.get("embedded") === "1") return true;
    if (url.searchParams.get("appLoadId")) return true;
    const auth = request.headers.get("Authorization");
    if (auth?.startsWith("Bearer ")) return true;
    return false;
}

/** Query string for `/app` entry — drops Shopify-only load correlation params. */
export function redirectSearchParamsForAppEntry(searchParams: URLSearchParams): string {
    const params = new URLSearchParams(searchParams);
    params.delete("appLoadId");
    return params.toString();
}

/** Client-only: read cached embed `host` (used when URL lost it after in-app nav). */
export function readStoredEmbedHost(): string {
    if (typeof window === "undefined") return "";
    try {
        return sessionStorage.getItem(SHOPIFY_EMBED_HOST_STORAGE_KEY)?.trim() ?? "";
    } catch {
        return "";
    }
}

/** Client-only: App Bridge / Shopify global host when the iframe URL dropped `?host=`. */
export function readShopifyBridgeHost(): string {
    if (typeof window === "undefined") return "";
    try {
        const host = (
            window as Window & { shopify?: { config?: { host?: string } } }
        ).shopify?.config?.host;
        return typeof host === "string" ? host.trim() : "";
    } catch {
        return "";
    }
}

function toBase64Utf8(value: string): string {
    if (typeof Buffer !== "undefined") {
        return Buffer.from(value, "utf8").toString("base64");
    }
    return btoa(value);
}

/**
 * Reconstruct Shopify embed `host` from a shop domain when the query param is missing.
 * Modern admin: base64(`admin.shopify.com/store/{handle}`).
 * Needed so billing returnUrl can reopen the embedded app after subscribe.
 */
export function embedHostFromShop(shop: string): string {
    const normalized = shop
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/\/$/, "");
    if (!normalized) return "";

    const myshopify = normalized.match(/^([a-z0-9][a-z0-9-]*)\.myshopify\.com$/i);
    if (myshopify?.[1]) {
        return toBase64Utf8(`admin.shopify.com/store/${myshopify[1]}`);
    }

    // Dev / custom shop domains — legacy `{shop}/admin` form.
    return toBase64Utf8(`${normalized}/admin`);
}

/** Prefer real host from URL / bridge / cache; fall back to deriving from shop. */
export function resolveEmbedHost(options: {
    fromUrl?: string | null;
    fromBridge?: string | null;
    fromStorage?: string | null;
    shop?: string | null;
}): string {
    const candidates = [
        options.fromUrl,
        options.fromBridge,
        options.fromStorage,
    ];
    for (const value of candidates) {
        const trimmed = typeof value === "string" ? value.trim() : "";
        if (trimmed) return trimmed;
    }
    const shop = typeof options.shop === "string" ? options.shop.trim() : "";
    return shop ? embedHostFromShop(shop) : "";
}

/** Route-only params that shouldn’t leak onto other embedded app URLs. */
const APP_NAV_SEARCH_PARAM_DROP = new Set(["formId", "billing"]);

/** Server-side redirect helper — preserves Shopify embed params from the incoming request. */
export function mergeEmbedParamsForServerPath(
    pathname: string,
    searchParams: URLSearchParams,
): string {
    const next = new URLSearchParams();
    searchParams.forEach((value, key) => {
        if (!APP_NAV_SEARCH_PARAM_DROP.has(key)) next.append(key, value);
    });
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
}

/** Like mergeEmbedParamsForServerPath but keeps `billing=callback` (Pricing activation flow). */
export function mergeEmbedParamsPreservingBilling(
    pathname: string,
    searchParams: URLSearchParams,
): string {
    const next = new URLSearchParams();
    searchParams.forEach((value, key) => {
        if (key === "formId") return;
        next.append(key, value);
    });
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
}

/** Session tokens expire within a minute; never copy them onto in-app URLs. */
const CLIENT_NAV_SEARCH_PARAM_DROP = new Set(["id_token", "shopify-reload"]);

/**
 * Builds a relative path (`/app/...`) with the same embed context as the current page.
 * Use with React Router `navigate()`, not `<a href="/app/foo">`.
 */
export function mergeEmbedParamsForAppPath(pathname: string, currentSearchParams: URLSearchParams): string {
    const next = new URLSearchParams();
    currentSearchParams.forEach((value, key) => {
        if (!APP_NAV_SEARCH_PARAM_DROP.has(key) && !CLIENT_NAV_SEARCH_PARAM_DROP.has(key)) {
            next.append(key, value);
        }
    });
    try {
        if (!next.get("host") && typeof sessionStorage !== "undefined") {
            const stored = sessionStorage.getItem(SHOPIFY_EMBED_HOST_STORAGE_KEY)?.trim();
            if (stored) next.set("host", stored);
        }
    } catch {
        /* ignore storage */
    }
    if (!next.get("host")) {
        const shop = next.get("shop")?.trim();
        if (shop) next.set("host", embedHostFromShop(shop));
    }
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
}

/** Same as mergeEmbedParamsForAppPath, but keeps route params already present in `target`. */
export function mergeEmbedParamsForAppHref(target: string, currentSearchParams: URLSearchParams): string {
    const qIndex = target.indexOf("?");
    const pathname = qIndex >= 0 ? target.slice(0, qIndex) : target;
    const embedded = mergeEmbedParamsForAppPath(pathname, currentSearchParams);
    if (qIndex < 0) return embedded;
    const eq = embedded.indexOf("?");
    const merged = new URLSearchParams(eq >= 0 ? embedded.slice(eq + 1) : "");
    new URLSearchParams(target.slice(qIndex + 1)).forEach((value, key) => {
        merged.set(key, value);
    });
    const qs = merged.toString();
    return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Document URL that re-enters Shopify's embedded auth (bounce page → fresh `id_token`).
 * Returns null when the shop is unknown; the App Bridge script then owns recovery.
 */
export function buildEmbeddedReloadUrl(input: {
    pathname: string;
    search: string;
    bridgeShop?: string | null;
    bridgeHost?: string | null;
    storedHost?: string | null;
}): string | null {
    const params = new URLSearchParams(input.search);
    CLIENT_NAV_SEARCH_PARAM_DROP.forEach((key) => params.delete(key));
    const shop = (params.get("shop") || input.bridgeShop || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) return null;
    const host = resolveEmbedHost({
        fromUrl: params.get("host"),
        fromBridge: input.bridgeHost,
        fromStorage: input.storedHost,
        shop,
    });
    params.set("shop", shop);
    if (host) params.set("host", host);
    params.set("embedded", "1");
    return `${input.pathname}?${params.toString()}`;
}

export const EMBED_RECOVERY_STORAGE_KEY = "approvefy_embed_session_recovery";
/** One automatic reload per URL within this window prevents reload loops. */
export const EMBED_RECOVERY_WINDOW_MS = 30_000;

export function shouldAttemptEmbeddedRecovery(
    target: string,
    previous: string | null,
    now: number,
): boolean {
    if (!previous) return true;
    try {
        const parsed = JSON.parse(previous) as { target?: unknown; at?: unknown };
        if (parsed.target !== target) return true;
        const at = typeof parsed.at === "number" ? parsed.at : 0;
        return now - at > EMBED_RECOVERY_WINDOW_MS;
    } catch {
        return true;
    }
}
