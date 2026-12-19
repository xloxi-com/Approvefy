import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const require = createRequire(import.meta.url);

/**
 * Use the centralized isolated staging config (`scripts/staging/setup-local-staging.cjs`).
 * `scripts/run-isolated.cjs` scrubs DATABASE_URL to a blocked placeholder; these PG
 * integration tests must re-point at local staging after isolation scrubbing.
 * Fail closed (never skip) if the resolved URL is not local staging.
 */
const staging = require(path.join(ROOT, "scripts", "staging", "setup-local-staging.cjs"));

function assertIsolatedStagingDbUrl(url) {
  assert.equal(typeof url, "string");
  assert.ok(url.length > 0, "staging DB URL must be non-empty");
  assert.doesNotMatch(
    url,
    /supabase\.co|amazonaws\.com|\.neon\.tech|railway\.app|vercel-storage|prod|production/i,
    "Refusing production / remote database URL for durable grant recovery tests",
  );

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    assert.fail(`Invalid staging DB URL (unparseable)`);
  }

  assert.equal(parsed.protocol, "postgresql:");
  assert.equal(parsed.hostname, "127.0.0.1", "Must use loopback isolated staging only");
  assert.equal(
    parsed.port,
    String(staging.STAGING_PORT),
    `Must use staging port ${staging.STAGING_PORT}`,
  );
  assert.equal(
    parsed.pathname.replace(/\/$/, ""),
    `/${staging.STAGING_DB}`,
    `Must target database ${staging.STAGING_DB}`,
  );
  // No embedded password / secret — local trust auth only (username may be present).
  assert.equal(
    parsed.password,
    "",
    "Staging test URL must not embed credentials or secrets",
  );
}

const STAGING_DB_URL = staging.STAGING_DB_URL;
assertIsolatedStagingDbUrl(STAGING_DB_URL);

process.env.DATABASE_URL = STAGING_DB_URL;
process.env.DIRECT_URL = STAGING_DB_URL;
process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL = "1";

const bundleDir = path.join(ROOT, "node_modules", ".cache", "phase08-grant-worker-tests");
fs.rmSync(bundleDir, { recursive: true, force: true });
fs.mkdirSync(bundleDir, { recursive: true });

async function loadTs(relPath) {
  const outFile = path.join(bundleDir, relPath.replace(/[/\\]/g, "_") + ".mjs");
  await build({
    entryPoints: [path.join(ROOT, relPath)],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
  });
  return import(pathToFileURL(outFile).href);
}

const [workerMod, engineMod, prismaPkg] = await Promise.all([
  loadTs("app/lib/b2b-grant-outbox-worker.server.ts"),
  loadTs("app/lib/b2b-approval-engine.server.ts"),
  import("@prisma/client"),
]);

const prisma = new prismaPkg.PrismaClient({
  datasources: { db: { url: STAGING_DB_URL } },
});

const SHOP_A = `phase08-worker-a-${randomUUID().slice(0, 8)}.myshopify.com`;
const SHOP_B = `phase08-worker-b-${randomUUID().slice(0, 8)}.myshopify.com`;

async function cleanup() {
  for (const shop of [SHOP_A, SHOP_B]) {
    await prisma.approvalAuditLog.deleteMany({ where: { shop } });
    await prisma.registrationFile.deleteMany({ where: { shop } });
    await prisma.registration.deleteMany({ where: { shop } });
  }
}

test.after(async () => {
  await cleanup().catch(() => {});
  await prisma.$disconnect();
  fs.rmSync(bundleDir, { recursive: true, force: true });
});

