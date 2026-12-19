/**
 * Phase 13E11 — Professional default form appearance contract.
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
  themeSettingsEqual,
  spacingDensityTokens,
} = await loadTsModule("app/lib/theme-settings.ts");
const { resolveStorefrontAppearanceCss } = await loadTsModule("app/lib/storefront-appearance-css.ts");
const { APPEARANCE_TEMPLATES, getAppearanceTemplate } = await loadTsModule(
  "app/lib/appearance-templates.ts",
);

function extractVar(css, name) {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*([^;]+);`);
  const m = css.match(re);
  return m ? m[1].trim() : null;
}

test("defaults: THEME_DEFAULTS match professional out-of-box contract", () => {
  assert.equal(THEME_DEFAULTS.containerMaxWidth, "700px");
  assert.equal(THEME_DEFAULTS.cardPadding, "32px");
  assert.equal(THEME_DEFAULTS.cardRadius, "12px");
  assert.equal(THEME_DEFAULTS.cardShadow, "soft");
  assert.equal(THEME_DEFAULTS.cardLayout, "card");
  assert.equal(THEME_DEFAULTS.spacingDensity, "comfortable");
  assert.equal(THEME_DEFAULTS.inputHeight, "44px");
  assert.equal(THEME_DEFAULTS.inputRadius, "8px");
  assert.equal(THEME_DEFAULTS.inputFontSize, "14px");
  assert.equal(THEME_DEFAULTS.labelFontSize, "14px");
  assert.equal(THEME_DEFAULTS.formTitleFontSize, "28px");
  assert.equal(THEME_DEFAULTS.formDescriptionFontSize, "14px");
  assert.equal(THEME_DEFAULTS.buttonHeight, "44px");
  assert.equal(THEME_DEFAULTS.buttonRadius, "8px");
  assert.equal(THEME_DEFAULTS.buttonFontSize, "14px");
  assert.equal(THEME_DEFAULTS.appearanceMode, "theme_inherit");
});

test("defaults: normalize empty / missing theme yields THEME_DEFAULTS", () => {
  const empty = normalizeThemeSettings({});
  assert.equal(themeSettingsEqual(empty, THEME_DEFAULTS), true);
  const css = buildThemeCss(empty);
  assert.equal(extractVar(css, "--approvefy-card-padding"), "32px");
  assert.equal(extractVar(css, "--approvefy-input-height"), "44px");
  assert.equal(extractVar(css, "--approvefy-grid-gap"), "16px");
  assert.equal(extractVar(css, "--approvefy-field-stack-gap"), "16px");
  assert.equal(extractVar(css, "--approvefy-control-height"), "44px");
  assert.equal(extractVar(css, "--approvefy-button-radius"), "8px");
});

test("defaults: spacing tokens comfortable 16 / compact 8", () => {
  assert.deepEqual(spacingDensityTokens("comfortable"), { fieldGap: "16px", gridGap: "16px" });
  assert.deepEqual(spacingDensityTokens("compact"), { fieldGap: "8px", gridGap: "8px" });
});

test("defaults: storefront CSS fallbacks align with THEME_DEFAULTS", () => {
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(css, /padding:\s*var\(--approvefy-card-pad,\s*var\(--approvefy-card-padding,\s*32px\)\)/);
  assert.match(css, /max-width:\s*min\(100%,\s*var\(--approvefy-form-max-width,\s*700px\)\)/);
  assert.match(css, /margin-bottom:\s*8px/);
  assert.match(css, /font-size:\s*var\(--approvefy-label-font-size,\s*14px\)/);
  assert.match(css, /height:\s*var\(--approvefy-control-height,\s*44px\)\s*!important/);
  assert.match(css, /margin-top:\s*24px/);
  assert.match(css, /\.form-description[\s\S]*?margin:\s*0 0 24px 0/);
  assert.match(css, /\.form-description[\s\S]*?line-height:\s*1\.6/);
  assert.match(
    css,
    /min\(var\(--approvefy-card-pad,\s*var\(--approvefy-card-padding,\s*32px\)\),\s*20px\)/,
  );
  assert.match(css, /margin-bottom:\s*var\(--approvefy-field-stack-gap,\s*16px\)/);
});

test("defaults: field stack uses margin + stack-gap; theme CSS does not redeclare grid gap", () => {
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(
    css,
    /\.form-fields-grid\s*>\s*\.custom-form-field\s*\{[^}]*margin-bottom:\s*var\(--approvefy-field-stack-gap,\s*16px\)/s,
  );
  assert.match(css, /column-gap:\s*var\(--approvefy-field-stack-gap,\s*16px\)/);
  assert.match(css, /row-gap:\s*0/);
  const theme = buildThemeCss(THEME_DEFAULTS);
  assert.match(theme, /--approvefy-field-stack-gap:\s*16px/);
  assert.doesNotMatch(theme, /gap:\s*var\(--approvefy-grid-gap\)/);
  assert.doesNotMatch(theme, /grid-template-columns:\s*repeat\(12/);
});

test("defaults: merchant customizations are preserved (not silently overwritten)", () => {
  const custom = normalizeThemeSettings({
    appearanceMode: "custom",
    cardPadding: "20px",
    inputHeight: "36px",
    spacingDensity: "compact",
    buttonRadius: "10px",
  });
  assert.equal(custom.cardPadding, "20px");
  assert.equal(custom.inputHeight, "36px");
  assert.equal(custom.spacingDensity, "compact");
  assert.equal(custom.buttonRadius, "10px");
  assert.equal(themeSettingsEqual(custom, THEME_DEFAULTS), false);
});

test("defaults: Reset path equals THEME_DEFAULTS after dirty custom draft", () => {
  const dirty = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    cardPadding: "12px",
    spacingDensity: "compact",
    inputHeight: "32px",
  });
  assert.equal(themeSettingsEqual(dirty, THEME_DEFAULTS), false);
  const reset = normalizeThemeSettings({ ...THEME_DEFAULTS });
  assert.equal(themeSettingsEqual(reset, THEME_DEFAULTS), true);
  assert.equal(reset.cardPadding, "32px");
  assert.equal(reset.inputHeight, "44px");
});

test("defaults: appearance templates still build CSS via THEME_DEFAULTS spread", () => {
  assert.equal(APPEARANCE_TEMPLATES.length, 5);
  for (const tpl of APPEARANCE_TEMPLATES) {
    const full = getAppearanceTemplate(tpl.id);
    assert.equal(full.theme.appearanceMode, "custom");
    const css = resolveStorefrontAppearanceCss(full.theme, "", tpl.id);
    assert.match(css, /--approvefy-grid-gap/);
    assert.match(css, /--approvefy-field-stack-gap/);
    assert.match(css, /--approvefy-input-height/);
    assert.match(css, /--approvefy-control-height/);
  }
});

test("defaults: theme_inherit stays distinct from custom chrome injection", () => {
  const inheritCss = buildThemeCss(THEME_DEFAULTS);
  const customCss = buildThemeCss(
    normalizeThemeSettings({ ...THEME_DEFAULTS, appearanceMode: "custom" }),
  );
  assert.match(inheritCss, /var\(--color-background/);
  assert.doesNotMatch(
    inheritCss,
    /#custom-registration-container,\s*\[id\^="custom-registration-container-"\],\s*\[data-approvefy-registration-root\] \{\s*background:\s*var\(--approvefy-card-bg\)/,
  );
  assert.match(
    customCss,
    /#custom-registration-container,\s*\[id\^="custom-registration-container-"\],\s*\[data-approvefy-registration-root\] \{\s*background:\s*var\(--approvefy-card-bg\)/,
  );
  assert.equal(extractVar(inheritCss, "--approvefy-card-padding"), "32px");
  assert.equal(extractVar(customCss, "--approvefy-card-padding"), "32px");
});

test("defaults: Live Preview phone fallbacks use 44px control height", () => {
  const field = read("app/components/FormBuilderLivePreviewField.tsx");
  assert.match(field, /--approvefy-control-height,\s*var\(--approvefy-input-height,\s*44px\)/);
  assert.doesNotMatch(field, /--approvefy-input-height,\s*36px/);
});
