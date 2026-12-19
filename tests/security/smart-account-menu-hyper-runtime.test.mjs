/**
 * Hyper / native shopify-account runtime contracts for Smart Account Menu.
 * Source + fixture evidence only (no GUI / CDP).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  resolveAccountMenuCapability,
  resolveCustomerAccountExperience,
  shouldMountAccountMenu,
  shouldPatchAccountHrefs,
} from "./lib/account-menu-compatibility-logic.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
const hyperFixture = read("tests/fixtures/smart-account-menu/hyper-header.html");
const storePanel = read("app/components/StoreSettingsPanel.tsx");
const settingsUi = read("app/lib/settings-ui-i18n.ts");
const early = read("extensions/registration-form/snippets/checkout-guard-early.liquid");
const metafield = read("app/lib/checkout-guard-metafield.server.ts");

test("Hyper fixture documents native shopify-account header (no traditional account href)", () => {
  assert.match(hyperFixture, /data-approvefy-fixture="hyper-header"/);
  assert.match(hyperFixture, /<shopify-account\b/);
  assert.match(hyperFixture, /Sign in \/ Register/);
  assert.match(hyperFixture, /header__icon--cart/);
  assert.match(hyperFixture, /header__icon--search/);
  assert.doesNotMatch(
    hyperFixture.replace(/<template[\s\S]*?<\/template>/g, ""),
    /href=["']\/account["']/,
  );
});

test("capability: Hyper-like native shopify-account never mounts Approvefy account menu", () => {
  const capability = resolveAccountMenuCapability({
    hasShopifyAccount: true,
    traditionalAccountFound: false,
  });
  assert.equal(capability.replaceable, false);
  assert.equal(capability.strategy, "native_shopify_account");
  assert.equal(
    shouldMountAccountMenu({
      experience: "approvefy_account_menu",
      capability,
      loggedIn: false,
      designMode: false,
      destinationOk: true,
    }),
    false,
  );
});

test("all three account experience modes resolve and gate mount/patch correctly", () => {
  assert.equal(
    resolveCustomerAccountExperience({ customerAccountExperience: "shopify_default" }),
    "shopify_default",
  );
  assert.equal(
    resolveCustomerAccountExperience({ customerAccountExperience: "approvefy_account_menu" }),
    "approvefy_account_menu",
  );
  assert.equal(
    resolveCustomerAccountExperience({ customerAccountExperience: "direct_registration" }),
    "direct_registration",
  );

  const traditional = resolveAccountMenuCapability({
    traditionalAccountFound: true,
    flowCompatible: true,
  });
  assert.equal(
    shouldMountAccountMenu({
      experience: "shopify_default",
      capability: traditional,
      loggedIn: false,
      designMode: false,
      destinationOk: true,
    }),
    false,
  );
  assert.equal(
    shouldMountAccountMenu({
      experience: "approvefy_account_menu",
      capability: traditional,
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

test("guard: any shopify-account fails closed; native path preserves OTP + Header Register", () => {
  assert.match(guardSrc, /function documentHasNativeShopifyAccount\s*\(/);
  assert.match(guardSrc, /document\.querySelector\(\s*['"]shopify-account['"]\s*\)/);
  assert.match(guardSrc, /native_shopify_account/);
  assert.match(guardSrc, /scheduleApplyShopifyAccountSignInUrl\(\)/);
  assert.match(guardSrc, /syncMerchantHeaderRegisterBlockLabels\(\)/);
  assert.match(guardSrc, /data-approvefy-account-menu-strategy/);
  assert.match(guardSrc, /Never hides or touches private Shadow DOM/);
  assert.doesNotMatch(guardSrc, /\.shadowRoot\b|attachShadow\(/);
  assert.doesNotMatch(
    guardSrc,
    /createElement\([^)]*\)[\s\S]{0,120}approvefy-hide-shopify-account-ui|approvefy-hide-shopify-account-ui[\s\S]{0,80}textContent\s*=/,
  );
  assert.match(guardSrc, /getElementById\(\s*['"]approvefy-hide-shopify-account-ui['"]\s*\)/);
});

test("preview and published themes share checkout_guard customerAccountExperience metafield", () => {
  assert.match(early, /customerAccountExperience/);
  assert.match(metafield, /customerAccountExperience/);
  assert.match(metafield, /checkoutGuardPayloadFromSettings/);
});

test("Admin Customer account card is native-menu only; no fake theme badge", () => {
  assert.match(storePanel, /nativeAccountMenuSelectLabel/);
  assert.match(storePanel, /showAuthTabsLabel/);
  assert.match(storePanel, /customerAccountSectionHelp/);
  assert.doesNotMatch(storePanel, /customerAccountExperienceLabel/);
  assert.doesNotMatch(storePanel, /themeCompatibilityBadge|Hyper compatible|compatibility: pass/i);

  assert.match(settingsUi, /Add a Register link to Shopify/);
  assert.match(settingsUi, /nativeAccountMenuAddRegisterLabel/);
  assert.doesNotMatch(settingsUi, /customerAccountExperienceActivationNote/);
  assert.doesNotMatch(settingsUi, /customerAccountNativeFallbackHeading/);
});

test("EN + FR Register labels remain for Header Register / menu mutation", () => {
  const en = read("app/lib/translations.server.ts");
  assert.match(en, /account_menu_register:\s*"Register"/);
  assert.match(en, /account_menu_register:\s*"S'inscrire"/);
});
