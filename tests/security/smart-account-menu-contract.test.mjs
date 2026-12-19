/**
 * Customer account experience — legacy mapping, direct registration, native path contracts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  LEGACY_SETTINGS_FIXTURES,
  redirectSignInLinksFromExperience,
  resolveAccountMenuCapability,
  resolveCustomerAccountExperience,
  shouldAutoInjectRegisterLink,
  shouldMountAccountMenu,
  shouldPatchAccountHrefs,
} from "./lib/account-menu-compatibility-logic.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
const menuCss = read("extensions/registration-form/assets/header-register.css");
const storePanel = read("app/components/StoreSettingsPanel.tsx");
const early = read("extensions/registration-form/snippets/checkout-guard-early.liquid");

test("legacy settings map without silently changing stored experience", () => {
  for (const fixture of Object.values(LEGACY_SETTINGS_FIXTURES)) {
    assert.equal(resolveCustomerAccountExperience(fixture), fixture.expect);
  }
  assert.equal(redirectSignInLinksFromExperience("approvefy_account_menu"), true);
  assert.equal(redirectSignInLinksFromExperience("shopify_default"), false);
  assert.equal(redirectSignInLinksFromExperience("direct_registration"), true);
});

test("capability engine: shopify-account fails closed; traditional replace no longer mounted", () => {
  assert.equal(
    resolveAccountMenuCapability({ hasShopifyAccount: true, traditionalAccountFound: true })
      .replaceable,
    false,
  );
  assert.equal(
    resolveAccountMenuCapability({
      traditionalAccountFound: true,
      flowCompatible: true,
    }).replaceable,
    true,
  );
  assert.equal(shouldMountAccountMenu({
    experience: "approvefy_account_menu",
    capability: { replaceable: true },
    loggedIn: false,
    designMode: false,
    destinationOk: true,
  }), false);
});

test("mount retired; direct registration patch retained; no auto Register injection", () => {
  assert.equal(shouldAutoInjectRegisterLink(), false);
  assert.equal(
    shouldMountAccountMenu({
      experience: "approvefy_account_menu",
      capability: { replaceable: true },
      loggedIn: false,
      designMode: false,
      destinationOk: true,
    }),
    false,
  );
  assert.equal(
    shouldPatchAccountHrefs({
      experience: "direct_registration",
      loggedIn: false,
      designMode: false,
      destinationOk: true,
    }),
    true,
  );
  assert.equal(
    shouldPatchAccountHrefs({
      experience: "approvefy_account_menu",
      loggedIn: false,
      designMode: false,
      destinationOk: true,
    }),
    false,
  );
});

test("storefront: legacy dropdown cleanup + native path; no custom menu create", () => {
  assert.match(guardSrc, /function syncLegacyAccountMenuPreference\s*\(/);
  assert.match(guardSrc, /function destroyLegacyApprovefyAccountMenus\s*\(/);
  assert.match(guardSrc, /function resolveCustomerAccountExperienceMode\s*\(/);
  assert.match(guardSrc, /Never hides or touches private Shadow DOM/);
  assert.doesNotMatch(guardSrc, /function createApprovefyAccountMenu\s*\(/);
  assert.doesNotMatch(guardSrc, /function syncApprovefyAccountMenu\s*\(/);
  assert.doesNotMatch(guardSrc, /function resolveAccountMenuCapability\s*\(/);
  assert.doesNotMatch(guardSrc, /function syncShopifyAccountRegistrationAlternative\s*\(/);
  assert.doesNotMatch(guardSrc, /function createShopifyAccountRegisterAlt\s*\(/);
  assert.match(guardSrc, /account_menu_register/);
  assert.match(guardSrc, /buildOfficialShopifySignInUrl/);
  assert.match(guardSrc, /data-approvefy-header-register-block/);
  assert.match(guardSrc, /legacy_menu_retired|native_shopify_account/);
});

test("CSS keeps Header Register only; custom account-menu rules removed", () => {
  assert.match(menuCss, /\.approvefy-account-register-alt\{/);
  assert.doesNotMatch(menuCss, /\.approvefy-account-menu\{/);
  assert.doesNotMatch(menuCss, /\.approvefy-account-menu__trigger\{/);
});

test("Admin Store settings use native menu card without experience dropdown", () => {
  assert.match(storePanel, /nativeAccountMenuSelectLabel/);
  assert.match(storePanel, /showAuthTabsLabel/);
  assert.match(storePanel, /commandFor=\"approvefy-native-account-menu-confirm\"/);
  assert.doesNotMatch(storePanel, /customerAccountExperienceLabel/);
  assert.doesNotMatch(storePanel, /customerAccountExperience/);
  assert.doesNotMatch(storePanel, /approvefy_account_menu/);
  assert.doesNotMatch(storePanel, /direct_registration/);
  assert.doesNotMatch(storePanel, /customerAccountNativeFallbackHeading/);
  assert.doesNotMatch(storePanel, /redirectSignInLinksLabel/);
});

test("Liquid early guard exposes customerAccountExperience", () => {
  assert.match(early, /customerAccountExperience/);
});
