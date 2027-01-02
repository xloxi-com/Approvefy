/**
 * Customer approval status card + lifecycle: first paint, refresh, logout, i18n, routing.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extractFunctions, loadTsModule } from "../lib/load-ts.mjs";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const jsSrc = [
  read("extensions-src/registration-form/registration-form.js"),
  read("extensions-src/registration-form/registration-form-status.js"),
].join("\n");
const i18nSrc = read("extensions-src/registration-form/registration-form-i18n.js");
const cssSrc = read("extensions-src/registration-form/styles/registration-form.css");
const liquidCard = read("extensions/registration-form/snippets/approvefy-status-card.liquid");
const liquidForm = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
const priceJs = read("extensions-src/registration-form/price-visibility.js");

const presentation = await loadTsModule("app/lib/customer-status-presentation.ts");
const translations = await loadTsModule("app/lib/translations.server.ts");
const snapshot = await loadTsModule("app/lib/storefront-form-snapshot.ts");

describe("Customer approval status card contract", () => {
  test("Liquid and JS share the reference card structure", () => {
    assert.match(liquidCard, /approvefy-status-panel__badge/);
    assert.match(liquidCard, /approvefy-status-panel__steps/);
    assert.match(liquidCard, /approvefy-status-panel__meta/);
    assert.match(liquidCard, /approvefy-status-panel__info/);
    assert.match(liquidCard, /approvefy-status-panel__svg/);
    assert.match(liquidCard, /status_b2b_label/);
    assert.match(liquidCard, /data-approvefy-status-refresh/);
    assert.match(liquidCard, /data-approvefy-status-logout/);
    assert.match(jsSrc, /approvefy-status-panel__/);
    assert.match(jsSrc, /badge">/);
    assert.match(jsSrc, /steps">/);
    assert.match(jsSrc, /meta">/);
    assert.match(jsSrc, /data-approvefy-status-refresh/);
    assert.match(jsSrc, /data-approvefy-status-logout/);
    assert.match(liquidForm, /approvefy-status-card/);
    assert.match(liquidForm, /paint_status_card/);
    assert.match(liquidForm, /data-approvefy-liquid-rendered="1"/);
    assert.match(liquidCard, /customer\.email/);
    assert.match(liquidCard, /routes\.account_logout_url/);
    assert.doesNotMatch(liquidCard, /admin@|example@|customer@shop/);
    assert.doesNotMatch(jsSrc, /admin@approvefy|pending@example/);
  });

  test("trusted pending first paint does not render a second registration form", () => {
    assert.match(liquidForm, /if customer and trusted_paint != blank/);
    assert.match(liquidForm, /assign paint_status_card = true/);
    assert.match(liquidForm, /trusted_unregistered/);
    assert.match(liquidForm, /data-st="unregistered"/);
    assert.doesNotMatch(liquidForm, /status_paint: 'verifying'/);
    assert.doesNotMatch(liquidForm, /approvefy-status-panel--verifying/);
    assert.match(liquidCard, /if st == 'pending'/);
    assert.match(liquidCard, /email_registration_rejected/);
    assert.match(liquidCard, /step2c/);
    assert.match(jsSrc, /data-approvefy-liquid-status/);
    assert.match(jsSrc, /liquidRoot\.querySelector\('\.approvefy-status-panel__steps'\)/);
  });

  test("French pending copy matches the approved reference", () => {
    const fr = translations.DEFAULT_TRANSLATIONS_BY_LANG.fr;
    assert.equal(fr.status_badge_pending, "En cours d'examen");
    assert.equal(fr.registration_pending_heading, "Demande en cours d'examen");
    assert.equal(
      fr.registration_pending_message,
      "Merci pour votre inscription. Notre équipe examine les informations de votre entreprise. Actualisez cette page pour suivre l'avancement.",
    );
    assert.equal(fr.status_step_signed_in, "Compte connecté");
    assert.equal(fr.status_step_submitted, "Demande envoyée");
    assert.equal(fr.status_step_validation, "Examen de la demande");
    assert.equal(fr.status_account_label, "Compte enregistré");
    assert.equal(fr.status_b2b_label, "Accès B2B");
    assert.equal(fr.status_b2b_after_approval, "Disponible après approbation");
    assert.equal(fr.status_b2b_restricted, "Accès B2B non autorisé");
    assert.equal(fr.return_to_store, "Retour à la boutique");
    assert.equal(fr.refresh_status, "Actualiser le statut");
    assert.equal(fr.account_logout, "Se déconnecter");
    assert.match(i18nSrc, /statusBadgePending: 'En cours d\\'examen'/);
    assert.match(i18nSrc, /returnToStore: 'Retour \\u00e0 la boutique'/);
    assert.doesNotMatch(fr.registration_pending_message, /informé lorsque votre compte sera approuvé/);
  });

  test("all supported packs expose the new status keys", () => {
    const keys = [
      "status_badge_pending",
      "status_badge_processing",
      "status_badge_approved",
      "status_badge_rejected",
      "status_badge_verifying",
      "status_badge_revoked",
      "status_step_signed_in",
      "status_step_submitted",
      "status_step_validation",
      "status_step_complete",
      "status_step_current",
      "status_account_label",
      "status_signed_in",
      "status_b2b_label",
      "status_b2b_after_approval",
      "status_b2b_restricted",
      "status_b2b_authorized",
      "return_to_store",
      "refresh_status",
      "account_logout",
      "status_verification_heading",
      "status_verification_message",
      "your_account_heading",
      "account_signed_in_success",
      "account_application_not_submitted",
      "complete_b2b_registration",
      "verification_unavailable_heading",
      "verification_unavailable_message",
      "email_registration_rejected",
    ];
    for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
      const pack = translations.DEFAULT_TRANSLATIONS_BY_LANG[lang];
      for (const key of keys) {
        assert.equal(typeof pack[key], "string", `${lang}.${key}`);
        assert.ok(pack[key].trim(), `${lang}.${key} empty`);
      }
      assert.ok(snapshot.PUBLIC_STOREFRONT_UI_KEYS.includes(keys[0]));
    }
  });
});

describe("Customer approval lifecycle presentation", () => {
  test("pending, processing, rejected, approved, and revoked stay state-scoped", () => {
    const pending = presentation.resolveCustomerStatusPresentation({ state: "pending" });
    const processing = presentation.resolveCustomerStatusPresentation({ state: "processing" });
    const rejected = presentation.resolveCustomerStatusPresentation({
      state: "rejected",
      translations: { email_registration_rejected: "Merchant rejection notice" },
    });
    const approved = presentation.resolveCustomerStatusPresentation({
      state: "approved",
      successMessage: pending.body,
    });
    assert.equal(pending.primaryLabel, "Return to store");
    assert.equal(pending.secondaryAction, "refresh");
    assert.equal(processing.secondaryAction, "refresh");
    assert.equal(rejected.body, "Merchant rejection notice");
    assert.equal(rejected.primaryAction, "home");
    assert.equal(approved.primaryAction, "account");
    assert.doesNotMatch(approved.body, /recorded|reviewing your information/i);
    assert.match(approved.body, /has been approved/i);
    assert.equal(presentation.presentationStateFromExperience("revoked"), "rejected");
    assert.equal(
      presentation.presentationStateFromExperience("approval_processing"),
      "processing",
    );
    assert.equal(
      presentation.presentationStateFromExperience("manual_review_required"),
      "pending",
    );
  });

  test("JS refresh uses signed network fetch, in-flight guard, and stale seq ignore", () => {
    assert.match(jsSrc, /function fetchLatestConfigFromNetwork\s*\(/);
    assert.match(jsSrc, /approvefyStatusRefreshInFlight/);
    assert.match(jsSrc, /approvefyStatusRefreshSeq/);
    assert.match(jsSrc, /if \(seq !== approvefyStatusRefreshSeq\) return;/);
    assert.match(jsSrc, /btn\.setAttribute\('aria-busy', 'true'\)/);
    assert.match(jsSrc, /statusRefreshError/);
    assert.match(jsSrc, /experience === 'approval_processing'/);
    assert.match(jsSrc, /return 'processing'/);
    assert.doesNotMatch(jsSrc, /resolveStatusLine\('returnToStore', 'Return to store', \[d\.tOr\('continueShopping'/);
    assert.match(jsSrc, /cache:\s*'no-store'|cache: \"no-store\"|no-store/);
    assert.doesNotMatch(jsSrc, /showPrice = true/);
    assert.match(priceJs, /Fresh Liquid required to show native prices/);
  });

  test("return_to stays relative and logout uses official Shopify account path", () => {
    const code = extractFunctions("extensions-src/registration-form/registration-form.js", [
      "sanitizeApprovefyReturnTo",
    ]);
    const sandbox = { URL, decodeURIComponent };
    vm.runInNewContext(`${code}\nthis.sanitize = sanitizeApprovefyReturnTo;`, sandbox);
    assert.equal(sandbox.sanitize("https://evil.example/x", "/"), "/");
    assert.equal(sandbox.sanitize("//evil.example", "/"), "/");
    assert.equal(sandbox.sanitize("/collections/all", "/"), "/collections/all");
    assert.match(jsSrc, /function storefrontLogoutHref\s*\(/);
    assert.match(jsSrc, /storefrontAccountPath\('logout'\)/);
    assert.match(jsSrc, /clearStoredApprovalConfigCache/);
  });

  test("account links keep pending/rejected on the status destination and approved native", () => {
    assert.match(guardSrc, /function shouldRedirectRestrictedAccountLinks\s*\(/);
    assert.match(guardSrc, /trusted === 'approved'\) return false/);
    assert.match(guardSrc, /trusted === 'pending'/);
    assert.match(guardSrc, /trusted === 'rejected'/);
    assert.match(guardSrc, /trusted === 'revoked'/);
    assert.match(guardSrc, /Never hide or disable Shopify's official <shopify-account>/);
  });

  test("responsive card CSS keeps accessible actions and respects reduced motion", () => {
    assert.match(cssSrc, /@media \(max-width: 749px\)/);
    assert.match(cssSrc, /flex-direction: column/);
    assert.match(cssSrc, /prefers-reduced-motion: reduce/);
    assert.match(cssSrc, /overflow-wrap: anywhere/);
    assert.match(cssSrc, /focus-visible/);
    assert.match(cssSrc, /min-height: 46px/);
    assert.match(cssSrc, /\.approvefy-status-panel__dot \{[^}]*width: 28px/);
    assert.match(cssSrc, /\.approvefy-status-panel__dot \{[^}]*height: 28px/);
    assert.match(cssSrc, /\.approvefy-status-panel__badge \{[^}]*border-radius: 0 6px 6px 0/);
    assert.match(cssSrc, /max-width: min\(100%, 560px/);
  });

  test("status factory paints verified email from config only and never hardcoded addresses", () => {
    const sandbox = { window: {}, console };
    vm.runInNewContext(read("extensions-src/registration-form/registration-form-status.js"), sandbox);
    const api = sandbox.window.__approvefyStatusFactory({
      t: (key) =>
        ({
          statusBadgePending: "Under review",
          statusBadgeApproved: "Approved",
          statusBadgeRejected: "Rejected",
          statusBadgeRevoked: "Revoked",
          statusBadgeProcessing: "Processing",
          statusBadgeVerifying: "Verifying",
          statusStepSignedIn: "Account signed in",
          statusStepSubmitted: "Application submitted",
          statusStepValidation: "Application review",
          statusStepComplete: "Complete",
          statusStepCurrent: "In progress",
          statusStepUpcoming: "Upcoming",
          statusAccountLabel: "Registered account",
          statusSignedIn: "Signed in",
          statusB2bLabel: "B2B access",
          statusB2bAfterApproval: "Available after approval",
          statusB2bRestricted: "B2B access not authorized",
          statusB2bAuthorized: "B2B access authorized",
          statusVerificationHeading: "Verifying your account",
          statusVerificationMessage: "We are verifying your account status. Please wait or try again.",
          refreshStatus: "Refresh status",
          accountLogout: "Log out",
          returnToStore: "Return to store",
          approvedAccountHeading: "Your account is approved",
          approvedAccountMessage: "Your registration has been approved. You can now access your customer account.",
          myAccount: "My account",
          registrationPendingHeading: "Application under review",
          registrationPendingMessage:
            "Thank you for registering. Our team is reviewing your business information. You can refresh this page to check for updates.",
          applicationRejectedHeading: "Application not approved",
          emailRegistrationRejected: "We have rejected this email. Please contact us.",
        })[key] || key,
      tOr: (key, fallback) =>
        ({
          statusBadgeRevoked: "Revoked",
          statusStepComplete: "Complete",
          statusStepCurrent: "In progress",
          statusStepUpcoming: "Upcoming",
          statusSignedIn: "Signed in",
          statusB2bLabel: "B2B access",
          statusB2bAfterApproval: "Available after approval",
          emailApprovalRemovedContactSupport:
            "Your account no longer shows as approved. Please contact support.",
        })[key] ||
        fallback ||
        "",
      escapeHtml: (value) =>
        String(value)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;"),
      getConfig: () => ({ customerApprovalSettings: {} }),
      getCfg: () => ({ customerEmail: "verified.buyer@merchant.test" }),
      storefrontReturnHref: () => "/",
      storefrontLogoutHref: () => "/account/logout",
      storefrontCustomerAccountHref: () => "/account",
      getShopifyLoginHref: () => "/account/login",
      isClassicCustomerAccountsConfig: () => false,
      getCollectPassword: () => false,
      classicPending: "classic pending",
      classicApproved: "classic approved",
      classicPasswordPending: "classic password pending",
      classicPasswordApproved: "classic password approved",
      underReviewMsg:
        "Thank you for registering. Our team is reviewing your business information. You can refresh this page to check for updates.",
      underReviewHeading: "Application under review",
    });
    const pending = api.buildLoggedInPendingSubmittedHtml();
    assert.match(pending, /verified\.buyer@merchant\.test/);
    assert.match(pending, /Available after approval/);
    assert.match(pending, /Registered account/);
    assert.match(pending, /approvefy-status-panel__info/);
    assert.match(pending, /approvefy-status-panel__svg/);
    assert.match(pending, /data-approvefy-status-refresh="1"/);
    assert.match(pending, /data-approvefy-status-logout="1"/);
    assert.doesNotMatch(pending, /admin@|example@|customer@shop/);
    const longEmail = api.buildCustomerStatusPanelHtml({
      status: "pending",
      heading: "Application under review",
      body: "Long email wrap check",
      primaryHref: "/",
      primaryLabel: "Return to store",
    });
    void longEmail;
    const approved = api.buildApprovedStatusHtml();
    assert.match(approved, /approvefy-status-panel--approved/);
    assert.match(approved, /B2B access authorized/);
    assert.match(approved, /is-done/);
    const verifying = api.buildVerifyingStatusHtml();
    assert.match(verifying, /approvefy-status-panel--verifying/);
    assert.match(verifying, /Verifying your account/);
    const revoked = api.buildRevokedStatusHtml();
    assert.match(revoked, /approvefy-status-panel--revoked/);
    assert.match(revoked, /no longer shows as approved/);
  });

  test("refresh classification never treats unknown or unregistered as pending or approved", () => {
    const code = extractFunctions("extensions-src/registration-form/registration-form.js", [
      "classifyStatusFromConfig",
    ]);
    const sandbox = {};
    vm.runInNewContext(`${code}\nthis.classify = classifyStatusFromConfig;`, sandbox);
    assert.equal(sandbox.classify({ customerAuth: { experienceState: "approved_wholesale" } }), "approved");
    assert.equal(sandbox.classify({ customerAuth: { experienceState: "revoked" } }), "revoked");
    assert.equal(sandbox.classify({ customerAuth: { experienceState: "unknown" } }), "loading_error");
    assert.equal(
      sandbox.classify({ customerAuth: { experienceState: "authenticated_unregistered" } }),
      "eligible",
    );
    const eligibleIdx = jsSrc.indexOf("if (next === 'eligible')");
    const errorIdx = jsSrc.indexOf("if (next === 'loading_error' || next === 'verifying' || next === 'unknown')");
    assert.ok(eligibleIdx > 0 && errorIdx > eligibleIdx);
    assert.doesNotMatch(jsSrc, /approvefy-auth-tab--link/);
    assert.match(jsSrc, /data-approvefy-complete-registration/);
    assert.match(jsSrc, /yourAccountHeading/);
    assert.match(jsSrc, /revealEligibleRegistrationForm\(inlineRoot\)/);
    assert.equal(
      sandbox.classify({
        customerAuth: { experienceState: "" },
        loggedInCustomerHasPendingRegistration: true,
      }),
      "pending",
    );
  });
});
