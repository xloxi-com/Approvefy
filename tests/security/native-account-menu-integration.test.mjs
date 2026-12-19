/**
 * Native Shopify customer-account menu integration contracts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const {
  DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE,
  OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
  appendRegisterLinkIfMissing,
  isUsableCustomerAccountMenuHandle,
  menuContainsRegistrationLink,
  menuItemsFingerprint,
  normalizeStorefrontPath,
  parseShopifyAccountMenuAttribute,
  pathsMatchRegistration,
  removeRegisterLinksFromItems,
  sessionHasOnlineStoreNavigationScopes,
  toMenuItemUpdatePayload,
} = await loadTsModule("app/lib/customer-account-menu-integration.ts");

const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
const storePanel = read("app/components/StoreSettingsPanel.tsx");
const settingsRoute = read("app/routes/app.settings.tsx");
const scopesSrc = read("app/lib/app-scopes.server.ts");
const serverSrc = read("app/lib/customer-account-menu-integration.server.ts");
const settingsUi = read("app/lib/settings-ui-i18n.ts");
const appOauth = read("app/lib/app-scopes.server.ts");

test("optional navigation scopes are documented and not silently in APP_OAUTH_SCOPES", () => {
  assert.deepEqual([...OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES], [
    "read_online_store_navigation",
    "write_online_store_navigation",
  ]);
  assert.match(scopesSrc, /OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES/);
  assert.match(scopesSrc, /Never auto-added|never auto-added|Not in APP_OAUTH/i);
  const oauthBlock = appOauth.match(
    /export const APP_OAUTH_SCOPES = \[[^\]]*\] as const;/,
  )?.[0] || "";
  assert.match(oauthBlock, /export const APP_OAUTH_SCOPES/);
  assert.doesNotMatch(oauthBlock, /read_online_store_navigation|write_online_store_navigation/);
  assert.equal(
    sessionHasOnlineStoreNavigationScopes("write_customers,read_themes").ok,
    false,
  );
  assert.deepEqual(
    sessionHasOnlineStoreNavigationScopes(
      "read_online_store_navigation,write_online_store_navigation",
    ).missing,
    [],
  );
});

test("menu handle detection supports default and custom verified handles", () => {
  assert.equal(DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE, "customer-account-main-menu");
  assert.equal(parseShopifyAccountMenuAttribute("customer-account-main-menu"), "customer-account-main-menu");
  assert.equal(parseShopifyAccountMenuAttribute("Hyper-Account-Menu"), "hyper-account-menu");
  assert.equal(parseShopifyAccountMenuAttribute(""), null);
  assert.equal(parseShopifyAccountMenuAttribute("../evil"), null);
  assert.equal(isUsableCustomerAccountMenuHandle("customer-account-main-menu"), true);
  assert.equal(isUsableCustomerAccountMenuHandle("custom_account"), true);
});

test("duplicate prevention and nested item preservation", () => {
  const nested = [
    {
      id: "gid://shopify/MenuItem/1",
      title: "Orders",
      type: "CUSTOMER_ACCOUNT_PAGE",
      url: "/account/orders",
      items: [],
    },
    {
      id: "gid://shopify/MenuItem/2",
      title: "Profile",
      type: "CUSTOMER_ACCOUNT_PAGE",
      url: "/account/profile",
      items: [
        {
          id: "gid://shopify/MenuItem/3",
          title: "Nested",
          type: "HTTP",
          url: "/pages/help",
          items: [],
        },
      ],
    },
  ];
  const first = appendRegisterLinkIfMissing(nested, {
    title: "Register",
    registrationPath: "/pages/customer-registration",
    pageResourceId: "gid://shopify/Page/9",
  });
  assert.equal(first.alreadyPresent, false);
  assert.equal(first.items.length, 3);
  assert.equal(first.items[0].id, "gid://shopify/MenuItem/1");
  assert.equal(first.items[1].id, "gid://shopify/MenuItem/2");
  assert.equal(first.items[1].items[0].id, "gid://shopify/MenuItem/3");
  assert.equal(first.items[2].type, "PAGE");
  assert.equal(first.items[2].resourceId, "gid://shopify/Page/9");

  const withLink = [
    ...nested,
    {
      id: "gid://shopify/MenuItem/9",
      title: "Register",
      type: "PAGE",
      resourceId: "gid://shopify/Page/9",
      url: "/pages/customer-registration",
      items: [],
    },
  ];
  assert.equal(
    menuContainsRegistrationLink(withLink, "/pages/customer-registration", "gid://shopify/Page/9"),
    true,
  );
  const second = appendRegisterLinkIfMissing(withLink, {
    title: "Register",
    registrationPath: "/pages/customer-registration",
    pageResourceId: "gid://shopify/Page/9",
  });
  assert.equal(second.alreadyPresent, true);
  assert.equal(second.items.length, 3);

  const removed = removeRegisterLinksFromItems(
    withLink,
    "/pages/customer-registration",
    "gid://shopify/Page/9",
  );
  assert.equal(removed.removedCount, 1);
  assert.equal(removed.items.length, 2);
  assert.equal(removed.items[0].id, "gid://shopify/MenuItem/1");
  assert.equal(removed.items[1].id, "gid://shopify/MenuItem/2");
  assert.equal(removed.items[1].items?.[0]?.id, "gid://shopify/MenuItem/3");
});

test("locale path matching and fingerprint concurrency signal", () => {
  assert.equal(
    pathsMatchRegistration("/fr/pages/customer-registration", "/pages/customer-registration"),
    true,
  );
  assert.equal(normalizeStorefrontPath("https://x.myshopify.com/pages/customer-registration/"), "/pages/customer-registration");
  const a = [{ id: "1", title: "A", type: "HTTP", url: "/a", items: [] }];
  const b = [{ id: "1", title: "A", type: "HTTP", url: "/b", items: [] }];
  assert.notEqual(menuItemsFingerprint(a), menuItemsFingerprint(b));
  const payload = toMenuItemUpdatePayload(a[0]);
  assert.equal(payload.id, "1");
  assert.equal(payload.type, "HTTP");
});

test("server helpers require confirmation and use menuUpdate", () => {
  assert.match(serverSrc, /confirmation_required/);
  assert.match(serverSrc, /concurrent_change/);
  assert.match(serverSrc, /already_present/);
  assert.match(serverSrc, /mutation_failed/);
  assert.match(serverSrc, /unpublished_registration_page/);
  assert.match(serverSrc, /missing_scopes/);
  assert.match(serverSrc, /menuUpdate/);
  assert.match(serverSrc, /ApprovefyUpdateCustomerAccountMenu/);
  assert.match(serverSrc, /removeRegisterLinkFromCustomerAccountMenu/);
  assert.match(serverSrc, /ApprovefyRemoveCustomerAccountRegisterLink/);
  assert.match(serverSrc, /does not[\s*/]+auto-delete|not auto-remove/i);
  assert.match(serverSrc, /manualSetupSteps/);
  assert.match(settingsRoute, /inspectCustomerAccountMenu/);
  assert.match(settingsRoute, /addRegisterToCustomerAccountMenu/);
  assert.match(settingsRoute, /removeRegisterFromCustomerAccountMenu/);
  assert.match(settingsRoute, /confirm/);
});

