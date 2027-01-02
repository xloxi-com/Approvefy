import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();
const { normalizeThemeSettings, buildThemeCss } = await loadTsModule("app/lib/theme-settings.ts");
const MOBILE_MIN = "font-size: max(16px, var(--approvefy-input-font-size))";

for (const appearanceMode of ["custom", "theme_inherit"]) {
  test(`buildThemeCss (${appearanceMode}) keeps focused text controls at >= 16px on phones`, () => {
    const css = buildThemeCss(normalizeThemeSettings({ appearanceMode, inputFontSize: "14px" }));
    const media = css.lastIndexOf("@media (max-width: 640px)");
    assert.ok(media > 0, "mobile input rule missing");
    const block = css.slice(media);
    assert.ok(block.includes(MOBILE_MIN), "mobile rule must floor at 16px without discarding larger merchant sizes");
    assert.ok(!block.includes("!important"));
    for (const sel of [
      '#custom-registration-container .custom-form-field :is(input:not([type="radio"]):not([type="checkbox"]), select, textarea)',
      '#custom-registration-form .custom-form-field :is(input:not([type="radio"]):not([type="checkbox"]), select, textarea)',
      '[id^="custom-registration-form-"] .custom-form-field :is(',
      ".custom-registration-form-el .custom-country-select-trigger",
    ]) {
      assert.ok(block.includes(sel), `mobile rule must cover ${sel}`);
    }
    const desktopInputRule = css.indexOf("font-size: var(--approvefy-input-font-size);");
    assert.ok(desktopInputRule > 0 && desktopInputRule < media, "mobile rule must follow the desktop input rule to win ties");
  });
}

test("storefront stylesheet mobile input rule ties the base input rule's specificity", () => {
  const css = fs.readFileSync(
    path.join(root, "extensions-src/registration-form/styles/registration-form.css"),
    "utf8",
  );
  const baseSelector =
    '.custom-form-field :is(input:not([type="radio"]):not([type="checkbox"]):not(.custom-dropdown-search), select';
  const base = css.indexOf(baseSelector);
  const media = css.indexOf("@media (max-width: 640px)");
  assert.ok(base > 0 && media > base);
  const block = css.slice(media, css.indexOf("@media (prefers-reduced-motion", media));
  assert.ok(block.includes(baseSelector), "a weaker selector loses to the base rule and leaves inputs < 16px");
  assert.ok(block.includes("font-size: max(16px, var(--approvefy-input-font-size, 14px))"));
  assert.ok(block.includes(".custom-form-field .custom-dropdown-search"));
});
