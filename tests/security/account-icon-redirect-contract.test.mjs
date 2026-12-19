/**
 * Account-icon → registration redirect contracts (Shopify-native Customer Accounts).
 *
 * Verifies Theme App Extension storefront guard + Admin wiring for:
 * - Traditional header account anchors
 * - Native <shopify-account> (sign-in-url + Register alternative; no avatar hijack)
 * - Enable/disable restore, destination availability, locale paths
 * - No logout/recover/checkout interception, no shadow DOM, no duplicate listeners
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const { checkoutGuardPayloadFromSettings } = await loadTsModule(
  "app/lib/checkout-guard-metafield.server.ts",
  { keepServerModules: ["customer-approval-settings.server", "checkout-approval-popup"] },
);

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
const guardAsset = read("extensions/registration-form/assets/guest-checkout-guard.js");
const storePanel = read("app/components/StoreSettingsPanel.tsx");
const settingsUi = read("app/lib/settings-ui-i18n.ts");
const customerAccounts = read("app/lib/shopify-customer-accounts.server.ts");
const earlyLiquid = read("extensions/registration-form/snippets/checkout-guard-early.liquid");

test("Admin GraphQL uses shop.customerAccountsV2 on API 2026-10 fields", () => {
  assert.match(customerAccounts, /customerAccountsV2/);
  assert.match(customerAccounts, /customerAccountsVersion/);
  assert.match(customerAccounts, /loginLinksVisibleOnStorefrontAndCheckout/);
  assert.match(customerAccounts, /loginRequiredAtCheckout/);
  assert.match(customerAccounts, /\burl\b/);
  assert.match(customerAccounts, /2026-10/);
});

test("Admin auth-tabs checkbox uses sync Polaris checked extraction", () => {
  assert.match(storePanel, /readPolarisCheckboxChecked/);
  assert.match(storePanel, /showAuthTabsLabel/);
  assert.match(storePanel, /nativeAccountMenuSelectLabel/);
  assert.match(storePanel, /accountIconRedirectDestinationWarning/);
  assert.doesNotMatch(storePanel, /accountIconRedirectAppEmbedWarning/);
  assert.doesNotMatch(settingsUi, /Redirect header customer account icon to registration form/);
});

test("Log in / Sign up tabs remain available without experience dropdown", () => {
  assert.match(storePanel, /showAuthTabsOnRegistration/);
  assert.doesNotMatch(storePanel, /customerAccountExperienceLabel/);
  assert.doesNotMatch(storePanel, /redirectSignInLinksToFormPage/);
});

test("storefront restores patched hrefs when redirect is disabled", () => {
  assert.match(guardSrc, /function restoreHeaderAccountIconHrefs\s*\(/);
  assert.match(guardSrc, /data-approvefy-account-href-original/);
  assert.match(guardSrc, /function syncHeaderAccountIconRedirectState\s*\(/);
  assert.match(
    guardSrc,
    /shouldRedirectSignInLinks\(\)[\s\S]{0,120}restoreHeaderAccountIconHrefs/,
  );
});

test("unavailable registration destination preserves native account navigation", () => {
  assert.match(guardSrc, /registrationDestinationAvailable\s*!==\s*false/);
  assert.match(guardSrc, /function registrationDestinationIsAvailable\s*\(/);
  const payload = checkoutGuardPayloadFromSettings({
    redirectSignInLinksToFormPage: true,
    guestCheckoutRedirectUrl: "/pages/customer-registration",
    registrationDestinationAvailable: false,
  });
  assert.equal(payload.registrationDestinationAvailable, false);
  assert.equal(payload.redirectSignInLinksToFormPage, true);
});

test("metafield payload includes registrationDestinationAvailable (default true)", () => {
  const payload = checkoutGuardPayloadFromSettings({
    redirectSignInLinksToFormPage: true,
    guestCheckoutRedirectUrl: "/pages/customer-registration",
  });
  assert.equal(payload.registrationDestinationAvailable, true);
  assert.match(earlyLiquid, /registrationDestinationAvailable/);
  assert.match(earlyLiquid, /redirectSignInLinksToFormPage/);
});

test("locale-aware registration destinations use Markets/locale prefixes", () => {
  assert.match(guardSrc, /function localeAwareStorefrontPath\s*\(/);
  assert.match(guardSrc, /currentStorefrontLocalePrefix|Shopify\.routes\.root/);
  assert.match(guardSrc, /function go\s*\(/);
});

test("traditional header account links are narrowly scoped; logout/recover/checkout excluded", () => {
  assert.match(guardSrc, /function isInsideThemeHeader\s*\(/);
  assert.match(guardSrc, /function findHeaderAccountLink\s*\(/);
  assert.match(guardSrc, /account\/(?:logout|recover|activate|reset|authorize)/);
  assert.match(guardSrc, /\/checkout/);
  assert.match(guardSrc, /isIntentionalSignInElement/);
  assert.match(guardSrc, /approvefy-login-panel|approvefy-auth-tabs/);
});

test("native shopify-account: documented sign-in-url only; no avatar hijack / shadow DOM", () => {
  assert.match(guardSrc, /setAttribute\(\s*['"]sign-in-url['"]/);
  assert.match(guardSrc, /does NOT change the avatar click destination|Does NOT change the avatar/i);
  assert.match(guardSrc, /function syncLegacyAccountMenuPreference\s*\(/);
  assert.match(guardSrc, /data-approvefy-account-menu/);
  assert.doesNotMatch(guardSrc, /shadowRoot|attachShadow/i);
  assert.match(guardSrc, /findShopifyAccountHostInComposedPath/);
  // Clicks inside shopify-account must not be redirected as header account icons.
  assert.match(guardSrc, /NEVER hijack|never hijack|Do not hijack/i);
});

test("design mode, authenticated customers, and intentional login are exempt", () => {
  assert.match(guardSrc, /isShopifyDesignMode/);
  assert.match(guardSrc, /resolveCustomerLoggedIn\(\)/);
  assert.match(guardSrc, /isIntentionalShopifyLoginHref/);
  assert.match(
    guardSrc,
    /function shouldRedirectSignInLinks[\s\S]*?isShopifyDesignMode[\s\S]*?resolveCustomerLoggedIn/,
  );
});

test("header account listeners are idempotent", () => {
  assert.match(guardSrc, /__approvefyHeaderAccountListenersBound/);
  assert.match(guardSrc, /__approvefyGuestCheckoutGuardLoaded/);
});

test("built guest-checkout-guard asset stays in sync with source contracts", () => {
  // Minifier mangles local function names — assert stable string contracts only.
  for (const needle of [
    "registrationDestinationAvailable",
    "data-approvefy-account-href-original",
    "data-approvefy-account-menu",
    "sign-in-url",
    "__approvefyHeaderAccountListenersBound",
  ]) {
    assert.ok(guardAsset.includes(needle), `built asset missing ${needle}`);
  }
});

test("Custom account dropdown retired; Header Register + Register auto-inject removed", () => {
  assert.match(guardSrc, /function removeShopifyAccountRegistrationAlternatives\s*\(/);
  assert.match(guardSrc, /function destroyLegacyApprovefyAccountMenus\s*\(/);
  assert.doesNotMatch(guardSrc, /function resolveAccountMenuCapability\s*\(/);
  assert.doesNotMatch(guardSrc, /function createApprovefyAccountMenu\s*\(/);
  const css = read("extensions/registration-form/assets/header-register.css");
  assert.match(css, /\.approvefy-account-register-alt\{[^}]*position:\s*static/);
  assert.doesNotMatch(css, /\.approvefy-account-menu\{/);
  assert.doesNotMatch(guardSrc, /data-approvefy-account-alt-pos/);
  assert.match(
    read("extensions/registration-form/snippets/registration-form-embed.liquid"),
    /header-register\.css/,
  );
});

test("OTP return_to / intentional login / Theme Editor remain non-intercepted", () => {
  assert.match(guardSrc, /function buildOfficialShopifySignInUrl\s*\(/);
  assert.match(guardSrc, /return_to/);
  assert.match(guardSrc, /sanitizeGuardReturnTo/);
  assert.match(guardSrc, /function maybeLeaveDisabledRegistrationPage\s*\(\s*\)\s*\{\s*return;\s*\}/);
  assert.match(guardSrc, /isIntentionalShopifyLoginHref/);
  assert.match(guardSrc, /customer_authentication\/login/);
  // Design mode short-circuits the whole guard module and Register sync.
  assert.match(guardSrc, /if \(isShopifyDesignMode\(\)\) \{\s*return;\s*\}/);
});

test("go() uses Shopify.routes.root while href patches stay locale-aware without double prefix", () => {
  assert.match(guardSrc, /function signInRedirectDestinationForNavigation\s*\(/);
  assert.match(guardSrc, /pass raw path to avoid \/en\/en/);
  const redirectFn = guardSrc.match(
    /function redirectHeaderAccountIcon\s*\(\s*e\s*\)\s*\{[\s\S]*?\n  \}/,
  );
  assert.ok(redirectFn, "redirectHeaderAccountIcon must exist");
  assert.match(redirectFn[0], /signInRedirectDestinationForNavigation\s*\(/);
  assert.match(redirectFn[0], /go\(\s*destNav\s*\)/);
});
