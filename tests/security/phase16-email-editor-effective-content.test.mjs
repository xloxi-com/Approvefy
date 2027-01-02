/**
 * Phase 16 — Notification editor effective-content contract and simplified UI.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const effective = await loadTsModule("app/lib/email-v2/effective-content.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");
const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
const brandingUi = read("app/components/email-templates/EmailBrandingFields.tsx");
const uploadRoute = read("app/routes/app.api.email-branding-logo.tsx");
const publicLogoRoute = read("app/routes/api.email-branding-logo.$shopHash.$fileId.tsx");

test("editor fields that are empty still resolve the same builtins as preview/render", () => {
  const cas = branding.applyEmailBranding(
    {
      emailOnApprove: true,
      // Intentionally empty heading / button fields — matches the screenshot bug.
      approveEmailSubject: "Your account has been approved",
      approveEmailBody: "Your account has been approved.",
      approveEmailHeaderTitle: "",
      approveEmailButtonText: "",
      approveEmailButtonUrl: "",
    },
    branding.brandingFromLayout("corporate", { shopName: "TEST" }),
  );

  const eff = effective.resolveEffectiveEmailContent("approval", cas, { locale: "en", defaultLanguage: "en" });
  assert.equal(eff.heading.value, "Account approved");
  assert.equal(eff.buttonText.value, "Sign in");
  assert.match(eff.buttonUrl.value, /activation_url/);
  assert.equal(eff.heading.isOverride, false);
  assert.equal(eff.buttonText.isOverride, false);

  const model = resolve.resolveEmailRenderModel("approval", cas, null, {
    shopName: "TEST",
    logoUrl: "",
    primaryColor: "",
    contactEmail: "",
    shopUrl: "",
    secondaryColor: "",
    slogan: "",
  }, { locale: "en" });

  assert.equal(model.headerTitle, eff.heading.value);
  assert.equal(model.buttonText, eff.buttonText.value);
  assert.equal(model.buttonUrl, eff.buttonUrl.value);
  assert.match(model.bodyHtml, /approved/i);
  // Legacy stock subject/body must not surface as empty or unrelated copy.
  assert.notEqual(model.subject.toLowerCase(), "your account has been approved");
  assert.match(model.subject, /approved/i);
  // Short legacy message must resolve to the full built-in body, matching preview.
  assert.match(eff.message.value, /Hello \{\{ customer\.first_name \}\}/);
  assert.match(model.bodyHtml, /customer account/i);
});

test("opening editor must not persist builtins; storage helper strips stock defaults", () => {
  assert.equal(effective.storageValueForEditorInput("approval", "heading", "Account approved", "en"), "");
  assert.equal(effective.storageValueForEditorInput("approval", "buttonText", "Sign in", "en"), "");
  assert.equal(effective.storageValueForEditorInput("approval", "heading", "Welcome aboard", "en"), "Welcome aboard");
  // Cleared message is intentional-empty (not missing), so preview will not revive builtins.
  assert.equal(
    effective.storageValueForEditorInput("approval", "message", "", "en"),
    effective.INTENTIONAL_EMPTY_EMAIL_COPY,
  );
});

test("custom destination and notification footer flags are detected", () => {
  const cas = {
    approveEmailButtonUrl: "https://example.com/custom-login",
    approveEmailFooterText: "Only for this email",
  };
  const eff = effective.resolveEffectiveEmailContent("approval", cas, { locale: "en" });
  assert.equal(eff.hasCustomButtonUrl, true);
  assert.equal(eff.hasNotificationFooter, true);
  assert.equal(eff.buttonUrl.value, "https://example.com/custom-login");
  assert.equal(eff.footer.value, "Only for this email");
});

test("reset notification content clears overrides for selected language only", () => {
  const cas = {
    approveEmailSubject: "Custom subject",
    approveEmailHeaderTitle: "Custom heading",
    approveEmailBody: "Custom body",
    approveEmailButtonText: "Go",
    approveEmailTranslations: {
      fr: { subject: "Sujet FR", headerTitle: "Titre FR" },
    },
  };
  const resetEn = effective.resetNotificationContentDraft("approval", cas, "en", "en");
  assert.equal(resetEn.approveEmailSubject, "");
  assert.equal(resetEn.approveEmailHeaderTitle, "");
  assert.ok(resetEn.approveEmailTranslations?.fr);

  const resetFr = effective.resetNotificationContentDraft("approval", cas, "fr", "en");
  assert.equal(resetFr.approveEmailSubject, "Custom subject");
  assert.equal(resetFr.approveEmailTranslations?.fr, undefined);
});

test("workspace uses effective content, compact variable menu, no primary destination/footer fields by default", () => {
  assert.match(workspace, /resolveEffectiveEmailContent/);
  assert.match(workspace, /storageValueForEditorInput/);
  assert.match(workspace, /effective\.heading\.value/);
  assert.match(workspace, /effective\.buttonText\.value/);
  assert.match(workspace, /insertVariableLabel|variables=\{/);
  assert.match(workspace, /destinationHint/);
  assert.match(workspace, /footerFromBranding/);
  assert.match(workspace, /resetNotificationContentDraft/);
  assert.match(workspace, /ecUi\.resetContent/);
  assert.match(workspace, /RichTextEditor/);
  assert.match(read("app/components/RichTextEditor.tsx"), /<s-menu/);
  assert.doesNotMatch(workspace, /mobilePane|setMobilePane/);
  assert.doesNotMatch(workspace, /label=\{copy\.insertVariable\}[\s\S]*?<s-select/);
});

test("branding panel has no logo upload/URL UI; logo upload POST disabled; public serve retained", () => {
  assert.doesNotMatch(brandingUi, /<s-drop-zone|logoUpload|logoUseUrl|logoHeading/);
  assert.match(uploadRoute, /410|disabled|no longer|not available/i);
  assert.match(publicLogoRoute, /readEmailBrandingLogoFile/);
  assert.doesNotMatch(uploadRoute, /storeEmailBrandingLogo/);
});

test("text-only branding renders without broken image when logoUrl empty", () => {
  for (const id of ["minimal", "modern", "corporate", "elegant", "bold"]) {
    const cas = branding.applyEmailBranding({}, branding.brandingFromLayout(id, { shopName: "Acme", logoUrl: "" }));
    const model = resolve.resolveEmailRenderModel("approval", cas, null, null, { locale: "en" });
    const html = render.renderEmailHtml(model);
    assert.doesNotMatch(html, /<img[^>]+src=""/i);
    assert.match(html, /Acme/);
  }
});

test("workspace and preview do not send approval/rejection lifecycle", () => {
  assert.doesNotMatch(workspace, /sendApprovalEmail|sendRejectionEmail|approveRegistration/);
  assert.match(workspace, /intent", "send-test"/);
});

test("storefront assets unchanged", () => {
  const js = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.js"));
  const css = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.css"));
  // Final audit optimization: removed prohibited Nominatim client autocomplete + deduplicated storefront helpers while preserving 252-ISO countries, Liquid-first hydration, Eircode/address rules & a11y (181,683 B raw; 54,607 B default gzip; 54,462 B gzip-9).
  // +419 B: Liquid-first forms mount the Log in / Sign up tabs around the server-rendered form (180,190 B; 54,748 B gzip).
  // Guest submit state lifecycle, auth tabs and upload accessibility.
  // +428 B: field labels linked to their controls (label for / input id) for screen readers.
  // Register-page visibility reconcile keeps a form visible until a replacement is on screen.
  // Classic password hydration waits for customerAuth and keeps the configured field.
  // Phone country list uses padded items instead of the native select popup.
  // Classic registration no longer collects a discarded password; leftover Liquid fields are stripped.
  // Classic activation success copy and pending login restriction.
  // Classic password rollout guard and stale-policy reconcile, offset by packing the country table (184128 B; 56475 B gzip).
  // Translation first-paint label/option alias lookups (185842 B; 56953 B default gzip).
  // Local country flag assets replace flagcdn URLs (185989 B; 57030 B default gzip).
  // Status card renderer moved to a lazy module; unused English fallbacks removed (183646 B; 56382 B default gzip).
  // Refresh restores the registration form for authenticated unregistered customers (183678 B; 56385 B default gzip).
  // Pending flag still paints the status card when customerAuth.experienceState is missing (183749 B; 56399 B default gzip).
  // JS-only country/phone selects resolve local flag assets from the registration-form.js URL (183956 B; 56454 B default gzip).
  // Processing customers keep the processing card; return-to-store no longer falls back to continue shopping (184251 B; 56498 B default gzip).
  // Dead header helper removed and chevron SVG path reused (183514 B; 56351 B default gzip).
  // Account state machine replaces the verifying first-paint card and in-page My account tabs (186825 B; 57043 B default gzip).
  // Field HTML builders moved to a lazy module; guest init no longer waits on status (176308 B; 54212 B default gzip).
  // Registration reuses the boot config payload when the section Form ID matches (176916 B; 54404 B default gzip).
  // Bottom account links reuse the in-page auth intent and reduce raw JS (175863 B; 54417 B default gzip).
  assert.equal(js.length, 175863);
  // Removed dead .address-autocomplete-* styles while keeping portaled dropdown z-index + keyboard focus styling (48,571 B).
  // Native register hide now requires a visible page-level form or a non-hidden section block.
  // CTI block chrome removed so Company/Country/BTW/KVK match normal inputs.
  // Phone country list padding.
  // Mobile auth full-width selector matches suffixed login email ids (49705 B).
  // Status card CSS compacted to stay under the 51,000 B ceiling (50404 B).
  // Verifying status cards keep the reference left-aligned layout instead of the old loading flex center (50613 B).
  // Premium status card layout stays under the 51,000 B CSS ceiling (50988 B).
  // Storefront CSS punctuation minify keeps the same rules under a lower shipped size (48413 B).
  // Consecutive identical CSS bodies merged without changing cascade order (48799 B).
  // Status-card details use a responsive two-line layout and clearer status hierarchy.
  // Removed unused custom-heading-h1 rule; storefront headings clamp to h2/h3/h4 (50168 B).
  // Bottom account links replace segmented tabs without changing status-card styles.
  // Review step and account link refinement keeps storefront CSS under the 51,000 B ceiling (50952 B).
  // Shared Appearance typography and borderless mobile layout (50461 B).
  assert.equal(css.length, 50461);
  assert.equal(zlib.gzipSync(js).length, 54417);
});
