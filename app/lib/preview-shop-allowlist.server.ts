/**
 * Isolated Cloudflare preview shop lock.
 *
 * Production Vercel stays unrestricted unless APPROVEFY_PREVIEW_ALLOWED_SHOP is set.
 * The preview Worker fails closed to the authorized test store.
 */

export const AUTHORIZED_PREVIEW_SHOP = "test-kqnmlfaz.myshopify.com";

function normalizeShop(shop: string | null | undefined): string {
  return String(shop || "")
    .trim()
    .toLowerCase();
}

function isPreviewWorkerRuntime(env: NodeJS.ProcessEnv): boolean {
  const runtime = (env.APPROVEFY_RUNTIME || "").trim().toLowerCase();
  const appUrl = (env.SHOPIFY_APP_URL || env.HOST || "").trim().toLowerCase();
  return runtime === "cloudflare" && appUrl.includes("approvefy-preview");
}

/** Active allowlist shop, or null when the current runtime is unrestricted. */
export function getPreviewAllowedShop(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const explicit = normalizeShop(env.APPROVEFY_PREVIEW_ALLOWED_SHOP);
  if (explicit) return explicit;

  if (isPreviewWorkerRuntime(env)) {
    return AUTHORIZED_PREVIEW_SHOP;
  }

  if ((env.APPROVEFY_DEV_ENV || "").trim().toLowerCase() === "local") {
    const local = normalizeShop(env.APPROVEFY_DEV_ALLOWED_SHOP);
    return local || null;
  }

  return null;
}

export function isShopAllowedForPreview(
  shop: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const allowed = getPreviewAllowedShop(env);
  if (!allowed) return true;
  const normalized = normalizeShop(shop);
  if (!normalized) return true;
  return normalized === allowed;
}

export function previewAllowlistForbiddenResponse(
  env: NodeJS.ProcessEnv = process.env,
): Response {
  const allowed = getPreviewAllowedShop(env) || AUTHORIZED_PREVIEW_SHOP;
  return new Response(
    `Forbidden: isolated preview only allows "${allowed}".`,
    {
      status: 403,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

export function assertShopAllowedForPreview(
  shop: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!isShopAllowedForPreview(shop, env)) {
    throw previewAllowlistForbiddenResponse(env);
  }
}

export function readShopFromRequest(request: Request): string | null {
  try {
    const url = new URL(request.url);
    const queryShop = url.searchParams.get("shop");
    if (queryShop?.trim()) return queryShop;
  } catch {
    /* ignore malformed URLs */
  }
  const headerShop = request.headers.get("x-shopify-shop-domain");
  return headerShop?.trim() ? headerShop : null;
}

export function isShopifyWebhookPath(pathname: string): boolean {
  return (
    pathname === "/api/webhooks" ||
    pathname === "/webhooks/compliance" ||
    pathname.startsWith("/webhooks/")
  );
}

/**
 * Reject unauthorized shop query/header values before OAuth, admin, or proxy work.
 * Webhook routes skip this early check so HMAC verification still runs first.
 */
export function assertPreviewRequestAllowed(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const allowed = getPreviewAllowedShop(env);
  if (!allowed) return;
  let pathname = "";
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    pathname = "";
  }
  if (isShopifyWebhookPath(pathname)) return;
  assertShopAllowedForPreview(readShopFromRequest(request), env);
}

export function applyPreviewSecurityHeaders(headers: Headers): void {
  if (!headers.has("X-Content-Type-Options")) {
    headers.set("X-Content-Type-Options", "nosniff");
  }
  if (!headers.has("Referrer-Policy")) {
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  if (!headers.has("X-Permitted-Cross-Domain-Policies")) {
    headers.set("X-Permitted-Cross-Domain-Policies", "none");
  }
}
