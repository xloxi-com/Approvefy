/**
 * Form Builder two-column layout: left builder stack + right Live preview.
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

test("form builder uses two independent column stacks in a 40/40 Polaris grid", () => {
  const src = read("app/routes/app.form-builder.tsx");
  // Centered base page (not full-width) + equal 1fr 1fr (~40%/40%). No minmax commas.
  assert.match(src, /inlineSize="base"/);
  assert.match(
    src,
    /gridTemplateColumns="@container \(inline-size > 640px\) 1fr 1fr, 1fr"/,
  );
  assert.doesNotMatch(
    src,
    /gridTemplateColumns="@container[^"]*minmax\(/,
  );
  assert.match(src, /alignItems="start"/);
  assert.match(src, /gap="base"/);
  assert.match(src, /fb-builder-col/);
  assert.match(src, /SettingsCollapsibleSection/);
  assert.match(src, /heading="Form status"/);
  assert.match(src, /heading="Form details"/);
  assert.match(src, /fb-preview-sticky/);
  assert.match(src, /FormVersionHistoryPanel/);
  assert.doesNotMatch(src, /FormHealthCheckPanel/);
  // Titles must sit inside the section surface (not s-section heading prop).
  assert.doesNotMatch(src, /<s-section\s+heading="Form status"/);
  assert.doesNotMatch(src, /<s-section\s+heading="Form details"/);
  // Do not clip Polaris section cards with overflow:hidden on columns.
  const gridIdx = src.indexOf('gridTemplateColumns="@container (inline-size > 640px) 1fr 1fr, 1fr"');
  assert.ok(gridIdx > 0);
  const gridBlock = src.slice(gridIdx, gridIdx + 2500);
  assert.doesNotMatch(gridBlock, /overflow="hidden"/);

  // Version history stays in the left stack; Live preview is the right column.
  const versionIdx = src.indexOf("<FormVersionHistoryPanel");
  const previewIdx = src.indexOf('className="fb-preview-sticky"');
  assert.ok(versionIdx > 0 && previewIdx > 0);
  assert.ok(versionIdx < previewIdx, "Version history must be in the left column before preview");
});

test("live preview is the sole right-column stack (not pushed by left height)", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(
    src,
    /fb-builder-col[\s\S]*?fb-preview-sticky[\s\S]*?livePreviewHeading/,
  );
  assert.match(src, /\.fb-preview-sticky\s*\{[\s\S]*position:\s*sticky/);
  assert.match(src, /@media \(min-width:\s*641px\)/);
});

test("preview canvas contains device frame width so the right column does not overflow", () => {
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  assert.match(canvas, /overflowX:\s*fitToPanel \? "hidden" : "auto"/);
  assert.match(canvas, /overflowY:\s*"visible"/);
  assert.match(canvas, /minWidth:\s*0/);
  assert.match(canvas, /maxWidth:\s*"100%"/);
  assert.match(canvas, /layoutWidth/);
});

test("live preview shows canvas only without device toolbar chrome", () => {
  const src = read("app/routes/app.form-builder.tsx");
  const stickyIdx = src.indexOf('className="fb-preview-sticky"');
  assert.ok(stickyIdx > 0);
  const stickyBlock = src.slice(stickyIdx, stickyIdx + 3500);
  assert.match(stickyBlock, /FormBuilderLivePreviewCanvas/);
  assert.match(stickyBlock, /fitToPanel/);
  assert.doesNotMatch(stickyBlock, /FormBuilderPreviewDeviceControls/);
  assert.doesNotMatch(stickyBlock, /previewOnlyHint/);
  assert.doesNotMatch(stickyBlock, /testLabel/);
  assert.doesNotMatch(src, /fb-preview-expand-modal/);
});

test("layout fix does not touch storefront assets or add migrations", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.equal(/extensions\/registration-form/i.test(src.slice(src.indexOf("fb-preview-sticky"))), false);
  const migrations = fs.readdirSync(path.join(root, "prisma/migrations"));
  assert.equal(
    migrations.some((m) => /form.?builder.?layout|preview.?sticky/i.test(m)),
    false,
  );
});
