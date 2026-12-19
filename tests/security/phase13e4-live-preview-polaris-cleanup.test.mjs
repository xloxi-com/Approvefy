/**
 * Live Preview Admin chrome — single s-section, icon-only device controls,
 * compact Polaris spacing; storefront appearance simulation retained.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

test("device controls are icon-only with accessibilityLabel (desktop/tablet/mobile/expand)", () => {
  const src = read("app/components/FormBuilderPreviewDeviceControls.tsx");
  assert.match(src, /icon=\{DEVICE_ICONS\[id\]\}/);
  assert.match(src, /desktop:\s*"desktop"/);
  assert.match(src, /tablet:\s*"tablet"/);
  assert.match(src, /mobile:\s*"mobile"/);
  assert.match(src, /icon=\{expanded \? "minimize" : "maximize"\}/);
  assert.match(src, /accessibilityLabel=\{`\$\{label\}/);
  assert.match(src, /accessibilityLabel=\{expanded \? labels\.collapsePreview : labels\.expandPreview\}/);
  // No visible device text children on device buttons
  assert.doesNotMatch(src, /onClick=\{\(\) => onDeviceChange\(id\)\}\s*>\s*\{label\}/);
});

test("live preview uses SettingsSectionCard aligned with Form status (no device toolbar)", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  const stickyIdx = builder.indexOf('className="fb-preview-sticky"');
  assert.ok(stickyIdx > 0);
  const stickyBlock = builder.slice(stickyIdx, stickyIdx + 4500);
  assert.match(
    stickyBlock,
    /<SettingsSectionCard\s+heading=\{fbUi\.livePreviewHeading\}\s+subheading=\{formLastSavedSubtitle\}/,
  );
  assert.match(stickyBlock, /FormBuilderLivePreviewCanvas/);
  assert.doesNotMatch(stickyBlock, /<s-section\s+heading=/);
  assert.doesNotMatch(stickyBlock, /FormBuilderPreviewDeviceControls/);
  assert.doesNotMatch(stickyBlock, /previewOnlyHint|testLabel/);
  assert.doesNotMatch(stickyBlock, /border="small/);
  assert.doesNotMatch(stickyBlock, /boxShadow|background:\s*["']#/);
});

test("desktop layout is centered 40/40 builder/preview (not full-width)", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /inlineSize="base"/);
  assert.doesNotMatch(builder, /inlineSize="large"/);
  assert.match(
    builder,
    /gridTemplateColumns="@container \(inline-size > 640px\) 1fr 1fr, 1fr"/,
  );
  assert.doesNotMatch(builder, /fb-preview-expand-modal/);
});

test("canvas uses panel layout width for readable inline preview without CSS scale", () => {
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  assert.match(canvas, /layoutWidth/);
  assert.match(canvas, /overflowX:\s*fitToPanel \? "hidden" : "auto"/);
  assert.match(canvas, /overflowY:\s*"visible"/);
  assert.doesNotMatch(canvas, /transform:\s*[`'"]?scale/);
  assert.match(canvas, /storefrontRegistrationBaseCss/);
  assert.match(canvas, /previewAppearanceCss/);
  assert.match(canvas, /FORM_BUILDER_PREVIEW_RESPONSIVE_CSS/);
});

test("live preview cleanup does not touch storefront assets", () => {
  const controls = read("app/components/FormBuilderPreviewDeviceControls.tsx");
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  for (const src of [controls, canvas]) {
    assert.doesNotMatch(src, /extensions\/registration-form/);
  }
});
