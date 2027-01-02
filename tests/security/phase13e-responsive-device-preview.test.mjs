/**
 * Phase 13E — Responsive desktop / tablet / mobile Form Builder previews.
 */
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

const viewport = await loadTsModule("app/lib/form-builder-preview-viewport.ts");

test("1. Preview devices expose desktop, tablet, and mobile with expected dimensions", () => {
  assert.deepEqual(viewport.PREVIEW_DEVICE_ORDER, ["desktop", "tablet", "mobile"]);
  assert.equal(viewport.PREVIEW_DEVICE_VIEWPORTS.desktop.width, 1280);
  assert.equal(viewport.PREVIEW_DEVICE_VIEWPORTS.desktop.height, 800);
  assert.equal(viewport.PREVIEW_DEVICE_VIEWPORTS.tablet.width, 768);
  assert.equal(viewport.PREVIEW_DEVICE_VIEWPORTS.tablet.height, 1024);
  assert.equal(viewport.PREVIEW_DEVICE_VIEWPORTS.mobile.width, 390);
  assert.equal(viewport.PREVIEW_DEVICE_VIEWPORTS.mobile.height, 844);
  assert.equal(viewport.formatPreviewViewportLabel("tablet"), "768 × 1024");
});

test("2. Breakpoint helpers match storefront media-query thresholds", () => {
  assert.equal(viewport.STOREFRONT_RESPONSIVE_BREAKPOINTS.fieldStackMaxPx, 640);
  assert.equal(viewport.STOREFRONT_RESPONSIVE_BREAKPOINTS.titleAlignMaxPx, 749);
  assert.equal(viewport.STOREFRONT_RESPONSIVE_BREAKPOINTS.phoneWrapMaxPx, 280);

  assert.equal(viewport.previewDeviceStacksFields("desktop"), false);
  assert.equal(viewport.previewDeviceStacksFields("tablet"), false);
  assert.equal(viewport.previewDeviceStacksFields("mobile"), true);

  assert.equal(viewport.previewDeviceUsesMobileTitleAlign("desktop"), false);
  assert.equal(viewport.previewDeviceUsesMobileTitleAlign("tablet"), false);
  assert.equal(viewport.previewDeviceUsesMobileTitleAlign("mobile"), true);

  assert.equal(viewport.previewDeviceWrapsPhoneRow("mobile"), false);
  assert.equal(viewport.previewDeviceWrapsPhoneRow("desktop"), false);
});

test("3. Fit scale preserves internal layout width semantics", () => {
  assert.equal(viewport.computePreviewFitScale(1280, "desktop"), 1);
  assert.equal(viewport.computePreviewFitScale(640, "desktop"), 0.5);
  assert.ok(viewport.computePreviewFitScale(100, "desktop") >= 0.35);
  assert.equal(viewport.computePreviewFitScale(400, "mobile"), 1);
  assert.equal(viewport.resolvePreviewDevice("tablet"), "tablet");
  assert.equal(viewport.resolvePreviewDevice("nope"), "desktop");
  assert.equal(viewport.isPreviewDevice("mobile"), true);
  assert.equal(viewport.isPreviewDevice("watch"), false);
});

test("4. Responsive preview CSS mirrors storefront stacking for mobile mode only", () => {
  const css = viewport.FORM_BUILDER_PREVIEW_RESPONSIVE_CSS;
  assert.match(css, /\[data-fb-preview-mode="mobile"\].*field-w-30.*field-w-50/s);
  assert.match(css, /grid-column:\s*span 12/);
  assert.match(css, /font-size:\s*16px/);
  assert.match(css, /text-align:\s*left\s*!important/);
  assert.doesNotMatch(css, /approvefy-title-text-align-mobile/);
  assert.doesNotMatch(css, /\[data-fb-preview-mode="tablet"\].*span 12/);
  assert.doesNotMatch(css, /\[data-fb-preview-mode="desktop"\].*span 12/);
});

test("5. Storefront CSS still owns the real viewport media queries (unchanged contract)", () => {
  const css = read("extensions/registration-form/assets/registration-form.css");
  assert.match(css, /@media \(max-width:\s*749px\)/);
  assert.match(css, /@media \(max-width:\s*640px\)/);
  assert.match(css, /@media \(max-width:\s*280px\)/);
  assert.match(
    css,
    /\.custom-form-field:is\(\.field-w-30,\s*\.field-w-50\)\s*\{\s*grid-column:\s*span 12;?\s*\}/,
  );
});

