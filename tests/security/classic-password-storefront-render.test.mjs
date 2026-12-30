/**
 * Registration never collects a password. Classic accounts still expose
 * accountVersion so Shopify activation copy remains accurate.
 * Never logs or persists password values.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadTsModule, extractFunctions } from "../lib/load-ts.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function snapshotInput(overrides = {}) {
  return {
    revision: "1700000000001",
    formId: "form_classic_password",
    formType: "company",
    heading: "Create my account",
    description: "Register",
    submitButtonText: "Submit",
    fields: [
      { type: "email", label: "Email", required: true, enabled: true, width: "100", step: 1 },
      {
        type: "password",
        label: "Wachtwoord",
        required: true,
        enabled: true,
        width: "100",
        step: 1,
      },
    ],
    appearanceMode: "custom",
    appearanceCss: "",
    defaultLanguage: "nl",
    languages: ["nl", "en"],
    formTranslations: { nl: { password: "Wachtwoord" } },
    messages: { pendingTitle: "", pendingMessage: "", successMessage: "" },
    showAuthTabs: false,
    ...overrides,
  };
}

test("Classic snapshot omits discarded registration password and keeps accountVersion", async () => {
  const { buildPublicStorefrontFormSnapshot, assertSnapshotHasNoSecrets } = await loadTsModule(
    "app/lib/storefront-form-snapshot.ts",
  );
  const built = buildPublicStorefrontFormSnapshot(
    snapshotInput({ collectRegistrationPassword: true, accountVersion: "classic" }),
  );
  assert.ok(!("error" in built), built.error);
  const types = built.snapshot.fields.map((f) => f.type);
  assert.deepEqual(types, ["email"]);
  assert.equal(built.snapshot.customerAuth.accountVersion, "classic");
  assert.equal(built.snapshot.customerAuth.collectRegistrationPassword, false);
  assert.deepEqual(assertSnapshotHasNoSecrets(built.snapshot), []);
  assert.equal(JSON.stringify(built.snapshot).includes("hunter2"), false);
});

test("New Customer Accounts snapshot stays passwordless", async () => {
  const { buildPublicStorefrontFormSnapshot } = await loadTsModule(
    "app/lib/storefront-form-snapshot.ts",
  );
  const built = buildPublicStorefrontFormSnapshot(
    snapshotInput({ collectRegistrationPassword: false, accountVersion: "new" }),
  );
  assert.ok(!("error" in built), built.error);
  assert.equal(
    built.snapshot.fields.some((f) => f.type === "password"),
    false,
  );
  assert.equal(built.snapshot.customerAuth.accountVersion, "new");
  assert.equal(built.snapshot.customerAuth.collectRegistrationPassword, false);
});

test("Liquid snapshot config copies customerAuth for JS rebuild", () => {
  const fn = new Function(
    "locale",
    `${extractFunctions("extensions-src/registration-form/registration-form.js", [
      "configFromLiquidSnapshot",
    ])}; return configFromLiquidSnapshot;`,
  );
  const classic = fn("nl")({
    formId: "form_classic_password",
    formType: "company",
    heading: "Create my account",
    fields: [
      { type: "email", label: "Email" },
      { type: "password", label: "Wachtwoord", required: true },
    ],
    customerAuth: { accountVersion: "classic", collectRegistrationPassword: true },
    translations: { nl: { password: "Wachtwoord" } },
    defaultLanguage: "nl",
  });
  assert.equal(classic.customerAuth.collectRegistrationPassword, true);
  assert.equal(classic.customerAuth.accountVersion, "classic");
  assert.equal(classic.fields[1].label, "Wachtwoord");
  assert.equal(classic.fields[1].required, true);

  const legacy = fn("nl")({
    formId: "form_classic_password",
    fields: [{ type: "password", label: "Wachtwoord", required: true }],
  });
  assert.equal(legacy.customerAuth, undefined);
});

test("JS password filter strips registration passwords for Classic and New Customer Accounts", () => {
  const src = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "shouldCollectPasswordFromConfig",
    "getEnabledFormFields",
    "isClassicCustomerAccountsConfig",
  ]);
  const run = new Function(
    "collectRegistrationPasswordFlag",
    `${src}; return { shouldCollectPasswordFromConfig, getEnabledFormFields, isClassicCustomerAccountsConfig };`,
  );
  const fields = [
    { type: "email", enabled: true },
    { type: "password", label: "Wachtwoord", required: true, enabled: true },
    { type: "phone", enabled: true },
  ];
  const classic = run(false).getEnabledFormFields(fields, {
    customerAuth: { accountVersion: "classic", collectRegistrationPassword: true },
  });
  assert.deepEqual(
    classic.map((f) => f.type),
    ["email", "phone"],
  );
  assert.equal(
    run(false).isClassicCustomerAccountsConfig({
      customerAuth: { accountVersion: "classic", collectRegistrationPassword: false },
    }),
    true,
  );

  const nca = run(false).getEnabledFormFields(fields, {
    customerAuth: { accountVersion: "new", collectRegistrationPassword: false },
  });
  assert.deepEqual(
    nca.map((f) => f.type),
    ["email", "phone"],
  );

  const legacyClassicSnapshot = run(false).getEnabledFormFields(fields, { fields });
  assert.equal(
    legacyClassicSnapshot.some((f) => f.type === "password"),
    false,
  );
});

test("guest Liquid-first init waits for live customerAuth when snapshot omitted it", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /snapshotHasAuth/);
  assert.match(src, /!snapshotHasAuth && configPromise/);
  assert.match(src, /networkConfig = await configPromise/);
  assert.match(src, /Classic activation copy stays accurate/);
  assert.match(src, /stripRegistrationPasswordFields/);
});

test("Liquid first paint skips registration password fields", () => {
  const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid");
  assert.match(liquid, /if ftype == 'password'/);
  assert.match(liquid, /continue/);
});

test("Admin Preview never shows a registration password field", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /resolveStorefrontCustomerAccountsVersion\(admin, shop\)/);
  assert.match(
    src,
    /if \(normalizeFieldType\(f\.type\) === "password"\) return collectRegistrationPassword;/,
  );
  assert.doesNotMatch(src, /Password always shows in preview when present/);
});

test("Form Builder explains Classic password activation and keeps saved password fields", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /Customers will set their password after approval\./);
  assert.match(src, /New Customer Accounts stay passwordless\./);
  assert.match(src, /if \(normalizeFieldType\(opt\.value\) === "password"\)/);
  assert.match(src, /if \(requestedType === "password"\)/);
  assert.match(src, /const isInactivePasswordField = normalizedFieldType === "password"/);
  assert.match(src, /<s-badge tone="neutral">Inactive<\/s-badge>/);
  assert.match(src, /fields\.filter\(\s*\(f\) => normalizeFieldType\(f\.type\) !== "password",\s*\)\.length/);
  assert.match(src, /f\.required && normalizeFieldType\(f\.type\) !== "password"/);
  assert.match(src, /currentType === "password" && \(key === "enabled" \|\| key === "required"\)/);
  assert.match(src, /fields\.map\(\(field: FormField, index: number\)/);
  assert.doesNotMatch(src, /This password field stays in the saved form/);
});

test("register API does not require a discarded Classic password", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /coreReq\.password && allowRegistrationPassword && !password/);
  assert.match(src, /classicCustomerAccounts/);
  assert.match(src, /passwordHash:\s*undefined|void password/);
  assert.doesNotMatch(src, /console\.(log|info|debug|warn|error)\([^)]*password/i);
});
