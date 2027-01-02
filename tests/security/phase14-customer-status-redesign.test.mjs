/**
 * Approvefy V2 — Customer registration status UI redesign + message mismatch regression.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const authMod = await loadTsModule("app/lib/storefront-auth.ts");
const translations = await loadTsModule("app/lib/translations.server.ts");
const presentation = await loadTsModule("app/lib/customer-status-presentation.ts");
const jsSrc = [
  fs.readFileSync(path.join(repoRoot, "extensions-src", "registration-form", "registration-form.js"), "utf8"),
  fs.readFileSync(path.join(repoRoot, "extensions-src", "registration-form", "registration-form-status.js"), "utf8"),
].join("\n");
const cssSrc = fs.readFileSync(
  path.join(repoRoot, "extensions-src", "registration-form", "styles", "registration-form.css"),
  "utf8",
);

describe("Phase 14 — Customer registration status redesign", () => {

  test("Unified status panel builder exists; legacy nested card chrome removed from JS", () => {
    assert.match(jsSrc, /function buildCustomerStatusPanelHtml\s*\(/);
    assert.match(jsSrc, /function resolveStatusPresentation\s*\(/);
    assert.match(jsSrc, /approvefy-status-panel/);
    assert.match(jsSrc, /data-approvefy-status-refresh/);
    assert.doesNotMatch(jsSrc, /approvefy-pending-card__accent/);
    assert.doesNotMatch(jsSrc, /approvefy-approved-card__accent/);
    assert.doesNotMatch(
      jsSrc,
      /Your wholesale B2B account approval is currently being processed/,
    );
  });

  test("Approved builders never consume CAS successMessage / pending body", () => {
    assert.match(jsSrc, /function buildApprovedStatusHtml\(\)/);
    assert.doesNotMatch(
      jsSrc,
      /buildApprovedStatusHtml\(\s*successMsgRaw/,
    );
    assert.doesNotMatch(jsSrc, /buildApprovedStatusHtml\(\s*okMsg/);
    // Authoritative resolver must ignore successMessage on approved path.
    assert.match(
      jsSrc,
      /Never reuse pending\/successMessage copy for approved/,
    );
  });

  test("Status CSS is minimal (no yellow pending / green approved nested cards)", () => {
    assert.match(cssSrc, /\.approvefy-status-panel__/);
    assert.doesNotMatch(cssSrc, /\.approvefy-pending-card\s*\{\s*background:\s*#fffbeb/);
    assert.doesNotMatch(cssSrc, /approvefy-status-card--warning/);
  });

  test("Status card uses merchant tokens, compact inline icon, badge, and progress steps", () => {
    assert.match(jsSrc, /approvefy-status-mode/);
    assert.match(jsSrc, /data-approvefy-status-mode="1"/);
    assert.match(jsSrc, /approvefy-status-panel__/);
    assert.match(jsSrc, /badge">/);
    assert.match(jsSrc, /steps">/);
    assert.match(jsSrc, /data-approvefy-status-logout/);
    assert.match(cssSrc, /approvefy-status-mode/);
    assert.match(cssSrc, /--approvefy-card-bg/);
    assert.match(cssSrc, /--approvefy-heading-color/);
    assert.match(cssSrc, /--approvefy-success-color/);
    assert.match(cssSrc, /\.approvefy-status-panel__icon\s*\{[^}]*width:\s*30px/);
    assert.match(cssSrc, /\.approvefy-status-panel__icon \.approvefy-status-panel__svg\s*\{[^}]*height:\s*16px/);
    assert.match(cssSrc, /border-radius:\s*6px 0 0 6px/);
    assert.match(cssSrc, /max-width:\s*min\(100%,\s*560px/);
    assert.match(cssSrc, /#f8efd9/);
    assert.match(cssSrc, /#fde8e8/);
    assert.match(cssSrc, /#b66d12/);
    assert.match(
      cssSrc,
      /\.approvefy-status-panel__title[\s\S]*text-align:\s*left/,
    );
    assert.match(cssSrc, /max-width:\s*749px/);
    assert.match(cssSrc, /approvefy-status-panel__info/);
    assert.match(cssSrc, /border-radius:\s*var\(--approvefy-card-radius,\s*16px\)/);
  });

  test("recoverable_failure maps to approval_processing (never approved)", () => {
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: { status: "pending", approvalState: "recoverable_failure" },
      }),
      "approval_processing",
    );
  });
});

describe("Phase 14 — Authoritative status presentation resolver", () => {
  const pendingSuccess =
    "Registration successful! Your account is pending approval. You will receive an email once approved.";
  const legacyPendingScreen =
    "Your account is currently pending approval. Please check your email for updates and further instructions.";

  test("Approved never reuses pending successMessage (observed storefront mismatch)", () => {
    const approved = presentation.resolveCustomerStatusPresentation({
      state: "approved",
      successMessage: pendingSuccess,
      pendingScreenMessage: legacyPendingScreen,
      translations: {
        approved_account_heading: "Account already approved",
        approved_account_message: pendingSuccess,
        my_account: "My Account",
        success_message: pendingSuccess,
      },
    });
    assert.equal(approved.heading, "Your account is approved");
    assert.equal(
      approved.body,
      "Your registration has been approved. You can now access your customer account.",
    );
    assert.equal(approved.primaryAction, "account");
    assert.equal(approved.primaryLabel, "My account");
    assert.doesNotMatch(approved.body, /pending approval/i);
    assert.doesNotMatch(approved.body, /you will receive an email/i);
  });

  test("Pending → Approved transition uses distinct bodies", () => {
    const pending = presentation.resolveCustomerStatusPresentation({
      state: "pending",
      successMessage: pendingSuccess,
      pendingScreenTitle: "Application under review",
      pendingScreenMessage: "Thank you for registering. Your application is currently under review.",
    });
    const approved = presentation.resolveCustomerStatusPresentation({
      state: "approved",
      successMessage: pendingSuccess,
    });
    assert.equal(pending.heading, "Application under review");
    assert.match(pending.body, /reviewing your business information/i);
    assert.equal(pending.primaryLabel, "Return to store");
    assert.equal(pending.secondaryLabel, "Refresh status");
    assert.equal(approved.heading, "Your account is approved");
    assert.match(approved.body, /has been approved/i);
    assert.notEqual(pending.body, approved.body);
  });

  test("Legacy pending overrides stay on pending only", () => {
    const pending = presentation.resolveCustomerStatusPresentation({
      state: "pending",
      pendingScreenTitle: "Custom pending title",
      pendingScreenMessage: "Custom pending body from merchant",
      successMessage: pendingSuccess,
    });
    assert.equal(pending.heading, "Custom pending title");
    assert.equal(pending.body, "Custom pending body from merchant");

    const approved = presentation.resolveCustomerStatusPresentation({
      state: "approved",
      pendingScreenTitle: "Custom pending title",
      pendingScreenMessage: "Custom pending body from merchant",
      successMessage: pendingSuccess,
    });
    assert.notEqual(approved.heading, "Custom pending title");
    assert.notEqual(approved.body, "Custom pending body from merchant");
  });

  test("Rejected and revoked/processing presentation stay state-scoped", () => {
    const rejected = presentation.resolveCustomerStatusPresentation({
      state: "rejected",
      successMessage: pendingSuccess,
      hasContactDestination: true,
      translations: {
        email_registration_rejected: "Merchant rejection notice",
      },
    });
    assert.equal(rejected.heading, "Application not approved");
    assert.equal(rejected.body, "Merchant rejection notice");
    assert.equal(rejected.primaryAction, "home");
    assert.equal(rejected.primaryLabel, "Return to store");
    assert.equal(rejected.secondaryAction, "refresh");

    const processing = presentation.resolveCustomerStatusPresentation({
      state: "processing",
      successMessage: pendingSuccess,
    });
    assert.equal(processing.heading, "Application under review");
    assert.match(processing.body, /still being processed/i);
    assert.doesNotMatch(processing.body, /you will receive an email/i);
  });

  test("presentationStateFromExperience covers approved revisit + recoverable failure", () => {
    assert.equal(
      presentation.presentationStateFromExperience("approved_wholesale", {
        hasApprovedTag: true,
        customerLoggedIn: true,
      }),
      "approved",
    );
    assert.equal(
      presentation.presentationStateFromExperience("approval_processing", {
        customerLoggedIn: true,
        hasPendingRegistration: true,
      }),
      "processing",
    );
    assert.equal(
      presentation.presentationStateFromExperience("rejected", {
        customerLoggedIn: true,
      }),
      "rejected",
    );
  });

  test("EN–PT packs include status redesign keys without email-promise defaults", () => {
    const langs = translations.DEFAULT_TRANSLATIONS_BY_LANG;
    const required = [
      "registration_pending_heading",
      "registration_pending_message",
      "approved_account_heading",
      "approved_account_message",
      "continue_shopping",
      "check_application_status",
      "return_to_store",
      "refresh_status",
      "account_logout",
      "status_badge_pending",
      "status_step_signed_in",
      "status_step_submitted",
      "status_step_validation",
      "status_account_label",
      "status_b2b_restricted",
      "application_processing_heading",
      "application_processing_message",
      "application_rejected_heading",
      "status_refresh_checking",
      "status_refresh_error",
      "my_account",
    ];
    for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
      const pack = langs[lang];
      assert.ok(pack, `missing pack ${lang}`);
      for (const key of required) {
        assert.equal(typeof pack[key], "string", `${lang}.${key}`);
        assert.ok(String(pack[key]).trim().length > 0, `${lang}.${key} empty`);
      }
      assert.doesNotMatch(
        String(pack.registration_pending_message),
        /you will receive an email/i,
        `${lang} pending message must not promise email`,
      );
      assert.doesNotMatch(
        String(pack.success_message),
        /you will receive an email/i,
        `${lang} success_message must not promise email`,
      );
      assert.doesNotMatch(
        String(pack.approved_account_message),
        /pending approval/i,
        `${lang} approved message must not look pending`,
      );
    }
    assert.equal(langs.en.registration_pending_heading, "Application under review");
    assert.equal(langs.fr.registration_pending_heading, "Demande en cours d'examen");
    assert.equal(langs.fr.status_badge_pending, "En cours d'examen");
    assert.equal(langs.en.status_badge_pending, "Under review");
    assert.match(langs.en.registration_pending_message, /refresh this page/);
    assert.doesNotMatch(langs.en.registration_pending_message, /will be notified/i);
    assert.equal(langs.fr.return_to_store, "Retour à la boutique");
    assert.equal(langs.fr.refresh_status, "Actualiser le statut");
    assert.equal(langs.fr.account_logout, "Se déconnecter");
    assert.match(langs.fr.registration_pending_message, /Merci pour votre inscription/);
    assert.doesNotMatch(langs.fr.registration_pending_message, /informé lorsque votre compte sera approuvé/);
    assert.equal(langs.en.approved_account_heading, "Your account is approved");
    assert.equal(
      langs.en.approved_account_message,
      "Your registration has been approved. You can now access your customer account.",
    );
    assert.equal(langs.en.my_account, "My account");
  });

  test("JS resolver and TS resolver share approved/pending separation contract", () => {
    assert.match(jsSrc, /function resolveStatusPresentation\s*\(/);
    assert.match(jsSrc, /isPendingLifecycleMessage/);
    assert.match(jsSrc, /OBSOLETE_STATUS_STOCK_EN/);
    assert.ok(presentation.isPendingLifecycleMessage(pendingSuccess));
    assert.equal(
      presentation.isObsoleteStatusStockEn(
        "approved_account_heading",
        "Account already approved",
      ),
      true,
    );
  });
});
