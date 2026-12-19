import { ApiVersion } from "@shopify/shopify-app-react-router/server";

/**
 * Centralized Shopify API version configuration (Phase 07 modernization).
 *
 * Verified against official Shopify docs (`https://shopify.dev/docs/api/admin-graphql/2026-10`
 * and `https://shopify.dev/docs/api/functions/2026-10/cart-and-checkout-validation`):
 * - Admin GraphQL API target: `2026-10` (`ApiVersion.October26`)
 * - Cart & Checkout Validation Function API target: `2026-10`
 *
 * Never fall back to `"unstable"` or deprecated REST API endpoints.
 */
export const SHOPIFY_ADMIN_API_VERSION = ApiVersion.October26;
export const SHOPIFY_ADMIN_API_VERSION_STRING = "2026-10" as const;
export const SHOPIFY_FUNCTION_API_VERSION = "2026-10" as const;
