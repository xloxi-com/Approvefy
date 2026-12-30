/**
 * Targeted Legacy Classic password workflow tests:
 * registration encryption, tenant binding, approval/rejection deletion,
 * GraphQL activation, and New Customer Accounts remaining passwordless.
 * Never logs plaintext passwords.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const TEST_KEY = "legacy-password-test-key-32chars!!";

test("collection stays off without the dedicated flag and key", async () => {
  const prevFlag = process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW;
  const prevKey = process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY;
  delete process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW;
  delete process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY;
  try {
    const auth = await loadTsModule("app/lib/storefront-auth.ts");
    const workflow = await loadTsModule("app/lib/legacy-password-workflow.ts");
    assert.equal(auth.shouldCollectRegistrationPassword("classic"), false);
    assert.equal(auth.shouldCollectRegistrationPassword("new"), false);
    assert.equal(workflow.isLegacyPasswordWorkflowEnabled(), false);
    assert.equal(workflow.shouldCollectLegacyRegistrationPassword("classic"), false);
    assert.equal(workflow.shouldCollectLegacyRegistrationPassword("new"), false);
  } finally {
    if (prevFlag == null) delete process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW;
    else process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = prevFlag;
    if (prevKey == null) delete process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY;
    else process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY = prevKey;
  }
});

test("collection enables only for Classic when flag and dedicated key are present", async () => {
  const prevFlag = process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW;
  const prevKey = process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY;
  process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = "1";
  process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY = TEST_KEY;
  try {
    const auth = await loadTsModule("app/lib/storefront-auth.ts");
    const workflow = await loadTsModule("app/lib/legacy-password-workflow.ts");
    assert.equal(auth.shouldCollectRegistrationPassword("classic"), true);
    assert.equal(auth.shouldCollectRegistrationPassword("new"), false);
    assert.equal(auth.shouldCollectRegistrationPassword("disabled"), false);
    assert.equal(auth.shouldCollectRegistrationPassword("unknown"), false);
    assert.equal(
      workflow.shouldCollectLegacyRegistrationPassword("classic", process.env, "shopravi-nl.myshopify.com"),
      true,
    );
    assert.equal(workflow.shouldCollectLegacyRegistrationPassword("classic"), false);
    assert.equal(
      workflow.shouldCollectLegacyRegistrationPassword("classic", process.env, "other-merchant.myshopify.com"),
      true,
    );
    assert.equal(
      workflow.shouldCollectLegacyRegistrationPassword("new", process.env, "shopravi-nl.myshopify.com"),
      false,
    );
    assert.equal(workflow.shouldCollectLegacyRegistrationPassword("new"), false);
  } finally {
    if (prevFlag == null) delete process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW;
    else process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = prevFlag;
    if (prevKey == null) delete process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY;
    else process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY = prevKey;
  }
});

test("AES-256-GCM binds ciphertext to shop and registration and rejects cross-tenant decrypt", async () => {
  const crypto = await loadTsModule("app/lib/registration-password-crypto.server.ts", {
    keepServerModules: ["registration-password-crypto.server"],
  });
  const env = { APPROVEFY_REGISTRATION_PASSWORD_KEY: TEST_KEY };
  const cipher = crypto.encryptRegistrationPassword("CorrectHorse", {
    shop: "alpha.myshopify.com",
    registrationId: "reg_1",
  }, { env, now: 1_700_000_000_000 });
  assert.match(cipher, /^enc:regpwd:v3:/);
  assert.equal(cipher.includes("CorrectHorse"), false);
  const ok = crypto.decryptRegistrationPassword(cipher, {
    shop: "alpha.myshopify.com",
    registrationId: "reg_1",
  }, { env, now: 1_700_000_000_000 });
  assert.equal(ok?.password, "CorrectHorse");
  assert.equal(
    crypto.decryptRegistrationPassword(cipher, {
      shop: "beta.myshopify.com",
      registrationId: "reg_1",
    }, { env, now: 1_700_000_000_000 }),
    null,
  );
  assert.equal(
    crypto.decryptRegistrationPassword(cipher, {
      shop: "alpha.myshopify.com",
      registrationId: "reg_2",
    }, { env, now: 1_700_000_000_000 }),
    null,
  );
  assert.equal(
    crypto.decryptRegistrationPassword(cipher, {
      shop: "alpha.myshopify.com",
      registrationId: "reg_1",
    }, { env, now: 1_700_000_000_000 + 15 * 24 * 60 * 60 * 1000 }),
    null,
  );
});

test("encryption fails closed without the dedicated key and never reuses the shared app key", async () => {
  const crypto = await loadTsModule("app/lib/registration-password-crypto.server.ts", {
    keepServerModules: ["registration-password-crypto.server"],
  });
  assert.throws(
    () =>
      crypto.encryptRegistrationPassword("CorrectHorse", {
        shop: "alpha.myshopify.com",
        registrationId: "reg_1",
      }, { env: { APPROVEFY_ENCRYPTION_KEY: TEST_KEY } }),
    /Missing dedicated registration password encryption key/,
  );
  const src = read("app/lib/registration-password-crypto.server.ts");
  assert.match(src, /APPROVEFY_REGISTRATION_PASSWORD_KEY/);
  assert.doesNotMatch(src, /env\.APPROVEFY_ENCRYPTION_KEY|process\.env\.APPROVEFY_ENCRYPTION_KEY/);
  assert.doesNotMatch(src, /env\.SHOPIFY_API_SECRET|process\.env\.SHOPIFY_API_SECRET/);
});

test("approval, rejection, and company deny delete stored passwords", () => {
  const approval = read("app/models/approval.server.ts");
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  const helper = read("app/lib/legacy-password-approval.server.ts");
  assert.match(approval, /passwordHash: null/);
  assert.match(approval, /deleteStoredRegistrationPassword/);
  assert.match(engine, /passwordHash: null/);
  assert.match(helper, /Never overwrites an existing enabled customer's password|createdByThisRegistration/);
  assert.match(helper, /createdNewCustomer/);
  assert.doesNotMatch(helper, /password_confirmation/);
});

test("Storefront activation uses customerActivateByUrl and fails closed without a token", async () => {
  const activation = await loadTsModule("app/lib/storefront-customer-activation.server.ts", {
    keepServerModules: ["storefront-customer-activation.server"],
  });
  const missing = await activation.activateClassicCustomerByUrl({
    shop: "alpha.myshopify.com",
    storefrontAccessToken: "",
    activationUrl: "https://alpha.myshopify.com/account/activate/1/token",
    password: "CorrectHorse",
  });
  assert.equal(missing.ok, false);

  const calls = [];
  const ok = await activation.activateClassicCustomerByUrl({
    shop: "alpha.myshopify.com",
    storefrontAccessToken: "storefront-token",
    activationUrl: "https://alpha.myshopify.com/account/activate/1/token",
    password: "CorrectHorse",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), body: String(init.body) });
      return {
        ok: true,
        json: async () => ({
          data: { customerActivateByUrl: { customer: { id: "gid://shopify/Customer/1" }, customerUserErrors: [] } },
        }),
      };
    },
  });
  assert.equal(ok.ok, true);
  assert.match(calls[0].url, /\/api\/2026-10\/graphql\.json$/);
  assert.match(calls[0].body, /customerActivateByUrl/);
  assert.equal(calls[0].body.includes("CorrectHorse"), true);
});

test("collection stays off for Classic shops that have not granted activation permission", async () => {
  const prevFlag = process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW;
  const prevKey = process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY;
  process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = "1";
  process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY = TEST_KEY;
  try {
    const permission = await loadTsModule("app/lib/legacy-password-permission.server.ts", {
      keepServerModules: ["app-scopes.server"],
    });
    assert.equal(permission.grantedScopesIncludeClassicPasswordActivation(["write_customers"]), false);
    assert.equal(
      permission.grantedScopesIncludeClassicPasswordActivation(["unauthenticated_write_customers"]),
      true,
    );
    const missingAdmin = {
      graphql: async () => ({
        json: async () => ({
          data: { currentAppInstallation: { accessScopes: [{ handle: "write_customers" }] } },
        }),
      }),
    };
    const grantedAdmin = {
      graphql: async () => ({
        json: async () => ({
          data: {
            currentAppInstallation: {
              accessScopes: [{ handle: "unauthenticated_write_customers" }],
            },
          },
        }),
      }),
    };
    assert.equal(
      await permission.resolveCollectRegistrationPassword(missingAdmin, "shopravi-nl.myshopify.com", "classic"),
      false,
    );
    assert.equal(await permission.resolveCollectRegistrationPassword(null, "shopravi-nl.myshopify.com", "classic"), false);
    assert.equal(
      await permission.resolveCollectRegistrationPassword(grantedAdmin, "shopravi-nl.myshopify.com", "classic"),
      true,
    );
    assert.equal(
      await permission.resolveCollectRegistrationPassword(grantedAdmin, "test-kqnmlfaz.myshopify.com", "classic"),
      true,
    );
    assert.equal(
      await permission.resolveCollectRegistrationPassword(grantedAdmin, "shopravi-nl.myshopify.com", "new"),
      false,
    );
    assert.equal(
      await permission.resolveCollectRegistrationPassword(grantedAdmin, "shopravi-nl.myshopify.com", "unknown"),
      false,
    );
  } finally {
    if (prevFlag == null) delete process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW;
    else process.env.APPROVEFY_LEGACY_PASSWORD_WORKFLOW = prevFlag;
    if (prevKey == null) delete process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY;
    else process.env.APPROVEFY_REGISTRATION_PASSWORD_KEY = prevKey;
  }
});

test("production scopes request Classic password activation after owner-authorized expansion", () => {
  const prod = read("shopify.app.toml");
  const staging = read("shopify.app.staging-dev.toml");
  const hosted = read("tests/fixtures/shopify-preview/shopify.app.toml");
  const wrangler = read("wrangler.jsonc");
  const scopes = read("app/lib/app-scopes.server.ts");
  assert.match(prod, /scopes = "[^"]*unauthenticated_write_customers/);
  assert.match(hosted, /scopes = "[^"]*unauthenticated_write_customers/);
  assert.match(staging, /scopes = "[^"]*unauthenticated_write_customers/);
  assert.match(wrangler, /"SCOPES": "[^"]*unauthenticated_write_customers/);
  assert.match(
    wrangler,
    /approvefy-production[\s\S]*"SCOPES": "[^"]*unauthenticated_write_customers/,
  );
  assert.match(scopes, /OPTIONAL_CLASSIC_PASSWORD_ACTIVATION_SCOPES/);
  assert.doesNotMatch(
    scopes,
    /export const APP_OAUTH_SCOPES = \[[^\]]*unauthenticated_write_customers/,
  );
});

test("runtime collection call sites require the shop permission gate", () => {
  for (const file of [
    "app/routes/api.config.tsx",
    "app/routes/api.register.tsx",
    "app/routes/app.form-builder.tsx",
    "app/lib/storefront-form-snapshot.server.ts",
    "app/lib/settings-section-diagnostics.server.ts",
  ]) {
    assert.match(read(file), /resolveCollectRegistrationPassword|resolveRegistrationPasswordEligibility/);
  }
});

test("no shop allowlist remains and an empty shop fails closed", async () => {
  const workflow = await loadTsModule("app/lib/legacy-password-workflow.ts");
  const env = {
    APPROVEFY_LEGACY_PASSWORD_WORKFLOW: "1",
    APPROVEFY_REGISTRATION_PASSWORD_KEY: TEST_KEY,
    // A leftover value from the earlier rollout must not restrict other shops.
    APPROVEFY_LEGACY_PASSWORD_SHOPS: "shopravi-nl.myshopify.com",
  };
  assert.equal(workflow.resolveLegacyPasswordShopAllowlist, undefined);
  assert.equal(workflow.isLegacyPasswordShopAllowed, undefined);
  for (const shop of ["shopravi-nl.myshopify.com", "abm-grossiste.myshopify.com", "future-merchant.myshopify.com"]) {
    assert.equal(workflow.isLegacyPasswordWorkflowEnabledForShop(shop, env), true);
  }
  assert.equal(workflow.isLegacyPasswordWorkflowEnabledForShop("", env), false);
  assert.equal(workflow.isLegacyPasswordWorkflowEnabledForShop("   ", env), false);
  for (const file of [
    "app/lib/legacy-password-workflow.ts",
    "app/lib/legacy-password-permission.server.ts",
    "app/lib/app-scopes.server.ts",
    "wrangler.jsonc",
    ".env.example",
    ".dev.vars.example",
  ]) {
    assert.doesNotMatch(read(file), /shopravi|APPROVEFY_LEGACY_PASSWORD_SHOPS/i, file);
  }
});

test("activation failure restores the original encrypted password and keeps retries safe", () => {
  const helper = read("app/lib/legacy-password-approval.server.ts");
  assert.match(read("app/lib/legacy-password-workflow.ts"), /claim:regpwd:v3:/);
  assert.match(helper, /REGISTRATION_PASSWORD_CLAIM_PREFIX/);
  assert.match(helper, /passwordHash: originalHash/);
  assert.match(helper, /Classic password activation is already in progress/);
  assert.match(helper, /if \(state === "ENABLED"\)/);
  assert.match(helper, /createdByThisRegistration/);
  assert.match(helper, /await clearStoredPassword\(shop, registrationId\)/);
});

test("New Customer Accounts remain passwordless in Form Builder, register, and snapshot policy", () => {
  const formBuilder = read("app/routes/app.form-builder.tsx");
  const register = read("app/routes/api.register.tsx");
  const snapshot = read("app/lib/storefront-form-snapshot.ts");
  assert.match(formBuilder, /New Customer Accounts stay passwordless/);
  assert.match(register, /resolveRegistrationPasswordEligibility/);
  assert.match(snapshot, /accountVersion === "classic"/);
});
