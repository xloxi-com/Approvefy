/**
 * Phase 13J.7C — Final authentication integrity (behavioral; mocked; no live secrets).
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
  AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
  assertDevOfflineAdminGraphqlAvailable,
  verifyDevOfflineAdminGraphqlAuth,
  resolveDevOfflineAdminGraphqlRequest,
  getDevOfflineAdminOperation,
  listDevOfflineAdminOperations,
  redactDevOfflineAdminGraphqlPayload,
} = await loadTsModule("app/lib/dev-offline-admin-graphql.server.ts");

function mockRequest(headers = {}) {
  return {
    headers: {
      get(name) {
        const key = String(name || "").toLowerCase();
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === key) return v;
        }
        return null;
      },
    },
  };
}

const localEnv = {
  APPROVEFY_DEV_ENV: "local",
  APPROVEFY_DEV_ALLOWED_SHOP: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
  APPROVEFY_DEV_RECOVERY_TOKEN: "c".repeat(32),
};

test("denies production NODE_ENV even when local flags are set", () => {
  const r = assertDevOfflineAdminGraphqlAvailable({
    ...localEnv,
    NODE_ENV: "production",
  });
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
});

test("denies Vercel production and preview runtimes", () => {
  assert.equal(
    assertDevOfflineAdminGraphqlAvailable({ ...localEnv, VERCEL_ENV: "production" }).ok,
    false,
  );
  assert.equal(
    assertDevOfflineAdminGraphqlAvailable({ ...localEnv, VERCEL_ENV: "preview" }).ok,
    false,
  );
  assert.equal(assertDevOfflineAdminGraphqlAvailable({ ...localEnv, VERCEL: "1" }).ok, false);
});

test("denies missing and invalid recovery authorization", () => {
  assert.equal(verifyDevOfflineAdminGraphqlAuth(mockRequest({}), localEnv).status, 401);
  assert.equal(
    verifyDevOfflineAdminGraphqlAuth(
      mockRequest({ Authorization: "Bearer " + "d".repeat(32) }),
      localEnv,
    ).status,
    401,
  );
  assert.equal(
    verifyDevOfflineAdminGraphqlAuth(
      mockRequest({ Authorization: "Bearer " + "c".repeat(32) }),
      localEnv,
    ).ok,
    true,
  );
});

test("denies unauthorized shops and unknown operations", () => {
  assert.equal(
    resolveDevOfflineAdminGraphqlRequest({
      shop: "attacker.myshopify.com",
      operation: "shopIdentity",
    }).status,
    403,
  );
  assert.equal(
    resolveDevOfflineAdminGraphqlRequest({
      shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      operation: "customerDelete",
    }).status,
    400,
  );
});

test("denies caller-supplied GraphQL query and mutation documents", () => {
  const queryDenied = resolveDevOfflineAdminGraphqlRequest({
    shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
    operation: "shopIdentity",
    query: "{ shop { name } }",
  });
  assert.equal(queryDenied.ok, false);
  assert.match(queryDenied.error, /Arbitrary GraphQL/);

  const mutationDenied = resolveDevOfflineAdminGraphqlRequest({
    shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
    operation: "shopIdentity",
    query: "mutation { webhookSubscriptionDelete(id:\"x\") { deletedWebhookSubscriptionId } }",
  });
  assert.equal(mutationDenied.ok, false);
});

test("denies unauthorized / expanding variables on allowlisted ops", () => {
  assert.equal(
    resolveDevOfflineAdminGraphqlRequest({
      shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      operation: "shopIdentity",
      variables: { extra: true },
    }).status,
    400,
  );
  assert.equal(
    resolveDevOfflineAdminGraphqlRequest({
      shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      operation: "customerById",
      variables: {
        id: "gid://shopify/Customer/10189888454703",
        email: "leak@example.com",
      },
    }).status,
    400,
  );
  assert.equal(
    resolveDevOfflineAdminGraphqlRequest({
      shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      operation: "customerById",
      variables: { id: "gid://shopify/Order/1" },
    }).status,
    400,
  );
  assert.equal(
    resolveDevOfflineAdminGraphqlRequest({
      shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      operation: "customersSearch",
      variables: { q: "a".repeat(200) },
    }).status,
    400,
  );
});

test("every allowlisted operation uses a fixed server-owned read-only document", () => {
  for (const id of listDevOfflineAdminOperations()) {
    const def = getDevOfflineAdminOperation(id);
    assert.equal(def.id, id);
    assert.equal(typeof def.query, "string");
    assert.match(def.query, /\bquery\b/i);
    assert.doesNotMatch(def.query, /\bmutation\b/i);
    assert.doesNotMatch(def.query, /\bemail\b/i);
    assert.doesNotMatch(def.query, /\bphone\b/i);
    assert.doesNotMatch(def.query, /\bdefaultAddress\b/i);
    assert.doesNotMatch(def.query, /\baccessToken\b/i);
    assert.doesNotMatch(def.query, /\brefreshToken\b/i);

    const resolved = resolveDevOfflineAdminGraphqlRequest({
      shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      operation: id,
      variables:
        id === "customerById"
          ? { id: "gid://shopify/Customer/10189888454703" }
          : id === "customersSearch"
            ? { q: "T2Pending" }
            : undefined,
    });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.query, def.query);
  }
});

test("credential redaction removes token-shaped payload fields", () => {
  const out = redactDevOfflineAdminGraphqlPayload({
    nested: { accessToken: "shpat_should_go", refreshToken: "shprt_should_go" },
  });
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /shpat_/);
  assert.doesNotMatch(text, /shprt_/);
});

test("recovery bearer is not embedded in storefront assets or Liquid", () => {
  const assets = [
    "extensions/registration-form/assets/registration-form.js",
    "extensions/registration-form/assets/registration-form-upload.js",
    "extensions/registration-form/assets/registration-form.css",
    "extensions/registration-form/blocks/app-embed.liquid",
  ];
  for (const rel of assets) {
    const src = read(rel);
    assert.doesNotMatch(src, /APPROVEFY_DEV_RECOVERY_TOKEN/);
    assert.doesNotMatch(src, /offline-admin-graphql/);
    assert.doesNotMatch(src, /dev-recovery\.token/);
  }
});

test("checkout guard hash algorithms are documented as distinct methods", () => {
  const compare = read("scripts/staging/phase13j7c-checkout-guard-hash-compare.cjs");
  assert.match(compare, /publicContentHash/);
  assert.match(compare, /rawValueHash/);
  assert.match(compare, /fe64ae17416ed016/);
  assert.match(compare, /fd12211228758da2/);
});
