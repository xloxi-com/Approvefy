/**
 * Phase 13E12 — Five premium Appearance templates (schema-driven catalogue).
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
  APPEARANCE_TEMPLATES,
  DEFAULT_APPEARANCE_TEMPLATE_ID,
  LEGACY_APPEARANCE_TEMPLATE_ALIASES,
  getAppearanceTemplateId,
  getAppearanceTemplate,
  appendAppearanceTemplateCss,
} = await loadTsModule("app/lib/appearance-templates.ts");
const { resolveStorefrontAppearanceCss } = await loadTsModule("app/lib/storefront-appearance-css.ts");
const { buildThemeCss } = await loadTsModule("app/lib/theme-settings.ts");

function extractVar(css, name) {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*([^;]+);`);
  const m = css.match(re);
  return m ? m[1].trim() : null;
}

const EXPECTED_IDS = [
  "classic-minimal",
  "modern-slate",
  "business-blue",
  "soft-neutral",
  "forest-studio",
];

test("premium templates: catalogue is exactly five selectable ids", () => {
  assert.equal(APPEARANCE_TEMPLATES.length, 5);
  assert.deepEqual(
    APPEARANCE_TEMPLATES.map((t) => t.id),
    EXPECTED_IDS,
  );
  assert.equal(DEFAULT_APPEARANCE_TEMPLATE_ID, "classic-minimal");
  assert.equal(getAppearanceTemplateId(undefined), "classic-minimal");
  assert.equal(getAppearanceTemplateId(""), "classic-minimal");
  assert.equal(getAppearanceTemplateId("not-a-template"), "classic-minimal");
});

test("premium templates: labels match product names", () => {
  const byId = Object.fromEntries(APPEARANCE_TEMPLATES.map((t) => [t.id, t.label]));
  assert.equal(byId["classic-minimal"], "Classic Minimal");
  assert.equal(byId["modern-slate"], "Modern Slate");
  assert.equal(byId["business-blue"], "Business Blue");
  assert.equal(byId["soft-neutral"], "Soft Neutral");
  assert.equal(byId["forest-studio"], "Forest Studio");
});

test("premium templates: shared professional layout contract", () => {
  for (const tpl of APPEARANCE_TEMPLATES) {
    const theme = tpl.theme;
    assert.equal(theme.appearanceMode, "custom", tpl.id);
    assert.equal(theme.spacingDensity, "comfortable", tpl.id);
    assert.equal(theme.inputHeight, "44px", tpl.id);
    assert.equal(theme.buttonHeight, "44px", tpl.id);
    assert.equal(theme.cardPadding, "32px", tpl.id);
    assert.equal(theme.inputRadius, "8px", tpl.id);
    assert.equal(theme.buttonRadius, "8px", tpl.id);
    assert.equal(theme.cardRadius, "12px", tpl.id);
    assert.equal(theme.cardShadow, "soft", tpl.id);
    assert.equal(theme.cardLayout, "card", tpl.id);
    assert.equal((tpl.extraCss || "").trim(), "", tpl.id);

    const css = resolveStorefrontAppearanceCss(theme, "", tpl.id);
    assert.equal(extractVar(css, "--approvefy-input-height"), "44px", tpl.id);
    assert.equal(extractVar(css, "--approvefy-control-height"), "44px", tpl.id);
    assert.equal(extractVar(css, "--approvefy-button-height"), "44px", tpl.id);
    assert.equal(extractVar(css, "--approvefy-card-padding"), "32px", tpl.id);
    assert.equal(extractVar(css, "--approvefy-field-stack-gap"), "16px", tpl.id);
    assert.equal(extractVar(css, "--approvefy-card-bg"), theme.cardBg, tpl.id);
    assert.equal(extractVar(css, "--approvefy-primary-button-bg"), theme.primaryButtonBg, tpl.id);
  }
  const src = read("app/lib/appearance-templates.ts");
  assert.doesNotMatch(src, /linear-gradient|radial-gradient|backdrop-filter|999px/i);
});

test("premium templates: palette signatures stay distinct and minimal", () => {
  const classic = getAppearanceTemplate("classic-minimal").theme;
  assert.equal(classic.cardBg, "#ffffff");
  assert.equal(classic.primaryButtonBg, "#111827");
  assert.equal(classic.inputBorder, "#e5e7eb");

  const slate = getAppearanceTemplate("modern-slate").theme;
  assert.equal(slate.cardBg, "#f8fafc");
  assert.equal(slate.primaryButtonBg, "#475569");

  const blue = getAppearanceTemplate("business-blue").theme;
  assert.equal(blue.cardBg, "#ffffff");
  assert.equal(blue.primaryButtonBg, "#1d4ed8");
  assert.equal(blue.headingColor, "#0f172a");

  const soft = getAppearanceTemplate("soft-neutral").theme;
  assert.equal(soft.cardBg, "#faf8f5");
  assert.equal(soft.primaryButtonBg, "#57534e");

  const forest = getAppearanceTemplate("forest-studio").theme;
  assert.equal(forest.cardBg, "#f4f7f4");
  assert.equal(forest.primaryButtonBg, "#166534");
  assert.equal(forest.headingColor, "#14532d");

  const bgs = new Set(APPEARANCE_TEMPLATES.map((t) => `${t.theme.cardBg}|${t.theme.primaryButtonBg}`));
  assert.equal(bgs.size, 5);
});

test("premium templates: legacy ids remap; old catalogue removed from selectable list", () => {
  assert.equal(Object.keys(LEGACY_APPEARANCE_TEMPLATE_ALIASES).length, 10);
  assert.equal(getAppearanceTemplateId("clean"), "classic-minimal");
  assert.equal(getAppearanceTemplateId("ocean"), "business-blue");
  assert.equal(getAppearanceTemplateId("emerald"), "forest-studio");
  assert.equal(getAppearanceTemplateId("sand"), "soft-neutral");
  assert.equal(getAppearanceTemplateId("aurora"), "modern-slate");

  const src = read("app/lib/appearance-templates.ts");
  for (const id of ["aurora", "midnight", "sand", "ocean", "blush", "graphite", "emerald", "violet", "neo"]) {
    assert.doesNotMatch(src, new RegExp(`id:\\s*"${id}"`));
  }
  assert.doesNotMatch(src, /id:\s*"clean"/);
});

test("premium templates: appendAppearanceTemplateCss is a no-op without extraCss", () => {
  const base = buildThemeCss(getAppearanceTemplate("classic-minimal").theme);
  const out = appendAppearanceTemplateCss(base, "classic-minimal");
  assert.equal(out, base);
});

test("premium templates: FormAppearancePanel still uses native s-select over catalogue", () => {
  const panel = read("app/components/FormAppearancePanel.tsx");
  assert.match(panel, /<s-select[\s\S]*?id="fb-appearance-template"/);
  assert.match(panel, /APPEARANCE_TEMPLATES\.map/);
  assert.match(panel, /onTemplateSelect/);
  assert.match(panel, /setThemeSettings\(\{[\s\S]*?\.\.\.tpl\.theme/);
  assert.match(panel, /setCustomCss\(""\)/);
});