test("6. Form Builder live preview stays out of dirty path", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /FormBuilderLivePreviewCanvas/);
  assert.match(src, /device="desktop"/);
  assert.doesNotMatch(src, /FormBuilderPreviewDeviceControls/);
  assert.doesNotMatch(src, /fb-preview-expand-modal/);
  const dirtyBlock = src.slice(src.indexOf("const hasUnsavedChanges"), src.indexOf("const blocker"));
  assert.doesNotMatch(dirtyBlock, /previewViewport|previewExpanded|previewValues|previewStep/);
});

test("7. Device controls expose accessible names for all three devices", () => {
  const src = read("app/components/FormBuilderPreviewDeviceControls.tsx");
  assert.match(src, /s-button-group/);
  assert.match(src, /accessibilityLabel=\{labels\.deviceGroupAria\}/);
  assert.match(src, /PREVIEW_DEVICE_ORDER\.map/);
  assert.match(src, /formatPreviewViewportLabel/);
  assert.match(src, /commandFor=\{expandModalId\}/);
  assert.match(src, /icon=\{DEVICE_ICONS\[id\]\}/);
  assert.match(src, /icon=\{expanded \? "minimize" : "maximize"\}/);
});

test("8. Live preview canvas sets device mode and readable panel layout width", () => {
  const src = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  assert.match(src, /data-fb-preview-mode=\{device\}/);
  assert.match(src, /data-fb-preview-width=\{String\(layoutWidth\)\}/);
  assert.match(src, /layoutWidth/);
  assert.match(src, /getPreviewDeviceViewport/);
  assert.match(src, /FORM_BUILDER_PREVIEW_RESPONSIVE_CSS/);
  assert.match(src, /custom-submit-btn/);
  assert.match(src, /form-fields-grid/);
  assert.doesNotMatch(src, /api\.register|\/api\/register/);
  assert.doesNotMatch(src, /fetch\(/);
});

test("9. Preview appearance re-export keeps FORM_BUILDER_PREVIEW_MOBILE_CSS alias", () => {
  const src = read("app/lib/storefront-appearance-css.ts");
  assert.match(src, /FORM_BUILDER_PREVIEW_MOBILE_CSS/);
  assert.match(src, /FORM_BUILDER_PREVIEW_RESPONSIVE_CSS/);
  assert.match(src, /form-builder-preview-viewport/);
});

test("10. Admin i18n includes preview device chrome keys with EN fallbacks", () => {
  const src = read("app/lib/form-builder-admin-ui-i18n.ts");
  for (const key of [
    "previewDesktop",
    "previewTablet",
    "previewMobile",
    "previewExpand",
    "previewCollapse",
    "previewDeviceGroupAria",
    "previewViewportSizeAria",
    "previewExpandedHeading",
    "previewOnlyHint",
    "livePreviewHeading",
  ]) {
    assert.match(src, new RegExp(`${key}: string`));
    assert.match(src, new RegExp(`"${key}":`));
  }
});

test("11. Phone preview protection remains scoped (no custom dropdown reintroduction)", () => {
  const preview = read("app/components/FormBuilderLivePreviewField.tsx");
  assert.match(preview, /approvefy-preview-phone/);
  assert.match(preview, /custom-phone-country-select/);
  assert.doesNotMatch(preview, /createPortal|FixedDropdown|phone-country-menu/);
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  assert.doesNotMatch(canvas, /geolocation|navigator\.language|ipapi|ip-api/i);
});

test("12. Preview does not create revisions, publish snapshots, or call register APIs", () => {
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  const controls = read("app/components/FormBuilderPreviewDeviceControls.tsx");
  const viewportSrc = read("app/lib/form-builder-preview-viewport.ts");
  for (const src of [canvas, controls, viewportSrc]) {
    assert.doesNotMatch(src, /createFormConfigWithRevision|publishStorefrontFormSnapshot|approveCustomer/);
    assert.doesNotMatch(src, /prisma\.|metafieldsSet|flowOutbox|sendMail|supabase/i);
  }
});

test("13. Storefront assets are not modified by Phase 13E preview work", () => {
  const js = read("extensions/registration-form/assets/registration-form.js");
  const css = read("extensions/registration-form/assets/registration-form.css");
  assert.doesNotMatch(js, /data-fb-preview-mode|PREVIEW_DEVICE_VIEWPORTS|fb-preview-expand/);
  assert.doesNotMatch(css, /data-fb-preview-mode|fb-preview-frame/);
});

test("14. Conditional visibility and multi-step remain wired through shared canvas", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /evaluateAllVisibility\(enabledPreviewFields, previewValues\)/);
  assert.match(builder, /onPreviewStepChange=\{setPreviewStep\}/);
  assert.match(builder, /previewFieldsToShow=\{previewFieldsToShow\}/);
  assert.match(builder, /setPreviewValues/);
});
