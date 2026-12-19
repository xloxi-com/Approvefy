/* eslint-disable no-console */
"use strict";

const fs = require("fs");
const path = require("path");

const file = path.join(
  __dirname,
  "..",
  "extensions-src",
  "registration-form",
  "guest-checkout-guard.js",
);
let src = fs.readFileSync(file, "utf8");

const startMarker = "  var HEADER_REGISTER_CART_SELECTORS = [";
const endMarker = "  function scheduleApplyShopifyAccountSignInUrl() {";

const start = src.indexOf(startMarker);
const end = src.indexOf(endMarker);
if (start < 0 || end < 0 || end <= start) {
  throw new Error(`markers not found start=${start} end=${end}`);
}

const replacement = `  function resolveCustomerAccountExperienceMode() {
    var exp = guardConfig && guardConfig.customerAccountExperience;
    if (
      exp === 'shopify_default' ||
      exp === 'approvefy_account_menu' ||
      exp === 'direct_registration'
    ) {
      return exp;
    }
    if (liquidGuard && typeof liquidGuard.customerAccountExperience === 'string') {
      exp = liquidGuard.customerAccountExperience;
      if (
        exp === 'shopify_default' ||
        exp === 'approvefy_account_menu' ||
        exp === 'direct_registration'
      ) {
        return exp;
      }
    }
    if (guardConfig && guardConfig.redirectSignInLinksToFormPage === false) {
      return 'shopify_default';
    }
    return 'direct_registration';
  }

  function removeShopifyAccountRegistrationAlternatives() {
    var existing = document.querySelectorAll('a[data-approvefy-account-register-alt="1"]');
    var i;
    for (i = 0; i < existing.length; i++) {
      if (existing[i] && existing[i].parentNode) {
        existing[i].parentNode.removeChild(existing[i]);
      }
    }
  }

  function headerHasMerchantRegisterBlock() {
    return !!document.querySelector('[data-approvefy-header-register-block]');
  }

  function syncMerchantHeaderRegisterBlockLabels() {
    var blocks = document.querySelectorAll('[data-approvefy-header-register-block]');
    if (!blocks.length) return;
    var label = translateGuard('registerNow', translateGuard('account_menu_register', 'Register'));
    var i;
    for (i = 0; i < blocks.length; i++) {
      var el = blocks[i];
      if (!el || el.getAttribute('data-approvefy-label-locked') === '1') continue;
      el.setAttribute('aria-label', label);
      var textEl = el.querySelector('.approvefy-account-register-alt__text');
      if (textEl && textEl.textContent !== label) {
        textEl.textContent = label;
      }
    }
  }

  function setMerchantRegisterBlocksHidden(hidden) {
    var blocks = document.querySelectorAll('[data-approvefy-header-register-block]');
    var i;
    for (i = 0; i < blocks.length; i++) {
      var el = blocks[i];
      if (!el) continue;
      if (hidden) {
        if (!el.getAttribute('data-approvefy-register-hidden-by-menu')) {
          el.setAttribute('data-approvefy-register-hidden-by-menu', '1');
          el.setAttribute('hidden', '');
          el.setAttribute('aria-hidden', 'true');
        }
      } else if (el.getAttribute('data-approvefy-register-hidden-by-menu') === '1') {
        el.removeAttribute('data-approvefy-register-hidden-by-menu');
        el.removeAttribute('hidden');
        el.removeAttribute('aria-hidden');
      }
    }
  }

  /**
   * Hyper / Horizon / Theme Store headers use Shopify's native <shopify-account>.
   * Fail closed: never hide or open Shadow DOM of that component.
   */
  function documentHasNativeShopifyAccount() {
    try {
      return !!document.querySelector('shopify-account');
    } catch (eNative) {
      void eNative;
      return false;
    }
  }

  function publishAccountMenuCapabilityHint(strategy) {
    try {
      if (!document.documentElement || !document.documentElement.setAttribute) return;
      if (strategy) {
        document.documentElement.setAttribute('data-approvefy-account-menu-strategy', strategy);
      } else {
        document.documentElement.removeAttribute('data-approvefy-account-menu-strategy');
      }
    } catch (eHint) {
      void eHint;
    }
  }

  function restoreOriginalAccountControls() {
    var originals = document.querySelectorAll('[data-approvefy-account-original="1"]');
    var i;
    for (i = 0; i < originals.length; i++) {
      var el = originals[i];
      if (!el) continue;
      var prevAria = el.getAttribute('data-approvefy-account-original-aria-hidden');
      el.removeAttribute('hidden');
      if (prevAria) el.setAttribute('aria-hidden', prevAria);
      else el.removeAttribute('aria-hidden');
      el.removeAttribute('data-approvefy-account-original');
      el.removeAttribute('data-approvefy-account-original-aria-hidden');
      el.removeAttribute('tabindex');
    }
  }

  /** Cleanup leftover custom dropdown nodes from older Approvefy builds. */
  function destroyLegacyApprovefyAccountMenus() {
    var menus = document.querySelectorAll('[data-approvefy-account-menu="1"]');
    var i;
    for (i = 0; i < menus.length; i++) {
      if (menus[i] && menus[i].parentNode) {
        menus[i].parentNode.removeChild(menus[i]);
      }
    }
    restoreOriginalAccountControls();
    setMerchantRegisterBlocksHidden(false);
  }

  /**
   * Legacy \`approvefy_account_menu\` preference: custom header dropdown retired.
   * Keep Shopify native sheet + OTP (\`sign-in-url\`) and Header Register app block.
   */
  function syncLegacyAccountMenuPreference() {
    destroyLegacyApprovefyAccountMenus();
    if (isShopifyDesignMode() || resolveCustomerLoggedIn()) {
      publishAccountMenuCapabilityHint('');
      syncMerchantHeaderRegisterBlockLabels();
      return;
    }
    publishAccountMenuCapabilityHint(
      documentHasNativeShopifyAccount()
        ? 'native_shopify_account'
        : 'legacy_menu_retired',
    );
    scheduleApplyShopifyAccountSignInUrl();
    syncMerchantHeaderRegisterBlockLabels();
  }

`;

