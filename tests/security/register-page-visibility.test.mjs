/**
 * /account/register must keep a visible form: page-level replacement, the section
 * block, or the native Shopify form. Hiding the block before a replacement exists
 * leaves a blank register page.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

test("register page does not hide the Registration Form block before JS runs", () => {
  const block = read("extensions/registration-form/blocks/registration-form.liquid");
  const preview = read("tests/fixtures/shopify-preview/registration-form.liquid");
  assert.doesNotMatch(block, /hideRegistrationBlockOnRegisterPage/);
  assert.doesNotMatch(preview, /hideRegistrationBlockOnRegisterPage/);
});

test("register-page reconcile hides section blocks only after a visible page-level form exists", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /function hasVisiblePageLevelRegistrationUi\(/);
  assert.match(src, /function syncRegisterPageVisibility\(/);
  assert.match(
    src,
    /if \(hasVisiblePageLevelRegistrationUi\(\)\) \{\s*hideRegisterPageSectionBlocks\(\);\s*return;\s*\}\s*unhideRegisterPageSectionBlocks\(\);/,
  );
  assert.match(src, /nativeForm\.style\.removeProperty\('display'\)/);
});

test("guest register redirect waits for a resolved guard config", () => {
  const src = read("extensions-src/registration-form/guest-checkout-guard.js");
  const fn = src.slice(src.indexOf("function shouldRedirectSignInLinks"), src.indexOf("function sanitizeGuardReturnTo"));
  assert.match(fn, /if \(!guardConfig\) \{\s*return false;\s*\}/);
});

test("native register CSS ignores hidden section-block roots", () => {
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(css, /#custom-registration-container\.approvefy-form-active/);
  assert.match(css, /:not\(\[data-approvefy-hidden-on-register\]\)/);
  assert.doesNotMatch(
    css,
    /#MainContent:has\(\[data-approvefy-registration-root\]\.approvefy-form-active\) form\[action\*="\/account"\]/,
  );
});