function createGrantMockAdmin(opts = {}) {
  const customerGrantDocs = new Map();
  let digestCounter = 1;
  const tagCalls = [];

  if (opts.revocations) {
    for (const [custGid, revEntry] of opts.revocations.entries()) {
      customerGrantDocs.set(
        custGid,
        JSON.stringify({
          v: 1,
          grants: [],
          tombstones: [revEntry],
        }),
      );
    }
  }

  return {
    customerGrantDocs,
    tagCalls,
    graphql: async (query, init) => {
      const vars = init?.variables || {};
      if (query.includes("approvalGrants") && query.includes("customer(")) {
        const val = customerGrantDocs.get(vars.id) ?? null;
        return {
          json: async () => ({
            data: {
              customer: {
                id: vars.id,
                approvalGrants: val
                  ? {
                      id: `gid://shopify/Metafield/${digestCounter}`,
                      value: val,
                      compareDigest: `digest_${digestCounter}`,
                    }
                  : null,
              },
            },
          }),
        };
      }
      if (query.includes("metafieldsSet")) {
        const mf = vars.metafields?.[0];
        customerGrantDocs.set(mf.ownerId, mf.value);
        digestCounter += 1;
        return {
          json: async () => ({
            data: {
              metafieldsSet: {
                metafields: [{ id: `gid://shopify/Metafield/${digestCounter}`, key: mf.key, value: mf.value }],
                userErrors: [],
              },
            },
          }),
        };
      }
      if (query.includes("tagsRemove") || query.includes("tagsAdd")) {
        tagCalls.push({ query: query.includes("tagsAdd") ? "add" : "remove", vars });
        return {
          json: async () => ({
            data: {
              tagsRemove: { node: { id: vars.id }, userErrors: [] },
              tagsAdd: { node: { id: vars.id }, userErrors: [] },
            },
          }),
        };
      }
      return { json: async () => ({ data: {} }) };
    },
  };
}

async function seedPendingOutboxRow(shop, idx, extra = {}) {
  const customerGid = `gid://shopify/Customer/9900${idx}`;
  const companyGid = `gid://shopify/Company/8800${idx}`;
  const locationGid = `gid://shopify/CompanyLocation/7700${idx}`;
  const contactGid = `gid://shopify/CompanyContact/6600${idx}`;
  return prisma.registration.create({
    data: {
      shop,
      email: `buyer${idx}@${shop}`,
      firstName: "Dev",
      lastName: `Buyer${idx}`,
      status: "pending",
      approvalState: "grant_sync_pending",
      approvalVersion: 2,
      customerId: customerGid,
      shopifyCompanyId: companyGid,
      shopifyCompanyLocationId: locationGid,
      shopifyCompanyContactId: contactGid,
      ...(extra.leaseExpiresAt
        ? {
            approvalOperationId: "active-other-worker",
            approvalLeaseExpiresAt: extra.leaseExpiresAt,
          }
        : {}),
      customData: {
        _approvefyV2Workflow: {
          grantSyncStatus: "pending",
          grantOutbox: {
            action: "publish",
            customerGid,
            companyGid,
            locationGid,
            contactGid,
            grantRevision: extra.grantRevision ?? 2,
            tagsToApply: ["status:approved"],
            enqueuedAt: new Date().toISOString(),
          },
        },
      },
    },
  });
}

test("1. verifyDevRecoveryRequestAuth fails closed outside local dev and rejects bad tokens", () => {
  const req = new Request("http://127.0.0.1/api/dev/recover-grants", {
    method: "POST",
    headers: { Authorization: "Bearer valid-dev-token-1234567890" },
  });

  // Disabled in production / staging
  assert.equal(
    workerMod.verifyDevRecoveryRequestAuth(req, {
      APPROVEFY_DEV_ENV: "production",
      APPROVEFY_DEV_RECOVERY_TOKEN: "valid-dev-token-1234567890",
    }).status,
    404
  );

  // Missing / short token fails closed
  assert.equal(
    workerMod.verifyDevRecoveryRequestAuth(req, {
      APPROVEFY_DEV_ENV: "local",
      APPROVEFY_DEV_RECOVERY_TOKEN: "short",
    }).status,
    503
  );

  // Wrong bearer token -> 401
  assert.equal(
    workerMod.verifyDevRecoveryRequestAuth(req, {
      APPROVEFY_DEV_ENV: "local",
      APPROVEFY_DEV_RECOVERY_TOKEN: "different-secret-token-9999",
    }).status,
    401
  );

  // Valid local dev + matching bearer token -> ok
  assert.equal(
    workerMod.verifyDevRecoveryRequestAuth(req, {
      APPROVEFY_DEV_ENV: "local",
      APPROVEFY_DEV_RECOVERY_TOKEN: "valid-dev-token-1234567890",
    }).ok,
    true
  );
});

