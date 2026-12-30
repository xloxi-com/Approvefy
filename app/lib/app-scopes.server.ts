/**
 * OAuth scopes Approvefy must request on every install / re-auth (includes all-theme write).
 *
 * Feature → scope map (least privilege):
 * - Customer registration / tags / PCD fields: read_customers, write_customers
 * - B2B company / location (Plus-capable plans at runtime): read_companies, write_companies
 * - Markets-aware country lists: read_markets
 * - Locales / translations: read_locales
 * - Registration page create/publish: read_online_store_pages, write_online_store_pages
 * - Theme embed / Liquid assets: read_themes, write_themes
 * - App proxy (config/register): write_app_proxy
 * - Products (legacy metafield owner helpers): write_products
 *
 * OPTIONAL (not in APP_OAUTH_SCOPES — staging TOML / explicit env only):
 * - Checkout Validation Function lifecycle: read_validations, write_validations
 *   Declared in shopify.app.staging-dev.toml. Production shopify.app.toml omits them until
 *   an owner-authorized scope expansion + merchant re-auth. Admin UI reports missing_permission
 *   when Checkout Protection is enabled without these scopes.
 * - Native customer-account menu Register link (menuUpdate): read_online_store_navigation,
 *   write_online_store_navigation. Never auto-added; Admin shows manual menu setup + required
 *   permissions until an owner-authorized scope expansion.
 * - Classic password activation (customerActivateByUrl): unauthenticated_write_customers
 *   plus Storefront access-token create/list. Requested in production Shopify/Worker
 *   scopes after owner-authorized expansion. Collection stays off for any shop that has
 *   not granted this permission, even if the workflow flag and dedicated key are present.
 *   Initial enablement is also restricted to the shop allowlist, defaulting to
 *   shopravi-nl.myshopify.com only.
 */
export const APP_OAUTH_SCOPES = [
  "read_customers",
  "read_companies",
  "read_locales",
  "read_markets",
  "read_online_store_pages",
  "read_themes",
  "write_app_proxy",
  "write_companies",
  "write_customers",
  "write_online_store_pages",
  "write_products",
  "write_themes",
] as const;

/** Optional scopes for native Cart & Checkout Validation Function admin lifecycle. */
export const OPTIONAL_CHECKOUT_VALIDATION_SCOPES = [
  "read_validations",
  "write_validations",
] as const;

/**
 * Optional scopes for Admin menus / menuUpdate (native shopify-account Register link).
 * Keep out of APP_OAUTH_SCOPES until owner-authorized — UI reports missing permissions.
 */
export const OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES = [
  "read_online_store_navigation",
  "write_online_store_navigation",
] as const;

/**
 * Optional Storefront scope for Classic password activation.
 * Requested through production Shopify toml and Worker SCOPES after owner-authorized
 * expansion. Keep out of APP_OAUTH_SCOPES so merchants without the grant stay functional.
 */
export const OPTIONAL_CLASSIC_PASSWORD_ACTIVATION_SCOPES = [
  "unauthenticated_write_customers",
] as const;

export const WRITE_THEMES_SCOPE = "write_themes";

/** Runtime scopes: always merge env with required list so write_themes is never dropped. */
export function resolveAppOAuthScopes(): string[] {
  const envScopes =
    process.env.SCOPES?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) ?? [];
  return [...new Set([...APP_OAUTH_SCOPES, ...envScopes])];
}

/** True when env/toml SCOPES intentionally request checkout validation permissions. */
export function envRequestsCheckoutValidationScopes(scopesCsv?: string | null): boolean {
  const raw = (scopesCsv ?? process.env.SCOPES ?? "").toLowerCase();
  const granted = new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return OPTIONAL_CHECKOUT_VALIDATION_SCOPES.every((s) => granted.has(s));
}

export function sessionHasWriteThemesScope(scope: string | null | undefined): boolean {
  if (!scope?.trim()) return false;
  const granted = scope.split(",").map((s) => s.trim().toLowerCase());
  return granted.includes(WRITE_THEMES_SCOPE);
}

/**
 * Shopify write scopes include the matching read scope.
 * Session strings may omit implied read_* handles even when access is granted.
 * https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes
 */
export function sessionHasAccessScope(
  scope: string | null | undefined,
  required: string,
): boolean {
  if (!scope?.trim() || !required.trim()) return false;
  const granted = new Set(
    scope
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const needed = required.trim().toLowerCase();
  if (granted.has(needed)) return true;
  if (needed.startsWith("read_")) {
    return granted.has(`write_${needed.slice("read_".length)}`);
  }
  return false;
}