test("Admin UI exposes native menu setup without inventing scopes", () => {
  assert.match(storePanel, /nativeAccountMenuHeading/);
  assert.match(storePanel, /nativeAccountMenuConfirmHeading/);
  assert.match(storePanel, /commandFor=\"approvefy-native-account-menu-confirm\"/);
  assert.match(storePanel, /commandFor=\"approvefy-native-account-menu-remove-confirm\"/);
  assert.match(storePanel, /removeRegisterFromCustomerAccountMenu/);
  assert.match(storePanel, /missingScopes/);
  assert.match(storePanel, /manualSetupSteps/);
  assert.match(storePanel, /customerAccountHeading/);
  assert.doesNotMatch(storePanel, /customerAccountExperienceLabel/);
  assert.match(settingsUi, /Native Shopify account menu/);
  assert.match(settingsUi, /Menu de compte Shopify natif/);
  assert.match(settingsUi, /read_online_store_navigation|Navigation permissions required|Autorisations de navigation/);
  assert.match(settingsUi, /Remove Register link from menu/);
});

test("storefront detects shopify-account menu handle without Shadow DOM", () => {
  assert.match(guardSrc, /function detectShopifyAccountMenuHandle\s*\(/);
  assert.match(guardSrc, /data-approvefy-shopify-account-menu/);
  assert.match(guardSrc, /getAttribute\(\s*['"]menu['"]\s*\)/);
  assert.doesNotMatch(guardSrc, /\.shadowRoot\b|attachShadow\(/);
  assert.match(guardSrc, /Never hides or touches private Shadow DOM|never enters Shadow DOM/i);
});

test("Header Register remains; custom dropdown retired; stored experience still read", () => {
  assert.match(guardSrc, /function syncLegacyAccountMenuPreference\s*\(/);
  assert.doesNotMatch(guardSrc, /function resolveAccountMenuCapability\s*\(/);
  assert.match(guardSrc, /data-approvefy-header-register-block/);
  assert.match(guardSrc, /approvefy_account_menu/);
  assert.match(guardSrc, /direct_registration/);
  assert.match(storePanel, /customerAccountSectionHelp/);
  assert.match(settingsUi, /Header Register/);
});
