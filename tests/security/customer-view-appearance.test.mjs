import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import postcss from "postcss";
import { loadTsModule } from "../lib/load-ts.mjs";

const css = fs.readFileSync("extensions/registration-form/assets/registration-form.css", "utf8");
const rules = postcss.parse(css);
const { buildThemeCss, normalizeThemeSettings } = await loadTsModule("app/lib/theme-settings.ts");
const { FORM_BUILDER_PREVIEW_RESPONSIVE_CSS } = await loadTsModule("app/lib/form-builder-preview-viewport.ts");

test("all experience headings and descriptions share the published Appearance tokens", () => {
  const titleClasses = [".approvefy-form-title", ".approvefy-login-panel__title", ".approvefy-status-panel__title", ".approvefy-account-panel__title", ".approvefy-verify-error__title"];
  const descClasses = [".approvefy-form-description", ".approvefy-login-panel__desc", ".approvefy-status-panel__body", ".approvefy-account-panel__status", ".approvefy-verify-error>p"];
  for (const [classes, size, color] of [
    [titleClasses, "--approvefy-title-font-size", "--approvefy-heading-color"],
    [descClasses, "--approvefy-desc-font-size", "--approvefy-secondary-text"],
  ]) {
    const matching = [];
    rules.walkRules(rule => {
      if (classes.every(name => rule.selector.replace(/\s+/g, "").includes(name))) matching.push(rule);
    });
    assert.ok(matching.some(rule => {
      const props = Object.fromEntries(rule.nodes.filter(n => n.type === "decl").map(n => [n.prop, n.value]));
      return props["font-size"]?.includes(size) && props.color?.includes(color) &&
        props["font-family"]?.includes("--approvefy-font-family") && props["text-align"] === "left";
    }), classes.join(", "));
  }
  for (const appearanceMode of ["theme_inherit", "custom"]) {
    const generated = buildThemeCss(normalizeThemeSettings({
      appearanceMode, headingColor: "#2b3791", formDescriptionColor: "#475569",
      formTitleFontSize: "31px", formDescriptionFontSize: "18px",
    }));
    assert.match(generated, /--approvefy-title-font-size: 31px;/);
    assert.match(generated, /--approvefy-desc-font-size: 18px;/);
    assert.match(generated, /--approvefy-heading-color:[^;]*#2b3791/);
    assert.match(generated, /--approvefy-secondary-text:[^;]*#475569/);
  }
});

test("mobile device preview removes the same card chrome without saving settings", () => {
  const rule = FORM_BUILDER_PREVIEW_RESPONSIVE_CSS.match(/\[data-fb-preview-mode="mobile"\] #custom-registration-container \{([^}]+)\}/)?.[1];
  assert.ok(rule);
  for (const decl of ["max-width: 100%", "padding: 0", "border: 0", "border-radius: 0", "box-shadow: none", "background: transparent"]) {
    assert.ok(rule.includes(decl + " !important;"), decl);
  }
});
