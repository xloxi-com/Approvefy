/**
 * Sign in / Register now tab intent: URL contract, first paint, history, locales.
 * Run: node --test tests/security/auth-tab-navigation.test.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extractFunctions } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const GUARD = "extensions-src/registration-form/guest-checkout-guard.js";
const FORM = "extensions-src/registration-form/registration-form.js";
const LIQUID = "extensions/registration-form/snippets/approvefy-storefront-form.liquid";
const CSS = "extensions-src/registration-form/styles/registration-form.css";
const ENTRY = "extensions/registration-form/snippets/account-entry-redirect.liquid";
const HEADER = "extensions/registration-form/blocks/header-register.liquid";

function runGuardTab(dest, tab) {
  const code = extractFunctions(GUARD, ["withAuthTabQuery"]);
  const sandbox = {};
  vm.runInNewContext(`${code}\nthis.withAuthTabQuery = withAuthTabQuery;`, sandbox);
  return sandbox.withAuthTabQuery(dest, tab);
}

function runInitialTab(search) {
  const code = extractFunctions(FORM, ["resolveApprovefyInitialAuthTab"]);
  const sandbox = { URLSearchParams, location: { search }, window: { location: { search } } };
  vm.runInNewContext(`${code}\nthis.resolve = resolveApprovefyInitialAuthTab;`, sandbox);
  return sandbox.resolve();
}

describe("auth tab navigation", () => {
  test("Register now opens Sign up and Sign in opens Log in", () => {
    const guard = read(GUARD);
    assert.match(guard, /function handleRegister\(\) \{[\s\S]*?go\(withAuthTabQuery\(dest, 'register'\)\)/);
    assert.match(guard, /function handleSignIn\(\) \{[\s\S]*?go\(withAuthTabQuery\(dest \|\| signInRedirectDestinationRaw\(\), 'login'\)\)/);
    assert.doesNotMatch(
      guard,
      /function handleSignIn\(\) \{[\s\S]*?buildOfficialShopifySignInUrl/,
    );
  });

  test("withAuthTabQuery preserves locale paths, existing query, hash, and overwrites tab", () => {
    assert.equal(runGuardTab("/pages/customer-registration", "register"), "/pages/customer-registration?tab=register");
    assert.equal(runGuardTab("/fr/pages/inscription", "login"), "/fr/pages/inscription?tab=login");
    assert.equal(
      runGuardTab("/en/pages/register?form=b2b&return_to=%2Fcart", "register"),
      "/en/pages/register?form=b2b&return_to=%2Fcart&tab=register",
    );
    assert.equal(
      runGuardTab("/pages/register?tab=login&keep=1#top", "signup"),
      "/pages/register?tab=login&keep=1#top",
    );
    assert.equal(
      runGuardTab("/pages/register?tab=login&keep=1#top", "register"),
      "/pages/register?keep=1&tab=register#top",
    );
  });

  test("explicit tab intent wins and invalid values keep the Log in default", () => {
    assert.equal(runInitialTab(""), "login");
    assert.equal(runInitialTab("?tab=login"), "login");
    assert.equal(runInitialTab("?tab=signin"), "login");
    assert.equal(runInitialTab("?tab=register"), "register");
    assert.equal(runInitialTab("?tab=signup"), "register");
    assert.equal(runInitialTab("?tab=sign-up"), "register");
    assert.equal(runInitialTab("?tab=admin"), "login");
    assert.equal(runInitialTab("?foo=1&tab=register"), "register");
  });

  test("Liquid first paint can show Sign up before hydration", () => {
    const liquid = read(LIQUID);
    const css = read(CSS);
    assert.match(liquid, /data-afy-reg/);
    assert.match(liquid, /register\|signup\|sign-up/);
    assert.match(liquid, /id="approvefy-panel-register\{\{ id_sfx \}\}"[^>]*hidden/);
    assert.match(css, /html\[data-afy-reg\] \[data-approvefy-tab="register"\]/);
    assert.match(css, /html\[data-afy-reg\] \[data-approvefy-registration-root\] \[id\^="approvefy-panel-register"\]/);
    assert.match(css, /html:not\(\[data-afy-reg\]\) \[data-approvefy-registration-root\] \[id\^="approvefy-panel-register"\]\[hidden\]/);
    assert.match(css, /html\[data-afy-reg\] \[data-approvefy-registration-root\] \[id\^="approvefy-panel-register"\]\[hidden\]/);
  });

  test("manual tab switches update history without reload and honor back/forward", () => {
    const src = read(FORM);
    assert.match(src, /history\.replaceState/);
    assert.match(src, /writeAuthTabQuery\(nextTab\)/);
    assert.doesNotMatch(src, /location\.reload\(/);
  });

  test("async config still resolves the initial tab from the URL", () => {
    const src = read(FORM);
    assert.match(src, /var initialTab = !cfg\.customerLoggedIn \? resolveApprovefyInitialAuthTab\(\) : resolveLoggedInAccountTab\(\)/);
    assert.match(src, /function resolveLoggedInAccountTab/);
    assert.match(src, /t === 'account' \|\| t === 'login'/);
  });

  test("multiple form instances bind tab handlers once per root", () => {
    const src = read(FORM);
    assert.match(src, /data-approvefy-auth-tabs-bound/);
    assert.match(src, /if \(!rootEl \|\| rootEl\.getAttribute\('data-approvefy-auth-tabs-bound'\) === '1'\) return/);
  });

  test("account entry, header Register, and native register redirects keep tab intent", () => {
    const guard = read(GUARD);
    assert.match(guard, /guestAccountEntryTab/);
    assert.match(guard, /withAuthTabQuery\(signInRedirectDestinationRaw\(\), guestAccountEntryTab\(\)\)/);
    assert.match(guard, /withAuthTabQuery\(localeAwareStorefrontPath\(signInRedirectDestinationRaw\(\)\), 'login'\)/);
    assert.match(read(HEADER), /tab=register/);
    assert.match(read(ENTRY), /tab=register/);
  });

  test("Classic Shopify sign-in remains on the Log in panel after the modal Sign in action", () => {
    const form = read(FORM);
    assert.match(form, /buildApprovefyShopifyLoginHref/);
    assert.match(form, /data-approvefy-intentional-login/);
    assert.match(read(LIQUID), /auth_classic/);
    assert.match(read(LIQUID), /approvefy-otp-login-form/);
  });
});
