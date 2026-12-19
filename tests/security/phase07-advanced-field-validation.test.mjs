/**
 * Phase 07 — Advanced field validation + safe patterns (ReDoS-safe).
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
  sanitizeFieldValidation,
  fieldValidationForPersistence,
  evaluateFieldValidation,
  matchSafePattern,
  isSafePatternSyntax,
  domainMatchesPolicy,
  codePointLength,
  validateFieldValidationConfigs,
  canHaveAdvancedValidation,
  FIELD_VALIDATION_MAX_RULES,
} = await loadTsModule("app/lib/field-validation.ts");

test("existing forms without validation remain unchanged", () => {
  assert.equal(fieldValidationForPersistence(undefined), undefined);
  assert.equal(fieldValidationForPersistence({}), undefined);
  const r = evaluateFieldValidation(null, "anything", { fieldType: "text" });
  assert.equal(r.ok, true);
});

test("rejects min > max and invalid rule types on sanitize", () => {
  const bad = sanitizeFieldValidation({
    rules: [
      { type: "minLength", value: 10 },
      { type: "maxLength", value: 3 },
      { type: "eval", value: "boom" },
    ],
  });
  assert.ok(bad.errors.some((e) => /Minimum length/i.test(e)));
  assert.ok(bad.errors.some((e) => /Unsupported|invalid/i.test(e)));
});

test("min/max length and unicode length use code points", () => {
  assert.equal(codePointLength("café"), 4);
  assert.ok(codePointLength("🙂") >= 1);
  const cfg = fieldValidationForPersistence({
    rules: [
      { type: "minLength", value: 2 },
      { type: "maxLength", value: 5 },
      { type: "format", value: "letters" },
    ],
  });
  assert.ok(cfg);
  assert.equal(evaluateFieldValidation(cfg, "José", { fieldType: "text" }).ok, true);
  assert.equal(evaluateFieldValidation(cfg, "J", { fieldType: "text" }).ok, false);
  assert.equal(evaluateFieldValidation(cfg, "Hello!", { fieldType: "text" }).ok, false);
});

test("leading zeros preserved (not numeric coercion) for identifiers", () => {
  const cfg = fieldValidationForPersistence({
    rules: [{ type: "format", value: "digits" }, { type: "minLength", value: 5 }],
  });
  const r = evaluateFieldValidation(cfg, "00042", { fieldType: "company_id" });
  assert.equal(r.ok, true);
});

test("email domain allow/block and suffix bypass prevention", () => {
  assert.equal(domainMatchesPolicy("mail.example.com", "example.com", true), true);
  assert.equal(domainMatchesPolicy("notexample.com", "example.com", true), false);
  assert.equal(domainMatchesPolicy("example.com.evil.com", "example.com", true), false);
  assert.equal(domainMatchesPolicy("mail.example.com", "example.com", false), false);

  const allow = fieldValidationForPersistence({
    rules: [
      { type: "emailAllowDomains", value: ["acme.com"] },
      { type: "emailAllowSubdomains", value: true },
    ],
  });
  assert.equal(
    evaluateFieldValidation(allow, "a@mail.acme.com", { fieldType: "email" }).ok,
    true,
  );
  assert.equal(
    evaluateFieldValidation(allow, "a@evil-acme.com", { fieldType: "email" }).ok,
    false,
  );

  const block = fieldValidationForPersistence({
    rules: [{ type: "emailBlockDomains", value: ["tempmail.com"] }],
  });
  assert.equal(
    evaluateFieldValidation(block, "x@tempmail.com", { fieldType: "email" }).ok,
    false,
  );
});

test("numeric parsing rejects NaN/Infinity; false/zero not missing", () => {
  const cfg = fieldValidationForPersistence({
    rules: [{ type: "minValue", value: 0 }, { type: "integerOnly" }],
  });
  assert.equal(evaluateFieldValidation(cfg, "0", { fieldType: "number" }).ok, true);
  assert.equal(evaluateFieldValidation(cfg, "1.5", { fieldType: "number" }).ok, false);
  assert.equal(evaluateFieldValidation(cfg, "Infinity", { fieldType: "number" }).ok, false);
  assert.equal(evaluateFieldValidation(cfg, "NaN", { fieldType: "number" }).ok, false);
});

test("date boundaries use date-only UTC semantics", () => {
  const cfg = fieldValidationForPersistence({
    rules: [{ type: "minDate", value: "2020-01-01" }, { type: "maxDate", value: "2030-12-31" }],
  });
  assert.equal(evaluateFieldValidation(cfg, "2024-06-15", { fieldType: "date" }).ok, true);
  assert.equal(evaluateFieldValidation(cfg, "2019-12-31", { fieldType: "date" }).ok, false);
});

test("unsafe URL protocols rejected", () => {
  const cfg = fieldValidationForPersistence({
    rules: [{ type: "urlHttpsOnly" }],
  });
  assert.equal(evaluateFieldValidation(cfg, "https://example.com", { fieldType: "url" }).ok, true);
  assert.equal(evaluateFieldValidation(cfg, "http://example.com", { fieldType: "url" }).ok, false);
  assert.equal(evaluateFieldValidation(cfg, "javascript:alert(1)", { fieldType: "url" }).ok, false);
  assert.equal(evaluateFieldValidation(cfg, "data:text/html,hi", { fieldType: "url" }).ok, false);
});

test("forged select values rejected with allowedOptions", () => {
  const cfg = fieldValidationForPersistence({
    rules: [{ type: "allowedOptions" }],
  });
  const opts = [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }];
  assert.equal(
    evaluateFieldValidation(cfg, "a", { fieldType: "dropdown", options: opts }).ok,
    true,
  );
  assert.equal(
    evaluateFieldValidation(cfg, "forged", { fieldType: "dropdown", options: opts }).ok,
    false,
  );
});

test("conditional hidden fields skip validation", () => {
  const cfg = fieldValidationForPersistence({
    rules: [{ type: "minLength", value: 5 }],
  });
  assert.equal(
    evaluateFieldValidation(cfg, "x", { fieldType: "text", applicable: false }).ok,
    true,
  );
});

test("custom error messages are escaped / sanitized", () => {
  const { config } = sanitizeFieldValidation({
    rules: [{ type: "minLength", value: 3 }],
    errorMessage: '<script>alert(1)</script>Too short',
  });
  assert.ok(config);
  assert.equal(config.errorMessage.includes("<"), false);
  assert.equal(config.errorMessage.includes(">"), false);
  const r = evaluateFieldValidation(config, "ab", { fieldType: "text" });
  assert.equal(r.ok, false);
  assert.equal(r.issues[0].message.includes("<script>"), false);
});

test("safe pattern syntax rejects regex metacharacters and matches linearly", () => {
  assert.equal(isSafePatternSyntax("(a+)+"), false);
  assert.equal(isSafePatternSyntax("a|b"), false);
  assert.equal(isSafePatternSyntax("##-####"), true);
  assert.equal(matchSafePattern("##-####", "12-3456"), true);
  assert.equal(matchSafePattern("##-####", "1-3456"), false);
  assert.equal(matchSafePattern("@+#", "A1"), false); // + not allowed
  // Adversarial long input stays bounded
  const long = "1".repeat(5000);
  const t0 = Date.now();
  matchSafePattern("#".repeat(64), long);
  assert.ok(Date.now() - t0 < 200);
});

test("empty optional skips rules; required empty fails", () => {
  const cfg = fieldValidationForPersistence({
    rules: [{ type: "minLength", value: 2 }],
  });
  assert.equal(evaluateFieldValidation(cfg, "  ", { fieldType: "text", required: false }).ok, true);
  assert.equal(evaluateFieldValidation(cfg, "", { fieldType: "text", required: true }).ok, false);
});

test("password and file fields cannot use advanced validation", () => {
  assert.equal(canHaveAdvancedValidation("password"), false);
  assert.equal(canHaveAdvancedValidation("file_upload"), false);
  assert.equal(canHaveAdvancedValidation("text"), true);
  const errs = validateFieldValidationConfigs([
    { type: "password", validation: { rules: [{ type: "minLength", value: 1 }] } },
  ]);
  assert.ok(errs.length > 0);
});

test("rule count is bounded", () => {
  const rules = [];
  for (let i = 0; i < FIELD_VALIDATION_MAX_RULES + 3; i++) {
    rules.push({ type: "contains", value: `x${i}` });
  }
  const { errors } = sanitizeFieldValidation({ rules });
  assert.ok(errors.some((e) => /Too many/i.test(e)));
});

test("architecture wiring: form builder, register, snapshot, storefront, metafield/flow untouched contracts", () => {
  const fb = read("app/routes/app.form-builder.tsx");
  assert.match(fb, /FieldValidationEditor/);
  assert.match(fb, /validateFieldValidationConfigs/);

  const reg = read("app/routes/api.register.tsx");
  assert.match(reg, /evaluateFieldValidation/);
  assert.match(reg, /fieldValidationForPersistence/);

  const snap = read("app/lib/storefront-form-snapshot.ts");
  assert.match(snap, /publicValidationForSnapshot/);
  assert.doesNotMatch(snap, /new RegExp\(.*merchant/);

  const sf = read("extensions-src/registration-form/registration-form.js");
  assert.match(sf, /evaluateAdvancedFieldRules|showAdvancedValidationErrorNearField/);
  assert.match(sf, /advMatchSafePattern/);
  assert.doesNotMatch(sf, /new RegExp\(field\.validation/);

  // Metafield + FlowOutbox still present
  assert.match(read("app/lib/customer-metafield-sync.server.ts"), /syncCustomerMetafields/);
  assert.match(read("app/lib/shopify-flow-outbox.server.ts"), /enqueueFlowOutboxForCurrentStatus/);
});

test("no unrestricted merchant RegExp API in field-validation module", () => {
  const src = read("app/lib/field-validation.ts");
  assert.doesNotMatch(src, /new RegExp\(\s*merchant/);
  assert.doesNotMatch(src, /eval\(/);
  assert.match(src, /safePattern/);
  assert.match(src, /matchSafePattern/);
});
