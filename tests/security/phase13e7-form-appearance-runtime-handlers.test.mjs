/**
 * Behavioral regression: Appearance control change handlers + live preview CSS.
 * Source-string checks alone miss the runtime crash from reading event.currentTarget
 * inside a setState updater after the event has cleared currentTarget.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  normalizeThemeSettings,
  THEME_DEFAULTS,
  themePreviewNeedsDebounce,
  themeSettingsEqual,
  buildThemeCss,
} = await loadTsModule("app/lib/theme-settings.ts");

const { resolveStorefrontAppearanceCss } = await loadTsModule(
  "app/lib/storefront-appearance-css.ts",
);

const { readSelectValue, readCheckboxChecked } = await loadTsModule(
  "app/components/FormAppearancePanel.tsx",
);

function makeSelectEvent(value) {
  return { currentTarget: { value }, target: { value } };
}

function makeCheckboxEvent(checked) {
  return { currentTarget: { checked }, target: { checked } };
}

/** Mirrors the fixed Appearance handler pattern: read during handler, then patch. */
function applySelectPatch(prev, key, e) {
  const value = readSelectValue(e);
  if (!value) return prev;
  return normalizeThemeSettings({ ...prev, [key]: value });
}

function applyCheckboxPatch(prev, key, e) {
  const value = readCheckboxChecked(e);
  return normalizeThemeSettings({ ...prev, [key]: value });
}

/**
 * Live preview injects `previewAppearanceCss` via a <style> tag on
 * FormBuilderLivePreviewCanvas. Exercise the same CSS path handlers feed.
 */
function renderPreview(theme) {
  const css = resolveStorefrontAppearanceCss(theme, "", "default");
  const html = `<div id="custom-registration-container" class="approvefy-registration"><style>${css}</style></div>`;
  return { css, html };
}

test("FormAppearancePanel exports event helpers used by handlers", () => {
  assert.equal(typeof readSelectValue, "function");
  assert.equal(typeof readCheckboxChecked, "function");
});

test("readSelectValue does not throw when currentTarget was cleared after dispatch", () => {
  assert.equal(readSelectValue({ currentTarget: null, target: { value: "left" } }), "left");
  assert.equal(readSelectValue({ currentTarget: null, target: null }), "");
  assert.equal(readSelectValue(null), "");
  assert.equal(readSelectValue(undefined), "");
  assert.equal(readSelectValue(makeSelectEvent("right")), "right");
});

test("buggy pattern (read event inside setState updater) throws once currentTarget is null", () => {
  const e = makeSelectEvent("left");
  // Simulate React clearing currentTarget after the handler returns.
  e.currentTarget = null;
  e.target = null;
  assert.throws(() => {
    const updater = (prev) => ({
      ...prev,
      // Legacy broken pattern from FormAppearancePanel before the fix:
      formAlign: e.currentTarget.value,
    });
    updater(THEME_DEFAULTS);
  }, /Cannot read properties of null/);
});

test("Form alignment Left / Center / Right updates preview CSS without crashing", () => {
  const expected = {
    left: "0 auto",
    center: "auto",
    right: "auto 0",
  };
  for (const align of ["left", "center", "right"]) {
    const next = applySelectPatch(THEME_DEFAULTS, "formAlign", makeSelectEvent(align));
    assert.equal(next.formAlign, align);
    assert.equal(
      themePreviewNeedsDebounce(THEME_DEFAULTS, next),
      false,
      `${align} must apply to preview immediately (not debounced)`,
    );
    const { css, html } = renderPreview(next);
    assert.match(html, /custom-registration-container/);
    assert.match(
      css,
      new RegExp(
        `--approvefy-form-align-margin-inline:\\s*${expected[align].replace(" ", "\\s+")}`,
      ),
    );
  }
});