test("2. Bounded batch recovery, tenant isolation, concurrency lease skipping, restart recovery, and idempotent zero-duplicate notifications", async () => {
  await cleanup();

  // Seed 3 pending rows for SHOP_A (1 with active lease!) and 1 pending row for SHOP_B
  const rowA1 = await seedPendingOutboxRow(SHOP_A, 1);
  const rowA2 = await seedPendingOutboxRow(SHOP_A, 2, {
    leaseExpiresAt: new Date(Date.now() + 60_000),
  });
  const rowA3 = await seedPendingOutboxRow(SHOP_A, 3);
  const rowB1 = await seedPendingOutboxRow(SHOP_B, 4);

  const mockAdmin = createGrantMockAdmin();
  const notificationsSent = [];
  const notificationAdapter = {
    async sendApproval(payload) {
      notificationsSent.push(payload);
      return { sent: true };
    },
    async sendRejection() {
      return { sent: true };
    },
  };

  // Run bounded batch (maxBatchSize = 2) for SHOP_A -> processes rowA1 (recovers) and rowA2 (skippedLeaseActive), leaves rowA3 & SHOP_B untouched!
  const batch1 = await workerMod.runPendingCheckoutGrantRecoveryBatch(mockAdmin, {
    shop: SHOP_A,
    maxBatchSize: 2,
    notificationAdapter,
    db: prisma,
  });

  assert.equal(batch1.scanned, 2);
  assert.equal(batch1.recovered, 1);
  assert.equal(batch1.skippedLeaseActive, 1);
  assert.equal(batch1.failed, 0);
  assert.equal(notificationsSent.length, 1);

  // Tenant B row MUST remain untouched
  const stillPendingB = await prisma.registration.findUnique({ where: { id: rowB1.id } });
  assert.equal(stillPendingB?.approvalState, "grant_sync_pending");

  // Simulate process restart (fresh batch call) -> recovers remaining rowA3 while rowA2 still locked
  const batch2 = await workerMod.runPendingCheckoutGrantRecoveryBatch(mockAdmin, {
    shop: SHOP_A,
    maxBatchSize: 5,
    notificationAdapter,
    db: prisma,
  });

  assert.equal(batch2.scanned, 2); // rowA2 (locked) + rowA3 (recovered)
  assert.equal(batch2.recovered, 1);
  assert.equal(batch2.skippedLeaseActive, 1);
  assert.equal(notificationsSent.length, 2);

  // Idempotent retry on already-recovered rowA1 sends ZERO duplicate notifications
  const replay = await engineMod.syncPendingCheckoutGrantOutbox(mockAdmin, {
    shop: SHOP_A,
    registrationId: rowA1.id,
    actorType: "merchant_admin",
    notificationAdapter,
    db: prisma,
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.recovered, false);
  assert.equal(notificationsSent.length, 2, "Idempotent retry MUST NOT send duplicate notifications");

  // Confirm rowA1 & rowA3 are now verified_approved
  const finalA1 = await prisma.registration.findUnique({ where: { id: rowA1.id } });
  const finalA3 = await prisma.registration.findUnique({ where: { id: rowA3.id } });
  assert.equal(finalA1?.approvalState, "verified_approved");
  assert.equal(finalA3?.approvalState, "verified_approved");
});

test("3. Stale grant recovery cannot resurrect a revoked customer grant (revocationRevision tombstone)", async () => {
  await cleanup();

  const rowRevoked = await seedPendingOutboxRow(SHOP_A, 9, { grantRevision: 2 });
  // Shopify already holds a newer revocation tombstone at revision 10 for Customer 99009!
  const revocations = new Map([
    [
      "gid://shopify/Customer/99009",
      {
        cust: "gid://shopify/Customer/99009",
        c: "gid://shopify/Company/88009",
        l: "gid://shopify/CompanyLocation/77009",
        ct: "gid://shopify/CompanyContact/66009",
        rev: 10,
      },
    ],
  ]);
  const mockAdmin = createGrantMockAdmin({ revocations });
  const notificationsSent = [];

  const batch = await workerMod.runPendingCheckoutGrantRecoveryBatch(mockAdmin, {
    shop: SHOP_A,
    maxBatchSize: 5,
    notificationAdapter: {
      async sendApproval(p) {
        notificationsSent.push(p);
        return { sent: true };
      },
      async sendRejection() {
        return { sent: true };
      },
    },
    db: prisma,
  });

  assert.equal(batch.recovered, 0);
  assert.equal(batch.failed, 1);
  assert.equal(batch.results[0]?.errorCode, "STALE_WORKER_FENCED");
  assert.equal(notificationsSent.length, 0);
  const storedDoc = JSON.parse(mockAdmin.customerGrantDocs.get("gid://shopify/Customer/99009") || "{}");
  assert.equal((storedDoc.grants || []).length, 0, "Revoked grant MUST NOT be resurrected");

  const updated = await prisma.registration.findUnique({ where: { id: rowRevoked.id } });
  assert.equal(updated?.approvalState, "manual_review_required");
});
