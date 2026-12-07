/**
 * Leave the embedded iframe for Shopify's charge approval page.
 *
 * Security invariant (Phase 08A):
 * - Validates that the redirect target is a strict HTTPS Shopify host (`admin.shopify.com`,
 *   `*.myshopify.com`, or `shopify.com`) before redirecting top-level window navigation.
 */
export function isAllowedShopifyBillingUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "admin.shopify.com" || host.endsWith(".myshopify.com") || host === "shopify.com";
  } catch {
    return false;
  }
}

export function openBillingConfirmationUrl(confirmationUrl: string): void {
  const url = confirmationUrl.trim();
  if (!isAllowedShopifyBillingUrl(url)) return;

  try {
    window.open(url, "_top");
    return;
  } catch {
    /* fall through */
  }

  try {
    const topWin = window.top ?? window;
    topWin.location.assign(url);
  } catch {
    window.location.assign(url);
  }
}
