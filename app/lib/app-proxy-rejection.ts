/**
 * `authenticate.public.appProxy` throws a 4xx `Response` when the App Proxy signature is missing,
 * invalid, or outside Shopify's 90-second timestamp window. Storefront routes that soft-fail other
 * errors must return that rejection rather than converting it into a 200 payload.
 *
 * Offline token refresh failures throw `Response` 500. Shopify App Proxy rewrites upstream 5xx
 * into a storefront HTML 500 page, so those failures must be returned as JSON 4xx/2xx instead.
 */
export function appProxyRejection(
  error: unknown,
  body: Record<string, unknown>,
  headers: HeadersInit,
): Response | null {
  if (!(error instanceof Response) || error.status < 400 || error.status >= 500) return null;
  return new Response(JSON.stringify(body), { status: error.status, headers });
}

export function appProxyAuthFailure(
  error: unknown,
  bodies: {
    unauthorized: Record<string, unknown>;
    unavailable: Record<string, unknown>;
    unavailableStatus?: number;
  },
  headers: HeadersInit,
): Response | null {
  if (!(error instanceof Response) || error.status < 400) return null;
  if (error.status >= 500) {
    const status =
      typeof bodies.unavailableStatus === "number" &&
      bodies.unavailableStatus >= 200 &&
      bodies.unavailableStatus < 500
        ? bodies.unavailableStatus
        : 409;
    return new Response(JSON.stringify(bodies.unavailable), { status, headers });
  }
  return new Response(JSON.stringify(bodies.unauthorized), { status: error.status, headers });
}
