/**
 * Authoritative customer-state and zero-flash contracts for registration/account UI.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extractFunctions } from "../lib/load-ts.mjs";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const jsSrc = read("extensions-src/registration-form/registration-form.js");
const liquidForm = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
const cssSrc = read("extensions-src/registration-form/styles/registration-form.css");
const i18nSrc = read("extensions-src/registration-form/registration-form-i18n.js");
const translationsSrc = read("app/lib/translations.server.ts");
const snapshotSrc = read("app/lib/storefront-form-snapshot.ts");

describe("Customer account state machine contracts", () => {
  test("Liquid first paint never uses a verifying status card for unknown or unregistered customers", () => {
    assert.match(liquidForm, /trusted_unregistered/);
    assert.match(liquidForm, /logged_in_auth_tabs/);
    assert.match(liquidForm, /approvefy-eligibility-neutral/);
    assert.doesNotMatch(liquidForm, /status_paint: 'verifying'/);
    assert.doesNotMatch(liquidForm, /status_verification_heading/);
    assert.match(liquidForm, /data-st="unregistered"/);
  });

  test("authenticated unregistered My account is an in-page tab, not a document navigation", () => {
    assert.match(jsSrc, /resolveLoggedInAccountTab/);
    assert.match(jsSrc, /data-approvefy-tab="login"/);
    assert.match(jsSrc, /yourAccountHeading/);
    assert.match(jsSrc, /completeB2bRegistration/);
    assert.doesNotMatch(jsSrc, /approvefy-auth-tab--link/);
    assert.match(jsSrc, /history\.replaceState/);
  });

  test("verification failure is fail-closed and does not treat errors as unregistered", () => {
    const code = extractFunctions("extensions-src/registration-form/registration-form.js", [
      "resolveAuthoritativeRegistrationState",
      "classifyStatusFromConfig",
    ]);
    const sandbox = {};
    vm.runInNewContext(
      `${code}\nthis.resolve = resolveAuthoritativeRegistrationState; this.classify = classifyStatusFromConfig;`,
      sandbox,
    );
    assert.equal(sandbox.resolve(null, true), "loading_error");
    assert.equal(sandbox.resolve({ customerAuth: { experienceState: "guest" } }, true), "loading_error");
    assert.equal(sandbox.resolve({ customerAuth: {} }, true), "loading_error");
    assert.equal(
      sandbox.resolve({ customerAuth: { experienceState: "authenticated_unregistered" } }, true),
      "eligible",
    );
    assert.equal(sandbox.classify({ customerAuth: { experienceState: "unknown" } }), "loading_error");
    assert.equal(sandbox.classify({}), "loading_error");
    assert.match(jsSrc, /verificationUnavailableHeading/);
    assert.match(jsSrc, /Unable to verify your account/);
  });

  test("nested status-card chrome is not applied to the eligibility loading node", () => {
    assert.doesNotMatch(cssSrc, /\[data-approvefy-eligibility-loading\]\.approvefy-status-mode/);
    assert.match(cssSrc, /\[data-approvefy-registration-root\]\.approvefy-status-mode/);
  });

  test("config fetch reuses the shared in-flight App Proxy request", () => {
    assert.match(jsSrc, /approvefyConfigInflight/);
    assert.match(jsSrc, /approvefyStatusRefreshInFlight/);
  });

  test("locale packs and the public snapshot include the new account and verification strings", () => {
    const keys = [
      "your_account_heading",
      "account_signed_in_success",
      "account_application_label",
      "account_application_not_submitted",
      "account_unregistered_description",
      "complete_b2b_registration",
      "verification_unavailable_heading",
      "verification_unavailable_message",
    ];
    for (const key of keys) {
      const matches = translationsSrc.match(new RegExp(`${key}:`, "g")) || [];
      assert.ok(matches.length >= 8, `${key} missing from one or more locale packs`);
      assert.match(snapshotSrc, new RegExp(`"${key}"`));
    }
    assert.match(i18nSrc, /yourAccountHeading: 'Votre compte'/);
    assert.match(jsSrc, /yourAccountHeading: 'Your account'/);
    assert.match(translationsSrc, /your_account_heading: "Your account"/);
    assert.match(translationsSrc, /your_account_heading: "Votre compte"/);
    assert.match(translationsSrc, /your_account_heading: "Ihr Konto"/);
    assert.match(translationsSrc, /your_account_heading: "Su cuenta"/);
    assert.match(translationsSrc, /your_account_heading: "Il tuo account"/);
    assert.match(translationsSrc, /your_account_heading: "Uw account"/);
    assert.match(translationsSrc, /your_account_heading: "Twoje konto"/);
    assert.match(translationsSrc, /your_account_heading: "A sua conta"/);
  });

  test("return_to sanitizer rejects external, protocol-relative, and encoded bypass destinations", () => {
    const code = extractFunctions("extensions-src/registration-form/registration-form.js", [
      "sanitizeApprovefyReturnTo",
    ]);
    const sandbox = { URL, URLSearchParams };
    vm.runInNewContext(`${code}\nthis.sanitize = sanitizeApprovefyReturnTo;`, sandbox);
    assert.equal(sandbox.sanitize("/en/products/example-product", "/"), "/en/products/example-product");
    assert.equal(sandbox.sanitize("https://evil.example/x", "/"), "/");
    assert.equal(sandbox.sanitize("//evil.example/x", "/"), "/");
    assert.equal(sandbox.sanitize("/%2f%2fevil.example", "/"), "/");
    assert.equal(sandbox.sanitize("javascript:alert(1)", "/"), "/");
  });

  test("tab switching and status refresh keep History API updates and fail closed on unverified refresh", () => {
    assert.match(jsSrc, /history\.replaceState/);
    assert.match(jsSrc, /function revalidatePreservingResolvedUi/);
    assert.match(jsSrc, /refresh_unverified/);
    assert.match(jsSrc, /data-approvefy-status-refresh-msg/);
    assert.doesNotMatch(jsSrc, /setTimeout\(function \(\) \{\s*paintRegistrationInitializing/);
  });
});
