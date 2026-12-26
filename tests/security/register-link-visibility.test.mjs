/**
 * Register link visibility: login alone never hides Register.
 * Hide only verified approved_wholesale / approved_b2b_verified.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  isApprovedRegisterHideState,
  resolveRegisterLinkVisibility,
  shouldDisplayRegisterLink,
} from "./lib/register-link-visibility-logic.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
const headerLiquid = read("extensions/registration-form/blocks/header-register.liquid");
const headerCss = read("extensions/registration-form/assets/header-register.css");
const configRoute = read("app/routes/api.config.tsx");
const formSrc = read("extensions-src/registration-form/registration-form.js");

test("guest, unregistered, pending, rejected, and revoked states show Register", () => {
  assert.equal(resolveRegisterLinkVisibility({ loggedIn: false }), "show");
  for (const experienceState of [
    "authenticated_unregistered",
    "registration_pending",
    "approval_processing",
    "manual_review_required",
    "rejected",
    "revocation_incomplete",
  ]) {
    const mode = resolveRegisterLinkVisibility({
      loggedIn: true,
      resolved: true,
      experienceState,
    });
    assert.equal(mode, "show", experienceState);
    assert.equal(shouldDisplayRegisterLink(mode), true);
  }
});

test("login, tags, customer id, and cache never hide Register", () => {
  assert.equal(
    resolveRegisterLinkVisibility({
      loggedIn: true,
      resolved: true,
      experienceState: "authenticated_unregistered",
    }),
    "show",
  );
  assert.equal(isApprovedRegisterHideState("status:approved"), false);
  assert.equal(isApprovedRegisterHideState(""), false);
  assert.equal(
    shouldDisplayRegisterLink(
      resolveRegisterLinkVisibility({
        loggedIn: true,
        resolved: false,
      }),
    ),
    false,
  );
});

test("verified approved states hide Register; unknown logged-in stays unresolved", () => {
  assert.equal(
    resolveRegisterLinkVisibility({
      loggedIn: true,
      resolved: true,
      experienceState: "approved_wholesale",
    }),
    "hide",
  );
  assert.equal(
    resolveRegisterLinkVisibility({
      loggedIn: true,
      resolved: true,
      experienceState: "approved_b2b_verified",
    }),
    "hide",
  );
  assert.equal(
    resolveRegisterLinkVisibility({
      loggedIn: true,
      resolved: false,
    }),
    "unresolved",
  );
});

test("verification failure falls back to registration navigation without treating the customer as approved", () => {
  const mode = resolveRegisterLinkVisibility({
    loggedIn: true,
    verificationFailed: true,
  });
  assert.equal(mode, "fallback");
  assert.equal(shouldDisplayRegisterLink(mode), true);
  assert.equal(
    resolveRegisterLinkVisibility({
      loggedIn: true,
      resolved: true,
      experienceState: "guest",
    }),
    "fallback",
  );
});

test("storefront guard uses customerAuth.experienceState and does not hide on login alone", () => {
  assert.match(guardSrc, /data\.customerAuth/);
  assert.match(guardSrc, /auth\.experienceState/);
  assert.match(guardSrc, /approved_wholesale/);
  assert.match(guardSrc, /approved_b2b_verified/);
  assert.match(guardSrc, /function resolveRegisterLinkVisibility\s*\(/);
  assert.match(guardSrc, /function syncApprovefyRegisterLinks\s*\(/);
  assert.match(guardSrc, /function syncLightDomAccountMenuRegister\s*\(/);
  assert.match(guardSrc, /data-approvefy-account-menu-register/);
  assert.match(guardSrc, /Never enter that shadow root/);
  assert.doesNotMatch(guardSrc, /shadowRoot|attachShadow/i);
  assert.doesNotMatch(guardSrc, /function createShopifyAccountRegisterAlt\s*\(/);
  assert.doesNotMatch(
    guardSrc,
    /function resolveRegisterLinkVisibility[\s\S]{0,280}if \(resolveCustomerLoggedIn\(\)\) \{\s*return 'hide'/,
  );
  assert.match(guardSrc, /guardOnly=1/);
  assert.doesNotMatch(guardSrc, /registration-form\.js/);
  assert.match(configRoute, /experienceState: customerExperienceState/);
  assert.match(configRoute, /guardOnly/);
});

test("duplicate Register prevention and Header Register unresolved hold", () => {
  assert.match(guardSrc, /containerHasRegistrationLink/);
  assert.match(guardSrc, /data-approvefy-account-menu-register="1"/);
  assert.match(headerLiquid, /data-approvefy-register-unresolved/);
  assert.match(headerLiquid, /customer and request\.design_mode/);
  assert.match(headerCss, /\.approvefy-account-register-alt\[hidden\]\{display:none!important\}/);
  assert.match(formSrc, /experienceState === 'rejected'/);
});

test("pageshow bfcache restores Register visibility without polling", () => {
  assert.match(guardSrc, /pageshow/);
  assert.match(guardSrc, /ev\.persisted !== true/);
  assert.doesNotMatch(guardSrc, /setInterval\s*\(\s*syncApprovefyRegisterLinks/);
});
