import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

const behavior = await loadTsModule("app/lib/after-registration-behavior.ts");
const redirect = await loadTsModule("app/lib/safe-registration-redirect.ts");
const sanitize = await loadTsModule("app/lib/email-v2/sanitize.ts");

test("1. Legacy afterSubmit maps without mutating saved meaning", () => {
  assert.equal(
    behavior.resolveAfterRegistrationBehavior({ afterSubmit: "redirect" }),
    "redirect",
  );
  assert.equal(
    behavior.resolveAfterRegistrationBehavior({ afterSubmit: "message" }),
    "status",
  );
  assert.equal(
    behavior.resolveAfterRegistrationBehavior({
      afterSubmit: "message",
      afterRegistrationBehavior: "success",
    }),
    "success",
  );
  assert.deepEqual(behavior.applyAfterRegistrationBehavior("status"), {
    afterSubmit: "message",
    afterRegistrationBehavior: "status",
  });
  assert.deepEqual(behavior.applyAfterRegistrationBehavior("success"), {
    afterSubmit: "message",
    afterRegistrationBehavior: "success",
  });
  assert.deepEqual(behavior.applyAfterRegistrationBehavior("redirect"), {
    afterSubmit: "redirect",
    afterRegistrationBehavior: "redirect",
  });
});

test("2. Same-store redirects are enforced when hosts are provided", () => {
  const hosts = ["test-kqnmlfaz", "test-kqnmlfaz.myshopify.com"];
  assert.equal(
    redirect.isAllowedSameStoreRegistrationRedirect("/pages/thank-you", hosts),
    true,
  );
  assert.equal(
    redirect.isAllowedSameStoreRegistrationRedirect(
      "https://test-kqnmlfaz.myshopify.com/pages/thank-you",
      hosts,
    ),
    true,
  );
  assert.equal(
    redirect.isAllowedSameStoreRegistrationRedirect("https://evil.example/phish", hosts),
    false,
  );
  assert.deepEqual(
    redirect.sanitizeRegistrationRedirectForResponse(
      "redirect",
      "https://evil.example/phish",
      { allowedHosts: hosts },
    ),
    { afterSubmit: "message", redirectUrl: "" },
  );
  assert.deepEqual(
    redirect.sanitizeRegistrationRedirectForResponse(
      "redirect",
      "/pages/thank-you",
      { allowedHosts: hosts },
    ),
    { afterSubmit: "redirect", redirectUrl: "/pages/thank-you" },
  );
});

test("3. Merchant HTML is sanitized against XSS", () => {
  const dirty =
    '<p onclick="alert(1)">Thanks</p><script>alert(2)</script><a href="javascript:alert(3)">x</a>';
  const clean = sanitize.sanitizeMerchantHtml(dirty);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /onclick/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /Thanks/);
});

test("4. Compact panel uses two sections with s-select (no radio choice lists)", () => {
  const panel = read("app/components/ApprovalSettingsPanel.tsx");
  const settings = read("app/routes/app.settings.tsx");
  const collapsible = read("app/components/SettingsCollapsibleSection.tsx");
  const i18n = read("app/lib/settings-approval-ui-i18n.ts");
  assert.match(panel, /heading=\{ui\.registrationApprovalHeading\}/);
  assert.match(panel, /heading=\{ui\.customizationHeading\}/);
  assert.match(panel, /<s-select[\s\S]*label=\{ui\.approvalMethodLabel\}/);
  assert.match(panel, /<s-select[\s\S]*label=\{ui\.afterRegistrationLabel\}/);
  assert.match(panel, /<s-option value="manual">\{ui\.manualApprovalOption\}<\/s-option>/);
  assert.match(panel, /<s-option value="auto">\{ui\.automaticApprovalOption\}<\/s-option>/);
  assert.match(panel, /<s-option value="status">\{ui\.afterStatusOption\}<\/s-option>/);
  assert.match(panel, /<s-option value="success">\{ui\.afterSuccessOption\}<\/s-option>/);
  assert.match(panel, /<s-option value="redirect">\{ui\.afterRedirectOption\}<\/s-option>/);
  assert.match(panel, /heading=\{ui\.customerMessagesHeading\}/);
  assert.match(panel, /heading=\{ui\.advancedHeading\}/);
  assert.match(panel, /ui\.resetDefaultsLabel/);
  assert.match(panel, /ui\.approvedTagHelp/);
  assert.match(i18n, /registrationApprovalHeading:\s*"Registration & approval"/);
  assert.match(i18n, /resetDefaultsLabel:\s*"Reset to defaults"/);
  assert.match(i18n, /Strict B2B/);
  assert.doesNotMatch(panel, /s-choice-list/);
  assert.doesNotMatch(panel, /After submit/);
  assert.doesNotMatch(panel, /Collapsed\. Choose Show to edit/);
  assert.doesNotMatch(collapsible, /Collapsed\. Choose Show to edit/);
  assert.match(settings, /<ApprovalSettingsPanel/);
  assert.doesNotMatch(settings, /label="Approval mode"/);
});

