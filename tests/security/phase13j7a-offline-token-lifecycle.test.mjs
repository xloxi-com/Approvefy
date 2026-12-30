/**
 * Phase 13J.7A — Offline token lifecycle & durable authentication recovery.
 * Mocked only — no live Shopify tokens, no real refresh network calls.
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
  classifyOfflineSessionExpiry,
  __resetOfflineAdminInflightForTests,
} = await loadTsModule("app/lib/offline-admin.server.ts", {
  keepServerModules: ["offline-admin.server"],
});

const stagingCjs = require(path.join(root, "scripts/staging/lib/offline-admin-graphql.cjs"));

test("shopify.server enables expiringOfflineAccessTokens", () => {
  const src = read("app/shopify.server.ts");
  assert.match(src, /expiringOfflineAccessTokens:\s*true/);
});

test("Prisma Session model persists refresh token fields", () => {
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /model Session/);
  assert.match(schema, /refreshToken\s+String\?/);
  assert.match(schema, /refreshTokenExpires\s+DateTime\?/);
  assert.match(schema, /expires\s+DateTime\?/);
  assert.match(schema, /isOnline\s+Boolean/);
  assert.match(schema, /accessToken\s+String/);
});

test("getOfflineAccessTokenForShop delegates to SDK offline admin helper", () => {
  const src = read("app/models/approval.server.ts");
  assert.match(src, /getValidOfflineAccessTokenForShop/);
  assert.match(src, /offline-admin\.server/);
  assert.doesNotMatch(
    src,
    /prisma\.session\.findFirst\(\s*\{\s*where:\s*\{\s*shop:[^}]+isOnline:\s*false/,
  );
});

test("storefront customer tags use offline admin client not raw token fetch", () => {
  const src = read("app/lib/storefront-customer-tags.server.ts");
  assert.match(src, /getOfflineAdminForShop/);
  assert.doesNotMatch(src, /X-Shopify-Access-Token/);
});

test("FlowOutbox / flow paths already use unauthenticated.admin", () => {
  const outbox = read("app/lib/shopify-flow-outbox.server.ts");
  const flow = read("app/lib/shopify-flow.server.ts");
  assert.match(outbox, /unauthenticated\.admin/);
  assert.match(flow, /unauthenticated\.admin/);
});

test("dev offline-admin-graphql route is local-only and redacts credentials from contract", () => {
  const src = read("app/routes/api.dev.offline-admin-graphql.tsx");
  assert.match(src, /verifyDevOfflineAdminGraphqlAuth/);
  assert.match(src, /resolveDevOfflineAdminGraphqlRequest/);
  assert.match(src, /getOfflineAdminForShop/);
  assert.doesNotMatch(src, /accessToken:/);
  assert.doesNotMatch(src, /refreshToken:/);
});

test("classifyOfflineSessionExpiry: valid offline session", () => {
  const now = Date.parse("2026-12-06T20:00:00.000Z");
  const result = classifyOfflineSessionExpiry({
    expires: "2026-12-06T21:00:00.000Z",
    refreshTokenPresent: true,
    refreshTokenExpires: "2027-03-06T20:00:00.000Z",
    nowMs: now,
  });
  assert.equal(result.accessExpired, false);
  assert.equal(result.accessWithinRefreshWindow, false);
  assert.equal(result.refreshExpired, false);
  assert.equal(result.canAutoRefresh, true);
});

test("classifyOfflineSessionExpiry: expired access token still refreshable", () => {
  const now = Date.parse("2026-12-06T21:05:00.000Z");
  const result = classifyOfflineSessionExpiry({
    expires: "2026-12-06T21:00:00.000Z",
    refreshTokenPresent: true,
    refreshTokenExpires: "2027-03-06T20:00:00.000Z",
    nowMs: now,
  });
  assert.equal(result.accessExpired, true);
  assert.equal(result.accessWithinRefreshWindow, true);
  assert.equal(result.canAutoRefresh, true);
});

test("classifyOfflineSessionExpiry: within 5-minute refresh window", () => {
  const now = Date.parse("2026-12-06T20:56:00.000Z");
  const result = classifyOfflineSessionExpiry({
    expires: "2026-12-06T21:00:00.000Z",
    refreshTokenPresent: true,
    refreshTokenExpires: "2027-03-06T20:00:00.000Z",
    nowMs: now,
  });
  assert.equal(result.accessWithinRefreshWindow, true);
  assert.equal(result.accessExpired, false);
  assert.equal(result.canAutoRefresh, true);
});

test("classifyOfflineSessionExpiry: revoked / expired refresh credentials", () => {
  const now = Date.parse("2026-12-06T21:05:00.000Z");
  const missing = classifyOfflineSessionExpiry({
    expires: "2026-12-06T21:00:00.000Z",
    refreshTokenPresent: false,
    nowMs: now,
  });
  assert.equal(missing.canAutoRefresh, false);

  const expiredRefresh = classifyOfflineSessionExpiry({
    expires: "2026-12-06T21:00:00.000Z",
    refreshTokenPresent: true,
    refreshTokenExpires: "2026-12-01T00:00:00.000Z",
    nowMs: now,
  });
  assert.equal(expiredRefresh.refreshExpired, true);
  assert.equal(expiredRefresh.canAutoRefresh, false);
});

test("staging helper: sessionNeedsRefresh matches SDK 5-minute window", () => {
  const now = Date.parse("2026-12-06T20:56:00.000Z");
  assert.equal(
    stagingCjs.sessionNeedsRefresh(new Date("2026-12-06T21:00:00.000Z"), now),
    true,
  );
  assert.equal(
    stagingCjs.sessionNeedsRefresh(new Date("2026-12-06T22:00:00.000Z"), now),
    false,
  );
});

test("staging helper: credential redaction", () => {
  const redacted = stagingCjs.redactAuthError(
    "failed Bearer shpat_abc123def and shprt_xyz999 plus Bearer tok",
  );
  assert.doesNotMatch(redacted, /shpat_/);
  assert.doesNotMatch(redacted, /shprt_/);
  assert.match(redacted, /\[redacted\]/);
});

test("staging helper: stale session overwrite protection (mocked prisma)", async () => {
  const prior = {
    id: "offline_test-kqnmlfaz.myshopify.com",
    shop: "test-kqnmlfaz.myshopify.com",
    refreshToken: "shprt_old_refresh_token_value_xxxx",
    scope: "write_customers",
  };
  const calls = [];
  const prisma = {
    session: {
      async updateMany(args) {
        calls.push(args);
        return { count: 0 };
      },
      async findFirst() {
        return {
          ...prior,
          accessToken: "shpat_winner_token_value_xxxxxx",
          refreshToken: "shprt_new_refresh_token_value_xxx",
          expires: new Date("2026-12-06T22:00:00.000Z"),
        };
      },
      async findUnique() {
        return null;
      },
    },
  };

  const result = await stagingCjs.persistRotatedSession(prisma, prior, {
    access_token: "shpat_should_not_overwrite_xxxx",
    refresh_token: "shprt_should_not_overwrite_xxx",
    expires_in: 3600,
    refresh_token_expires_in: 7776000,
  });

  assert.equal(result.rotatedHere, false);
  assert.equal(result.staleOverwritePrevented, true);
  assert.equal(result.session.accessToken, "shpat_winner_token_value_xxxxxx");
  assert.equal(calls[0].where.refreshToken, prior.refreshToken);
});

test("staging helper: concurrent refresh lock serializes shop work", async () => {
  const order = [];
  const p1 = stagingCjs.withShopRefreshLock("test-kqnmlfaz.myshopify.com", async () => {
    order.push("a-start");
    await new Promise((r) => setTimeout(r, 30));
    order.push("a-end");
    return 1;
  });
  const p2 = stagingCjs.withShopRefreshLock("test-kqnmlfaz.myshopify.com", async () => {
    order.push("b-start");
    order.push("b-end");
    return 2;
  });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, 1);
  assert.equal(r2, 2);
  assert.deepEqual(order, ["a-start", "a-end", "b-start", "b-end"]);
});

test("HTTP 401 vs 403 handling contracts in staging helper source", () => {
  const src = read("scripts/staging/lib/offline-admin-graphql.cjs");
  assert.match(src, /httpStatus === 401/);
  assert.match(src, /httpStatus === 403/);
  assert.match(src, /authorization_or_scope_failure/);
  assert.match(src, /authentication_failure/);
  assert.match(src, /retriedAfter401/);
  assert.match(src, /staleOverwritePrevented/);
});

test("mutation retry safety: offline helper only retries HTTP 401 once", () => {
  const offline = read("app/lib/offline-admin.server.ts");
  assert.match(offline, /status !== 401/);
  assert.match(offline, /adminGraphqlWithBoundedOfflineRetry/);
  assert.doesNotMatch(offline, /for\s*\(.*retry/i);
});

test("shop isolation: staging helper hard-codes authorized shop gate", () => {
  const src = read("scripts/staging/lib/offline-admin-graphql.cjs");
  assert.match(src, /test-kqnmlfaz\.myshopify.com/);
  assert.match(src, /Refusing shop outside authorization/);
  assert.match(src, /d45d785991a477fcd9ce2bdca1d1d691/);
  assert.doesNotMatch(src, /d915bdc3b1b08393f68636970989c5e8/);
});

test("background Admin API authentication prefers SDK (source contract)", () => {
  const offline = read("app/lib/offline-admin.server.ts");
  assert.match(offline, /unauthenticated\.admin/);
  assert.match(offline, /getOfflineAdminForShop/);
  assert.match(offline, /adminGraphqlWithBoundedOfflineRetry/);
});

test("inflight reset test seam exists", () => {
  __resetOfflineAdminInflightForTests();
  assert.equal(typeof __resetOfflineAdminInflightForTests, "function");
});
