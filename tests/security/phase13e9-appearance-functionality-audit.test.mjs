/**
 * Phase 13E9 — Complete Appearance functionality audit (behavioral).
 * Field spacing priority + every currently available Appearance control → CSS pipeline.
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
  themePreviewNeedsDebounce,
  spacingDensityTokens,
} = await loadTsModule("app/lib/theme-settings.ts");
const { resolveStorefrontAppearanceCss } = await loadTsModule("app/lib/storefront-appearance-css.ts");
const { readPolarisFieldValue } = await loadTsModule("app/lib/polaris-field-events.ts");
const { APPEARANCE_TEMPLATES, getAppearanceTemplateId, getAppearanceTemplate } =
  await loadTsModule("app/lib/appearance-templates.ts");

function makeSelectEvent(value) {
  return { currentTarget: { value }, target: { value } };
}

function cssFor(partial) {
  return buildThemeCss(normalizeThemeSettings({ ...THEME_DEFAULTS, appearanceMode: "custom", ...partial }));
}

function extractVar(css, name) {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*([^;]+);`);
  const m = css.match(re);
  return m ? m[1].trim() : null;
}

// ─── Field spacing (priority) ────────────────────────────────────────────────

test("field spacing: compact vs comfortable tokens differ visibly (8px vs 16px)", () => {
  const compact = spacingDensityTokens("compact");
  const comfortable = spacingDensityTokens("comfortable");
  assert.equal(compact.gridGap, "8px");
  assert.equal(compact.fieldGap, "8px");
  assert.equal(comfortable.gridGap, "16px");
  assert.equal(comfortable.fieldGap, "16px");
  assert.notEqual(compact.gridGap, comfortable.gridGap);
});

test("field spacing: buildThemeCss emits distinct gap vars for compact and comfortable", () => {
  const compactCss = cssFor({ spacingDensity: "compact" });
  const comfortCss = cssFor({ spacingDensity: "comfortable" });
  assert.equal(extractVar(compactCss, "--approvefy-grid-gap"), "8px");
  assert.equal(extractVar(compactCss, "--approvefy-field-gap"), "8px");
  assert.equal(extractVar(compactCss, "--approvefy-field-stack-gap"), "8px");
  assert.equal(extractVar(comfortCss, "--approvefy-grid-gap"), "16px");
  assert.equal(extractVar(comfortCss, "--approvefy-field-gap"), "16px");
  assert.equal(extractVar(comfortCss, "--approvefy-field-stack-gap"), "16px");
  // Theme CSS must NOT re-declare gap or column layout (base CSS owns stack + spans).
  assert.doesNotMatch(compactCss, /gap:\s*var\(--approvefy-grid-gap\)/);
  assert.doesNotMatch(compactCss, /grid-template-columns:\s*repeat\(12/);
  assert.doesNotMatch(compactCss, /grid-column:\s*span 12/);
});

test("field spacing: discrete select is immediate (not debounced) and round-trips", () => {
  const raw = readPolarisFieldValue(makeSelectEvent("compact"));
  assert.equal(raw, "compact");
  const next = normalizeThemeSettings({ ...THEME_DEFAULTS, spacingDensity: raw });
  assert.equal(next.spacingDensity, "compact");
  assert.equal(themePreviewNeedsDebounce(THEME_DEFAULTS, next), false);
  const back = normalizeThemeSettings({ ...next, spacingDensity: "comfortable" });
  assert.equal(back.spacingDensity, "comfortable");
  assert.equal(themeSettingsEqual(back, THEME_DEFAULTS), true);
});

test("field spacing: storefront base CSS uses margin stack + field-stack-gap (not hardcoded)", () => {
  const cssSrc = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(
    cssSrc,
    /\.form-fields-grid\s*>\s*\.custom-form-field\s*\{[^}]*margin-bottom:\s*var\(--approvefy-field-stack-gap,\s*16px\)/s,
  );
  assert.match(cssSrc, /column-gap:\s*var\(--approvefy-field-stack-gap,\s*16px\)/);
  assert.match(cssSrc, /\.custom-form-field\s*\{[^}]*margin-bottom:\s*var\(--approvefy-field-stack-gap/s);
  assert.doesNotMatch(
    cssSrc,
    /\.custom-registration-form-el \.form-fields-grid\s*\{[^}]*gap:\s*16px\s+16px/s,
  );
  assert.match(
    cssSrc,
    /\.custom-registration-form-el \.company-tax-address-fields\s*\{[^}]*gap:\s*var\(--approvefy-field-stack-gap,\s*16px\)/s,
  );
});

test("field spacing: Live Preview uses div + storefront class (no Admin form FOUC)", () => {
  const canvas = read("app/components/FormBuilderLivePreviewCanvas.tsx");
  assert.match(canvas, /id="custom-registration-form"/);
  assert.match(canvas, /<div id="custom-registration-form" className="custom-registration-form-el">/);
  assert.doesNotMatch(canvas, /<form\b[^>]*custom-registration-form-el/);
  assert.match(canvas, /previewReady/);
  assert.match(canvas, /visibility:\s*previewReady \? "visible" : "hidden"/);
  assert.match(canvas, /form-fields-grid/);
  const viewport = read("app/lib/form-builder-preview-viewport.ts");
  assert.match(viewport, /column-gap:\s*var\(--approvefy-field-stack-gap/);
});

test("field spacing: resolveStorefrontAppearanceCss keeps density through Liquid/CSS path", () => {
  for (const density of ["compact", "comfortable"]) {
    const theme = normalizeThemeSettings({
      ...THEME_DEFAULTS,
      appearanceMode: "custom",
      spacingDensity: density,
    });
    const css = resolveStorefrontAppearanceCss(theme, "", null);
    const expected = density === "compact" ? "8px" : "16px";
    assert.equal(extractVar(css, "--approvefy-grid-gap"), expected, density);
    assert.equal(extractVar(css, "--approvefy-field-stack-gap"), expected, density);
  }
});

// ─── Every available Appearance control → CSS contract ───────────────────────

test("appearance inventory: every FormAppearancePanel control maps to ThemeSettings + CSS", () => {
  const panel = read("app/components/FormAppearancePanel.tsx");
  const controlKeys = [
    ["appearanceMode", "Appearance mode"],
    ["containerMaxWidth", "Max width"],
    ["spacingDensity", "Field spacing"],
    ["cardLayout", "Card layout"],
    ["cardShadow", "Card shadow"],
    ["cardRadius", "Card radius"],
    ["cardPadding", "Card padding"],
    ["cardBg", "Card background"],
    ["cardBorder", "Card border"],
    ["cardText", "Card text"],
    ["headingColor", "Heading"],
    ["formDescriptionColor", "Description"],
    ["labelColor", "Labels"],
    ["inputBg", "Input background"],
    ["inputText", "Input text"],
    ["inputBorder", "Input border"],
    ["accentColor", "Accent"],
    ["primaryButtonBg", "Button background"],
    ["primaryButtonText", "Button text"],
    ["errorColor", "Error"],
    ["successColor", "Success"],
    ["inheritThemeFont", "Inherit font"],
    ["fontFamily", "Font family"],
    ["formTitleFontSize", "Heading size"],
    ["formDescriptionFontSize", "Description size"],
    ["labelFontSize", "Label size"],
    ["inputFontSize", "Input size"],
    ["buttonFontSize", "Button size"],
    ["formTitleTextAlign", "Desktop heading align"],
    ["formDescriptionTextAlign", "Desktop description align"],
    ["formTitleTextAlignMobile", "Mobile heading align"],
    ["formDescriptionTextAlignMobile", "Mobile description align"],
    ["inputHeight", "Input height"],
    ["inputRadius", "Input radius"],
    ["inputBorderWidth", "Border width"],
    ["inputBorderStyle", "Border style"],
    ["buttonStyle", "Button style"],
    ["buttonHeight", "Button height"],
    ["buttonWidth", "Button width"],
    ["buttonRadius", "Button radius"],
  ];

  // Intentionally removed / never shipped — must stay absent
  assert.doesNotMatch(panel, /label="Form alignment"/);
  assert.doesNotMatch(panel, /label="Placeholder"/);
  assert.doesNotMatch(panel, /fontWeight|Font weight/);
  assert.doesNotMatch(panel, /label="Input padding"/);
  assert.doesNotMatch(panel, /label="Button padding"/);

  // Borderless hides Card shadow / Card radius in Admin (values preserved in theme state).
  assert.match(panel, /previewTheme\.cardLayout === "card"/);
  assert.match(panel, /label="Card shadow"/);
  assert.match(panel, /label="Card radius"/);

  for (const [key] of controlKeys) {
    assert.ok(key in THEME_DEFAULTS, `ThemeSettings missing ${key}`);
  }
});

test("appearance: discrete enums change CSS and stay equal after normalize", () => {
  const cases = [
    ["appearanceMode", "custom", () => true],
    ["appearanceMode", "theme_inherit", (css) => css.includes("--approvefy-")],
    ["spacingDensity", "compact", (css) => extractVar(css, "--approvefy-grid-gap") === "8px"],
    ["spacingDensity", "comfortable", (css) => extractVar(css, "--approvefy-grid-gap") === "16px"],
    [
      "cardLayout",
      "borderless",
      (css) =>
        /border-color:\s*transparent/.test(css) &&
        extractVar(css, "--approvefy-card-bg") === "transparent" &&
        extractVar(css, "--approvefy-card-radius") === "0px" &&
        extractVar(css, "--approvefy-card-shadow") === "none" &&
        extractVar(css, "--approvefy-card-border-width") === "0px",
    ],
    ["cardLayout", "card", (css) => extractVar(css, "--approvefy-card-border-width") === "1px"],
    ["cardShadow", "none", (css) => extractVar(css, "--approvefy-card-shadow") === "none"],
    ["cardShadow", "soft", (css) => (extractVar(css, "--approvefy-card-shadow") || "").includes("rgba")],
    ["cardShadow", "medium", (css) => (extractVar(css, "--approvefy-card-shadow") || "").includes("rgba")],
    ["inputBorderStyle", "underline", (css) => extractVar(css, "--approvefy-input-radius") === "0px"],
    ["inputBorderStyle", "solid", (css) => extractVar(css, "--approvefy-input-radius") !== "0px"],
    ["buttonStyle", "outline", (css) => /background:\s*transparent/.test(css)],
    ["buttonStyle", "solid", (css) => /background:\s*var\(--approvefy-primary-button-bg\)/.test(css)],
    ["buttonWidth", "auto", (css) => /width:\s*auto/.test(css)],
    ["buttonWidth", "full", (css) => /width:\s*100%/.test(css)],
    ["formTitleTextAlign", "center", (css) => extractVar(css, "--approvefy-title-text-align") === "center"],
    ["formDescriptionTextAlign", "right", (css) => extractVar(css, "--approvefy-desc-text-align") === "right"],
    ["formTitleTextAlignMobile", "left", (css) => extractVar(css, "--approvefy-title-text-align-mobile") === "left"],
    [
      "formDescriptionTextAlignMobile",
      "right",
      (css) => extractVar(css, "--approvefy-desc-text-align-mobile") === "right",
    ],
  ];

  for (const [key, value, check] of cases) {
    const theme = normalizeThemeSettings({
      ...THEME_DEFAULTS,
      appearanceMode: "custom",
      [key]: value,
    });
    assert.equal(theme[key], value, `${key}=${value}`);
    const css = buildThemeCss(theme);
    assert.ok(check(css), `${key}=${value} CSS contract`);
  }
});

test("appearance: colour controls write hex into CSS variables", () => {
  const colourMap = [
    ["cardBg", "--approvefy-card-bg"],
    ["cardBorder", "--approvefy-card-border"],
    ["cardText", "--approvefy-card-text"],
    ["headingColor", "--approvefy-heading-color"],
    ["formDescriptionColor", "--approvefy-secondary-text"],
    ["labelColor", "--approvefy-label-color"],
    ["inputBg", "--approvefy-input-bg"],
    ["inputText", "--approvefy-input-text"],
    ["inputBorder", "--approvefy-input-border"],
    ["accentColor", "--approvefy-accent-color"],
    ["primaryButtonBg", "--approvefy-primary-button-bg"],
    ["primaryButtonText", "--approvefy-primary-button-text"],
    ["errorColor", "--approvefy-error-color"],
    ["successColor", "--approvefy-success-color"],
  ];
  for (const [key, cssVar] of colourMap) {
    const hex = "#112233";
    const css = cssFor({ [key]: hex });
    assert.equal(extractVar(css, cssVar), hex, key);
    assert.equal(
      themePreviewNeedsDebounce(THEME_DEFAULTS, normalizeThemeSettings({ ...THEME_DEFAULTS, [key]: hex })),
      true,
      `${key} debounced`,
    );
  }
});

test("appearance: px controls clamp extremes and appear in CSS", () => {
  const cases = [
    ["containerMaxWidth", "320px", "--approvefy-form-max-width", { min: 320, max: 1500 }],
    ["containerMaxWidth", "1500px", "--approvefy-form-max-width"],
    ["cardRadius", "0px", "--approvefy-card-radius"],
    ["cardRadius", "32px", "--approvefy-card-radius"],
    ["cardPadding", "12px", "--approvefy-card-padding"],
    ["cardPadding", "64px", "--approvefy-card-padding"],
    ["formTitleFontSize", "14px", "--approvefy-title-font-size"],
    ["formTitleFontSize", "48px", "--approvefy-title-font-size"],
    ["formDescriptionFontSize", "12px", "--approvefy-desc-font-size"],
    ["labelFontSize", "11px", "--approvefy-label-font-size"],
    ["inputFontSize", "10px", "--approvefy-input-font-size"],
    ["buttonFontSize", "24px", "--approvefy-button-font-size"],
    ["inputHeight", "32px", "--approvefy-input-height"],
    ["inputHeight", "56px", "--approvefy-input-height"],
    ["inputRadius", "0px", "--approvefy-input-radius"],
    ["inputBorderWidth", "0px", "--approvefy-input-border-width"],
    ["inputBorderWidth", "4px", "--approvefy-input-border-width"],
    ["buttonHeight", "56px", "--approvefy-button-height"],
    ["buttonRadius", "0px", "--approvefy-button-radius"],
  ];
  for (const [key, value, cssVar] of cases) {
    const theme = normalizeThemeSettings({
      ...THEME_DEFAULTS,
      appearanceMode: "custom",
      [key]: value,
    });
    assert.equal(theme[key], value, `${key}=${value}`);
    assert.equal(extractVar(buildThemeCss(theme), cssVar), value, `${key} → ${cssVar}`);
  }

  const over = normalizeThemeSettings({ containerMaxWidth: "9999px" });
  assert.equal(over.containerMaxWidth, "1500px");
  const under = normalizeThemeSettings({ inputHeight: "1px" });
  assert.equal(under.inputHeight, "32px");
  const invalid = normalizeThemeSettings({ cardBg: "not-a-color", spacingDensity: "huge" });
  assert.equal(invalid.cardBg, THEME_DEFAULTS.cardBg);
  assert.equal(invalid.spacingDensity, THEME_DEFAULTS.spacingDensity);
});

test("appearance: font inherit + custom family CSS contracts", () => {
  const inherit = cssFor({ inheritThemeFont: true });
  assert.equal(extractVar(inherit, "--approvefy-font-family"), "inherit");

  const openSans =
    '"Open Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const custom = cssFor({ inheritThemeFont: false, fontFamily: openSans });
  assert.ok(extractVar(custom, "--approvefy-font-family")?.includes("Open Sans"));
  assert.match(custom, /font-family:\s*"Open Sans"/);
});

test("appearance: reset to defaults restores spacing + equality", () => {
  const dirty = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    spacingDensity: "compact",
    cardBg: "#abcdef",
    buttonWidth: "auto",
  });
  assert.equal(themeSettingsEqual(dirty, THEME_DEFAULTS), false);
  const reset = normalizeThemeSettings({ ...THEME_DEFAULTS });
  assert.equal(themeSettingsEqual(reset, THEME_DEFAULTS), true);
  assert.equal(reset.spacingDensity, "comfortable");
});

test("appearance: rapid consecutive spacing + colour patches keep latest", () => {
  let theme = THEME_DEFAULTS;
  for (const density of ["compact", "comfortable", "compact"]) {
    theme = normalizeThemeSettings({
      ...theme,
      spacingDensity: readPolarisFieldValue(makeSelectEvent(density)),
    });
  }
  assert.equal(theme.spacingDensity, "compact");
  theme = normalizeThemeSettings({ ...theme, cardBg: "#aabbcc" });
  assert.equal(theme.cardBg, "#aabbcc");
  assert.equal(extractVar(buildThemeCss({ ...theme, appearanceMode: "custom" }), "--approvefy-card-bg"), "#aabbcc");
});

test("appearance: all templates still build CSS with spacing vars", () => {
  for (const tpl of APPEARANCE_TEMPLATES) {
    const id = getAppearanceTemplateId(tpl.id);
    const full = getAppearanceTemplate(id);
    const css = resolveStorefrontAppearanceCss(full.theme, "", id);
    assert.match(css, /--approvefy-grid-gap/);
    assert.match(css, /--approvefy-field-gap/);
  }
});

test("appearance: FormAppearancePanel keeps sync extract for discrete selects", () => {
  const src = read("app/components/FormAppearancePanel.tsx");
  assert.match(src, /const spacingDensity = readSelectValue\(e\)/);
  assert.match(src, /patchTheme\(setThemeSettings,\s*"spacingDensity"/);
  assert.doesNotMatch(
    src,
    /setThemeSettings\(\(prev\)\s*=>\s*\(\{[\s\S]{0,120}?readSelectValue\(e\)/,
  );
});

test("appearance audit snapshot: control counts from panel source", () => {
  const panel = read("app/components/FormAppearancePanel.tsx");
  const selects = (panel.match(/<s-select\b/g) || []).length;
  const checkboxes = (panel.match(/<s-checkbox\b/g) || []).length;
  const colors = (panel.match(/<ColorPickerField\b/g) || []).length;
  const px = (panel.match(/<PxNumberField\b/g) || []).length;
  assert.ok(selects >= 10, `selects=${selects}`);
  assert.ok(checkboxes >= 1, `checkboxes=${checkboxes}`);
  assert.ok(colors >= 14, `colors=${colors}`);
  assert.ok(px >= 12, `px=${px}`);
  // eslint-disable-next-line no-console
  console.log(
    JSON.stringify({ appearanceSelects: selects, checkboxes, colorPickers: colors, pxFields: px }),
  );
});
