/**
 * Post-registration redirects to /account (home) or OAuth callback-style URLs often
 * send shoppers into broken Customer Account flows. We still allow /account/login and
 * /account/register (including locale-prefixed paths) since merchants commonly use them.
 */
function isAllowedStorefrontAccountRedirectPath(pathLower: string): boolean {
    const p = pathLower.startsWith("/") ? pathLower : `/${pathLower}`;
    return /\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?account\/(?:login|register)(?:\/|\?|$)/.test(p);
}

const EXECUTABLE_URL_SCHEMES = new Set(["javascript:", "vbscript:", "data:"]);

export function isUnsafeRegistrationRedirectUrl(raw: string): boolean {
    const t = (raw || "").trim();
    if (!t) return true;
    const lower = t.toLowerCase();
    let scheme: string;
    try {
        // The browser's URL parser drops tabs, newlines and edge control characters, so
        // "java\tscript:" still navigates as "javascript:"; a prefix check alone misses it.
        scheme = new URL(t, "https://approvefy.invalid/").protocol.toLowerCase();
    } catch {
        return true;
    }
    if (EXECUTABLE_URL_SCHEMES.has(scheme)) {
        return true;
    }

    try {
        if (lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("//")) {
            const u = new URL(lower.startsWith("//") ? `https:${lower}` : t);
            const host = (u.hostname || "").toLowerCase();
            if (host === "shopify.com" || host === "www.shopify.com") return true;
            const path = (u.pathname || "/").toLowerCase();
            if (isAllowedStorefrontAccountRedirectPath(path)) return false;
            if (path === "/account" || path.startsWith("/account/")) return true;
            return false;
        }
        const pathPart = t.split("?")[0];
        const path = (pathPart.startsWith("/") ? pathPart : `/${pathPart}`).toLowerCase();
        if (isAllowedStorefrontAccountRedirectPath(path)) return false;
        if (path === "/account" || path.startsWith("/account/")) return true;
        return false;
    } catch {
        return true;
    }
}

/** Normalize shop / primary-domain hosts for same-store redirect checks. */
export function normalizeAllowedRedirectHosts(hosts: Array<string | null | undefined>): string[] {
    const out = new Set<string>();
    for (const raw of hosts) {
        if (!raw || typeof raw !== "string") continue;
        let host = raw.trim().toLowerCase();
        if (!host) continue;
        host = host.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
        if (!host) continue;
        out.add(host);
        if (!host.includes(".") && !host.endsWith(".myshopify.com")) {
            out.add(`${host}.myshopify.com`);
        }
    }
    return [...out];
}

/**
 * Same-store validation for post-registration redirects.
 * Relative storefront paths stay allowed (subject to account-path rules).
 * Absolute URLs must match an allowed shop host when `allowedHosts` is provided.
 */
export function isAllowedSameStoreRegistrationRedirect(
    raw: string,
    allowedHosts: string[] = [],
): boolean {
    const t = (raw || "").trim();
    if (!t || isUnsafeRegistrationRedirectUrl(t)) return false;
    const lower = t.toLowerCase();
    if (!(lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("//"))) {
        return true;
    }
    const hosts = normalizeAllowedRedirectHosts(allowedHosts);
    if (hosts.length === 0) {
        // Without shop context keep legacy absolute-URL allowance (already passed unsafe check).
        return true;
    }
    try {
        const u = new URL(lower.startsWith("//") ? `https:${lower}` : t);
        const host = (u.hostname || "").toLowerCase();
        return hosts.includes(host);
    } catch {
        return false;
    }
}

export function sanitizeRegistrationRedirectForResponse(
    afterSubmit: "redirect" | "message",
    redirectUrl: string,
    options?: { allowedHosts?: string[] },
): { afterSubmit: "redirect" | "message"; redirectUrl: string } {
    if (afterSubmit !== "redirect") {
        return { afterSubmit, redirectUrl: "" };
    }
    const u = (redirectUrl || "").trim();
    const hosts = options?.allowedHosts ?? [];
    const ok =
        hosts.length > 0
            ? isAllowedSameStoreRegistrationRedirect(u, hosts)
            : !isUnsafeRegistrationRedirectUrl(u);
    if (!u || !ok) {
        return { afterSubmit: "message", redirectUrl: "" };
    }
    return { afterSubmit: "redirect", redirectUrl: u };
}
