/**
 * Source modularity contracts: ordered modules concatenate to the canonical
 * registration sources, production still ships one JS and one CSS asset, and
 * existing lazy modules remain separate.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  REGISTRATION_FORM_CSS_CONCAT,
  REGISTRATION_FORM_CSS_MODULE_DIR,
  REGISTRATION_FORM_JS_CONCAT,
  REGISTRATION_FORM_JS_MODULE_DIR,
  concatRegistrationFormCss,
  concatRegistrationFormJs,
} from "../../scripts/concat-storefront-sources.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("registration-form.js is the concatenation of ordered source modules", async () => {
  const concat = await concatRegistrationFormJs();
  assert.ok(concat.files.length >= 8, "expected cohesive registration source modules");
  assert.equal(read(REGISTRATION_FORM_JS_CONCAT), concat.source);
  assert.match(concat.source, /^\(function \(\) \{/);
  assert.match(concat.source, /\}\)\(\);\s*$/);
  assert.match(concat.source, /function resolveAuthoritativeRegistrationState|function classifyStatusFromConfig/);
  assert.match(concat.source, /function resolveLoggedInAccountTab/);
  assert.match(concat.source, /function approvefyLoadStatusModule/);
  assert.match(concat.source, /function approvefyLoadFieldsModule/);
  assert.match(concat.source, /function approvefyLoadI18nModule/);
  assert.match(concat.source, /function approvefyLoadDirectUploadModule/);
  assert.match(concat.source, /function maybeInitAddressAutocomplete/);
});

test("registration-form.css is the concatenation of ordered style modules", async () => {
  const concat = await concatRegistrationFormCss();
  assert.ok(concat.files.length >= 6, "expected cohesive CSS source modules");
  assert.equal(read(REGISTRATION_FORM_CSS_CONCAT), concat.source);
  assert.match(concat.source, /@tailwind components;/);
  assert.match(concat.source, /approvefy-auth-tabs/);
  assert.match(concat.source, /approvefy-status-panel/);
  assert.match(concat.source, /custom-form-field/);
  assert.match(concat.source, /custom-phone-country/);
  assert.match(concat.source, /prefers-reduced-motion/);
  assert.match(concat.source, /focus-visible/);
});

test("module directories contain only ordered source fragments", () => {
  const jsFiles = fs.readdirSync(path.join(root, REGISTRATION_FORM_JS_MODULE_DIR)).sort();
  const cssFiles = fs.readdirSync(path.join(root, REGISTRATION_FORM_CSS_MODULE_DIR)).sort();
  assert.deepEqual(jsFiles, [...jsFiles].sort((a, b) => a.localeCompare(b, "en")));
  assert.ok(jsFiles.every((name) => /^\d{2}-.+\.js$/.test(name)));
  assert.ok(cssFiles.every((name) => /^\d{2}-.+\.css$/.test(name)));
});

test("optional field builders stay in a lazy asset and guest init does not wait on status", () => {
  const main = read(REGISTRATION_FORM_JS_CONCAT);
  const fields = read("extensions-src/registration-form/registration-form-fields.js");
  assert.match(fields, /window\.__approvefyFieldsFactory/);
  assert.match(fields, /function buildFieldHTML/);
  assert.match(main, /approvefyLoadFieldsModule/);
  assert.doesNotMatch(main, /function buildFieldHTML\(field, index\) \{\s*if \(String\(field && field\.type/);
  assert.match(fields, /function buildFieldHTML/);
  assert.match(main, /statusUiPresent \? approvefyLoadStatusModule\(\) : null/);
  assert.doesNotMatch(main, /await approvefyLoadStatusModule\(\);\s*if \(initSeq !== approvefyInitSeq\) return;/);
});

test("production delivery still uses one registration JS and CSS asset", () => {
  const embed = read("extensions/registration-form/snippets/registration-form-embed.liquid");
  const block = read("extensions/registration-form/blocks/registration-form.liquid");
  for (const liquid of [embed, block]) {
    assert.match(liquid, /registration-form\.js/);
    assert.match(liquid, /registration-form\.css/);
    assert.doesNotMatch(liquid, /modules\/registration-form/);
    assert.doesNotMatch(liquid, /styles\/modules/);
  }
  assert.equal(fs.existsSync(path.join(root, "extensions/registration-form/assets/registration-form.js")), true);
  assert.equal(fs.existsSync(path.join(root, "extensions/registration-form/assets/registration-form.css")), true);
});

test("homepage embed still withholds registration form assets unless the form is required", () => {
  const embed = read("extensions/registration-form/snippets/registration-form-embed.liquid");
  assert.match(embed, /approvefy_form_assets_in_head/);
  assert.match(embed, /request\.page_type == 'customers\/register'/);
  assert.match(embed, /page\.handle == 'customer-registration'/);
  assert.match(embed, /storefront-boot\.js/);
  assert.match(embed, /guest-checkout-guard\.js/);
});