test("5. Customer message keys stay shared with Language settings", () => {
  assert.ok(behavior.APPROVAL_CUSTOMER_MESSAGE_KEYS.includes("success_message"));
  assert.ok(behavior.APPROVAL_CUSTOMER_MESSAGE_KEYS.includes("registration_pending_heading"));
  assert.ok(behavior.APPROVAL_CUSTOMER_MESSAGE_KEYS.includes("approved_account_message"));
  assert.ok(behavior.APPROVAL_CUSTOMER_MESSAGE_KEYS.includes("email_registration_rejected"));
  assert.ok(
    behavior.APPROVAL_CUSTOMER_MESSAGE_KEYS.includes("email_approval_removed_contact_support"),
  );
  const panel = read("app/components/ApprovalSettingsPanel.tsx");
  const i18n = read("app/lib/settings-approval-ui-i18n.ts");
  assert.match(panel, /ui\.languageSettingsLink/);
  assert.match(i18n, /languageSettingsLink:\s*"Language settings"/);
  assert.match(panel, /onUpdateTranslation/);
  // Localized via getApprovalCustomerMessageMeta(lang); EN META table remains exported for keys.
  assert.match(panel, /getApprovalCustomerMessageMeta/);
  assert.match(
    read("app/lib/after-registration-behavior.ts"),
    /export const APPROVAL_CUSTOMER_MESSAGE_META/,
  );
  assert.match(
    read("app/lib/after-registration-behavior.ts"),
    /export function getApprovalCustomerMessageMeta/,
  );
});

test("6. Settings save path sanitizes redirects and preserves save bar", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /sanitizeRegistrationRedirectForResponse/);
  assert.match(settings, /sanitizeMerchantHtml/);
  assert.match(settings, /resolveAfterRegistrationBehavior/);
  assert.match(settings, /useProgrammaticSaveBar\(SETTINGS_SAVE_BAR_ID/);
  assert.match(settings, /afterRegistrationBehavior/);
  assert.match(settings, /onResetCustomerMessages/);
});

test("7. Manual and automatic approval choices are wired; failed auto never claims approved", () => {
  const panel = read("app/components/ApprovalSettingsPanel.tsx");
  const register = read("app/routes/api.register.tsx");
  const storefront = read("extensions-src/registration-form/registration-form.js");
  assert.match(panel, /value="manual"/);
  assert.match(panel, /value="auto"/);
  assert.match(panel, /approvalMode: next/);
  // Failed instant auto-approval falls back to pending review copy with approved:false.
  assert.match(
    register,
    /approved:\s*false[\s\S]{0,120}approvalMode:\s*"manual"/,
  );
  assert.match(
    register,
    /An admin will review your account shortly/,
  );
  // Approved account card requires server customerAuth, not client tags or method alone.
  assert.match(
    storefront,
    /customerAlreadyApproved =\s*cfg\.customerLoggedIn && registrationUiState === 'approved'/,
  );
  assert.doesNotMatch(
    storefront,
    /customerAlreadyApproved =[\s\S]{0,80}approvalMode === ['"]auto['"]/,
  );
});

test("8. Conditional fields, preview, and message reset stay in panel", () => {
  const panel = read("app/components/ApprovalSettingsPanel.tsx");
  assert.match(panel, /behavior === "status"/);
  assert.match(panel, /behavior === "success"/);
  assert.match(panel, /behavior === "redirect"/);
  assert.match(panel, /pendingRegistrationScreenTitle/);
  assert.match(panel, /successMessage/);
  assert.match(panel, /redirectUrl/);
  assert.match(panel, /StorefrontPreviewCard/);
  assert.match(panel, /onResetCustomerMessages/);
  assert.match(panel, /onUpdateTranslation\(lang, row\.key/);
  assert.match(panel, /ui\.languageSettingsLink/);
  // Switching behavior must not clear unrelated CAS fields in apply helper usage.
  assert.match(panel, /Keep redirectUrl \/ successMessage \/ pending fields when switching/);
});

test("9. Save persists full CAS JSON so unrelated sections are not wiped", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(
    settings,
    /formData\.set\(\s*"customerApprovalSettings"\s*,\s*JSON\.stringify\(\s*\{\s*\.\.\.customerApprovalSettings/,
  );
  assert.match(settings, /withPreservedOnboardingFlags/);
  assert.match(settings, /formData\.set\(\s*"formTranslations"/);
});
