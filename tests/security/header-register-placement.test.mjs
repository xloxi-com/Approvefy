/**
 * Theme-safe header Register / account menu placement — structural + geometry contracts.
 * Distinguishes automated structure/geometry checks from owner visual verification.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  THEME_STRUCTURE_FIXTURES,
  REPRESENTATIVE_VIEWPORTS,
  chooseRegisterPresentation,
  isFlowCompatibleDisplay,
  rectsOverlap,
  registerLayoutIsSafe,
  resolvePlacementDecision,
} from "./lib/header-register-placement-logic.mjs";
import {
  resolveAccountMenuCapability,
  shouldAutoInjectRegisterLink,
  shouldMountAccountMenu,
} from "./lib/account-menu-compatibility-logic.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
const blockLiquid = read("extensions/registration-form/blocks/header-register.liquid");
const blockCss = read("extensions/registration-form/assets/header-register.css");
const fixtureHtml = read("tests/fixtures/header-register/theme-structures.html");
const extensionToml = read("extensions/registration-form/shopify.extension.toml");
const embedLiquid = read("extensions/registration-form/snippets/registration-form-embed.liquid");

test("removed absolute/fixed Register trigger placement and conflicting CSS", () => {
  assert.ok(blockCss.includes(".approvefy-account-register-alt"), "shared Register CSS must exist");
  assert.doesNotMatch(blockCss, /\.approvefy-account-menu\{/);
  assert.match(blockCss, /\.approvefy-account-register-alt\{[^}]*position:\s*static/);
  assert.doesNotMatch(blockCss, /\.approvefy-account-register-alt\{[^}]*position:\s*absolute/);
  assert.doesNotMatch(guardSrc, /data-approvefy-account-alt-pos/);
  const syncFn = guardSrc.match(
    /function syncLegacyAccountMenuPreference\s*\(\s*\)\s*\{[\s\S]*?\n  function /,
  );
  assert.ok(syncFn, "syncLegacyAccountMenuPreference must exist");
  assert.doesNotMatch(syncFn[0], /style\.position/);
  assert.doesNotMatch(syncFn[0], /position:\s*['"]absolute['"]/);
  assert.match(blockCss, /display:\s*inline-flex/);
  assert.match(embedLiquid, /header-register\.css/);
});

test("native shopify-account fails closed; custom dropdown capability resolver removed", () => {
  assert.doesNotMatch(guardSrc, /function resolveAccountMenuCapability\s*\(/);
  assert.doesNotMatch(guardSrc, /function isFlowCompatibleDisplay\s*\(/);
  assert.match(guardSrc, /function documentHasNativeShopifyAccount\s*\(/);
  assert.doesNotMatch(guardSrc, /function accountMenuLayoutIsSafe\s*\(/);
  assert.match(guardSrc, /data-approvefy-header-register-block/);
  assert.equal(isFlowCompatibleDisplay("flex"), true);
  assert.equal(isFlowCompatibleDisplay("grid"), true);
  assert.equal(isFlowCompatibleDisplay("block"), false);
  assert.equal(shouldAutoInjectRegisterLink(), false);

  assert.equal(
    resolveAccountMenuCapability({ hasShopifyAccount: true, traditionalAccountFound: true })
      .replaceable,
    false,
  );
  assert.equal(
    resolveAccountMenuCapability({ traditionalAccountFound: true, flowCompatible: true })
      .replaceable,
    true,
  );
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

  for (const [key, fixture] of Object.entries(THEME_STRUCTURE_FIXTURES)) {
    const decision = resolvePlacementDecision({
      displays: fixture.displaysFromHost,
      inHeader: fixture.inHeader,
      merchantBlockPresent: false,
    });
    assert.equal(
      typeof decision.inject,
      "boolean",
      `${key} (${fixture.name}) should resolve a boolean inject decision`,
    );
  }
});

test("Register/cart overlap and overflow fail closed", () => {
  const safe = registerLayoutIsSafe({
    altRect: { left: 100, right: 160, top: 10, bottom: 34, width: 60, height: 24 },
    containerScrollWidth: 300,
    containerClientWidth: 300,
    cartRects: [{ left: 180, right: 220, top: 8, bottom: 40 }],
    hostRect: { left: 40, right: 90, top: 8, bottom: 40 },
  });
  assert.equal(safe, true);

  const overlapCart = registerLayoutIsSafe({
    altRect: { left: 190, right: 250, top: 10, bottom: 34, width: 60, height: 24 },
    containerScrollWidth: 300,
    containerClientWidth: 300,
    cartRects: [{ left: 180, right: 220, top: 8, bottom: 40 }],
  });
  assert.equal(overlapCart, false);

  const overflow = registerLayoutIsSafe({
    altRect: { left: 100, right: 160, top: 10, bottom: 34, width: 60, height: 24 },
    containerScrollWidth: 340,
    containerClientWidth: 300,
    cartRects: [],
  });
  assert.equal(overflow, false);

  assert.equal(
    rectsOverlap(
      { left: 0, right: 10, top: 0, bottom: 10 },
      { left: 10, right: 20, top: 0, bottom: 10 },
      0,
    ),
    false,
  );
  assert.equal(
    rectsOverlap(
      { left: 0, right: 11, top: 0, bottom: 10 },
      { left: 10, right: 20, top: 0, bottom: 10 },
      0,
    ),
    true,
  );
});

test("desktop text vs mobile/tablet icon for representative widths", () => {
  for (const width of REPRESENTATIVE_VIEWPORTS) {
    const mode = chooseRegisterPresentation({ viewportWidth: width, containerWidth: 400 });
    if (width <= 749) {
      assert.equal(mode, "icon", `viewport ${width} should use icon`);
    } else {
      assert.equal(mode, "text", `viewport ${width} should use text`);
    }
  }
  assert.equal(chooseRegisterPresentation({ viewportWidth: 1280, containerWidth: 180 }), "icon");
  assert.match(blockCss, /@media \(max-width:749px\)/);
  assert.match(blockCss, /approvefy-account-register-alt--icon/);
  assert.match(blockCss, /width:24px/);
  assert.match(blockCss, /width:44px/);
  assert.match(blockCss, /height:44px/);
});

test("long translated labels stay ellipsized in flow CSS", () => {
  assert.match(blockCss, /text-overflow:ellipsis/);
  assert.match(blockCss, /max-width:9rem/);
  assert.match(blockCss, /white-space:nowrap/);
  assert.match(guardSrc, /translateGuard\('registerNow'/);
});

test("RTL and separate desktop/mobile fixtures are documented", () => {
  assert.match(fixtureHtml, /dir="rtl"/);
  assert.match(fixtureHtml, /header--desktop/);
  assert.match(fixtureHtml, /header--mobile/);
  assert.match(fixtureHtml, /data-approvefy-header-register-block/);
  assert.match(fixtureHtml, /Dawn-like|header__icons/);
  assert.match(blockCss, /margin-inline-start/);
  assert.doesNotMatch(blockCss, /margin-left:|margin-right:/);
});

test("merchant app block preferred; automatic Register inject disabled", () => {
  assert.match(blockLiquid, /data-approvefy-header-register-block/);
  assert.match(blockLiquid, /approvefy-account-register-alt/);
  assert.match(blockLiquid, /enabled_on/);
  assert.match(blockLiquid, /"groups":\s*\[\s*"header"\s*\]/);
  assert.match(blockLiquid, /data-approvefy-label-locked/);
  assert.match(extensionToml, /header-register\.liquid/);
  assert.match(guardSrc, /data-approvefy-header-register-block/);
  assert.match(guardSrc, /syncMerchantHeaderRegisterBlockLabels/);
  assert.match(guardSrc, /setMerchantRegisterBlocksHidden/);
  assert.equal(shouldAutoInjectRegisterLink(), false);
  assert.equal(
    resolvePlacementDecision({
      displays: ["flex"],
      merchantBlockPresent: true,
    }).inject,
    false,
  );
  assert.match(blockCss, /approvefy-account-register-alt/);
  assert.doesNotMatch(blockCss, /\.approvefy-account-register-alt\{[^}]*position:\s*absolute/);
});

test("lifecycle: enable/disable cleanup, logged-in, missing destination, designMode", () => {
  assert.match(guardSrc, /destroyLegacyApprovefyAccountMenus\(\)/);
  assert.match(guardSrc, /function shouldRedirectSignInLinks/);
  assert.match(guardSrc, /registrationDestinationIsAvailable/);
  assert.match(guardSrc, /resolveCustomerLoggedIn/);
  assert.match(guardSrc, /isShopifyDesignMode/);
});

test("keyboard a11y + native shopify-account contracts preserved", () => {
  assert.match(blockCss, /:focus-visible/);
  assert.match(guardSrc, /aria-label/);
  assert.match(guardSrc, /setAttribute\(\s*['"]sign-in-url['"]/);
  assert.doesNotMatch(guardSrc, /shadowRoot|attachShadow/i);
  assert.match(guardSrc, /does NOT change the avatar click destination|Does NOT change the avatar/i);
});

test("sticky header replacement reuses existing MutationObserver sync path", () => {
  assert.match(guardSrc, /startHeaderAccountHrefObserver/);
  assert.match(guardSrc, /syncHeaderAccountIconRedirectState/);
  assert.match(guardSrc, /MutationObserver/);
  assert.doesNotMatch(guardSrc, /bindAccountMenuResizeValidation/);
  assert.doesNotMatch(guardSrc, /setInterval\s*\(\s*syncApprovefyAccountMenu/);
});
