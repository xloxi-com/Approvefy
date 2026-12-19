/**
 * Phase 13E13 — Universal international phone validation (behavioral).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const phone = await loadTsModule("app/lib/registration-phone.ts");
const { validateRegistrationSubmissionPure } = await loadTsModule(
  "app/lib/registration-validation.ts",
);
const {
  generateSyntheticSampleValues,
  runTestRegistration,
} = await loadTsModule("app/lib/test-registration-mode.ts");

const {
  validateInternationalPhone,
  validateStoredRegistrationPhone,
  composeInternationalPhone,
  ensureE164RegistrationPhone,
  stripDuplicateDialPrefix,
  phoneHasInvalidCharacters,
  SYNTHETIC_TEST_PHONE_E164,
  PHONE_MAX_DIGITS,
} = phone;

test("phone: empty optional succeeds; empty required fails", () => {
  assert.equal(validateInternationalPhone("", { required: false }).ok, true);
  assert.equal(validateStoredRegistrationPhone(""), null);
  const req = validateInternationalPhone("", { required: true });
  assert.equal(req.ok, false);
  assert.equal(req.code, "required");
  assert.equal(req.message, "Phone number is required.");
});

test("phone: international numbers from multiple countries normalize to E.164", () => {
  const cases = [
    ["+44 7911 123456", "+447911123456"],
    ["+1 (555) 555-0100", "+15555550100"],
    ["+94 76 379 8551", "+94763798551"],
    ["+91 98765 43210", "+919876543210"],
    ["+49 170 1234567", "+491701234567"],
  ];
  for (const [raw, expected] of cases) {
    const r = validateInternationalPhone(raw);
    assert.equal(r.ok, true, raw);
    assert.equal(r.e164, expected, raw);
    assert.equal(ensureE164RegistrationPhone(raw), expected, raw);
  }
});

test("phone: national input with dial code composes correctly", () => {
  const r = composeInternationalPhone({
    dialCode: "+1",
    nationalNumber: "(555) 555-0100",
    required: true,
  });
  assert.equal(r.ok, true);
  assert.equal(r.e164, "+15555550100");
  assert.equal(r.nationalDigits, "5555550100");
});

test("phone: duplicate dialing code is stripped", () => {
  assert.equal(stripDuplicateDialPrefix("15555550100", "1"), "5555550100");
  const r = composeInternationalPhone({
    dialCode: "+1",
    nationalNumber: "15555550100",
    required: true,
  });
  assert.equal(r.ok, true);
  assert.equal(r.e164, "+15555550100");
});

test("phone: rejects letters, malformed plus, and overlong numbers", () => {
  assert.equal(phoneHasInvalidCharacters("12ab34"), true);
  assert.equal(validateInternationalPhone("12ab34").ok, false);
  assert.equal(validateInternationalPhone("12ab34").code, "invalid");

  assert.equal(phoneHasInvalidCharacters("++1555"), true);
  assert.equal(validateInternationalPhone("1+555").ok, false);

  const long = "+" + "1".repeat(PHONE_MAX_DIGITS + 1);
  const tooLong = validateInternationalPhone(long);
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.code, "too_long");
  assert.equal(tooLong.message, "Phone number cannot exceed 15 digits.");
});

test("phone: no country-specific NANP / IN / LK pattern rejection", () => {
  // Former sample that failed NANP exchange rules — must pass now.
  assert.equal(validateStoredRegistrationPhone("+15551234567"), null);
  assert.equal(validateStoredRegistrationPhone("+15555550100"), null);
  // Arbitrary IN / LK shapes that are digit-valid within 15.
  assert.equal(validateStoredRegistrationPhone("+911234567890"), null);
  assert.equal(validateStoredRegistrationPhone("+94123456789"), null);
});

test("phone: registration submission pure uses shared messages", () => {
  const fields = [
    { type: "email", required: true, enabled: true, label: "Email" },
    { type: "first_name", required: true, enabled: true, label: "First Name" },
    { type: "last_name", required: true, enabled: true, label: "Last Name" },
    { type: "phone", required: true, enabled: true, label: "Phone" },
  ];
  const missing = validateRegistrationSubmissionPure(fields, {
    email: "a@b.co",
    firstName: "A",
    lastName: "B",
    phone: "",
  });
  assert.equal(missing.ok, false);
  assert.ok(missing.issues.some((i) => i.message === "Phone number is required."));

  const bad = validateRegistrationSubmissionPure(fields, {
    email: "a@b.co",
    firstName: "A",
    lastName: "B",
    phone: "not-a-phone!!",
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some((i) => i.message === "Enter a valid phone number."));

  const ok = validateRegistrationSubmissionPure(fields, {
    email: "a@b.co",
    firstName: "A",
    lastName: "B",
    phone: SYNTHETIC_TEST_PHONE_E164,
  });
  assert.equal(ok.ok, true);
});

test("phone: fill-sample / test registration accept synthetic phone", () => {
  const samples = generateSyntheticSampleValues([
    { type: "phone", required: true, enabled: true, label: "Phone" },
    { type: "email", required: true, enabled: true, label: "Email" },
    { type: "first_name", required: true, enabled: true, label: "First Name" },
    { type: "last_name", required: true, enabled: true, label: "Last Name" },
  ]);
  assert.equal(samples.phone, SYNTHETIC_TEST_PHONE_E164);
  assert.equal(validateStoredRegistrationPhone(samples.phone), null);

  const result = runTestRegistration({
    fields: [
      { type: "email", required: true, enabled: true, label: "Email" },
      { type: "first_name", required: true, enabled: true, label: "First Name" },
      { type: "last_name", required: true, enabled: true, label: "Last Name" },
      { type: "phone", required: true, enabled: true, label: "Phone" },
    ],
    formType: "wholesale",
    source: "draft",
    merchantPlan: "premium",
    values: samples,
  });
  assert.equal(result.ok, true, JSON.stringify(result.issues));
});

test("phone: storefront JS dropped country NSN table and uses universal helpers", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.doesNotMatch(src, /PHONE_NSN_LENGTH/);
  assert.doesNotMatch(src, /getPhoneNsnRule/);
  assert.doesNotMatch(src, /Enter a valid Indian mobile/);
  assert.doesNotMatch(src, /US or Canadian number/);
  assert.doesNotMatch(src, /Sri Lanka mobile number/);
  assert.match(src, /PHONE_MAX_DIGITS\s*=\s*15/);
  assert.match(src, /function validatePhoneInput\(/);
  assert.match(src, /function stripDuplicateDialPrefix\(/);
  assert.match(src, /phoneRequired/);
  assert.match(src, /phoneTooLong/);
});

test("phone: i18n keys present across translations.server locales", () => {
  const src = read("app/lib/translations.server.ts");
  assert.equal((src.match(/phone_required:/g) || []).length, 8);
  assert.equal((src.match(/invalid_phone:/g) || []).length, 8);
  assert.equal((src.match(/phone_too_long:/g) || []).length, 8);
});
