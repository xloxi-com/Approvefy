/**
 * Phase 13E10 — Registration layout regression after field-spacing fix.
 * Behavioral: spacing vars, column ownership, phone width, submit separation,
 * appearance independence.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const {
  THEME_DEFAULTS,
  normalizeThemeSettings,
  buildThemeCss,
  spacingDensityTokens,
  themeSettingsEqual,
} = await loadTsModule("app/lib/theme-settings.ts");
const { resolveStorefrontAppearanceCss } = await loadTsModule("app/lib/storefront-appearance-css.ts");

function cssFor(partial) {
  return buildThemeCss(
    normalizeThemeSettings({ ...THEME_DEFAULTS, appearanceMode: "custom", ...partial }),
  );
}

function extractVar(css, name) {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*([^;]+);`);
  const m = css.match(re);
  return m ? m[1].trim() : null;
}

test("layout: base CSS owns 12-col grid + field-w spans; theme only sets gap vars", () => {
  const base = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(
    base,
    /\.custom-registration-form-el \.form-fields-grid\s*\{[^}]*grid-template-columns:\s*repeat\(12/s,
  );
  assert.match(base, /\.custom-registration-form-el \.custom-form-field\.field-w-50\s*\{\s*grid-column:\s*span 6/);
  assert.match(base, /\.custom-registration-form-el \.custom-form-field\.field-w-100\s*\{\s*grid-column:\s*span 12/);
  assert.match(base, /\.form-fields-grid\s*>\s*\.custom-form-field\s*\{[^}]*grid-column:\s*span 12/s);

  const theme = cssFor({ spacingDensity: "compact" });
  assert.equal(extractVar(theme, "--approvefy-grid-gap"), "8px");
  assert.equal(extractVar(theme, "--approvefy-field-stack-gap"), "8px");
  assert.doesNotMatch(theme, /gap:\s*var\(--approvefy-grid-gap\)/);
  assert.doesNotMatch(theme, /grid-template-columns:\s*repeat\(12/);
  assert.doesNotMatch(theme, /#custom-registration-container \.custom-form-field\s*\{[^}]*margin-bottom:\s*var\(--approvefy-field-gap\)/s);
});

test("layout: comfortable 16px / compact 8px control field-group stack spacing", () => {
  assert.deepEqual(spacingDensityTokens("comfortable"), { fieldGap: "16px", gridGap: "16px" });
  assert.deepEqual(spacingDensityTokens("compact"), { fieldGap: "8px", gridGap: "8px" });

  const base = read("extensions-src/registration-form/styles/registration-form.css");
  // Label→input spacing stays fixed (not tied to field-gap).
  assert.match(base, /\.custom-form-field\s*>\s*label\s*\{[^}]*margin-bottom:\s*8px/s);
  // Grid children use margin stack (not zeroed gap-only).
  assert.match(
    base,
    /\.form-fields-grid\s*>\s*\.custom-form-field\s*\{[^}]*margin-bottom:\s*var\(--approvefy-field-stack-gap,\s*16px\)/s,
  );
  assert.match(base, /column-gap:\s*var\(--approvefy-field-stack-gap,\s*16px\)/);
  assert.match(base, /row-gap:\s*0/);
  // Card padding / input padding unchanged contracts.
  assert.match(base, /padding:\s*0 12px/);
  assert.match(base, /--approvefy-card-padding/);
});

test("layout: spacing change does not alter input height / card padding / colours", () => {
  const baseTheme = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    spacingDensity: "comfortable",
    inputHeight: "40px",
    cardPadding: "32px",
    cardBg: "#fafafa",
    primaryButtonBg: "#112233",
  });
  const compact = normalizeThemeSettings({ ...baseTheme, spacingDensity: "compact" });
  assert.equal(compact.inputHeight, "40px");
  assert.equal(compact.cardPadding, "32px");
  assert.equal(compact.cardBg, "#fafafa");
  assert.equal(compact.primaryButtonBg, "#112233");
  assert.equal(compact.spacingDensity, "compact");

  const cssComfort = buildThemeCss(baseTheme);
  const cssCompact = buildThemeCss(compact);
  assert.equal(extractVar(cssComfort, "--approvefy-input-height"), "40px");
  assert.equal(extractVar(cssCompact, "--approvefy-input-height"), "40px");
  assert.equal(extractVar(cssComfort, "--approvefy-control-height"), "40px");
  assert.equal(extractVar(cssCompact, "--approvefy-control-height"), "40px");
  assert.equal(extractVar(cssComfort, "--approvefy-card-padding"), "32px");
  assert.equal(extractVar(cssCompact, "--approvefy-card-padding"), "32px");
  assert.equal(extractVar(cssComfort, "--approvefy-card-bg"), "#fafafa");
  assert.equal(extractVar(cssCompact, "--approvefy-card-bg"), "#fafafa");
  assert.notEqual(
    extractVar(cssComfort, "--approvefy-field-stack-gap"),
    extractVar(cssCompact, "--approvefy-field-stack-gap"),
  );
});

test("layout: phone field keeps full-width flex contract in storefront CSS", () => {
  const base = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(base, /\.custom-phone-field\s*\{[^}]*width:\s*100%/s);
  assert.match(base, /\.custom-phone-wrapper,\s*\n\.custom-phone-input-wrap\s*\{[^}]*width:\s*100%/s);
  assert.match(base, /\.custom-phone-country\s*\{[^}]*flex-shrink:\s*0/s);
  assert.match(
    base,
    /:is\(\.custom-phone-wrapper,\s*\.custom-phone-input-wrap\) input\[type="tel"\]\s*\{[^}]*flex:\s*1 1 auto/s,
  );
  // Preview phone styles stay scoped and full-width.
  const previewField = read("app/components/FormBuilderLivePreviewField.tsx");
  assert.match(previewField, /\.approvefy-preview-phone\s*\{[^}]*width:\s*100%/s);
  assert.match(previewField, /\.approvefy-preview-phone \.custom-phone-wrapper\s*\{[^}]*width:\s*100%/s);
});

test("layout: Live Preview uses div + class; submit has form-final-step separation", () => {
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  assert.match(canvas, /<div id="custom-registration-form" className="custom-registration-form-el">/);
  assert.match(canvas, /className="custom-submit-btn form-final-step"/);
  assert.match(canvas, /form-fields-grid/);
  const base = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(
    base,
    /\.custom-registration-form-el\s*>\s*\.custom-submit-btn[\s\S]*?margin-top:\s*24px/,
  );
});

test("layout: half-width and full-width classes remain distinct in base CSS", () => {
  const base = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(base, /field-w-30\s*\{\s*grid-column:\s*span 4/);
  assert.match(base, /field-w-50\s*\{\s*grid-column:\s*span 6/);
  assert.match(base, /field-w-100\s*\{\s*grid-column:\s*span 12/);
  // Default direct child is full width — no auto side-by-side without field-w-50.
  assert.match(
    base,
    /\.form-fields-grid\s*>\s*\.custom-form-field\s*\{[^}]*grid-column:\s*span 12/s,
  );
});

test("layout: resolveStorefrontAppearanceCss preserves spacing + non-spacing tokens", () => {
  const theme = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    spacingDensity: "compact",
    containerMaxWidth: "640px",
    inputHeight: "44px",
  });
  const css = resolveStorefrontAppearanceCss(theme, "", null);
  assert.equal(extractVar(css, "--approvefy-grid-gap"), "8px");
  assert.equal(extractVar(css, "--approvefy-field-stack-gap"), "8px");
  assert.equal(extractVar(css, "--approvefy-form-max-width"), "640px");
  assert.equal(extractVar(css, "--approvefy-input-height"), "44px");
  assert.equal(extractVar(css, "--approvefy-control-height"), "44px");
});

test("layout: reset to defaults restores comfortable spacing without wiping other defaults", () => {
  const dirty = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    spacingDensity: "compact",
    cardPadding: "48px",
  });
  assert.equal(themeSettingsEqual(dirty, THEME_DEFAULTS), false);
  const reset = normalizeThemeSettings({ ...THEME_DEFAULTS });
  assert.equal(reset.spacingDensity, "comfortable");
  assert.equal(reset.cardPadding, THEME_DEFAULTS.cardPadding);
});

test("layout: responsive preview CSS keeps stack-gap var (not hardcoded) for mobile mode", () => {
  const viewport = read("app/lib/form-builder-preview-viewport.ts");
  assert.match(viewport, /column-gap:\s*var\(--approvefy-field-stack-gap/);
  assert.doesNotMatch(
    viewport,
    /\[data-fb-preview-mode="mobile"\][^{]*\.form-fields-grid\s*\{\s*gap:\s*14px/,
  );
});
