import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SRC_PATH = path.join(REPO_ROOT, "app", "components", "FormBuilderLivePreviewField.tsx");

function readPreviewCss() {
  const src = fs.readFileSync(SRC_PATH, "utf8");
  const match = src.match(/export const PREVIEW_PHONE_CSS = `([\s\S]*?)`;/);
  assert.ok(match, "Expected exported PREVIEW_PHONE_CSS template in FormBuilderLivePreviewField.tsx");
  return { src, css: match[1] };
}

test("1. Form Builder phone preview injects scoped unified phone stylesheet", () => {
  const { src } = readPreviewCss();
  assert.match(src, /custom-phone-field approvefy-preview-phone/);
  assert.match(src, /<style dangerouslySetInnerHTML=\{\{ __html: PREVIEW_PHONE_CSS \}\} \/>/);
  assert.match(src, /custom-phone-country-face/);
  assert.match(src, /custom-phone-country-select/);
  assert.match(src, /data-approvefy-phone-dial-display|custom-phone-country-dial/);
});

test("2. Every preview phone selector rule is scoped to .approvefy-preview-phone", () => {
  const { css } = readPreviewCss();
  const selectorLines = css
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.includes("{"));
  assert.ok(selectorLines.length >= 5, "Expected multiple phone preview rules");
  for (const line of selectorLines) {
    assert.match(
      line,
      /^\.approvefy-preview-phone[\s{:.[ ]/,
      `Selector must be scoped to .approvefy-preview-phone: ${line}`,
    );
  }
});

test("3. Preview uses unified row with overlay native select (no separate bordered select)", () => {
  const { css } = readPreviewCss();
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-wrapper \{[^}]*flex-wrap: nowrap;/);
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-wrapper \{[^}]*border: 1px solid/);
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-country-select \{[^}]*position: absolute;/);
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-country-select \{[^}]*opacity: 0;/);
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-country-dial \{[^}]*white-space: nowrap;/);
  assert.doesNotMatch(css, /\.approvefy-preview-phone \.custom-phone-country-select \{[^}]*min-width: 11\.5rem/);
});

test("4. Preview phone tel is borderless inside the shared wrapper", () => {
  const { css } = readPreviewCss();
  assert.match(
    css,
    /\.approvefy-preview-phone \.custom-phone-wrapper input\[type="tel"\] \{[^}]*border: none;/,
  );
});

test("5. Preview option labels are name-first with dial for native type-ahead parity", () => {
  const { src } = readPreviewCss();
  assert.match(src, /\$\{name\} \(\$\{dial\}\)/);
  assert.match(src, /\$\{c\.label \|\| c\.value\} \(\$\{phoneDialByCode\[c\.value\] \?\? ""\}\)/);
  assert.match(src, /localeCompare/);
  assert.doesNotMatch(src, /\$\{phoneDialByCode\[cc\] \?\? ""\} —/);
});

test("6. Preview overlay select matches storefront transparency contract", () => {
  const { css } = readPreviewCss();
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-country-select \{[^}]*color: transparent;/);
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-country-select \{[^}]*max-width: none;/);
  assert.match(css, /\.approvefy-preview-phone \.custom-phone-country-select \{[^}]*opacity: 0;/);
});

test("7. Preview phone country list uses padded items", () => {
  const { src, css } = readPreviewCss();
  assert.match(src, /custom-phone-country-list/);
  assert.match(css, /\.approvefy-preview-phone \.custom-dropdown-list-inner \{[^}]*padding: 8px;/);
  assert.match(css, /\.approvefy-preview-phone \.custom-country-select-item \{[^}]*padding: 10px 12px;/);
});
