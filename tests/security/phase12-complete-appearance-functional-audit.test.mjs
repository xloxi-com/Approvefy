/**
 * Complete Appearance functional audit — regression contracts for confirmed defects.
 * Evidence = source + CSS generation (not browser visual).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const {
  normalizeThemeSettings,
  buildThemeCss,
  THEME_DEFAULTS,
  themeSettingsEqual,
} = await loadTsModule("app/lib/theme-settings.ts");

const { resolveStorefrontAppearanceCss } = await loadTsModule("app/lib/storefront-appearance-css.ts");

function extractVar(css, name) {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*([^;]+);`);
  const m = css.match(re);
  return m ? m[1].trim() : null;
}

test("inventory: every ThemeSettings key either has a panel control or is documented intentional", () => {
  const panel = read("app/components/FormAppearancePanel.tsx");
  const intentionalNoUi = new Set(["formAlign", "baseFontSize"]);
  const controlled = [
    "appearanceMode",
    "spacingDensity",
    "cardLayout",
    "cardShadow",
    "cardRadius",
    "cardPadding",
    "cardBorder",
    "cardBg",
    "cardText",
    "labelColor",
    "inputText",
    "inputHeight",
    "inputBorderWidth",
    "inputBorderStyle",
    "buttonHeight",
    "buttonWidth",
    "buttonStyle",
    "successColor",
    "inheritThemeFont",
    "fontFamily",
    "headingColor",
    "formDescriptionColor",
    "formTitleTextAlign",
    "formTitleTextAlignMobile",
    "formDescriptionTextAlign",
    "formDescriptionTextAlignMobile",
    "formTitleFontSize",
    "formDescriptionFontSize",
    "labelFontSize",
    "inputFontSize",
    "buttonFontSize",
    "primaryButtonBg",
    "primaryButtonText",
    "inputBg",
    "inputBorder",
    "inputRadius",
    "buttonRadius",
    "containerMaxWidth",
    "accentColor",
    "errorColor",
  ];
  for (const key of Object.keys(THEME_DEFAULTS)) {
    if (intentionalNoUi.has(key)) continue;
    assert.ok(controlled.includes(key), `ThemeSettings.${key} missing from controlled inventory`);
  }
  assert.match(panel, /label="Max width"/);
  assert.match(panel, /label="Custom CSS"/);
  assert.match(panel, /Reset to theme defaults/);
  assert.doesNotMatch(panel, /label="Form alignment"/);
  assert.doesNotMatch(panel, /label="Base font/);
});

test("explicit zero radius and false inheritThemeFont are preserved", () => {
  const theme = normalizeThemeSettings({
    appearanceMode: "custom",
    cardRadius: "0px",
    inputRadius: "0",
    inheritThemeFont: false,
    cardShadow: "none",
  });
  assert.equal(theme.cardRadius, "0px");
  assert.equal(theme.inputRadius, "0px");
  assert.equal(theme.inheritThemeFont, false);
  assert.equal(theme.cardShadow, "none");
  const css = buildThemeCss(theme);
  assert.equal(extractVar(css, "--approvefy-card-radius"), "0px");
  assert.equal(extractVar(css, "--approvefy-card-shadow"), "none");
});

test("accent emits focus-ring + btn-radius alias for base CSS consumers", () => {
  const theme = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    accentColor: "#112233",
    buttonRadius: "14px",
  });
  const css = buildThemeCss(theme);
  assert.equal(extractVar(css, "--approvefy-accent-color"), "#112233");
  assert.equal(extractVar(css, "--approvefy-button-radius"), "14px");
  assert.equal(extractVar(css, "--approvefy-btn-radius"), "14px");
  assert.match(extractVar(css, "--approvefy-focus-ring") || "", /rgba\(17,\s*34,\s*51/);
});

test("base CSS consumes merchant tokens (no slate hover; control-height 44px fallback)", () => {
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.doesNotMatch(css, /custom-next-btn\):hover:not\(:disabled\) \{ background: #1e293b/);
  assert.match(css, /filter:\s*brightness\(1\.08\)/);
  assert.match(css, /border-width:\s*var\(--approvefy-input-border-width,\s*1px\)/);
  assert.match(css, /box-shadow:\s*0 0 0 3px var\(--approvefy-focus-ring/);
  assert.match(
    css,
    /height:\s*var\(--approvefy-control-height,\s*var\(--approvefy-input-height,\s*44px\)\)/,
  );
  assert.doesNotMatch(css, /--approvefy-input-height,\s*36px\)/);
  assert.match(
    css,
    /custom-radio-item input\[type="radio"\]:checked[\s\S]*?var\(--approvefy-accent-color/,
  );
  assert.match(
    css,
    /custom-checkbox-item input\[type="checkbox"\]:checked[\s\S]*?var\(--approvefy-accent-color/,
  );
  /* Status card uses merchant card tokens rather than stripped chrome */
  assert.match(css, /\.approvefy-status-mode[\s\S]*?--approvefy-card-bg/);
});

test("shared preview/storefront CSS path keeps width, spacing, colours, buttons", () => {
  const theme = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    containerMaxWidth: "480px",
    spacingDensity: "compact",
    primaryButtonBg: "#0a7a3e",
    buttonStyle: "outline",
    buttonWidth: "auto",
    inputBorderStyle: "underline",
    inputBorderWidth: "2px",
  });
  const css = resolveStorefrontAppearanceCss(theme, "", "classic-minimal");
  assert.equal(extractVar(css, "--approvefy-form-max-width"), "480px");
  assert.equal(extractVar(css, "--approvefy-grid-gap"), "8px");
  assert.equal(extractVar(css, "--approvefy-primary-button-bg"), "#0a7a3e");
  assert.equal(extractVar(css, "--approvefy-input-radius"), "0px");
  assert.match(css, /width:\s*auto/);
  assert.match(css, /background:\s*transparent/);
  assert.match(css, /\[data-approvefy-registration-root\]/);
  assert.match(css, /\.custom-registration-form-el/);
});

test("discard contract: themeSettingsEqual detects appearance edits", () => {
  const saved = normalizeThemeSettings({ ...THEME_DEFAULTS, appearanceMode: "custom" });
  const draft = normalizeThemeSettings({ ...saved, accentColor: "#abcdef" });
  assert.equal(themeSettingsEqual(saved, saved), true);
  assert.equal(themeSettingsEqual(saved, draft), false);
});

test("shop-level appearance persistence path is AppSettings (documented isolation limit)", () => {
  const fb = read("app/routes/app.form-builder.tsx");
  assert.match(fb, /async function persistShopAppearance/);
  assert.match(fb, /prisma\.appSettings\.upsert/);
  assert.match(fb, /themeSettings:\s*themeForStore/);
  assert.match(fb, /discardChanges/);
  assert.match(fb, /themeSettingsEqual\(themeSettingsNorm, savedTheme\)/);
});

test("Liquid + JS parity hooks remain for card layout and theme CSS refresh", () => {
  const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
  assert.match(liquid, /data-approvefy-card-layout/);
  assert.match(liquid, /approvefy-card-layout--borderless/);
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /syncApprovefyCardLayout/);
  assert.match(js, /refreshThemeCssFromConfig/);
});
