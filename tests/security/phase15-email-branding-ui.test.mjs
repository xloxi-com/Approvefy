/* eslint-env node */
/**
 * Phase 15 — Email branding controls (now embedded in unified notification editor).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const brandingUi = read("app/components/email-templates/EmailBrandingFields.tsx");
const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
const preview = read("app/components/email-templates/EmailLivePreview.tsx");
const logoServer = await loadTsModule("app/lib/email-branding-logo.server.ts");
const layouts = await loadTsModule("app/lib/email-v2/layouts.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");

test("exactly five layout options via accessible s-select dropdown", () => {
  assert.equal(layouts.EMAIL_LAYOUTS.length, 5);
  assert.match(brandingUi, /<s-select/);
  assert.match(brandingUi, /name="emailLayout"/);
  assert.match(brandingUi, /label=\{copy\.layoutHeading\}/);
  assert.match(brandingUi, /value=\{branding\.layoutId\}/);
  assert.match(brandingUi, /isEmailLayoutId\(next\)/);
  assert.match(brandingUi, /selectLayout\(next\)/);
  assert.match(brandingUi, /EMAIL_LAYOUTS\.map/);
  assert.match(brandingUi, /<s-option/);
  for (const id of layouts.EMAIL_LAYOUT_IDS) {
    assert.match(brandingUi, new RegExp(`value=\\{layout\\.id\\}|value="${id}"|LAYOUT_NAME`));
  }
  assert.doesNotMatch(brandingUi, /<s-clickable/);
  assert.doesNotMatch(brandingUi, /borderColor=\{selected/);
  assert.doesNotMatch(brandingUi, /LAYOUT_DESCRIPTION/);
  assert.doesNotMatch(brandingUi, /layoutPreviewHeading/);
  assert.doesNotMatch(brandingUi, /renderEmailHtml/);
  assert.doesNotMatch(brandingUi, /srcDoc=/);
  assert.doesNotMatch(brandingUi, /<iframe/);
  assert.doesNotMatch(brandingUi, /copy\.select/);
  assert.doesNotMatch(brandingUi, /repeat\(5, minmax\(0, 1fr\)\)/);
});

test("single live preview updates from draft with desktop and mobile modes", () => {
  assert.doesNotMatch(preview, /thumbnail/);
  assert.doesNotMatch(brandingUi, /thumbnail/);
  assert.match(preview, /widthMode/);
  assert.match(preview, /allow-same-origin/);
  assert.match(preview, /isCustomHtml \? "" : "allow-same-origin"/);
  assert.doesNotMatch(preview, /allow-scripts/);
  assert.match(preview, /scrolling=\{isCustomHtml \? "yes" : "no"\}/);
  assert.match(preview, /overflow: isCustomHtml \? "auto" : "hidden"/);
  assert.match(preview, /renderEmailHtml/);
  assert.match(preview, /measureEmailPreviewDocument/);
  assert.match(preview, /ResizeObserver/);
  assert.match(preview, /IntersectionObserver/);
  assert.match(preview, /contentHeight/);
  assert.match(preview, /marginInline:\s*"auto"/);
  assert.match(preview, /frameWidth/);
  assert.doesNotMatch(preview, /\b(500|720|760|800)px\b/);
  assert.doesNotMatch(preview, /height:\s*(500|600|720|760|800)\b/);
  // Preview lives once on the unified workspace (right column), not inside branding fields.
  assert.match(workspace, /widthMode=\{previewWidth\}/);
  assert.match(workspace, /setPreviewWidth\("desktop"\)/);
  assert.match(workspace, /setPreviewWidth\("mobile"\)/);
  assert.match(workspace, /<s-section[\s\S]*accessibilityLabel=\{copy\.preview\}/);
  // Avoid s-button-group here — Polaris collapses secondary-actions into an overflow menu.
  assert.doesNotMatch(workspace, /<s-button-group[\s\S]*icon="desktop"/);
  assert.match(
    workspace,
    /<s-stack direction="inline"[\s\S]*icon="desktop"[\s\S]*icon="mobile"/,
  );
  assert.match(workspace, /accessibilityLabel=\{copy\.desktop\}/);
  assert.match(workspace, /accessibilityLabel=\{copy\.mobile\}/);
  assert.doesNotMatch(
    workspace,
    /icon="desktop"[\s\S]*?>[\s\S]*?\{copy\.desktop\}[\s\S]*?<\/s-button>/,
  );
  assert.doesNotMatch(
    workspace,
    /icon="mobile"[\s\S]*?>[\s\S]*?\{copy\.mobile\}[\s\S]*?<\/s-button>/,
  );
  assert.match(workspace, /background="subdued"[\s\S]*padding="small"/);
  assert.match(workspace, /EmailLivePreview/);
  assert.match(workspace, /email-customizer-preview-sticky/);
  assert.match(workspace, /position:\s*sticky/);
  assert.match(workspace, /@container \(inline-size > 800px\)/);
  assert.match(workspace, /z-index:\s*1/);
  assert.match(workspace, /gridTemplateColumns="@container \(inline-size > 800px\) 1fr 1fr, 1fr"/);
  assert.doesNotMatch(brandingUi, /EmailLivePreview|previewFullSize/);
  assert.doesNotMatch(brandingUi, /logoHeading|<s-drop-zone|logoMode|logoUpload|logoUseUrl/);
  const inlinePreviews = workspace.match(/<EmailLivePreview[\s\S]*?\/>/g) || [];
  assert.equal(inlinePreviews.length, 1);
});

test("layout selection updates draft only; save bar and no auto-send preserved", () => {
  assert.match(brandingUi, /selectLayout/);
  assert.match(workspace, /applyEmailBranding|commitBranding/);
  assert.doesNotMatch(brandingUi, /sendApprovalEmail|sendRejectionEmail|sendMailViaSmtp/);
  assert.doesNotMatch(brandingUi, /fetcher\.submit/);
  const settings = read("app/routes/app.settings.tsx");
  assert.doesNotMatch(settings, /EmailBrandingPanel/);
  assert.match(workspace, /AppSaveBar|ui-save-bar|SaveBar/);
});

test("branding fields have no logo upload/URL UI; colors remain in an expanded disclosure", () => {
  assert.doesNotMatch(brandingUi, /<s-drop-zone/);
  assert.doesNotMatch(brandingUi, /logoMode|logoUpload|logoUseUrl|logoRemove|logoHeading/);
  assert.doesNotMatch(brandingUi, /\/app\/api\/email-branding-logo/);
  assert.match(brandingUi, /backgroundColor/);
  assert.match(brandingUi, /buttonTextColor/);
  assert.match(brandingUi, /brandName/);
  assert.match(brandingUi, /footerText/);
  assert.match(brandingUi, /resetBranding/);
  assert.match(brandingUi, /<details open>/);
  assert.match(brandingUi, /brandingColorsHeading/);
  assert.match(brandingUi, /gridTemplateColumns="@container \(inline-size > 360px\) 1fr 1fr, 1fr"/);
  assert.match(brandingUi, /rows=\{1\}/);
  assert.doesNotMatch(brandingUi, /moreBranding/);
  assert.doesNotMatch(brandingUi, /colorBrandHeading|colorSurfaceHeading|colorButtonHeading/);
  // Saved logoUrl is still preserved on layout/reset paths.
  assert.match(brandingUi, /logoUrl:\s*branding\.logoUrl/);
  assert.match(brandingUi, /brandingUsesSavedColors/);
});

const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAYUlEQVRYhe2SQQkAQRDDKqIiTk78q1kR9wgDhQhIQ9OP00Q36AagV+wuxF2iG3QD0Ct2F+Iu0Q26AegVuwtxl+gG3QD0it2FuEt0g24AesXuQtwlukE3AL1idyHuEt3gJw9PyWA9JCpIwAAAAABJRU5ErkJggg==",
  "base64",
);

test("logo upload validates size, magic bytes, and dimensions; rejects oversized", async () => {
  const ok = await logoServer.validateEmailBrandingLogoBuffer(SAMPLE_PNG, "image/png");
  assert.equal(ok.ok, true);
  assert.equal(ok.value.mime, "image/png");

  const oversized = Buffer.alloc(1_000_001, 0x00);
  oversized[0] = 0xff;
  oversized[1] = 0xd8;
  oversized[2] = 0xff;
  const big = await logoServer.validateEmailBrandingLogoBuffer(oversized, "image/jpeg");
  assert.equal(big.ok, false);
  assert.match(big.error, /1 MB/i);

  const fake = Buffer.from("%PDF-1.4 disguised");
  const bad = await logoServer.validateEmailBrandingLogoBuffer(fake, "image/png");
  assert.equal(bad.ok, false);
});

test("logo storage is tenant-scoped, uses opaque ids, and does not use registration bucket", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "afy-email-logo-"));
  const prev = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
  const prevUrl = process.env.SHOPIFY_APP_URL;
  process.env.APPROVEFY_LOCAL_STORAGE_DIR = tmp;
  process.env.SHOPIFY_APP_URL = "https://staging.example.test";
  try {
    const png = SAMPLE_PNG;
    const shopA = "alpha-logo.myshopify.com";
    const shopB = "beta-logo.myshopify.com";
    const a = await logoServer.storeEmailBrandingLogo({
      shop: shopA,
      buffer: png,
      declaredMime: "image/png",
    });
    assert.equal(a.ok, true);
    assert.match(a.publicUrl, /^https:\/\/staging\.example\.test\/api\/email-branding-logo\/[a-f0-9]{16}\/[a-f0-9]{32}\.png$/);
    assert.match(a.objectPath, /^tenants\/[a-f0-9]{16}\/logos\/[a-f0-9]{32}\.png$/);
    assert.doesNotMatch(a.objectPath, /registrations|b2b-uploads/);

    const hashA = logoServer.shopHashForEmailBranding(shopA);
    const hashB = logoServer.shopHashForEmailBranding(shopB);
    assert.notEqual(hashA, hashB);

    const fileId = a.publicUrl.split("/").pop();
    const readOk = logoServer.readEmailBrandingLogoFile(hashA, fileId);
    assert.equal(readOk.ok, true);
    const cross = logoServer.readEmailBrandingLogoFile(hashB, fileId);
    assert.equal(cross.ok, false);

    const uploadRoute = read("app/routes/app.api.email-branding-logo.tsx");
    assert.match(uploadRoute, /authenticate\.admin/);
    assert.match(uploadRoute, /410/);
    assert.doesNotMatch(uploadRoute, /storeEmailBrandingLogo/);
    assert.doesNotMatch(uploadRoute, /sendApprovalEmail|sendRejectionEmail|sendMailViaSmtp/);
    const publicRoute = read("app/routes/api.email-branding-logo.$shopHash.$fileId.tsx");
    assert.match(publicRoute, /readEmailBrandingLogoFile/);
    assert.doesNotMatch(publicRoute, /DEFAULT_BUCKET|registrations\//);
  } finally {
    if (prev === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prev;
    if (prevUrl === undefined) delete process.env.SHOPIFY_APP_URL;
    else process.env.SHOPIFY_APP_URL = prevUrl;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("safe logo URL validation, saved layout restoration, and renderer still share one engine", () => {
  const good = branding.brandingFromLayout("minimal", {
    shopName: "Northwind",
    logoUrl: "https://cdn.example.com/logo.png",
  });
  assert.equal(branding.validateEmailBranding(good), null);
  assert.match(branding.validateEmailBranding({ ...good, logoUrl: "http://insecure.example/logo.png" }), /https/i);

  const saved = branding.applyEmailBranding({}, branding.brandingFromLayout("corporate", { shopName: "Northwind" }));
  const restored = branding.resolveEmailBranding(saved, { shopName: "Northwind" });
  assert.equal(restored.layoutId, "corporate");

  const draft = branding.applyEmailBranding(saved, { ...restored, layoutId: "bold" });
  assert.equal(branding.resolveEmailBranding(draft, { shopName: "Northwind" }).layoutId, "bold");
  assert.equal(branding.resolveEmailBranding(saved, { shopName: "Northwind" }).layoutId, "corporate");

  for (const id of layouts.EMAIL_LAYOUT_IDS) {
    const cas = branding.applyEmailBranding({}, branding.brandingFromLayout(id, { shopName: "Northwind" }));
    const model = resolve.resolveEmailRenderModel(
      "approval",
      cas,
      null,
      { shopName: "Northwind", logoUrl: "", primaryColor: "", contactEmail: "", shopUrl: "", secondaryColor: "", slogan: "" },
      { locale: "en" },
    );
    const html = render.renderEmailHtml(model);
    assert.match(html, /<table/i);
    assert.match(html, /Account approved|approved/i);
    assert.match(render.renderEmailText(model), /Northwind/);
  }
});

test("storefront assets unchanged by branding UI work", () => {
  const js = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.js"));
  const css = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.css"));
  // Final audit optimization: removed prohibited Nominatim client autocomplete + deduplicated storefront helpers while preserving 252-ISO countries, Liquid-first hydration, Eircode/address rules & a11y (181,683 B raw; 54,607 B default gzip; 54,462 B gzip-9).
  // +419 B: Liquid-first forms mount the Log in / Sign up tabs around the server-rendered form (180,190 B; 54,748 B gzip).
  // Guest submit state lifecycle, auth tabs and upload accessibility.
  // +428 B: field labels linked to their controls (label for / input id) for screen readers.
  // Register-page visibility reconcile keeps a form visible until a replacement is on screen.
  // Classic password hydration waits for customerAuth and keeps the configured field.
  // CTI field group no longer injects duplicate section headings.
  // Phone country list uses padded items instead of the native select popup.
  // Register page enhances the Liquid block form in place instead of rebuilding it.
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
  assert.ok(zlib.gzipSync(css).length >= 8200);
});

test("management i18n includes layout and preview strings", () => {
  const src = read("app/lib/email-management-ui-i18n.ts");
  assert.match(src, /layoutHeading:/);
  assert.match(src, /previewFullSize:/);
  assert.match(src, /desktop:/);
  assert.match(src, /mobile:/);
  assert.match(src, /brandingSharedNotice:/);
  assert.match(src, /contentTab:/);
  assert.match(src, /brandingTab:/);
  for (const lang of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
    assert.match(src, new RegExp(`${lang}:\\s*\\{[\\s\\S]*?layoutHeading:`));
    assert.match(src, new RegExp(`${lang}:\\s*\\{[\\s\\S]*?previewFullSize:`));
  }
});