src = src.slice(0, start) + replacement + src.slice(end);

src = src.replace(
  /\/\/ Direct registration only — account menu uses syncApprovefyAccountMenu instead\./,
  "// Direct registration only — legacy approvefy_account_menu uses native menu path.",
);

src = src.replace(
  /function syncHeaderAccountIconRedirectState\(\) \{[\s\S]*?\n  \}/,
  `function syncHeaderAccountIconRedirectState() {
    var experience = resolveCustomerAccountExperienceMode();
    removeShopifyAccountRegistrationAlternatives();
    destroyLegacyApprovefyAccountMenus();
    if (experience === 'approvefy_account_menu') {
      restoreHeaderAccountIconHrefs();
      syncLegacyAccountMenuPreference();
      return;
    }
    if (shouldRedirectSignInLinks()) {
      publishAccountMenuCapabilityHint('direct_registration');
      schedulePatchHeaderAccountIconHrefs();
      scheduleApplyShopifyAccountSignInUrl();
      syncMerchantHeaderRegisterBlockLabels();
      return;
    }
    restoreHeaderAccountIconHrefs();
    publishAccountMenuCapabilityHint(
      experience === 'shopify_default' ? 'shopify_default' : '',
    );
    scheduleApplyShopifyAccountSignInUrl();
    syncMerchantHeaderRegisterBlockLabels();
  }`,
);

// Avoid duplicate resolveCustomerAccountExperienceMode if old copy remained somehow
const firstResolve = src.indexOf("function resolveCustomerAccountExperienceMode()");
const secondResolve = src.indexOf("function resolveCustomerAccountExperienceMode()", firstResolve + 1);
if (secondResolve >= 0) {
  throw new Error("duplicate resolveCustomerAccountExperienceMode after rewrite");
}

fs.writeFileSync(file, src);
console.log({
  bytes: src.length,
  hasCreateMenu: src.includes("createApprovefyAccountMenu"),
  hasSyncMenu: src.includes("syncApprovefyAccountMenu"),
  hasLegacySync: src.includes("syncLegacyAccountMenuPreference"),
  hasDestroyLegacy: src.includes("destroyLegacyApprovefyAccountMenus"),
  hasHeaderRegister: src.includes("syncMerchantHeaderRegisterBlockLabels"),
});
