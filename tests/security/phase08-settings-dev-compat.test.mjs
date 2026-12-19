import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

test("1. SettingsShopMeta does not query removed Shop.brand field on API 2026-10", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "app", "routes", "app.settings.tsx"), "utf8");
  const match = src.match(/query\s+SettingsShopMeta\s*\{[\s\S]*?\}\s*`\s*\)/);
  assert.ok(match, "Expected SettingsShopMeta query in app/routes/app.settings.tsx");
  assert.doesNotMatch(
    match[0],
    /\bbrand\s*\{/,
    "SettingsShopMeta must not query Shop.brand (removed in Shopify Admin API 2026-10)",
  );
  assert.match(match[0], /\bname\b/);
  assert.match(match[0], /\bcontactEmail\b/);
  assert.match(match[0], /\bbillingAddress\s*\{\s*countryCodeV2\s*\}/);
});

test("2. checkout-guard-metafield.server.ts does not pass invalid ownerType APP to metafieldDefinitionCreate", () => {
  const src = fs.readFileSync(
    path.join(REPO_ROOT, "app", "lib", "checkout-guard-metafield.server.ts"),
    "utf8",
  );
  assert.doesNotMatch(
    src,
    /ensureCheckoutGuardDefinition\([^)]*["']APP["']/,
    "metafieldDefinitionCreate must not be called with invalid MetafieldOwnerType 'APP'",
  );
  assert.match(
    src,
    /ensureCheckoutGuardDefinition\(\s*admin,\s*"SHOP"/,
    "SHOP metafield definition creation should still be preserved",
  );
  assert.match(src, /ownerId:\s*appOwnerId/, "AppInstallation metafieldsSet write must be preserved");
  assert.match(src, /ownerId:\s*shopOwnerId/, "Shop metafieldsSet write must be preserved");
});

test("3. react-router.config.ts allows only exact active dev tunnel host (no *.trycloudflare.com wildcard) and preserves production CSRF", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "react-router.config.ts"), "utf8");
  assert.match(
    src,
    /APPROVEFY_DEV_ENV[\s\S]*?===\s*"local"/,
    "allowedActionOrigins must be strictly gated on APPROVEFY_DEV_ENV === 'local'",
  );
  assert.doesNotMatch(
    src,
    /["']\*\.trycloudflare\.com["']/,
    "Broad *.trycloudflare.com wildcard must NOT be present in react-router.config.ts",
  );
  assert.doesNotMatch(
    src,
    /allowedActionOrigins:\s*\[\s*["']\*["']\s*\]/,
    "Must never allow arbitrary wildcard '*' action origins",
  );
  assert.match(
    src,
    /SHOPIFY_APP_URL/,
    "Exact active dev tunnel host must be derived from SHOPIFY_APP_URL",
  );
  assert.match(
    src,
    /KNOWN_PROD_HOSTS/,
    "Known production hosts must be excluded from dev allowedActionOrigins",
  );
});
