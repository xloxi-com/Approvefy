/**
 * Regression tests for opening the Legacy password workflow to every eligible
 * Classic store. Uses in-memory fakes only; no network, database, or browser.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, before, beforeEach } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { extractFunctions, loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const TEST_KEY = "all-merchants-regression-key-32chars!!";
const ABM = "abm-grossiste.myshopify.com";
const SHOPRAVI = "shopravi-nl.myshopify.com";
const FUTURE = "future-classic-merchant.myshopify.com";
const CUSTOMER = "gid://shopify/Customer/42";
const SECRET = "CorrectHorse9";
const DAY = 24 * 60 * 60 * 1000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function matches(row, where) {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return cond.some((c) => matches(row, c));
    const value = row[key] ?? null;
    if (cond === null || typeof cond !== "object") return value === cond;
    if ("startsWith" in cond) return typeof value === "string" && value.startsWith(cond.startsWith);
    if ("not" in cond) return value !== cond.not;
    if ("lt" in cond) return value < cond.lt;
    throw new Error(`unsupported filter ${key}`);
  });
}

const state = {};
globalThis.__pw = state;
state.db = {
  registration: {
    findFirst: async ({ where }) => {
      const row = state.rows.find((r) => matches(r, where));
      return row ? structuredClone(row) : null;
    },
    findUnique: async ({ where }) => state.db.registration.findFirst({ where }),
    updateMany: async ({ where, data }) => {
      if (state.failWrites) throw new Error("db down");
      const hit = state.rows.filter((r) => matches(r, where));
      for (const row of hit) Object.assign(row, data);
      state.writes += hit.length;
      return { count: hit.length };
    },
  },
};

function makeAdmin() {
  return {
    graphql: async (query) => {
      state.adminCalls.push(query);
      if (query.includes("accessScopes") && query.includes("currentAppInstallation")) {
        if (state.scopeError) throw new Error("network");
        return json({
          data: {
            currentAppInstallation: {
              accessScopes: [{ handle: "write_customers" }, ...(state.granted ? [{ handle: "unauthenticated_write_customers" }] : [])],
            },
            shop: { customerAccountsV2: { customerAccountsVersion: state.liveVersion } },
          },
        });
      }
      if (query.includes("ApprovefyClassicCustomerState")) {
        return json({ data: { customer: state.customerState ? { id: CUSTOMER, state: state.customerState } : null } });
      }
      if (query.includes("customerGenerateAccountActivationUrl")) {
        return json({ data: { customerGenerateAccountActivationUrl: { accountActivationUrl: "https://x/activate", userErrors: [] } } });
      }
      if (query.includes("storefrontAccessTokens")) {
        return json({
          data: {
            shop: {
              storefrontAccessTokens: {
                nodes: [{ title: "Approvefy Classic activation", accessToken: "sf", accessScopes: [{ handle: "unauthenticated_write_customers" }] }],
              },
            },
          },
        });
      }
      return json({ data: {} });
    },
  };
}

const stubs = {
  "db.server": "export default globalThis.__pw.db;",
  "shopify-customer-accounts.server":
    "export async function resolveStorefrontCustomerAccountsVersion() { return globalThis.__pw.version; }",
};
const keepServerModules = [
  "app-scopes.server",
  "legacy-password-permission.server",
  "legacy-password-approval.server",
  "registration-password-crypto.server",
  "registration-password-persist.server",
  "storefront-customer-activation.server",
  "classic-account-activation.server",
];
const load = (rel) => loadTsModule(rel, { keepServerModules, stubs });

const workflow = await load("app/lib/legacy-password-workflow.ts");
const permission = await load("app/lib/legacy-password-permission.server.ts");
const cryptoMod = await load("app/lib/registration-password-crypto.server.ts");
const persist = await load("app/lib/registration-password-persist.server.ts");
const approval = await load("app/lib/legacy-password-approval.server.ts");
const activation = await load("app/lib/storefront-customer-activation.server.ts");
const ERRORS = approval.LEGACY_PASSWORD_APPROVAL_ERRORS;

const savedEnv = {
  flag: process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW,
  key: process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY,
};
const realFetch = globalThis.fetch;

function enable() {
  process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = "1";
  process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY = TEST_KEY;
}

before(() => {
  globalThis.fetch = async (url, init) => {
    state.activations.push({ url: String(url), body: JSON.parse(init.body) });
    return state.activate();
  };
});

after(() => {
  globalThis.fetch = realFetch;
  for (const [name, value] of [
    ["APPROVEFY_LEGACY_PASSWORD_WORKFLOW", savedEnv.flag],
    ["APPROVEFY_REGISTRATION_PASSWORD_KEY", savedEnv.key],
  ]) {
    if (value == null) delete process.env[name];
    else process.env[name] = value;
  }
});

beforeEach(() => {
  enable();
  Object.assign(state, {
    rows: [],
    writes: 0,
    failWrites: false,
    adminCalls: [],
    activations: [],
    granted: true,
    scopeError: false,
    version: "classic",
    liveVersion: "CLASSIC",
    customerState: "DISABLED",
    activate: () =>
      json({ data: { customerActivateByUrl: { customer: { id: CUSTOMER }, customerUserErrors: [] } } }),
  });
});

function seed(overrides = {}) {
  const row = { id: "reg_1", shop: ABM, status: "pending", createdAt: new Date(), customData: {}, customerId: null, ...overrides };
  if (!("passwordHash" in overrides)) {
    row.passwordHash = cryptoMod.encryptRegistrationPassword(SECRET, { shop: row.shop, registrationId: row.id });
  }
  state.rows.push(row);
  return row;
}

const approve = (row, createdNewCustomer = true) =>
  approval.activateNewClassicCustomerWithStoredPassword({
    admin: makeAdmin(),
    shop: row.shop,
    registrationId: row.id,
    customerGid: CUSTOMER,
    createdNewCustomer,
  });

test("every Classic store with the grant is eligible automatically", async () => {
  for (const shop of [ABM, SHOPRAVI, FUTURE]) {
    assert.equal(await permission.resolveCollectRegistrationPassword(makeAdmin(), shop, "classic"), true, shop);
  }
});

test("eligibility fails closed without grant, flag, key, or Classic accounts", async () => {
  const check = (version = "classic", admin = makeAdmin(), shop = ABM) =>
    permission.resolveRegistrationPasswordEligibility(admin, shop, version);
  state.granted = false;
  assert.equal(await check(), "permission_missing");
  state.granted = true;
  state.scopeError = true;
  assert.equal(await check(), "unavailable");
  state.scopeError = false;
  assert.equal(await check("classic", null), "unavailable");
  assert.equal(await check("classic", { graphql: async () => json({ errors: [{ message: "Throttled" }] }) }), "unavailable");
  assert.equal(await check("classic", { graphql: async () => json({ data: {} }) }), "unavailable");
  state.liveVersion = "NEW_CUSTOMER_ACCOUNTS";
  assert.equal(await check(), "not_classic", "a stale stored Classic value must not win");
  state.liveVersion = "CLASSIC";

  state.adminCalls = [];
  assert.equal(await check("new"), "not_classic");
  assert.equal(await check("disabled"), "not_classic");
  assert.equal(await check("unknown"), "unavailable");
  assert.equal(await check("classic", makeAdmin(), ""), "workflow_disabled");
  process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = "0";
  assert.equal(await check(), "workflow_disabled");
  enable();
  process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY = "short";
  assert.equal(await check(), "workflow_disabled");
  assert.equal(state.adminCalls.length, 0);
});

test("deployment flag persists in wrangler config and previews stay opt-in", () => {
  const config = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
  assert.equal(config.env.production.vars.APPROVEFY_LEGACY_PASSWORD_WORKFLOW, "1");
  assert.equal(config.vars.APPROVEFY_LEGACY_PASSWORD_WORKFLOW, "0");
  for (const vars of [config.vars, config.env.production.vars]) {
    assert.equal("APPROVEFY_REGISTRATION_PASSWORD_KEY" in vars, false);
    assert.match(vars.SCOPES, /unauthenticated_write_customers/);
    assert.equal(workflow.isLegacyPasswordWorkflowEnabled(vars), false, "flag alone fails closed");
  }
  assert.equal(
    workflow.isLegacyPasswordWorkflowEnabled({ ...config.env.production.vars, APPROVEFY_REGISTRATION_PASSWORD_KEY: TEST_KEY }),
    true,
  );
  assert.match(read("scripts/staging/run-shopify-dev-isolated.cjs"), /APPROVEFY_LEGACY_PASSWORD_WORKFLOW: "0"/);
});

test("a submitted password is stored or explicitly rejected", () => {
  const base = { password: SECRET, eligibility: "eligible", fieldVisible: true, existingCustomer: false };
  const evaluate = (o) => workflow.evaluateRegistrationPasswordSubmission({ ...base, ...o });
  assert.deepEqual(evaluate({}), { ok: true, store: true });
  assert.deepEqual(evaluate({ password: "" }), { ok: true, store: false });
  assert.deepEqual(evaluate({ password: "", eligibility: "not_classic" }), { ok: true, store: false });
  for (const eligibility of ["workflow_disabled", "not_classic", "permission_missing"]) {
    assert.equal(evaluate({ eligibility }).status, 409);
  }
  assert.equal(evaluate({ eligibility: "unavailable" }).status, 503);
  assert.equal(evaluate({ fieldVisible: false }).status, 409);
  assert.equal(evaluate({ existingCustomer: true }).status, 409);
  assert.equal(evaluate({ password: "abc" }).status, 400);
  assert.equal(evaluate({ password: "x".repeat(41) }).status, 400);
});

test("register API stores the password atomically and never drops it", () => {
  const src = read("app/routes/api.register.tsx");
  assert.doesNotMatch(src, /void password/);
  assert.match(src, /if \(!passwordSubmission\.ok\)/);
  assert.match(src, /afterCreateInTx: storeRegistrationPassword[\s\S]{0,400}persistEncryptedRegistrationPassword/);
  assert.match(src, /if \(!stored\.ok\) throw new Error\(stored\.error\)/);
  assert.match(src, /storeRegistrationPassword\s*\?\s*"Thank you for registering! Your account is approved/);
});

const FORM_JS = "extensions-src/registration-form/registration-form.js";

test("older servers reject a guarded password submission instead of dropping it", async () => {
  const abuse = await loadTsModule("app/lib/registration-abuse.ts");
  const guard = new Function(`${extractFunctions(FORM_JS, ["guardPasswordSubmission"])}; return guardPasswordSubmission;`)();
  const trap = abuse.REGISTRATION_HONEYPOT_FIELD;
  const submit = (fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ [trap]: "", ...fields })) fd.set(k, v);
    guard(fd);
    return fd;
  };
  const accepted = (fd) => abuse.evaluateRegistrationHoneypot(fd.get(trap)).ok;

  const guarded = submit({ password: SECRET });
  assert.equal(guarded.get(trap), workflow.REGISTRATION_PASSWORD_ROLLOUT_GUARD);
  assert.equal(accepted(guarded), false, "a server without the guard must reject");
  assert.equal(workflow.consumeRegistrationPasswordRolloutGuard(guarded, trap), true);
  assert.equal(accepted(guarded), true);
  assert.equal(guarded.get("password"), SECRET);

  for (const fields of [{}, { password: "" }]) {
    const plain = submit(fields);
    assert.equal(workflow.consumeRegistrationPasswordRolloutGuard(plain, trap), false);
    assert.equal(accepted(plain), true);
  }

  const spam = submit({ password: SECRET, [trap]: "http://spam.example" });
  assert.equal(workflow.consumeRegistrationPasswordRolloutGuard(spam, trap), false);
  assert.equal(accepted(spam), false);

  assert.match(read(FORM_JS), /guardPasswordSubmission\(formData\);[\s\S]{0,200}approvefyAppProxyUrl\('register'/);
  const route = read("app/routes/api.register.tsx");
  const consumeAt = route.indexOf("consumeRegistrationPasswordRolloutGuard(formData, REGISTRATION_HONEYPOT_FIELD)");
  assert.ok(consumeAt > 0 && consumeAt < route.indexOf("evaluateRegistrationHoneypot(formData.get"));
  assert.match(route, /!formData\.has\("password"\)\) \{\s*return new Response\(JSON\.stringify\(\{ error: REGISTRATION_PASSWORD_STALE_FORM_ERROR/);
});

test("storefront reconciles a stale password policy from the published snapshot", () => {
  const src = extractFunctions(FORM_JS, [
    "shouldCollectPasswordFromConfig", "getEnabledFormFields", "isPasswordField", "configShowsPasswordField",
    "passwordPolicyChanged", "insertMissingPasswordField", "approvefyCssAttrValue", "getConditionalFieldKey",
  ]);
  const api = new Function("buildFieldHTML", `${src}; return { passwordPolicyChanged, insertMissingPasswordField };`)(
    (f) => `<${f.type}>`,
  );
  const cfg = (on, fields = savedFields()) => ({ fields, customerAuth: { accountVersion: "classic", collectRegistrationPassword: on } });
  assert.equal(api.passwordPolicyChanged(cfg(false), cfg(true)), true);
  assert.equal(api.passwordPolicyChanged(cfg(true), cfg(false)), true);
  assert.equal(api.passwordPolicyChanged(cfg(true), cfg(true)), false);
  assert.equal(api.passwordPolicyChanged(cfg(false), cfg(true, savedFields({ enabled: false }))), false);
  assert.equal(api.passwordPolicyChanged(cfg(true), { fields: [], error: "Failed to load config" }), false);

  const inserted = [];
  const node = (name) => ({ insertAdjacentHTML: (where, html) => inserted.push([name, where, html]) });
  const form = (present) => ({
    querySelector: (sel) => {
      if (sel === 'input[name="password"]') return present ? {} : null;
      if (sel === ".form-fields-grid") return node("grid");
      return sel === '[data-field-key="email"]' ? node("email") : null;
    },
  });
  api.insertMissingPasswordField(form(false), cfg(false));
  api.insertMissingPasswordField(form(true), cfg(true));
  assert.deepEqual(inserted, []);
  api.insertMissingPasswordField(form(false), cfg(true));
  api.insertMissingPasswordField(form(false), cfg(true, savedFields().slice(1)));
  assert.deepEqual(inserted, [["email", "afterend", "<password>"], ["grid", "afterbegin", "<password>"]]);

  const js = read(FORM_JS);
  assert.match(js, /passwordPolicyChanged\(config, fresh\)/);
  assert.match(js, /insertMissingPasswordField\(liquidFormEl, config\)/);
  assert.match(js, /approvefyEnsureFieldsModule\(\)/);
});

test("every admin language has the resend activation copy", async () => {
  const { getCustomerDetailUiStrings } = await loadTsModule("app/lib/customer-detail-admin-ui-i18n.ts");
  const en = getCustomerDetailUiStrings("en");
  for (const lang of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const strings = getCustomerDetailUiStrings(lang);
    for (const key of ["resendActivationLink", "resendActivationHelp"]) {
      assert.ok(strings[key] && strings[key] !== en[key], `${lang}.${key}`);
    }
  }
});

test("a failed password write rolls back the new registration", async () => {
  const quota = await loadTsModule("app/lib/registration-quota-concurrency.server.ts", {
    stubs: { "security.server": "export function sanitizeErrorForLog(e) { return String(e); }" },
  });
  let committed = [];
  const db = {
    $transaction: async (work) => {
      const pending = [];
      const tx = {
        $executeRaw: async () => 0,
        registration: {
          findMany: async () => [],
          count: async () => 0,
          create: async ({ data }) => {
            const row = { id: "reg_tx", ...data };
            pending.push(row);
            return row;
          },
          updateMany: async ({ data }) => {
            Object.assign(pending[0], data);
            return { count: 1 };
          },
        },
      };
      const out = await work(tx);
      committed = pending;
      return out;
    },
  };
  const run = (collect) =>
    quota.persistNewRegistrationAtomically({
      shop: FUTURE,
      merchantPlan: "standard",
      hasUserEmail: true,
      data: { email: "a@example.com", firstName: "A", lastName: "B" },
      flowEmitMode: "none",
      db,
      afterCreateInTx: async (tx, registrationId) => {
        const stored = await persist.persistEncryptedRegistrationPassword({ shop: FUTURE, registrationId, password: SECRET, collect, db: tx });
        if (!stored.ok) throw new Error(stored.error);
      },
    });
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await run(false)).ok, false);
  } finally {
    console.error = originalError;
  }
  assert.equal(committed.length, 0);
  assert.equal((await run(true)).ok, true);
  assert.match(committed[0].passwordHash, /^enc:regpwd:v3:/);
});

test("persistence accepts a blank optional password and reports failures", async () => {
  const row = seed({ passwordHash: null });
  const save = (o) => persist.persistEncryptedRegistrationPassword({ shop: ABM, registrationId: row.id, password: SECRET, collect: true, ...o });
  assert.deepEqual(await save({ password: "" }), { ok: true });
  assert.equal(state.writes, 0);
  assert.equal((await save({ collect: false })).ok, false);
  state.failWrites = true;
  assert.equal((await save({})).ok, false);
  state.failWrites = false;
  assert.deepEqual(await save({}), { ok: true });
  assert.equal(cryptoMod.decryptRegistrationPassword(row.passwordHash, { shop: ABM, registrationId: row.id }).password, SECRET);
});

test("historical registration credentials are never modified", async () => {
  const old = new Date(Date.now() - 400 * DAY);
  const rows = ["enc:v2:abc:def", "a1b2c3:d4e5f6", "$2b$10$legacyhash"].flatMap((passwordHash, i) =>
    ["pending", "approved"].map((status) => seed({ id: `old_${i}_${status}`, status, passwordHash, createdAt: old })),
  );
  const before = structuredClone(rows);
  await persist.purgeExpiredRegistrationPasswords(ABM);
  await persist.purgeExpiredRegistrationPasswords();
  for (const row of rows) {
    assert.equal((await approve(row)).usedPasswordWorkflow, false);
    assert.equal((await approve(row, false)).usedPasswordWorkflow, false);
    await approval.markCreatedCustomerForPasswordActivation(ABM, row.id, CUSTOMER);
    await approval.deleteStoredRegistrationPassword(ABM, row.id);
    await approval.assertStoredRegistrationPasswordUsable(makeAdmin(), ABM, row.id);
    assert.equal(await approval.registrationCreatedCustomerForPasswordActivation(ABM, row.id, CUSTOMER), false);
    await persist.persistEncryptedRegistrationPassword({ shop: ABM, registrationId: row.id, password: "", collect: false });
    assert.equal((await persist.persistEncryptedRegistrationPassword({ shop: ABM, registrationId: row.id, password: SECRET, collect: true })).ok, false);
  }
  assert.deepEqual(rows, before);
  assert.equal(state.writes, 0);
  assert.equal(state.adminCalls.length, 0);
  assert.match(read("app/lib/b2b-approval-engine.server.ts"), /isStoredRegistrationPassword\(reg\.passwordHash\) \? \{ passwordHash: null \}/);
});

test("expired ciphertext is destroyed and the next approval explains it", async () => {
  const old = new Date(Date.now() - 15 * DAY);
  const pending = seed({ createdAt: old });
  const done = seed({ id: "reg_2", status: "approved", createdAt: old });
  const fresh = seed({ id: "reg_3" });
  const other = seed({ id: "reg_4", shop: FUTURE, createdAt: old });
  await persist.purgeExpiredRegistrationPasswords(ABM);
  assert.equal(pending.passwordHash, workflow.REGISTRATION_PASSWORD_EXPIRED_MARKER);
  assert.equal(done.passwordHash, null);
  assert.match(fresh.passwordHash, /^enc:regpwd:v3:/);
  assert.match(other.passwordHash, /^enc:regpwd:v3:/);
  await assert.rejects(approval.assertStoredRegistrationPasswordUsable(makeAdmin(), ABM, pending.id), { message: ERRORS.expired });
  assert.equal(pending.passwordHash, null);
});

test("approval activates a new customer with the original password on any store", async () => {
  for (const shop of [ABM, SHOPRAVI, FUTURE]) {
    state.rows = [];
    state.activations = [];
    const row = seed({ shop });
    await approval.markCreatedCustomerForPasswordActivation(shop, row.id, CUSTOMER);
    assert.equal(await approval.registrationCreatedCustomerForPasswordActivation(shop, row.id, CUSTOMER), true);
    assert.deepEqual(await approve(row), { activated: true, usedPasswordWorkflow: true, activationUrl: null });
    assert.equal(state.activations.length, 1);
    assert.ok(state.activations[0].url.startsWith(`https://${shop}/`));
    assert.match(state.activations[0].body.query, /customerActivateByUrl/);
    assert.equal(state.activations[0].body.variables.password, SECRET);
    assert.equal(row.passwordHash, null);
  }
});

test("existing customer passwords are never overwritten", async () => {
  const row = seed();
  await assert.rejects(approve(row, false), { message: ERRORS.existingCustomer });
  assert.equal(row.passwordHash, null);
  const enabled = seed({ id: "reg_2" });
  state.customerState = "ENABLED";
  await assert.rejects(approve(enabled), { message: ERRORS.alreadyEnabled });
  assert.equal(state.activations.length, 0);
  assert.equal(state.adminCalls.some((q) => q.includes("customerGenerateAccountActivationUrl")), false);
});

test("blocked approvals keep the stored password and fail visibly", async () => {
  const row = seed();
  const cipher = row.passwordHash;
  const expectKept = async (message) => {
    await assert.rejects(approve(row), { message });
    assert.equal(row.passwordHash, cipher);
  };
  process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = "0";
  await expectKept(ERRORS.workflowDisabled);
  await assert.rejects(approval.assertStoredRegistrationPasswordUsable(makeAdmin(), ABM, row.id), { message: ERRORS.workflowDisabled });
  enable();
  state.granted = false;
  await expectKept(ERRORS.permissionMissing);
  state.granted = true;
  state.scopeError = true;
  await expectKept(ERRORS.unavailable);
  state.scopeError = false;
  state.version = "unknown";
  await expectKept(ERRORS.unavailable);
  state.version = "classic";
  state.customerState = null;
  await expectKept(ERRORS.unavailable);
  state.customerState = "DECLINED";
  await expectKept("Classic customer account is not eligible for password activation.");
  state.customerState = "DISABLED";
  state.activate = () => json({ data: { customerActivateByUrl: { customer: null, customerUserErrors: [{ code: "INVALID" }] } } });
  await expectKept("Classic password activation failed.");
});

test("an ambiguous activation outcome is recoverable on retry", async () => {
  const row = seed();
  state.activate = () => json({ errors: [{ message: "Internal error" }] });
  await assert.rejects(approve(row), { message: "Classic password activation failed." });
  assert.ok(row.passwordHash.startsWith(workflow.REGISTRATION_PASSWORD_CLAIM_PREFIX));
  state.customerState = "ENABLED";
  assert.equal((await approve(row)).activated, true);
  assert.equal(row.passwordHash, null);
});

test("a store that left Classic accounts gets an explicit notice", async () => {
  const row = seed();
  state.version = "new";
  await assert.rejects(approve(row), { message: ERRORS.notClassic });
  assert.equal(state.activations.length, 0);
});

test("Storefront activation requires a returned customer", async () => {
  const run = (res) =>
    activation.activateClassicCustomerByUrl({ shop: ABM, storefrontAccessToken: "t", activationUrl: "https://x", password: SECRET, fetchImpl: async () => res });
  assert.equal((await run(json({ errors: [{ message: "Access denied" }] }))).ok, false);
  assert.equal((await run(json({ data: { customerActivateByUrl: null } }))).ok, false);
  assert.equal((await run(json({ data: { customerActivateByUrl: { customer: null, customerUserErrors: [] } } }))).ok, false);
  assert.equal((await run(new Response("nope", { status: 200 }))).ok, false);
});

test("approval messages survive diagnostic sanitizing", async () => {
  const { sanitizeDiagnosticMessage } = await loadTsModule("app/lib/b2b-approval-state.ts");
  for (const message of Object.values(ERRORS)) assert.equal(sanitizeDiagnosticMessage(message), message);
});

test("background reconcile never approves past a stored password", async () => {
  const mod = await loadTsModule("app/models/approval.server.ts", { stubs });
  const row = seed({ email: "a@example.com", customerId: CUSTOMER });
  const admin = makeAdmin();
  assert.equal(await mod.reconcileRegistrationApprovalFromShopify(admin, ABM, row.id, row.email, "tok"), false);
  assert.equal(await mod.reconcileLinkedPendingRegistrationFromShopifyTags(admin, ABM, row.id), false);
  assert.equal(state.adminCalls.length, 0);
  assert.equal(row.status, "pending");
  const src = read("app/models/approval.server.ts");
  assert.equal(src.match(/await rejectStoredPasswordForExistingCustomer\(/g).length, 4);
  assert.match(src, /approveCustomer\(admin, `db-\$\{linkedReg\.id\}`/);
});

const savedFields = (password = {}) => [
  { type: "email", label: "Email", required: true, enabled: true },
  { type: "password", label: "Mot de passe", required: false, enabled: true, ...password },
  { type: "company", label: "Company", required: true, enabled: true },
];

test("restored fields keep saved visibility, requirement, order, and translations", async () => {
  const { buildPublicStorefrontFormSnapshot, assertSnapshotHasNoSecrets } = await loadTsModule("app/lib/storefront-form-snapshot.ts");
  const translations = await loadTsModule("app/lib/translations.server.ts", { keepServerModules: ["translations.server"] });
  const build = (fields, collect = true) =>
    buildPublicStorefrontFormSnapshot({
      revision: "1", formId: "f", formType: "wholesale", heading: "H", description: "D", submitButtonText: "Submit",
      fields, appearanceMode: "custom", appearanceCss: "", defaultLanguage: "fr", languages: ["fr", "en"],
      formTranslations: { fr: { password: "Votre mot de passe", smtpPassword: "leak" } },
      catalogEn: translations.DEFAULT_TRANSLATIONS_EN,
      catalogByLang: translations.DEFAULT_TRANSLATIONS_BY_LANG,
      messages: { pendingTitle: "", pendingMessage: "", successMessage: "" }, showAuthTabs: false,
      collectRegistrationPassword: collect, accountVersion: "classic",
    }).snapshot;
  const types = (s) => s.fields.map((f) => f.type);
  const fields = savedFields();
  const original = structuredClone(fields);
  assert.deepEqual(types(build(fields, false)), ["email", "company"]);
  const restored = build(fields);
  assert.deepEqual(types(restored), ["email", "password", "company"]);
  assert.equal(restored.fields[1].required, false);
  assert.equal(restored.translations.fr.password, "Votre mot de passe");
  assert.deepEqual(assertSnapshotHasNoSecrets(restored), []);
  assert.deepEqual(fields, original);
  assert.equal(build(savedFields({ required: true })).fields[1].required, true);
  assert.deepEqual(types(build(savedFields({ enabled: undefined }))), ["email", "password", "company"]);
  for (const enabled of [false, "false", 0]) {
    assert.deepEqual(types(build(savedFields({ enabled }))), ["email", "company"]);
  }
});

test("required checks follow saved visibility", async () => {
  const { getCoreFieldRequirementsFromConfig } = await loadTsModule("app/lib/registration-validation.ts");
  assert.equal(getCoreFieldRequirementsFromConfig(savedFields({ required: true }), {}).password, true);
  assert.equal(getCoreFieldRequirementsFromConfig(savedFields({ required: false }), {}).password, false);
  assert.equal(getCoreFieldRequirementsFromConfig(savedFields({ required: true, enabled: false }), {}).password, false);
  assert.equal(workflow.formHasVisiblePasswordField(savedFields({ enabled: false })), false);
  assert.equal(workflow.formHasVisiblePasswordField(savedFields()), true);
});

test("Form Builder offers Password once and keeps the existing UI", async () => {
  const { getFieldTypeOptions } = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");
  assert.ok(getFieldTypeOptions("en").some((o) => o.value === "password"));
  assert.equal(getFieldTypeOptions("fr").find((o) => o.value === "password").label, "Mot de passe");
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /if \(!collectRegistrationPassword\) return false;\s*\}[\s\S]{0,300}SINGLE_INSTANCE_FIELD_TYPES\.has\(normalizedType\)/);
  assert.match(src, /resolveCollectRegistrationPassword\(\s*admin,\s*shop,\s*customerAccountsVersion/);
  assert.match(src, /<s-badge tone="neutral">Inactive<\/s-badge>/);
});

test("storefront renders a restored field in place and honors saved visibility", () => {
  const src = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "shouldCollectPasswordFromConfig", "getEnabledFormFields",
  ]);
  const enabled = new Function(`${src}; return getEnabledFormFields;`)();
  const cfg = { customerAuth: { accountVersion: "classic", collectRegistrationPassword: true } };
  assert.deepEqual(enabled(savedFields(), cfg).map((f) => f.type), ["email", "password", "company"]);
  assert.deepEqual(enabled(savedFields({ enabled: false }), cfg).map((f) => f.type), ["email", "company"]);
});

async function loadConfigRoute() {
  const routeStubs = {
    "shopify.server": `export const authenticate = { public: { appProxy: async (r) => ({ session: { shop: new URL(r.url).searchParams.get("shop") }, admin: globalThis.__pw.admin }) } };
      export const unauthenticated = { admin: async () => ({ admin: globalThis.__pw.admin }) };`,
    "db.server": `export default { registration: { findFirst: async () => null, findMany: async () => [], updateMany: async () => ({ count: 0 }) }, formConfig: { findMany: async () => [] } };`,
    "cached-settings.server": `
      export async function getCachedAppSettings(shop) { return { shop, defaultLanguage: "en", enabledLanguages: ["en"], formTranslations: {}, customerApprovalSettings: {}, customerAccountsVersion: globalThis.__pw.version, updatedAt: new Date(0) }; }
      export async function getCachedFormConfig(shop) { return { id: "form_1", shop, name: "F", formType: "wholesale", enabled: true, isDefault: true, fields: globalThis.__pw.fields, updatedAt: new Date(0) }; }
      export async function getStorefrontAppSettings(shop) { return getCachedAppSettings(shop); }
      export async function getStorefrontFormConfig(shop) { return getCachedFormConfig(shop); }`,
    "app-subscription.server": `export async function shopHasActiveAppSubscription() { return true; } export async function resolveStorefrontBillingAccess() { return "active"; }`,
    "shopify-customer-accounts.server": `export async function detectShopifyCustomerAccountsVersion() { return { version: "unknown" }; } export async function resolveStorefrontCustomerAccountsVersion() { return "unknown"; }`,
    "merchant-plan.server": `export async function getMerchantPlanForShop() { return "standard"; } export function filterStorefrontFieldsForPlan(f) { return f; } export function sanitizeFormTypeForPlan(t) { return t || "wholesale"; }`,
    "plan-limits.server": `export async function buildPlanLimitsPayload(s, plan) { return { plan, registrationClosed: false }; } export function planAllowsCustomManualLanguages() { return true; } export function planAllowsMultipleStorefrontLanguages() { return true; }`,
    "enforce-plan-limits.server": `export async function enforceFormPlanLimitsForShop() {} export async function isFormIdAllowedForPlan() { return true; }`,
    "storefront-customer-tags.server": `export async function fetchStorefrontCustomerTags() { return []; }`,
    "shopify-market-countries.server": `export async function fetchActiveMarketCountryCodes() { return null; }`,
    "rate-limit-durable.server": `export async function checkConfigShopRateLimit() { return { allowed: true, retryAfterSeconds: 0 }; }`,
    "storefront-form-snapshot.server": `export function scheduleStorefrontFormSnapshotEnsure() {}`,
    "upload-intent.server": `export function isDirectUploadEnabled() { return false; }`,
  };
  const out = await esbuild.build({
    entryPoints: [path.join(repoRoot, "app/routes/api.config.tsx")],
    bundle: true, write: false, format: "esm", platform: "node", target: "node22", logLevel: "silent",
    plugins: [{
      name: "stubs",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) => {
          const base = path.basename(a.path);
          return Object.hasOwn(routeStubs, base) ? { path: base, namespace: "stub" } : undefined;
        });
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: routeStubs[a.path], loader: "js" }));
      },
    }],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-pw-"));
  const file = path.join(dir, "config.mjs");
  fs.writeFileSync(file, out.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("config API restores the saved field once the store becomes eligible", async () => {
  const route = await loadConfigRoute();
  state.admin = makeAdmin();
  state.fields = savedFields();
  const get = (shop, extra = "logged_in_customer_id=", headers = {}) =>
    route.loader({ request: new Request(`https://app.example/api/config?shop=${shop}&${extra}`, { headers }) });

  state.granted = false;
  const before = await get(ABM);
  const etag = before.headers.get("ETag");
  const off = await before.json();
  assert.equal(off.customerAuth.collectRegistrationPassword, false);
  assert.deepEqual(off.fields.map((f) => f.type), ["email", "company"]);

  state.granted = true;
  const afterGrant = await get(ABM, undefined, { "If-None-Match": etag });
  assert.equal(afterGrant.status, 200);
  const on = await afterGrant.json();
  assert.equal(on.customerAuth.collectRegistrationPassword, true);
  assert.deepEqual(on.fields.map((f) => f.type), ["email", "password", "company"]);
  assert.equal(on.fields[1].required, false);

  assert.equal((await (await get(FUTURE)).json()).customerAuth.collectRegistrationPassword, true);
  assert.equal((await (await get(ABM, "logged_in_customer_id=42")).json()).customerAuth.collectRegistrationPassword, false);

  state.fields = savedFields({ enabled: false });
  assert.equal((await (await get(ABM)).json()).customerAuth.collectRegistrationPassword, false);
  state.fields = savedFields();
  state.version = "new";
  const nca = await (await get(ABM)).json();
  assert.equal(nca.customerAuth.collectRegistrationPassword, false);
  assert.equal(nca.fields.some((f) => f.type === "password"), false);
});
