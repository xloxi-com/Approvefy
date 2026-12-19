/**
 * Approvefy V2 — Phase 07 Modernization, REST Removal, Crash-Safe Commit-Before-Grant
 * & Release Readiness Regression Tests.
 *
 * Covers:
 *   Suite 1 — Shopify API Version Modernization (`2026-10`) & Zero Reachable REST Calls
 *   Suite 2 — Zero New Reversible Password Storage & Dedicated Key Encryption Compatibility
 *   Suite 3 — Crash-Safe Commit-Before-Grant Workflow, Process Interruption Recovery (`grant_sync_pending`),
 *             Monotonic Revocation Tombstones, Stale Worker Remote Blocking & Newer-Grant Preservation
 *             on Real Local PG 17.9 + Real Compiled 2026-10 WASM Binary (`function-runner`)
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { after, before, describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

const STAGING_URL = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${staging.STAGING_DB}`;
assert.ok(
  STAGING_URL.includes("127.0.0.1") && STAGING_URL.endsWith("/approvefy_v2_staging"),
  "Phase 07 tests MUST target local isolated staging PostgreSQL only",
);

const apiVerMod = await loadTsModule("app/lib/shopify-api-version.ts");
const themeRestMod = await loadTsModule("app/lib/theme-rest-asset.server.ts");
const configMod = await loadTsModule("app/lib/checkout-validation-config.ts");
const grantsMod = await loadTsModule("app/lib/b2b-checkout-grants.server.ts");
const cryptoMod = await loadTsModule("app/lib/crypto.server.ts");
const engineMod = await loadTsModule("app/lib/b2b-approval-engine.server.ts", {
  keepServerModules: [
    "b2b-persistence.server",
    "approval-audit.server",
    "form-customer-tags.server",
    "b2b-company-settings.server",
    "company-tax-information.server",
    "shopify-b2b-capabilities.server",
    "b2b-checkout-grants.server",
  ],
});

const WASM_PATH = path.join(
  repoRoot,
  "extensions",
  "checkout-validation",
  "target",
  "wasm32-unknown-unknown",
  "release",
  "checkout-validation.wasm",
);

function findFunctionRunnerBinary() {
  const searchDirs = [
    path.join(process.env.APPDATA || "", "npm", "node_modules", "@shopify", "cli", "bin"),
    path.join(repoRoot, "node_modules", "@shopify", "cli", "bin"),
    path.join(process.env.LOCALAPPDATA || "", "shopify-cli-nodejs", "Cache", "function-runner"),
  ];
  for (const dir of searchDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    const found = fs.readdirSync(dir).find((f) => /^function-runner.*(\.exe)?$/i.test(f));
    if (found) return path.join(dir, found);
  }
  return null;
}

const FUNCTION_RUNNER_BIN = findFunctionRunnerBinary();

function runWasmStrictB2bCheck(customerId, companyId, locationId, contactId, grantsJson) {
  assert.ok(fs.existsSync(WASM_PATH), "Compiled WASM missing");
  assert.ok(FUNCTION_RUNNER_BIN && fs.existsSync(FUNCTION_RUNNER_BIN), "function-runner missing");
  const configJson = JSON.stringify(
    configMod.buildCheckoutValidationConfigPayload({
      mode: "strict_b2b",
      requireAuthentication: true,
      approvedTags: ["status:approved"],
      requireCompanyApproval: true,
      requireCompanyContact: true,
      configRevision: 1,
    }),
  );
  const res = spawnSync(
    FUNCTION_RUNNER_BIN,
    ["-f", WASM_PATH, "--export", "cart_validations_generate_run", "--json"],
    {
      input: JSON.stringify({
        buyerJourney: { step: "CHECKOUT_INTERACTION" },
        cart: {
          buyerIdentity: {
            isAuthenticated: true,
            customer: {
              id: customerId,
              hasAnyTag: true,
              approvalGrants: grantsJson ? { value: grantsJson } : null,
            },
            purchasingCompany: {
              company: { id: companyId },
              location: { id: locationId },
              contact: { id: contactId },
            },
          },
        },
        validation: { config: { value: configJson } },
      }),
      encoding: "utf8",
      timeout: 30_000,
    },
  );
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const parsed = JSON.parse(res.stdout);
  return parsed?.output?.operations?.[0]?.validationAdd?.errors ?? [];
}

function collectFilesRecursively(dir, exts) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursively(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 1: SHOPIFY API VERSION MODERNIZATION & ZERO REACHABLE REST CALLS
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 07 Suite 1 — Shopify API 2026-10 Unification & Complete REST Removal", () => {
  test("Centralized API version constants and configs are unified on 2026-10", () => {
    assert.equal(apiVerMod.SHOPIFY_ADMIN_API_VERSION, "2026-10");
    assert.equal(apiVerMod.SHOPIFY_ADMIN_API_VERSION_STRING, "2026-10");
    assert.equal(apiVerMod.SHOPIFY_FUNCTION_API_VERSION, "2026-10");

    const shopifyServer = fs.readFileSync(path.join(repoRoot, "app", "shopify.server.ts"), "utf8");
    assert.ok(shopifyServer.includes("SHOPIFY_ADMIN_API_VERSION"));
    assert.ok(!shopifyServer.includes("ApiVersion.October25"));

    const graphqlRc = fs.readFileSync(path.join(repoRoot, ".graphqlrc.ts"), "utf8");
    assert.ok(graphqlRc.includes("ApiVersion.October26"));

    const fnToml = fs.readFileSync(
      path.join(repoRoot, "extensions", "checkout-validation", "shopify.extension.toml"),
      "utf8",
    );
    assert.ok(fnToml.includes('api_version = "2026-10"'));

    const stagingToml = fs.readFileSync(path.join(repoRoot, "shopify.app.staging-dev.toml"), "utf8");
    assert.ok(stagingToml.includes('api_version = "2026-10"'));
  });

  test("Zero reachable deprecated REST Admin API endpoints or 'unstable' API fallbacks exist in app/", () => {
    const appFiles = collectFilesRecursively(path.join(repoRoot, "app"), [".ts", ".tsx"]);
    const forbiddenPatterns = [
      /\/admin\/api\/[^`'"]+\/(customers|themes|webhooks|assets)[^`'"]*\.json/i,
      /["']unstable["']/,
    ];
    for (const file of appFiles) {
      const src = fs.readFileSync(file, "utf8");
      // Strip single-line & block comments so documentation comments explaining removal don't trip check
      const stripped = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const pat of forbiddenPatterns) {
        assert.ok(
          !pat.test(stripped),
          `Found forbidden REST endpoint or unstable API fallback in ${path.relative(repoRoot, file)}`,
        );
      }
    }
  });

  test("Deprecated putThemeAssetViaRest refuses cleanly without issuing network requests", async () => {
    const res = await themeRestMod.putThemeAssetViaRest(
      "synthetic.myshopify.com",
      "shpat_fake",
      "gid://shopify/OnlineStoreTheme/123",
      "templates/page.json",
      "{}",
    );
    assert.equal(res.ok, false);
    assert.equal(res.accessDenied, false);
    assert.ok(res.error && res.error.includes("Deprecated Shopify REST Asset API"));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 2: LEGACY CREDENTIAL SAFETY & ZERO NEW REVERSIBLE PASSWORDS
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 07 Suite 2 — Zero New Reversible Password Storage & Encryption Compatibility", () => {
  test("api.register.tsx never writes reversible encrypted customer passwords on new registrations", () => {
    const registerSrc = fs.readFileSync(path.join(repoRoot, "app", "routes", "api.register.tsx"), "utf8");
    assert.ok(!registerSrc.includes("encryptSecretV2"), "api.register.tsx must not encrypt customer passwords");
    assert.ok(!registerSrc.includes("function encryptPassword"), "encryptPassword helper must be removed");
  });

  test("Dedicated APPROVEFY_ENCRYPTION_KEY preserves backward-compatible SMTP credential decryption", () => {
    const prevKey = process.env.APPROVEFY_ENCRYPTION_KEY;
    const prevSecret = process.env.SHOPIFY_API_SECRET;
    try {
      process.env.SHOPIFY_API_SECRET = "legacy-shopify-secret-for-test-only-12345";
      delete process.env.APPROVEFY_ENCRYPTION_KEY;
      const legacyCiphertext = cryptoMod.encryptSecretV2("smtp-pass-legacy", "smtp");

      // Rotate to dedicated APPROVEFY_ENCRYPTION_KEY — both legacy AND new ciphertexts must decrypt!
      process.env.APPROVEFY_ENCRYPTION_KEY = "dedicated-prod-key-v2-synthetic-test-67890";
      const newCiphertext = cryptoMod.encryptSecretV2("smtp-pass-rotated", "smtp");

      assert.equal(cryptoMod.decryptSecretCompat(legacyCiphertext, "smtp"), "smtp-pass-legacy");
      assert.equal(cryptoMod.decryptSecretCompat(newCiphertext, "smtp"), "smtp-pass-rotated");
    } finally {
      if (prevKey === undefined) delete process.env.APPROVEFY_ENCRYPTION_KEY;
      else process.env.APPROVEFY_ENCRYPTION_KEY = prevKey;
      if (prevSecret === undefined) delete process.env.SHOPIFY_API_SECRET;
      else process.env.SHOPIFY_API_SECRET = prevSecret;
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 3: CRASH-SAFE COMMIT-BEFORE-GRANT, TOMBSTONES & OUTBOX RECOVERY
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 07 Suite 3 — Crash-Safe Commit-Before-Grant, Tombstones & Recovery (Local PG 17.9 + 2026-10 WASM)", () => {
  let db;
  const SHOP = "phase07-crash.example.myshopify.com";

  before(async () => {
    db = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
    await db.$connect();
    await db.approvalAuditLog.deleteMany({ where: { shop: SHOP } });
    await db.registration.deleteMany({ where: { shop: SHOP } });
    await db.appSettings.deleteMany({ where: { shop: SHOP } });
  });

  after(async () => {
    if (db) {
      await db.approvalAuditLog.deleteMany({ where: { shop: SHOP } });
      await db.registration.deleteMany({ where: { shop: SHOP } });
      await db.appSettings.deleteMany({ where: { shop: SHOP } });
      await db.$disconnect();
    }
  });

  function createFaultInjectableAdmin() {
    let seq = 7000;
    const nextId = (t) => `gid://shopify/${t}/${++seq}`;
    let digestSeq = 1;
    const state = {
      customers: new Map(),
      companies: new Map(),
      grantWriteCount: 0,
    };

    function respond(data) {
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const admin = {
      async graphql(query, options = {}) {
        const q = String(query || "");
        const vars = options.variables ?? {};

        if (q.includes("ApprovefyEnsureMetafieldDefinition") || q.includes("metafieldDefinitionCreate")) {
          return respond({
            metafieldDefinitionCreate: { createdDefinition: { id: "gid://shopify/MetafieldDefinition/7" }, userErrors: [] },
          });
        }
        if (q.includes("ApprovefyShopB2bCapabilities") || q.includes("currentAppInstallation") || q.includes("customerAccountsV2")) {
          return respond({
            shop: {
              plan: { shopifyPlus: true, partnerDevelopment: true, displayName: "Shopify Plus" },
              customerAccountsV2: { customerAccountsVersion: "NEW_CUSTOMER_ACCOUNTS" },
            },
            currentAppInstallation: {
              accessScopes: [
                { handle: "read_customers" },
                { handle: "write_customers" },
                { handle: "read_companies" },
                { handle: "write_companies" },
                { handle: "read_validations" },
                { handle: "write_validations" },
              ],
            },
          });
        }
        if (q.includes("ApprovefyCustomerCheckoutGrants")) {
          const c = state.customers.get(vars.id);
          return respond({
            customer: c
              ? {
                  id: c.id,
                  approvalGrants: c.grantValue
                    ? { id: `${c.id}/mf`, value: c.grantValue, type: "json", compareDigest: c.grantDigest }
                    : null,
                }
              : null,
          });
        }
        if (q.includes("ApprovefySetCheckoutMetafields")) {
          state.grantWriteCount += 1;
          const item = vars.metafields[0];
          const c = state.customers.get(item.ownerId);
          if (c && c.grantDigest !== null && item.compareDigest !== c.grantDigest) {
            return respond({
              metafieldsSet: {
                metafields: [],
                userErrors: [
                  { field: ["metafields", "0", "compareDigest"], code: "COMPARE_DIGEST_MISMATCH", message: "Compare digest mismatch." },
                ],
              },
            });
          }
          if (c) {
            c.grantValue = item.value;
            c.grantDigest = `digest-${++digestSeq}`;
          }
          return respond({
            metafieldsSet: {
              metafields: [{ id: `${item.ownerId}/mf`, namespace: item.namespace, key: item.key, value: item.value, compareDigest: c?.grantDigest ?? null }],
              userErrors: [],
            },
          });
        }
        if (q.includes("customer(id:")) {
          const c = state.customers.get(vars.id);
          return respond({
            customer: c ? { id: c.id, email: c.email, firstName: "Crash", lastName: "Buyer", tags: c.tags || [], companyContactProfiles: [] } : null,
          });
        }
        if (q.includes("customers(first:")) {
          return respond({ customers: { nodes: [] } });
        }
        if (q.includes("customerCreate(")) {
          const id = nextId("Customer");
          state.customers.set(id, { id, email: vars.input.email, tags: [], grantValue: null, grantDigest: null });
          return respond({ customerCreate: { customer: { id, email: vars.input.email }, userErrors: [] } });
        }
        if (q.includes("companies(first:")) {
          return respond({ companies: { nodes: [] } });
        }
        if (q.includes("companyCreate(")) {
          const coId = nextId("Company");
          const locId = nextId("CompanyLocation");
          const co = {
            id: coId,
            name: vars.input.company.name,
            externalId: vars.input.company.externalId ?? null,
            locations: [{ id: locId, name: vars.input.company.name }],
            contactRoles: [{ id: `${coId}/role/ordering`, name: "Ordering only" }],
            contacts: [],
          };
          state.companies.set(coId, co);
          return respond({
            companyCreate: {
              company: { id: coId, name: co.name, externalId: co.externalId, locations: { nodes: co.locations }, mainContact: null },
              userErrors: [],
            },
          });
        }
        if (q.includes("company(id:")) {
          const co = state.companies.get(vars.id);
          return respond({
            company: co
              ? {
                  id: co.id,
                  name: co.name,
                  externalId: co.externalId,
                  contactCount: co.contacts.length,
                  ordersCount: { count: 0 },
                  mainContact: null,
                  defaultRole: co.contactRoles[0],
                  contactRoles: { nodes: co.contactRoles, pageInfo: { hasNextPage: false, endCursor: null } },
                  locations: { nodes: co.locations, pageInfo: { hasNextPage: false, endCursor: null } },
                  contacts: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
                }
              : null,
          });
        }
        if (q.includes("companyAssignCustomerAsContact(")) {
          const co = state.companies.get(vars.companyId);
          const ct = { id: nextId("CompanyContact"), customerId: vars.customerId, roleAssignments: [] };
          co.contacts.push(ct);
          return respond({ companyAssignCustomerAsContact: { companyContact: { id: ct.id }, userErrors: [] } });
        }
        if (q.includes("companyAssignMainContact(")) {
          return respond({ companyAssignMainContact: { company: { id: vars.companyId }, userErrors: [] } });
        }
        if (q.includes("companyContactAssignRoles(")) {
          for (const co of state.companies.values()) {
            const ct = co.contacts.find((x) => x.id === vars.companyContactId);
            if (ct) {
              const created = vars.rolesToAssign.map((r) => {
                const raId = nextId("CompanyContactRoleAssignment");
                ct.roleAssignments.push({ id: raId, roleId: r.companyContactRoleId, roleName: "Ordering only", locationId: r.companyLocationId });
                return { id: raId, role: { id: r.companyContactRoleId, name: "Ordering only" }, companyLocation: { id: r.companyLocationId } };
              });
              return respond({ companyContactAssignRoles: { roleAssignments: created, userErrors: [] } });
            }
          }
        }
        if (q.includes("companyContact(id:")) {
          for (const co of state.companies.values()) {
            const ct = co.contacts.find((x) => x.id === vars.id);
            if (ct) {
              return respond({
                companyContact: {
                  id: ct.id,
                  customer: { id: ct.customerId, email: state.customers.get(ct.customerId)?.email ?? null },
                  company: { id: co.id, name: co.name },
                  roleAssignments: {
                    nodes: ct.roleAssignments.map((ra) => ({
                      id: ra.id,
                      company: { id: co.id },
                      companyLocation: { id: ra.locationId },
                      role: { id: ra.roleId, name: ra.roleName },
                    })),
                    pageInfo: { hasNextPage: false, endCursor: null },
                  },
                },
              });
            }
          }
          return respond({ companyContact: null });
        }
        if (q.includes("companyLocationUpdate")) {
          return respond({ companyLocationUpdate: { companyLocation: { id: vars.companyLocationId }, userErrors: [] } });
        }
        if (q.includes("companyLocationTaxSettingsUpdate")) {
          return respond({ companyLocationTaxSettingsUpdate: { companyLocation: { id: vars.companyLocationId }, userErrors: [] } });
        }
        if (q.includes("V2CustomerTagsBatch")) {
          return respond({ tagsRemove: { node: { id: vars.id }, userErrors: [] }, tagsAdd: { node: { id: vars.id }, userErrors: [] } });
        }
        if (q.includes("shop { name email }")) {
          return respond({ shop: { name: "Synthetic P7 Shop", email: "merchant@staging.invalid" } });
        }
        throw new Error(`Unhandled P7 mock GraphQL op: ${q.slice(0, 120)}`);
      },
    };

    return { admin, state };
  }

  test("Commit-Before-Grant: Process termination right after Step 12 leaves ZERO active grants, sends ZERO emails, and recovers cleanly via syncPendingCheckoutGrantOutbox", async () => {
    const reg = await db.registration.create({
      data: {
        shop: SHOP,
        email: "sigkill-recovery@example.test",
        firstName: "Crash",
        lastName: "Recovery",
        company: "Outbox Industries",
        status: "pending",
        approvalState: "pending",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    const { admin, state } = createFaultInjectableAdmin();
    let sentEmails = 0;
    const mockNotifier = {
      async sendApproval() {
        sentEmails += 1;
        return { sent: true };
      },
      async sendRejection() {
        return { sent: true };
      },
    };

    // Simulate hard process crash right AFTER Step 12 commits grant_sync_pending + grantOutbox, BEFORE Step 13 writes to Shopify!
    let crashed = false;
    try {
      await engineMod.executeVerifiedCompanyApproval(admin, {
        shop: SHOP,
        registrationId: reg.id,
        actorType: "admin",
        sendNotification: true,
        notificationAdapter: mockNotifier,
        leaseDurationMs: 10, // short lease so recovery worker can reclaim cleanly after simulated crash
        db,
        hooks: {
          afterStep: async (step) => {
            if (step === "before_checkout_grant_publish") {
              crashed = true;
              throw new Error("SIMULATED_SIGKILL_BEFORE_GRANT_PUBLISH");
            }
          },
        },
      });
    } catch {
      // ignore if propagated
    }

    assert.equal(crashed, true);
    // CRITICAL INVARIANT 1: ZERO remote checkout grant writes happened before crash!
    assert.equal(state.grantWriteCount, 0, "Uncommitted / interrupted before publish MUST produce 0 grant writes");
    // CRITICAL INVARIANT 2: ZERO misleading approval emails sent while purchasing access is pending!
    assert.equal(sentEmails, 0, "Approval email MUST NOT be sent while grant sync is pending");

    // Verify durable outbox persisted in PostgreSQL & force state to grant_sync_pending with expired lease (simulating SIGKILL where catch block never ran!)
    const midRow = await db.registration.findUnique({ where: { id: reg.id } });
    const midMeta = midRow.customData._approvefyV2Workflow;
    assert.ok(midMeta.grantOutbox && midMeta.grantOutbox.action === "publish", "Durable grantOutbox MUST exist in DB");

    await db.registration.update({
      where: { id: reg.id },
      data: {
        approvalState: "grant_sync_pending",
        approvalLeaseExpiresAt: new Date(Date.now() - 5_000),
      },
    });

    // Verify 2026-10 WASM strictly blocks checkout while grant_sync_pending
    const customer = [...state.customers.values()][0];
    const co = [...state.companies.values()][0];
    const blockedErrs = runWasmStrictB2bCheck(
      customer.id,
      co.id,
      co.locations[0].id,
      co.contacts[0].id,
      customer.grantValue,
    );
    assert.ok(blockedErrs.length > 0, "2026-10 WASM MUST block checkout while grant_sync_pending");

    // Now run durable outbox recovery worker!
    const recovery = await engineMod.syncPendingCheckoutGrantOutbox(admin, {
      shop: SHOP,
      registrationId: reg.id,
      actorType: "system",
      sendNotification: true,
      notificationAdapter: mockNotifier,
      db,
    });
    assert.equal(recovery.ok, true);
    assert.equal(recovery.recovered, true);
    assert.equal(recovery.approvalState, "verified_approved");
    assert.equal(recovery.status, "approved");
    assert.equal(sentEmails, 1, "Approval email sent ONCE only after verified grant + commit");

    // Verify 2026-10 WASM now ALLOWS checkout!
    const allowedErrs = runWasmStrictB2bCheck(
      customer.id,
      co.id,
      co.locations[0].id,
      co.contacts[0].id,
      customer.grantValue,
    );
    assert.equal(allowedErrs.length, 0, "2026-10 WASM MUST allow checkout after outbox recovery");
  });

  test("Monotonic Revocation Tombstones block delayed/stale approval workers AND compensating revoke NEVER deletes newer valid approvals", async () => {
    const custId = "gid://shopify/Customer/7701";
    const coId = "gid://shopify/Company/7711";
    const locId = "gid://shopify/CompanyLocation/7712";
    const ctId = "gid://shopify/CompanyContact/7713";

    const { admin, state } = createFaultInjectableAdmin();
    state.customers.set(custId, { id: custId, email: "tombstone@example.test", tags: [], grantValue: null, grantDigest: null });

    // 1. Approval v1 published at rev 5
    const pub1 = await grantsMod.publishVerifiedCheckoutApprovalGrant(admin, {
      customerGid: custId,
      companyGid: coId,
      locationGid: locId,
      contactGid: ctId,
      expectedRevision: 5,
    });
    assert.equal(pub1.ok, true);
    assert.equal(pub1.revision, 5);

    // 2. Revocation occurs at rev 6 — removes rev 5 grant and persists tombstone rev 6
    const rev1 = await grantsMod.revokeCheckoutApprovalGrantInShopify(admin, {
      customerGid: custId,
      companyGid: coId,
      locationGid: locId,
      contactGid: ctId,
      revocationRevision: 6,
    });
    assert.equal(rev1.ok, true);
    assert.equal(rev1.verifiedRemoved, true);

    // 3. Delayed/stale approval worker from rev 5 wakes up and tries to publish -> BLOCKED by tombstone!
    const stalePub = await grantsMod.publishVerifiedCheckoutApprovalGrant(admin, {
      customerGid: custId,
      companyGid: coId,
      locationGid: locId,
      contactGid: ctId,
      expectedRevision: 5,
    });
    assert.equal(stalePub.ok, false);
    assert.equal(stalePub.staleRevisionBlocked, true, "Stale approval worker MUST be blocked by revocation tombstone");

    // WASM MUST STILL BLOCK checkout (tombstones are transparent to WASM & grant list is empty)!
    const errsAfterRevoke = runWasmStrictB2bCheck(custId, coId, locId, ctId, state.customers.get(custId).grantValue);
    assert.ok(errsAfterRevoke.length > 0, "WASM MUST block revoked customer");

    // 4. Legitimate newer approval succeeds at rev 10
    const pubNew = await grantsMod.publishVerifiedCheckoutApprovalGrant(admin, {
      customerGid: custId,
      companyGid: coId,
      locationGid: locId,
      contactGid: ctId,
      expectedRevision: 10,
    });
    assert.equal(pubNew.ok, true);
    assert.equal(pubNew.revision, 10);

    // 5. Delayed compensating revocation from old rev 7 runs -> MUST NOT delete newer rev 10 grant!
    const oldCompensate = await grantsMod.revokeCheckoutApprovalGrantInShopify(admin, {
      customerGid: custId,
      companyGid: coId,
      locationGid: locId,
      contactGid: ctId,
      revocationRevision: 7,
    });
    assert.equal(oldCompensate.ok, true);
    assert.equal(oldCompensate.preservedNewerCount, 1, "Older revocation MUST preserve newer valid grant (rev 10 > 7)");

    // WASM MUST STILL ALLOW the newer valid rev 10 approval (even with tombstones present in JSON)!
    const errsAfterNewValid = runWasmStrictB2bCheck(custId, coId, locId, ctId, state.customers.get(custId).grantValue);
    assert.equal(errsAfterNewValid.length, 0, "WASM MUST allow newer valid approval when tombstones coexist in JSON");
  });
});