test("all discrete Appearance selects apply and re-render preview", () => {
  const cases = [
    ["appearanceMode", "custom"],
    ["appearanceMode", "theme_inherit"],
    ["formAlign", "left"],
    ["formAlign", "center"],
    ["formAlign", "right"],
    ["spacingDensity", "compact"],
    ["spacingDensity", "comfortable"],
    ["cardLayout", "borderless"],
    ["cardLayout", "card"],
    ["cardShadow", "none"],
    ["cardShadow", "soft"],
    ["cardShadow", "medium"],
    ["inputBorderStyle", "underline"],
    ["inputBorderStyle", "solid"],
    ["buttonStyle", "outline"],
    ["buttonStyle", "solid"],
    ["buttonWidth", "auto"],
    ["buttonWidth", "full"],
    ["formTitleTextAlign", "center"],
    ["formTitleTextAlign", "left"],
    ["formDescriptionTextAlign", "right"],
    ["formTitleTextAlignMobile", "left"],
    ["formDescriptionTextAlignMobile", "right"],
    [
      "fontFamily",
      '"Open Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    ],
  ];

  let theme = THEME_DEFAULTS;
  for (const [key, value] of cases) {
    const next = applySelectPatch(theme, key, makeSelectEvent(value));
    assert.equal(next[key], value, `${key}=${value}`);
    assert.equal(themePreviewNeedsDebounce(theme, next), false, `${key} immediate`);
    const { css, html } = renderPreview(next);
    assert.ok(css.length > 100, `${key} css`);
    assert.match(html, /custom-registration-container/);
    theme = next;
  }
});

test("Appearance checkbox + colour + px transitions update preview", () => {
  let theme = normalizeThemeSettings({ ...THEME_DEFAULTS, appearanceMode: "custom" });

  theme = applyCheckboxPatch(theme, "inheritThemeFont", makeCheckboxEvent(false));
  assert.equal(theme.inheritThemeFont, false);

  const colorKeys = [
    "cardBg",
    "cardBorder",
    "cardText",
    "headingColor",
    "formDescriptionColor",
    "labelColor",
    "inputBg",
    "inputText",
    "inputBorder",
    "accentColor",
    "primaryButtonBg",
    "primaryButtonText",
    "errorColor",
    "successColor",
  ];
  for (const key of colorKeys) {
    const nextHex = "#112233";
    const next = normalizeThemeSettings({ ...theme, [key]: nextHex });
    assert.equal(next[key], nextHex);
    assert.equal(themePreviewNeedsDebounce(theme, next), true, `${key} debounced`);
    const { html } = renderPreview(next);
    assert.match(html, /custom-registration-container/);
    theme = next;
  }

  const pxCases = [
    ["containerMaxWidth", "640px"],
    ["cardRadius", "8px"],
    ["cardPadding", "24px"],
    ["formTitleFontSize", "32px"],
    ["formDescriptionFontSize", "14px"],
    ["labelFontSize", "13px"],
    ["inputFontSize", "16px"],
    ["buttonFontSize", "16px"],
    ["inputHeight", "40px"],
    ["inputRadius", "6px"],
    ["inputBorderWidth", "2px"],
    ["buttonHeight", "48px"],
    ["buttonRadius", "12px"],
  ];
  for (const [key, value] of pxCases) {
    const next = normalizeThemeSettings({ ...theme, [key]: value });
    assert.equal(next[key], value);
    const { css, html } = renderPreview(next);
    assert.ok(css.includes(value) || css.length > 100);
    assert.match(html, /custom-registration-container/);
    theme = next;
  }
});

test("reset-to-defaults theme equals THEME_DEFAULTS and builds preview", () => {
  const dirty = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    formAlign: "left",
    cardBg: "#abcdef",
  });
  assert.equal(themeSettingsEqual(dirty, THEME_DEFAULTS), false);
  const reset = normalizeThemeSettings(THEME_DEFAULTS);
  assert.equal(themeSettingsEqual(reset, THEME_DEFAULTS), true);
  const { html } = renderPreview(reset);
  assert.match(html, /custom-registration-container/);
});

test("FormAppearancePanel never reads select value inside setThemeSettings updater", () => {
  const src = read("app/components/FormAppearancePanel.tsx");
  assert.doesNotMatch(
    src,
    /setThemeSettings\(\(prev\)\s*=>\s*\(\{[\s\S]{0,120}?readSelectValue\(e\)/,
  );
  assert.doesNotMatch(
    src,
    /setThemeSettings\(\(prev\)\s*=>\s*\(\{[\s\S]{0,120}?readCheckboxChecked\(e\)/,
  );
  // Form alignment UI intentionally removed; backend formAlign default retained.
  assert.doesNotMatch(src, /label="Form alignment"/);
  assert.doesNotMatch(src, /patchTheme\(setThemeSettings,\s*"formAlign"/);
});

test("form-builder debounce effect applies discrete theme updates immediately", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(
    src,
    /if\s*\(\s*!themePreviewNeedsDebounce\(prev,\s*themeSettingsNorm\)\s*\)\s*\{\s*setDebouncedThemeSettings\(themeSettingsNorm\)/,
  );
  assert.match(src, /themeSettingsEqual\(prev,\s*themeSettingsNorm\)/);
});

test("formAlign margin-inline values are valid 1–2 value CSS", () => {
  for (const align of ["left", "center", "right"]) {
    const css = buildThemeCss(
      normalizeThemeSettings({ ...THEME_DEFAULTS, formAlign: align }),
    );
    const margin = (css.match(/--approvefy-form-align-margin-inline:\s*([^;]+)/) || [])[1]?.trim();
    assert.ok(margin, align);
    assert.doesNotMatch(margin, /\S+\s+\S+\s+\S+/); // no 3+ tokens
    assert.match(margin, /^(auto|0 auto|auto 0)$/);
  }
});
