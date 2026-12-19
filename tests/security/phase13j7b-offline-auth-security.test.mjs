/**
 * Phase 13J.7B — Offline auth security hardening (mocked; no live tokens).
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
  assertDevOfflineAdminGraphqlAvailable,
  verifyDevOfflineAdminGraphqlAuth,
  resolveDevOfflineAdminGraphqlRequest,
  redactDevOfflineAdminGraphqlPayload,
  listDevOfflineAdminOperations,
  classifyOfflineSessionExpiry,
} = await (async () => {
  const policy = await loadTsModule("app/lib/dev-offline-admin-graphql.server.ts");
  const offline = await loadTsModule("app/lib/offline-admin.server.ts", {
    keepServerModules: ["offline-admin.server"],
  });
  return { ...policy, classifyOfflineSessionExpiry: offline.classifyOfflineSessionExpiry };
})();

const staging = require(path.join(root, "scripts/staging/lib/offline-admin-graphql.cjs"));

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

test("production / Vercel signals deny offline Admin GraphQL diagnostic", () => {
  assert.equal(
    assertDevOfflineAdminGraphqlAvailable({
      APPROVEFY_DEV_ENV: "local",
      APPROVEFY_DEV_ALLOWED_SHOP: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      VERCEL: "1",
    }).ok,
    false,
  );
  assert.equal(
    assertDevOfflineAdminGraphqlAvailable({
      APPROVEFY_DEV_ENV: "local",
      APPROVEFY_DEV_ALLOWED_SHOP: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      NODE_ENV: "production",
    }).status,
    404,
  );
});

test("missing allowlist or non-local env denies availability", () => {
  assert.equal(assertDevOfflineAdminGraphqlAvailable({}).ok, false);
  assert.equal(
    assertDevOfflineAdminGraphqlAvailable({
      APPROVEFY_DEV_ENV: "local",
      APPROVEFY_DEV_ALLOWED_SHOP: "other.myshopify.com",
    }).status,
    403,
  );
  assert.equal(
    assertDevOfflineAdminGraphqlAvailable({
      APPROVEFY_DEV_ENV: "local",
    }).status,
    503,
  );
});

test("anonymous proxy access denied", () => {
  const env = {
    APPROVEFY_DEV_ENV: "local",
    APPROVEFY_DEV_ALLOWED_SHOP: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
    APPROVEFY_DEV_RECOVERY_TOKEN: "a".repeat(32),
  };
  const denied = verifyDevOfflineAdminGraphqlAuth(mockRequest({}), env);
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 401);
});

test("wrong bearer token denied", () => {
  const env = {
    APPROVEFY_DEV_ENV: "local",
    APPROVEFY_DEV_ALLOWED_SHOP: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
    APPROVEFY_DEV_RECOVERY_TOKEN: "a".repeat(32),
  };
  const denied = verifyDevOfflineAdminGraphqlAuth(
    mockRequest({ Authorization: "Bearer " + "b".repeat(32) }),
    env,
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 401);
});

test("authorized shop + token accepted for availability/auth", () => {
  const env = {
    APPROVEFY_DEV_ENV: "local",
    APPROVEFY_DEV_ALLOWED_SHOP: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
    APPROVEFY_DEV_RECOVERY_TOKEN: "a".repeat(32),
  };
  const ok = verifyDevOfflineAdminGraphqlAuth(
    mockRequest({ Authorization: "Bearer " + "a".repeat(32) }),
    env,
  );
  assert.equal(ok.ok, true);
});

test("unauthorized shop rejected", () => {
  const bad = resolveDevOfflineAdminGraphqlRequest({
    shop: "evil.myshopify.com",
    operation: "shopIdentity",
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 403);
});

test("arbitrary GraphQL document forwarding rejected", () => {
  const bad = resolveDevOfflineAdminGraphqlRequest({
    shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
    operation: "shopIdentity",
    query: "mutation { customerDelete(input:{id:\"x\"}) { deletedCustomerId } }",
  });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Arbitrary GraphQL/);
});

test("unknown operation and mutation-like ids rejected", () => {
  const unknown = resolveDevOfflineAdminGraphqlRequest({
    shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
    operation: "customerDelete",
  });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, 400);
});

test("operation allowlist is read-only named ops only", () => {
  const ops = listDevOfflineAdminOperations();
  assert.ok(ops.includes("shopIdentity"));
  assert.ok(ops.includes("customerById"));
  assert.ok(!ops.includes("customerCreate"));
  assert.ok(!ops.includes("tagsAdd"));
  for (const id of ops) {
    const ok = resolveDevOfflineAdminGraphqlRequest({
      shop: AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP,
      operation: id,
      variables:
        id === "customerById"
          ? { id: "gid://shopify/Customer/10189888454703" }
          : id === "customersSearch"
            ? { q: "T2Pending" }
            : undefined,
    });
    assert.equal(ok.ok, true, id);
    assert.doesNotMatch(ok.query, /\bmutation\b/i);
  }
});

test("credential redaction strips tokens from payloads", () => {
  const redacted = redactDevOfflineAdminGraphqlPayload({
    accessToken: "shpat_abc123",
    nested: { refreshToken: "shprt_xyz999", note: "ok" },
  });
  const text = JSON.stringify(redacted);
  assert.doesNotMatch(text, /shpat_/);
  assert.doesNotMatch(text, /shprt_/);
  assert.match(text, /\[redacted\]/);
});

test("route source uses named-operation resolver not raw query forwarding", () => {
  const src = read("app/routes/api.dev.offline-admin-graphql.tsx");
  assert.match(src, /resolveDevOfflineAdminGraphqlRequest/);
  assert.match(src, /verifyDevOfflineAdminGraphqlAuth/);
  assert.match(src, /redactDevOfflineAdminGraphqlPayload/);
  assert.doesNotMatch(src, /body\.query/);
});

test("app runtime prefers SDK offline helpers (no prisma Session.accessToken selects)", () => {
  const approval = read("app/models/approval.server.ts");
  assert.match(approval, /getValidOfflineAccessTokenForShop/);
  assert.doesNotMatch(
    approval,
    /prisma\.session\.findFirst\([\s\S]*accessToken:\s*true/,
  );
  const tags = read("app/lib/storefront-customer-tags.server.ts");
  assert.match(tags, /getOfflineAdminForShop/);
  assert.doesNotMatch(tags, /X-Shopify-Access-Token/);
  const flow = read("app/lib/shopify-flow-outbox.server.ts");
  assert.match(flow, /unauthenticated\.admin/);
});

test("expired token classification and revoked refresh remain terminal", () => {
  const now = Date.parse("2026-12-06T22:00:00.000Z");
  const expired = classifyOfflineSessionExpiry({
    expires: "2026-12-06T21:00:00.000Z",
    refreshTokenPresent: true,
    refreshTokenExpires: "2027-01-01T00:00:00.000Z",
    nowMs: now,
  });
  assert.equal(expired.accessExpired, true);
  assert.equal(expired.canAutoRefresh, true);

  const revoked = classifyOfflineSessionExpiry({
    expires: "2026-12-06T21:00:00.000Z",
    refreshTokenPresent: false,
    nowMs: now,
  });
  assert.equal(revoked.canAutoRefresh, false);
});

test("staging proxy helper rejects raw query on preferProxy", async () => {
  await assert.rejects(
    () =>
      staging.adminGraphql({
        preferProxy: true,
        query: "{ shop { name } }",
      }),
    /named allowlisted operation/,
  );
});

test("theme checkout-guard-early.liquid exists and is rendered from app embed", () => {
  const early = path.join(
    root,
    "extensions/registration-form/snippets/checkout-guard-early.liquid",
  );
  assert.equal(fs.existsSync(early), true);
  assert.ok(fs.statSync(early).size > 1000);
  const embed = read("extensions/registration-form/blocks/app-embed.liquid");
  assert.match(embed, /render ['"]checkout-guard-early['"]/);
});

test("PCD: allowlisted customer reads omit email/phone/address fields", () => {
  const src = read("app/lib/dev-offline-admin-graphql.server.ts");
  assert.match(src, /customer\(id: \$id\) \{ id firstName lastName tags note \}/);
  assert.doesNotMatch(src, /customer\(id: \$id\) \{[^}]*\bemail\b/);
  assert.doesNotMatch(src, /customer\(id: \$id\) \{[^}]*\bphone\b/);
  assert.doesNotMatch(src, /customer\(id: \$id\) \{[^}]*\bdefaultAddress\b/);
});

test("fixture isolation constants match authorized T2/T3/T4 suffixes", () => {
  const src = read("scripts/staging/phase13j7b-fixture-and-policy-readonly.cjs");
  assert.match(src, /10189888454703/);
  assert.match(src, /10189890551855/);
  assert.match(src, /10189890584623/);
  assert.match(src, /No customer creates/);
});
