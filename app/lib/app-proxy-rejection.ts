/**
 * `authenticate.public.appProxy` throws a 4xx `Response` when the App Proxy signature is missing,
 * invalid, or outside Shopify's 90-second timestamp window. Storefront routes that soft-fail other
 * errors must return that rejection rather than converting it into a 200 payload.
 */
export function appProxyRejection(
  error: unknown,
  body: Record<string, unknown>,
  headers: HeadersInit,
): Response | null {
  if (!(error instanceof Response) || error.status < 400 || error.status >= 500) return null;
  return new Response(JSON.stringify(body), { status: error.status, headers });
}
