/**
 * `authenticate.public.appProxy` throws a 4xx `Response` when the App Proxy signature is missing,
 * invalid, or outside Shopify's 90-second timestamp window. Storefront routes that soft-fail other
 * errors must return that rejection rather than converting it into a 200 payload.
 *
 * Offline token refresh failures throw `Response` 500. Those must also become JSON so the
 * registration form never receives an HTML error page.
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
  },
  headers: HeadersInit,
): Response | null {
  if (!(error instanceof Response) || error.status < 400) return null;
  if (error.status >= 500) {
    return new Response(JSON.stringify(bodies.unavailable), { status: 503, headers });
  }
  return new Response(JSON.stringify(bodies.unauthorized), { status: error.status, headers });
}
