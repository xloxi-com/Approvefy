/**
 * Classic password collection is gated. New Customer Accounts stay passwordless.
 * Never logs or persists password values.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Liquid } from "liquidjs";
import { loadTsModule, extractFunctions } from "../lib/load-ts.mjs";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";
import { registerLiquidDocSkip } from "../lib/liquid-doc.mjs";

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

test("Classic snapshot keeps a configured password field only when collection is enabled", async () => {
  const { buildPublicStorefrontFormSnapshot, assertSnapshotHasNoSecrets } = await loadTsModule(
    "app/lib/storefront-form-snapshot.ts",
  );
  const built = buildPublicStorefrontFormSnapshot(
    snapshotInput({ collectRegistrationPassword: true, accountVersion: "classic" }),
  );
  assert.ok(!("error" in built), built.error);
  const types = built.snapshot.fields.map((f) => f.type);
  assert.deepEqual(types, ["email", "password"]);
  assert.equal(built.snapshot.fields[1].label, "Wachtwoord");
  assert.equal(built.snapshot.fields[1].required, true);
  assert.equal(built.snapshot.customerAuth.accountVersion, "classic");
  assert.equal(built.snapshot.customerAuth.collectRegistrationPassword, true);
  assert.deepEqual(assertSnapshotHasNoSecrets(built.snapshot), []);
  assert.equal(JSON.stringify(built.snapshot).includes("hunter2"), false);
});

test("Classic snapshot omits password when collection is disabled", async () => {
  const { buildPublicStorefrontFormSnapshot } = await loadTsModule(
    "app/lib/storefront-form-snapshot.ts",
  );
  const built = buildPublicStorefrontFormSnapshot(
    snapshotInput({ collectRegistrationPassword: false, accountVersion: "classic" }),
  );
  assert.ok(!("error" in built), built.error);
  assert.deepEqual(
    built.snapshot.fields.map((f) => f.type),
    ["email"],
  );
  assert.equal(built.snapshot.customerAuth.collectRegistrationPassword, false);
});

test("New Customer Accounts snapshot stays passwordless", async () => {
  const { buildPublicStorefrontFormSnapshot } = await loadTsModule(
    "app/lib/storefront-form-snapshot.ts",
  );
  const built = buildPublicStorefrontFormSnapshot(
    snapshotInput({ collectRegistrationPassword: true, accountVersion: "new" }),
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

test("JS password filter collects Classic passwords only when enabled", () => {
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
  const classic = run(true).getEnabledFormFields(fields, {
    customerAuth: { accountVersion: "classic", collectRegistrationPassword: true },
  });
  assert.deepEqual(
    classic.map((f) => f.type),
    ["email", "password", "phone"],
  );
  const classicOff = run(false).getEnabledFormFields(fields, {
    customerAuth: { accountVersion: "classic", collectRegistrationPassword: false },
  });
  assert.deepEqual(
    classicOff.map((f) => f.type),
    ["email", "phone"],
  );
  assert.equal(
    run(false).isClassicCustomerAccountsConfig({
      customerAuth: { accountVersion: "classic", collectRegistrationPassword: false },
    }),
    true,
  );

  const nca = run(false).getEnabledFormFields(fields, {
    customerAuth: { accountVersion: "new", collectRegistrationPassword: true },
  });
  assert.deepEqual(
    nca.map((f) => f.type),
    ["email", "phone"],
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

test("Liquid first paint renders Classic password only when collection is enabled", () => {
  const liquid = readFormFieldsLiquid(root);
  assert.match(liquid, /if ftype == 'password'/);
  assert.match(liquid, /snap.customerAuth.collectRegistrationPassword == true/);
  assert.match(liquid, /when 'password'/);
});

test("Liquid parent form passes the collection gate into the isolated fields snippet", async () => {
  const { buildPublicStorefrontFormSnapshot } = await loadTsModule("app/lib/storefront-form-snapshot.ts");
  const engine = new Liquid({
    root: path.join(root, "extensions/registration-form/snippets"),
    extname: ".liquid",
  });
  registerLiquidDocSkip(engine);
  engine.registerFilter("asset_url", (v) => v);
  const render = (value) =>
    engine.renderFile("approvefy-storefront-form", {
      block_id: "b1",
      selected_form_id: "",
      shop: { metafields: { approvefy: { storefront_form: { value } } } },
      request: { locale: { iso_code: "nl" }, path: "/pages/customer-registration" },
    });
  const { snapshot } = buildPublicStorefrontFormSnapshot(
    snapshotInput({ collectRegistrationPassword: true, accountVersion: "classic" }),
  );
  const on = await render(snapshot);
  assert.match(on, /<input[^>]*type="password"[^>]*name="password"|<input[^>]*name="password"[^>]*type="password"/);
  const off = await render({
    ...snapshot,
    customerAuth: { accountVersion: "classic", collectRegistrationPassword: false },
  });
  assert.match(off, /name="email"/);
  assert.doesNotMatch(off, /name="password"/);
  const legacy = await render({ ...snapshot, customerAuth: undefined });
  assert.doesNotMatch(legacy, /name="password"/);
});

test("Admin Preview shows a registration password field only when collection is enabled", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /resolveStorefrontCustomerAccountsVersion\(admin, shop\)/);
  assert.match(
    src,
    /if \(normalizeFieldType\(f\.type\) === "password" && !collectRegistrationPassword\) return false;\s*return f\.enabled !== false;/,
  );
});

test("Form Builder restores Password for Classic collection and keeps saved password fields", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /Customers will set their password after approval\./);
  assert.match(src, /Classic customers can register with a password/);
  assert.match(src, /New Customer Accounts stay passwordless\./);
  assert.match(src, /if \(normalizeFieldType\(opt\.value\) === "password"\)/);
  assert.match(src, /if \(requestedType === "password" && !collectRegistrationPassword\)/);
  assert.match(src, /const isInactivePasswordField =/);
  assert.match(src, /collectRegistrationPassword !== true/);
  assert.match(src, /<s-badge tone="neutral">Inactive<\/s-badge>/);
  assert.match(src, /fields\.map\(\(field: FormField, index: number\)/);
});

test("register API encrypts Classic passwords only when collection is enabled", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /coreReq\.password && allowRegistrationPassword && !password/);
  assert.match(src, /persistEncryptedRegistrationPassword/);
  assert.match(src, /delete mergedCustomData\.password/);
  assert.match(src, /classicCustomerAccounts/);
  assert.doesNotMatch(src, /passwordHash:\s*password/);
  assert.doesNotMatch(src, /console\.(log|info|debug|warn|error)\([^)]*password/i);
});
