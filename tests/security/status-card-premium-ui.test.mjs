/**
 * Premium application status card UI contract.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const liquid = read("extensions/registration-form/snippets/approvefy-status-card.liquid");
const js = read("extensions-src/registration-form/registration-form-status.js");
const css = read("extensions-src/registration-form/styles/registration-form.css");

function factory(email) {
  const sandbox = { window: {}, console };
  vm.runInNewContext(js, sandbox);
  return sandbox.window.__approvefyStatusFactory({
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
        refreshStatus: "Refresh status",
        accountLogout: "Log out",
        returnToStore: "Return to store",
        statusVerificationHeading: "Verifying your account",
        statusVerificationMessage: "We are verifying your account status. Please wait or try again.",
        applicationRejectedHeading: "Application not approved",
        emailApprovalRemovedContactSupport:
          "Your account no longer shows as approved. Please contact support.",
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
    getCfg: () => ({ customerEmail: email }),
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
}

describe("Premium status card UI", () => {
  test("Liquid first paint includes compact header, connected stepper, and info panel", () => {
    assert.match(liquid, /approvefy-status-panel__head/);
    assert.match(css, /\.approvefy-status-panel__head\s*\{[^}]*grid-template-columns:\s*30px minmax\(0, 1fr\)/);
    assert.match(css, /\.approvefy-status-panel__head > :is\([^}]*grid-column:\s*1 \/ -1/);
    assert.match(liquid, /approvefy-status-panel__steps/);
    assert.match(liquid, /approvefy-status-panel__info/);
    assert.match(liquid, /approvefy-status-panel__secondary/);
    assert.match(liquid, /status_badge_pending \| default: 'Under review'/);
    assert.match(liquid, /st == 'revoked'/);
    assert.match(liquid, /aria-hidden="true"/);
    assert.doesNotMatch(liquid, /You will be notified/);
  });

  test("pending, approved, rejected, revoked, and verifying paint distinct stepper states", () => {
    const api = factory("very.long.customer.email.address.for.wrap@merchant-example.test");
    const pending = api.buildLoggedInPendingSubmittedHtml();
    assert.match(pending, /very\.long\.customer\.email\.address\.for\.wrap@merchant-example\.test/);
    assert.match(pending, /is-wait/);
    assert.equal((pending.match(/aria-current="step"/g) || []).length, 1);
    assert.match(liquid, /aria-current="step"/);
    assert.match(pending, /Under review/);
    assert.match(pending, /Available after approval/);
    const approved = api.buildApprovedStatusHtml();
    assert.match(approved, /is-done/);
    assert.doesNotMatch(approved, /is-wait/);
    assert.doesNotMatch(approved, /aria-current="step"/);
    const rejected = api.buildRejectedStatusHtml();
    assert.match(rejected, /is-bad/);
    const revoked = api.buildRevokedStatusHtml();
    assert.match(revoked, /approvefy-status-panel--revoked/);
    const verifying = api.buildVerifyingStatusHtml();
    assert.match(verifying, /is-wait/);
    assert.equal((verifying.match(/aria-current="step"/g) || []).length, 1);
    assert.match(verifying, /<li class=""><span class="approvefy-status-panel__dot"/);
  });

  test("status details use separate label/value tracks and responsive chips", () => {
    assert.match(css, /\.approvefy-status-panel__copy\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column/);
    assert.match(css, /\.approvefy-status-panel__row\s*\{[^}]*grid-template-columns:\s*20px minmax\(0, 1fr\)/);
    assert.match(css, /\.approvefy-status-panel__kicker\s*\{[^}]*display:\s*block/);
    assert.match(css, /\.approvefy-status-panel__meta\s*\{[^}]*display:\s*block/);
    assert.match(css, /\.approvefy-status-panel__chip\s*\{[^}]*grid-column:\s*2/);
    const signedIn = factory("customer@example.test").buildLoggedInPendingSubmittedHtml();
    assert.match(signedIn, /Registered account<\/span><span class="approvefy-status-panel__meta">customer@example\.test<\/span>/);
    assert.match(liquid, /status_account_label[^]*approvefy-status-panel__meta/);
    assert.equal((signedIn.match(/class="approvefy-status-panel__chip"/g) || []).length, 1);
    assert.equal((liquid.match(/class="approvefy-status-panel__chip"/g) || []).length, 1);
    assert.match(signedIn, /data-approvefy-status-refresh="1"/);
    assert.match(signedIn, /data-approvefy-status-logout="1"/);
    const builtCss = read("extensions/registration-form/assets/registration-form.css");
    const bundle = read("app/lib/workers-bundled-assets.generated.ts");
    const encoded = bundle.match(/^export const WORKERS_STOREFRONT_REGISTRATION_CSS = (.*);$/m);
    assert.ok(encoded, "Worker CSS bundle declaration missing");
    assert.equal(JSON.parse(encoded[1]), builtCss);
    assert.ok(Buffer.byteLength(builtCss) <= 51000);
  });

  test("Review step uses a bounded compositor-friendly pulse and respects reduced motion", () => {
    assert.match(css, /\.approvefy-status-panel__dot\s*\{[^}]*width:\s*28px;[^}]*height:\s*28px/);
    assert.match(css, /@media \(prefers-reduced-motion: no-preference\)[\s\S]*animation:\s*afy-review 1\.35s ease-out 3;/);
    assert.match(css, /@keyframes afy-review[\s\S]*transform:\s*scale/);
    assert.match(css, /\.is-done > \.approvefy-status-panel__dot\s*\{[^}]*background:\s*var\(--ap-st-ok\)/);
  });

  test("CSS keeps merchant tokens and stacked actions/timeline at all widths", () => {
    assert.match(css, /--approvefy-primary-button-bg/);
    assert.match(css, /min-height: 46px/);
    assert.match(css, /\.approvefy-status-panel__secondary\s*\{[^}]*flex-direction:\s*column/);
    assert.match(css, /\.approvefy-status-panel__steps\s*\{[^}]*flex-direction:\s*column/);
    assert.match(css, /\.approvefy-status-panel__steps li\s*\{[^}]*grid-template-columns:\s*28px minmax\(0, 1fr\)[^}]*min-height:\s*43px/);
    assert.match(css, /\.approvefy-status-panel__steps li:not\(:last-child\)::after\s*\{[^}]*top:\s*50%;[^}]*bottom:\s*0/);
    assert.match(css, /\.approvefy-status-panel__info\s*\{[^}]*border-block:[^}]*background:\s*transparent/);
    assert.match(css, /\.approvefy-status-panel__refresh,\s*\.approvefy-status-panel__logout\s*\{[^}]*width:\s*100%[^}]*border:\s*1px solid/);
    assert.match(css, /\.approvefy-status-panel__logout\s*\{[^}]*border-color:\s*transparent/);
    assert.match(css, /@media \(max-width: 749px\)/);
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /max-width: min\(100%, 560px/);
    assert.match(css, /word-break: break-word/);
    assert.doesNotMatch(css, /@import/);
  });
});

describe("Premium status card snapshot budget", () => {
  test("eight-language field fixture keeps locale packs and customized labels", async () => {
    const snapshot = await loadTsModule("app/lib/storefront-form-snapshot.ts");
    const catalogs = await loadTsModule("app/lib/translations.server.ts", {
      keepServerModules: ["translations.server"],
    });
    const languages = await loadTsModule("app/lib/languages.ts");
    const fields = [
      { type: "first_name", label: "Given name", enabled: true, required: false },
      { type: "last_name", label: "Family name", enabled: true, required: false },
      { type: "email", label: "Work email", enabled: true, required: false },
      { type: "phone", label: "Mobile", enabled: true, required: false },
      { type: "password", label: "Account password", enabled: true, required: false },
      { type: "company", label: "Legal entity", enabled: true, required: false },
      { type: "company_id", label: "Numéro de TVA", enabled: true, required: false },
      { type: "tax_id", label: "VAT number", enabled: true, required: false },
      { type: "address", label: "Street", enabled: true, required: false },
      { type: "address2", label: "Suite", enabled: true, required: false },
      { type: "city", label: "Town", enabled: true, required: false },
      { type: "zip_code", label: "Postal code dealer", enabled: true, required: false },
      { type: "state", label: "Region", enabled: true, required: false },
      { type: "country", label: "Market", enabled: true, required: false },
      { type: "text", label: "Dealer code", translationKey: "custom_field_text01", enabled: true, required: false },
      { type: "textarea", label: "Notes", translationKey: "custom_field_area01", enabled: true, required: false },
      { type: "number", label: "Fleet size", translationKey: "custom_field_num001", enabled: true, required: false },
      { type: "url", label: "Website", translationKey: "custom_field_url001", enabled: true, required: false },
      { type: "dropdown", label: "Account type", translationKey: "custom_field_drop01", options: ["Dealer", "Workshop"], optionIds: ["optDealer1", "optWorkshp"], enabled: true, required: false },
      { type: "radio", label: "Buying group", translationKey: "custom_field_radio1", options: ["Yes", "No"], optionIds: ["optYes0001", "optNo00001"], enabled: true, required: false },
      { type: "checkbox", label: "Services", translationKey: "custom_field_check1", options: ["Install", "Repair"], optionIds: ["optInst001", "optRepair1"], enabled: true, required: false },
      { type: "date", label: "Start date", translationKey: "custom_field_date01", enabled: true, required: false },
      { type: "file_upload", label: "Certificate", translationKey: "custom_field_file01", enabled: true, required: false },
      { type: "newsletter", label: "Dealer updates", enabled: true, required: false },
      { type: "heading", label: "Trade desk", translationKey: "custom_field_head01", enabled: true, required: false },
    ];
    const built = snapshot.buildPublicStorefrontFormSnapshot({
      revision: "r-status-card",
      formId: "dealerform",
      formType: "wholesale",
      heading: "Create Your Account",
      description: "Please fill out the information below.",
      submitButtonText: "Submit",
      fields,
      appearanceMode: "custom",
      appearanceCss: "",
      defaultLanguage: "en",
      languages: [...languages.CORE_LANGUAGE_CODES],
      formTranslations: {},
      catalogByLang: catalogs.DEFAULT_TRANSLATIONS_BY_LANG,
      catalogEn: catalogs.DEFAULT_TRANSLATIONS_EN,
      messages: { pendingTitle: "", pendingMessage: "", successMessage: "" },
      showAuthTabs: true,
    });
    assert.equal("error" in built, false, built.error || "snapshot failed");
    assert.ok(built.bytes <= snapshot.STOREFRONT_FORM_SNAPSHOT_MAX_CHARS);
    for (const lang of languages.CORE_LANGUAGE_CODES) {
      assert.equal(built.snapshot.translations[lang].first_name, "Given name");
      assert.equal(typeof built.snapshot.translations[lang].status_b2b_label, "string");
      assert.equal(typeof built.snapshot.translations[lang].status_signed_in, "string");
      assert.equal(typeof built.snapshot.translations[lang].registration_pending_message, "string");
    }
    assert.equal(built.snapshot.translations.fr.status_badge_pending, "En cours d'examen");
    assert.match(
      built.snapshot.translations.fr.registration_pending_message,
      /Merci pour votre inscription/,
    );
  });
});
