/**
 * Form Builder Admin UI Polaris rewrite — native chrome, no decorative custom CSS.
 * Functional CSS exceptions remain documented in the rewrite report.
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

test("field rows use Polaris text/badges instead of custom label CSS", () => {
  const src = read("app/routes/app.form-builder.tsx");
  // Sortable field row: no ellipsis/fontWeight inline label styling.
  assert.doesNotMatch(src, /textOverflow:\s*["']ellipsis["']/);
  assert.doesNotMatch(src, /fontWeight:\s*600/);
  assert.doesNotMatch(src, /whiteSpace:\s*["']nowrap["']/);
  assert.match(src, /<s-text type="strong">\{fullLabel\}<\/s-text>/);
  assert.match(src, /gridTemplateColumns="auto 1fr auto"/);
});

test("live preview uses SettingsSectionCard on centered 40/40 page, tops aligned", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(
    builder,
    /fb-preview-sticky[\s\S]*?<SettingsSectionCard\s+heading=\{fbUi\.livePreviewHeading\}/,
  );
  assert.doesNotMatch(
    builder,
    /fb-preview-sticky[\s\S]*?<s-section\s+heading=\{fbUi\.livePreviewHeading\}>/,
  );
  assert.doesNotMatch(builder, /FormHealthCheckPanel/);
  assert.match(builder, /inlineSize="base"/);
  assert.doesNotMatch(builder, /inlineSize="large"/);
  assert.match(
    builder,
    /gridTemplateColumns="@container \(inline-size > 640px\) 1fr 1fr, 1fr"/,
  );
  // Tabs sit above the grid so Live preview shares Form status top edge.
  const tabIdx = builder.indexOf("s-button-group");
  const gridIdx = builder.indexOf(
    'gridTemplateColumns="@container (inline-size > 640px) 1fr 1fr, 1fr"',
  );
  assert.ok(tabIdx > 0 && gridIdx > tabIdx);
});

test("form status uses native switch; General/Appearance are two independent Polaris buttons", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /<s-switch/);
  assert.match(builder, /formStatusEnable/);
  assert.doesNotMatch(builder, />\s*Enable\s*<\/s-button>/);
  assert.doesNotMatch(builder, />\s*Disable\s*<\/s-button>/);
  assert.match(builder, /\{fbUi\.tabGeneral\}/);
  assert.match(builder, /\{fbUi\.tabAppearance\}/);
  assert.match(builder, /setBuilderLeftTab\(0\)/);
  assert.match(builder, /setBuilderLeftTab\(1\)/);
  // Not button-group — slots were collapsing one tab into an empty chip.
  const tabStackIdx = builder.indexOf('accessibilityLabel={`${fbUi.tabGeneral} / ${fbUi.tabAppearance}`}');
  assert.ok(tabStackIdx > 0);
  const tabBlock = builder.slice(Math.max(0, tabStackIdx - 200), tabStackIdx + 900);
  assert.match(tabBlock, /direction="inline"/);
  assert.doesNotMatch(tabBlock, /s-button-group/);
  assert.doesNotMatch(tabBlock, /slot="secondary-actions"/);
});

test("retained functional CSS exceptions remain intentional", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  const field = read("app/components/FormBuilderLivePreviewField.tsx");
  // Sticky preview (Polaris has no sticky prop)
  assert.match(builder, /position:\s*sticky/);
  assert.match(builder, /fb-preview-sticky/);
  // dnd-kit transform + touch-action
  assert.match(builder, /CSS\.Transform\.toString\(transform\)/);
  assert.match(builder, /touchAction:\s*["']none["']/);
  // Storefront / appearance simulation inside live preview
  assert.match(canvas, /storefrontRegistrationBaseCss/);
  assert.match(canvas, /previewAppearanceCss/);
  assert.match(canvas, /FORM_BUILDER_PREVIEW_RESPONSIVE_CSS/);
  assert.match(field, /PREVIEW_PHONE_CSS/);
});

test("cleanup does not touch storefront extension assets", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  assert.equal(/extensions\/registration-form\/assets/i.test(builder), false);
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /form.?builder.?cleanup|polaris.?cleanup|polaris.?rewrite/i.test(m)),
    false,
  );
});
