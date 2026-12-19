/**
 * Phase 07: Deprecated Shopify REST Theme Asset API (`PUT /admin/api/.../themes/{id}/assets.json`)
 * has been removed.
 *
 * Shopify deprecated the REST Asset API in favor of:
 * 1. Official Theme App Extensions (App Blocks, App Embeds & Theme Editor deep links) — preferred.
 * 2. GraphQL Admin API `themeFilesUpsert` (only where legacy theme exemption is granted).
 *
 * This module retains its exported signature so legacy call sites fail gracefully without
 * issuing any deprecated REST Admin API requests or breaking existing merchant flows.
 */
export async function putThemeAssetViaRest(
  _shop: string,
  _accessToken: string,
  _themeGid: string,
  _assetKey: string,
  _value: string,
): Promise<{ ok: boolean; accessDenied: boolean; error?: string }> {
  return {
    ok: false,
    accessDenied: false,
    error:
      "Deprecated Shopify REST Asset API has been removed; use GraphQL themeFilesUpsert or Theme App Extension deep links.",
  };
}
