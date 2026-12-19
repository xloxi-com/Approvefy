/**
 * Complete Form Builder Admin Polaris rewrite regressions.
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

test("page uses centered Polaris width with equal 40/40 columns (not full-width)", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /<s-page[\s\S]*?inlineSize="base"/);
  assert.doesNotMatch(src, /inlineSize="large"/);
  assert.doesNotMatch(src, /100vw|w-screen|max-w-none/);
  assert.match(src, /gap="base"/);
  assert.match(src, /fb-builder-col/);
  const gridIdx = src.indexOf('gridTemplateColumns="@container (inline-size > 640px) 1fr 1fr, 1fr"');
  assert.ok(gridIdx > 0);
  assert.doesNotMatch(src.slice(gridIdx, gridIdx + 2500), /overflow="hidden"/);
});

test("appearance panel uses SettingsCollapsibleSection expand/collapse on every card", () => {
  const appearance = read("app/components/FormAppearancePanel.tsx");
  assert.match(appearance, /SettingsCollapsibleSection/);
  assert.doesNotMatch(appearance, /SettingsSectionCard/);
  assert.match(appearance, /heading="Form dimensions"/);
  assert.match(appearance, /heading="Typography"/);
  assert.match(appearance, /heading="Colours"/);
  assert.match(appearance, /heading="Fields"/);
  assert.match(appearance, /heading="Buttons"/);
  assert.match(appearance, /heading="Advanced"/);
  assert.match(appearance, /toggleSection\("dimensions"\)/);
  assert.doesNotMatch(appearance, /<s-section\s+heading=/);
  const collapsible = read("app/components/SettingsCollapsibleSection.tsx");
  assert.match(collapsible, /chevron-up/);
  assert.match(collapsible, /chevron-down/);
  assert.match(collapsible, /aria-expanded=\{open/);
});

test("version history uses SettingsSectionCard without decorative bordered cards", () => {
  const history = read("app/components/FormVersionHistoryPanel.tsx");
  assert.match(history, /SettingsSectionCard/);
  assert.doesNotMatch(history, /border="small base solid"/);
  assert.match(history, /restorePreview/);
});

test("inline preview uses panel layout width instead of CSS scale transform", () => {
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  assert.match(canvas, /layoutWidth/);
  assert.doesNotMatch(canvas, /transform:\s*scale/);
  assert.doesNotMatch(canvas, /computePreviewFitScale/);
  assert.match(canvas, /data-fb-preview-mode=\{device\}/);
});

test("live preview page chrome omits device toolbar and preview notice", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  const stickyIdx = builder.indexOf('className="fb-preview-sticky"');
  assert.ok(stickyIdx > 0);
  const stickyBlock = builder.slice(stickyIdx, stickyIdx + 3500);
  assert.match(stickyBlock, /FormBuilderLivePreviewCanvas/);
  assert.doesNotMatch(stickyBlock, /FormBuilderPreviewDeviceControls|previewOnlyHint|testLabel/);
  assert.doesNotMatch(builder, /fb-preview-expand-modal/);
});
