/**
 * Phase 5: approval-engine profiling, reconcile fencing, storefront lazy modules,
 * checkout-guard request reuse, and Phase 4 regression contracts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("phase 5 approval and storefront performance", () => {
  test("approval engine records per-step timings and reuses form-field reads", () => {
    const engine = read("app/lib/b2b-approval-engine.server.ts");
    assert.match(engine, /stepTimings/);
    assert.match(engine, /recordApprovalStep\("verification_completed"\)/);
    assert.match(engine, /recordApprovalStep\("checkout_grant_verified"\)/);
    assert.match(engine, /recordApprovalStep\("verified_commit"\)/);
    assert.match(engine, /loadApprovalFormFields/);
    assert.match(engine, /fetchCompanyContactVerificationSnapshot\(admin, companyContactGid\)/);
    assert.match(engine, /publishVerifiedCheckoutApprovalGrant/);
    assert.match(engine, /status: "approved"/);
    assert.match(engine, /approvalState: "verified_approved"/);
    const verifiedCommit = engine.indexOf('approvalState: "verified_approved"');
    const notify = engine.indexOf("dispatchRegistrationNotification(admin");
    assert.ok(verifiedCommit > 0 && notify > verifiedCommit);
  });

  test("B2B access settings reads are request-deduped", () => {
    const persistence = read("app/lib/b2b-persistence.server.ts");
    assert.match(persistence, /dedupeRequestInflight\("b2b-access-settings"/);
  });

  test("background reconcile cannot overwrite a newer non-pending registration", () => {
    const model = read("app/models/approval.server.ts");
    const fn = model.slice(
      model.indexOf("async function tagOnlyApproveLinkedRegistration"),
      model.indexOf("async function tagOnlyApproveLinkedRegistration") + 1800,
    );
    assert.match(fn, /current\.status !== "pending"/);
    assert.match(fn, /status: "pending"/);
    assert.match(fn, /latest\?\.status === "denied"/);
    const customers = read("app/routes/app.customers._index.tsx");
    assert.match(customers, /scheduleBackgroundTask\(reconcile/);
  });

  test("guardOnly config skips form payload work and keeps checkout fields", () => {
    const config = read("app/routes/api.config.tsx");
    assert.match(config, /shop && !guardOnly/);
    assert.match(config, /resolveStorefrontBillingAccess\(admin, shop\)/);
    assert.doesNotMatch(config, /!guardOnly &&\s*admin &&[\s\S]{0,80}resolveStorefrontBillingAccess/);
    // Markets now starts as soon as the signed registration read resolves.
    assert.match(config, /pendingRegistrationPromise\.then\(\(registration\) =>\s*!guardOnly && admin && shop && !\(doPendingRegistrationLookup && registration\)\s*\? fetchActiveMarketCountryCodes/);
    assert.match(config, /guardOnly\s*\?\s*\{/);
    assert.match(config, /customerApprovalSettings/);
    assert.match(config, /experienceState: customerExperienceState/);
    assert.match(config, /storefrontCustomerTags/);
    assert.match(config, /blockLoggedInWithoutApprovedTag|checkoutProtectionMode/);
  });

  test("checkout guard reuses in-flight config fetches without dropping tag refresh", () => {
    const guard = read("extensions-src/registration-form/guest-checkout-guard.js");
    assert.match(guard, /guardConfigNetworkPromise/);
    assert.match(guard, /guardConfigNetworkUrl === requestUrl/);
    assert.match(guard, /requestUrl !== buildGuardConfigUrl\(\)/);
    assert.match(guard, /if \(requestUrl === buildGuardConfigUrl\(\)\)/);
    assert.match(guard, /guardNeedsCustomerTagsRefresh/);
    assert.match(guard, /fetchGuardConfigFromNetwork/);
    assert.match(guard, /blockLoggedInWithoutApprovedTag/);
    assert.match(guard, /guardOnly=1/);
  });

  test("non-English fallbacks and unused phone work are deferred", () => {
    const main = read("extensions-src/registration-form/registration-form.js");
    const i18n = read("extensions-src/registration-form/registration-form-i18n.js");
    const embed = read("extensions/registration-form/snippets/registration-form-embed.liquid");
    const block = read("extensions/registration-form/blocks/registration-form.liquid");
    assert.match(main, /approvefyLoadI18nModule/);
    assert.match(main, /await approvefyLoadI18nModule\(\)/);
    assert.match(main, /__APPROVEFY_I18N_JS_URL/);
    assert.doesNotMatch(main, /var FIELD_LABEL_FR/);
    assert.match(i18n, /Cr(?:é|\\u00e9)e[rz] (?:un|votre) compte/);
    assert.match(i18n, /FIELD_LABEL_DE/);
    assert.match(main, /data-approvefy-phone-field/);
    assert.match(embed, /__APPROVEFY_I18N_JS_URL/);
    assert.match(block, /__APPROVEFY_I18N_JS_URL/);
    assert.doesNotMatch(embed, /<script[^>]+src=["'][^"']*registration-form-i18n\.js/);
    assert.match(main, /hold_logged_in_form|data-approvefy-awaiting-eligibility/);
  });

  test("Phase 4 deferred loaders and hidden Settings values remain intact", () => {
    const settings = read("app/routes/app.settings.tsx");
    const home = read("app/lib/home-route.server.ts");
    const details = read("app/routes/app.customers.$id.tsx");
    assert.match(home, /setupDiagnostics/);
    assert.match(details, /\/app\/api\/customer-activity/);
    assert.match(settings, /smtpDeferred/);
    assert.match(settings, /formTranslations,/);
    assert.match(settings, /customerApprovalSettings,/);
    assert.match(settings, /loadPersistedCheckoutProtectionUi/);
    const loaderSlice = settings.slice(
      settings.indexOf("export const loader"),
      settings.indexOf("function mapCheckoutReadinessToUi") > 0
        ? settings.indexOf("function mapCheckoutReadinessToUi")
        : settings.indexOf("export const loader") + 8000,
    );
    assert.match(settings, /formTranslations/);
    void loaderSlice;
  });
});
