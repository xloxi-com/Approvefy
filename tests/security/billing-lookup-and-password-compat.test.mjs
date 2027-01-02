import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lifecycle = await loadTsModule("app/lib/billing-lifecycle.ts");
const auth = await loadTsModule("app/lib/storefront-auth.ts");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("billing lookup failures are not cancelled subscriptions", () => {
  test("treats frozen-shop and auth failures as fail-closed, not as a verified inactive plan", () => {
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ httpStatus: 402 }), true);
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ httpStatus: 401 }), true);
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ httpStatus: 503 }), false);
  });

  test("does not clear the verified billing snapshot when the Admin API lookup fails", () => {
    const source = read("app/lib/app-subscription.server.ts");
    const failed = source.slice(source.indexOf("async function failedActiveLookup"));
    const failedBody = failed.slice(0, failed.indexOf("async function fetchActiveSubscriptionsOnce"));
    assert.doesNotMatch(failedBody, /persistVerifiedBillingState/);
    assert.match(source, /httpStatus: response\.status/);
    assert.match(source, /return "unverified"/);
    assert.match(source, /if \(!snapshot\.ok\) \{\s*\/\/ Lookup failed/s);
  });

  test("storefront config keeps the form closed without calling a lookup failure a missing plan", () => {
    const config = read("app/routes/api.config.tsx");
    assert.match(config, /resolveStorefrontBillingAccess/);
    assert.match(config, /billingLookupFailed: unverified/);
    assert.match(config, /subscription could not be verified/);
    assert.match(config, /subscriptionRequired: !unverified/);
    assert.doesNotMatch(config, /shopHasActiveAppSubscription/);
  });

  test("registration, phone check, and upload stay closed without calling a lookup failure a missing plan", () => {
    const register = read("app/routes/api.register.tsx");
    const checkPhone = read("app/routes/api.check-phone.tsx");
    const upload = read("app/lib/upload-proxy-api.server.ts");
    for (const source of [register, checkPhone, upload]) {
      assert.match(source, /resolveStorefrontBillingAccess/);
      assert.doesNotMatch(source, /shopHasActiveAppSubscription/);
    }
    assert.match(register, /billing_lookup_failed/);
    assert.match(register, /subscription could not be verified/);
    assert.match(checkPhone, /billingLookupFailed: unverified/);
    assert.match(upload, /billing_lookup_failed/);
    assert.match(upload, /subscription could not be verified/);
  });
});

describe("password field follows the live customer account version", () => {
  test("never collects a discarded registration password", () => {
    assert.equal(auth.shouldCollectRegistrationPassword("classic"), false);
    assert.equal(auth.shouldCollectRegistrationPassword("new"), false);
    assert.equal(auth.shouldCollectRegistrationPassword("disabled"), false);
    assert.equal(auth.shouldCollectRegistrationPassword("unknown"), false);
    assert.equal(auth.isClassicCustomerAccounts("classic"), true);
    assert.equal(auth.isClassicCustomerAccounts("new"), false);
  });

  test("rechecks Shopify when the stored account version is unknown", () => {
    const config = read("app/routes/api.config.tsx");
    const register = read("app/routes/api.register.tsx");
    const snapshot = read("app/lib/storefront-form-snapshot.server.ts");
    const accounts = read("app/lib/shopify-customer-accounts.server.ts");
    assert.match(accounts, /detectShopifyCustomerAccountsVersion\(admin, shop, \{ persist: false \}\)/);
    assert.match(config, /resolveStorefrontCustomerAccountsVersion\(admin, shop\)/);
    assert.match(register, /resolveStorefrontCustomerAccountsVersion\(admin, shop\)/);
    assert.match(snapshot, /resolveStorefrontCustomerAccountsVersion\(admin, shopNorm\)/);
    assert.match(config, /Collect a Classic registration password only when the gated Legacy/);
  });
});
