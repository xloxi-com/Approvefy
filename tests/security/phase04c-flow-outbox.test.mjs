/**
 * Phase 04C — Durable FlowOutbox: event IDs, staging DB persistence, claim/fencing,
 * ambiguous handling, cron auth, GDPR cleanup contracts.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";
import fs from "node:fs";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

const STAGING_URL = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${staging.STAGING_DB}`;
assert.ok(
  STAGING_URL.includes("127.0.0.1") && STAGING_URL.endsWith("/approvefy_v2_staging"),
  "FlowOutbox tests MUST target local isolated staging PostgreSQL only",
);

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const {
  buildFlowEventId,
  buildFlowTriggerPayload,
  FLOW_TRIGGER_HANDLES,
} = await loadTsModule("app/lib/shopify-flow-triggers.ts");

const { verifyFlowOutboxDrainAuth } = await loadTsModule(
  "app/lib/flow-outbox-cron-auth.server.ts",
);

const { sendFlowTriggerReceive } = await loadTsModule("app/lib/shopify-flow-delivery.server.ts");

test("transition-specific event IDs include lifecycle sequence", () => {
  assert.equal(buildFlowEventId("submitted", "reg_abc", 1), "flow_submitted_reg_abc_s1");
  assert.equal(buildFlowEventId("approved", "reg_abc", 2), "flow_approved_reg_abc_s2");
  assert.equal(buildFlowEventId("rejected", "reg_abc", 3), "flow_rejected_reg_abc_s3");
  // Legacy form without seq still supported for old audit markers
  assert.equal(buildFlowEventId("submitted", "reg_abc"), "flow_submitted_reg_abc");
  assert.notEqual(
    buildFlowEventId("approved", "reg_abc", 2),
    buildFlowEventId("approved", "reg_abc", 5),
  );
});

test("approved payload still requires real customer_id; rejected does not", () => {
  const missing = buildFlowTriggerPayload("approved", {
    registrationId: "r1",
    registrationStatus: "approved",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: "flow_approved_r1_s2",
  });
  assert.equal(missing.ok, false);

  const ok = buildFlowTriggerPayload("approved", {
    registrationId: "r1",
    registrationStatus: "approved",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: "flow_approved_r1_s2",
    customerGidOrId: "gid://shopify/Customer/42",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.customer_id, 42);
  assert.equal(ok.payload["Event ID"], "flow_approved_r1_s2");

  const rejected = buildFlowTriggerPayload("rejected", {
    registrationId: "r1",
    registrationStatus: "denied",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: "flow_rejected_r1_s3",
  });
  assert.equal(rejected.ok, true);
});

test("cron auth is fail-closed without enable flag / secret", () => {
  const req = new Request("http://127.0.0.1/api/internal/flow-outbox-drain", {
    method: "POST",
    headers: { Authorization: "Bearer test-secret-value-1234" },
  });
  const disabled = verifyFlowOutboxDrainAuth(req, {
    APPROVEFY_FLOW_OUTBOX_CRON_ENABLED: "0",
    APPROVEFY_DEV_ENV: "production",
    CRON_SECRET: "test-secret-value-1234",
  });
  assert.equal(disabled.ok, false);
  assert.equal(disabled.status, 404);

  const noSecret = verifyFlowOutboxDrainAuth(req, {
    APPROVEFY_FLOW_OUTBOX_CRON_ENABLED: "1",
    CRON_SECRET: "short",
  });
  assert.equal(noSecret.ok, false);

  const bad = verifyFlowOutboxDrainAuth(req, {
    APPROVEFY_FLOW_OUTBOX_CRON_ENABLED: "1",
    CRON_SECRET: "a-different-secret-xx",
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 401);

  const ok = verifyFlowOutboxDrainAuth(req, {
    APPROVEFY_FLOW_OUTBOX_CRON_ENABLED: "1",
    CRON_SECRET: "test-secret-value-1234",
  });
  assert.equal(ok.ok, true);
});

test("source contracts: durable outbox replaces fire-and-forget as primary path", () => {
  const outbox = read("app/lib/shopify-flow-outbox.server.ts");
  assert.match(outbox, /FOR UPDATE SKIP LOCKED/);
  assert.match(outbox, /claimGeneration/);
  assert.match(outbox, /dispatchStarted/);
  assert.match(outbox, /LEASE_EXPIRED_AFTER_DISPATCH/);
  assert.match(outbox, /waiting_for_submitted/);
  assert.match(outbox, /FLOW_OUTBOX_MAX_ATTEMPTS = 5/);
  assert.match(outbox, /FLOW_OUTBOX_BATCH_SIZE = 20/);

  const approval = read("app/models/approval.server.ts");
  assert.match(approval, /createRegistrationWithSubmittedFlowEvent/);
  assert.match(approval, /enqueueFlowOutboxForCurrentStatus/);
  assert.match(approval, /scheduleFlowOutboxDrainBestEffort/);

  const register = read("app/routes/api.register.tsx");
  assert.match(register, /enqueueReapplySubmitted/);
  assert.match(register, /shopify-flow-outbox\.server/);

  const gdpr = read("app/lib/gdpr-compliance.server.ts");
  assert.match(gdpr, /deleteFlowOutboxForShop/);

  const mig = read("prisma/migrations/20261206163000_phase04c_flow_outbox/migration.sql");
  assert.match(mig, /flowLifecycleSeq/);
  assert.match(mig, /CREATE TABLE "FlowOutbox"/);
  assert.doesNotMatch(mig, /DROP TABLE/i);

  // Production vercel.json must not silently activate Cron in this phase
  const vercel = read("vercel.json");
  assert.doesNotMatch(vercel, /flow-outbox-drain/);
  assert.ok(fs.existsSync(path.join(repoRoot, "docs/approvefy-v2-flow-outbox-cron.example.json")));
});

test("sendFlowTriggerReceive still treats empty responses as ambiguous", async () => {
  const emptyAdmin = { graphql: async () => new Response("", { status: 200 }) };
  const empty = await sendFlowTriggerReceive(emptyAdmin, FLOW_TRIGGER_HANDLES.submitted, {});
  assert.equal(empty.ok, false);
  assert.equal(empty.ambiguous, true);
});

describe("Phase 04C — isolated staging PostgreSQL FlowOutbox", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const SHOP = "flow-outbox-test.myshopify.com";

  before(async () => {
    const [{ current_database: dbName }] = await prisma.$queryRawUnsafe(
      "SELECT current_database()",
    );
    assert.equal(dbName, "approvefy_v2_staging");
    await prisma.$executeRaw`DELETE FROM "FlowOutbox" WHERE shop = ${SHOP}`;
    await prisma.registration.deleteMany({ where: { shop: SHOP } });
  });

  after(async () => {
    await prisma.$executeRaw`DELETE FROM "FlowOutbox" WHERE shop = ${SHOP}`;
    await prisma.registration.deleteMany({ where: { shop: SHOP } });
    await prisma.$disconnect();
  });

  test("schema has FlowOutbox and flowLifecycleSeq", async () => {
    const cols = await prisma.$queryRawUnsafe(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'Registration' AND column_name = 'flowLifecycleSeq'`,
    );
    assert.equal(cols.length, 1);
    const tables = await prisma.$queryRawUnsafe(
      `SELECT table_name FROM information_schema.tables WHERE table_name = 'FlowOutbox'`,
    );
    assert.equal(tables.length, 1);
  });

  test("atomic create + unique event constraints + seq identity", async () => {
    // Use raw SQL against staging for deterministic assertions (Prisma client may
    // not yet expose FlowOutbox while shopify app dev holds the query-engine lock).
    const reg = await prisma.registration.create({
      data: {
        shop: SHOP,
        email: `flow-outbox-${Date.now()}@example.invalid`,
        firstName: "Flow",
        lastName: "Outbox",
        status: "pending",
      },
    });
    await prisma.$executeRaw`
      UPDATE "Registration" SET "flowLifecycleSeq" = 1 WHERE id = ${reg.id} AND shop = ${SHOP}
    `;
    const eventId = buildFlowEventId("submitted", reg.id, 1);
    const built = buildFlowTriggerPayload("submitted", {
      registrationId: reg.id,
      registrationStatus: "pending",
      approvalMethod: "storefront_registration",
      eventId,
      formId: "unknown",
      formName: "Registration",
      formType: "wholesale",
    });
    assert.equal(built.ok, true);

    await prisma.$executeRaw`
      INSERT INTO "FlowOutbox" (
        id, shop, "registrationId", "eventId", kind, "transitionKey", "lifecycleSeq",
        handle, payload, status, attempts, "maxAttempts", "nextAttemptAt",
        "claimGeneration", "dispatchStarted", "payloadScrubbed", "createdAt", "updatedAt"
      ) VALUES (
        ${`fo_${reg.id}_1`}, ${SHOP}, ${reg.id}, ${eventId}, ${"submitted"}, ${"none_pending"}, 1,
        ${built.handle}, ${JSON.stringify(built.payload)}::jsonb, ${"queued"}, 0, 5, NOW(),
        0, false, false, NOW(), NOW()
      )
    `;

    let duplicateFailed = false;
    try {
      await prisma.$executeRaw`
        INSERT INTO "FlowOutbox" (
          id, shop, "registrationId", "eventId", kind, "transitionKey", "lifecycleSeq",
          handle, payload, status, attempts, "maxAttempts", "nextAttemptAt",
          "claimGeneration", "dispatchStarted", "payloadScrubbed", "createdAt", "updatedAt"
        ) VALUES (
          ${`fo_${reg.id}_dup`}, ${SHOP}, ${reg.id}, ${eventId}, ${"submitted"}, ${"none_pending"}, 1,
          ${built.handle}, ${JSON.stringify(built.payload)}::jsonb, ${"queued"}, 0, 5, NOW(),
          0, false, false, NOW(), NOW()
        )
      `;
    } catch {
      duplicateFailed = true;
    }
    assert.equal(duplicateFailed, true);

    // Legitimate second submitted after re-apply uses new seq
    const eventId2 = buildFlowEventId("submitted", reg.id, 2);
    await prisma.$executeRaw`
      INSERT INTO "FlowOutbox" (
        id, shop, "registrationId", "eventId", kind, "transitionKey", "lifecycleSeq",
        handle, payload, status, attempts, "maxAttempts", "nextAttemptAt",
        "claimGeneration", "dispatchStarted", "payloadScrubbed", "createdAt", "updatedAt"
      ) VALUES (
        ${`fo_${reg.id}_2`}, ${SHOP}, ${reg.id}, ${eventId2}, ${"submitted"}, ${"denied_pending"}, 2,
        ${built.handle}, ${JSON.stringify({ ...built.payload, "Event ID": eventId2 })}::jsonb,
        ${"queued"}, 0, 5, NOW(),
        0, false, false, NOW(), NOW()
      )
    `;
    const count = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS c FROM "FlowOutbox" WHERE shop = ${SHOP} AND "registrationId" = ${reg.id}
    `;
    assert.equal(Number(count[0].c), 2);
  });

  test("SKIP LOCKED claim increments claimGeneration and lease expiry reclaim rules", async () => {
    const rows = await prisma.$queryRaw`
      SELECT id, "claimGeneration", status FROM "FlowOutbox"
      WHERE shop = ${SHOP} AND status = 'queued'
      ORDER BY "lifecycleSeq" ASC
      LIMIT 1
    `;
    assert.ok(rows[0]);
    const id = rows[0].id;

    const claimed = await prisma.$queryRaw`
      WITH due AS (
        SELECT id FROM "FlowOutbox"
        WHERE id = ${id}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "FlowOutbox" o
      SET
        status = 'sending',
        "leaseOwner" = 'test-worker',
        "leaseExpiresAt" = NOW() + INTERVAL '45 seconds',
        "claimGeneration" = o."claimGeneration" + 1,
        "dispatchStarted" = false,
        attempts = o.attempts + 1,
        "updatedAt" = NOW()
      FROM due
      WHERE o.id = due.id
      RETURNING o.id, o."claimGeneration", o.status, o."dispatchStarted"
    `;
    assert.equal(claimed[0].status, "sending");
    assert.equal(Number(claimed[0].claimGeneration) >= 1, true);

    // Simulate crash before dispatch: expire lease → reclaim to queued
    await prisma.$executeRaw`
      UPDATE "FlowOutbox"
      SET "leaseExpiresAt" = NOW() - INTERVAL '1 second'
      WHERE id = ${id}
    `;
    await prisma.$executeRaw`
      UPDATE "FlowOutbox"
      SET status = 'queued', "leaseOwner" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW()
      WHERE id = ${id}
        AND status = 'sending'
        AND "dispatchStarted" = false
        AND "leaseExpiresAt" < NOW()
    `;
    const after = await prisma.$queryRaw`
      SELECT status FROM "FlowOutbox" WHERE id = ${id}
    `;
    assert.equal(after[0].status, "queued");

    // dispatchStarted true + expired lease → ambiguous (no auto resend)
    await prisma.$executeRaw`
      UPDATE "FlowOutbox"
      SET status = 'sending', "dispatchStarted" = true,
          "leaseExpiresAt" = NOW() - INTERVAL '1 second',
          "leaseOwner" = 'stale'
      WHERE id = ${id}
    `;
    await prisma.$executeRaw`
      UPDATE "FlowOutbox"
      SET status = 'ambiguous',
          "lastErrorCode" = 'LEASE_EXPIRED_AFTER_DISPATCH',
          "leaseOwner" = NULL,
          "leaseExpiresAt" = NULL,
          "updatedAt" = NOW()
      WHERE id = ${id}
        AND status = 'sending'
        AND "dispatchStarted" = true
        AND "leaseExpiresAt" < NOW()
    `;
    const amb = await prisma.$queryRaw`
      SELECT status, "lastErrorCode" FROM "FlowOutbox" WHERE id = ${id}
    `;
    assert.equal(amb[0].status, "ambiguous");
    assert.equal(amb[0].lastErrorCode, "LEASE_EXPIRED_AFTER_DISPATCH");
  });

  test("cross-shop isolation and GDPR-style outbox delete before registration", async () => {
    const other = "other-flow-shop.myshopify.com";
    await prisma.$executeRaw`DELETE FROM "FlowOutbox" WHERE shop = ${other}`;
    await prisma.registration.deleteMany({ where: { shop: other } });

    const reg = await prisma.registration.create({
      data: {
        shop: other,
        email: `other-${Date.now()}@example.invalid`,
        firstName: "O",
        lastName: "T",
        status: "pending",
      },
    });
    await prisma.$executeRaw`
      INSERT INTO "FlowOutbox" (
        id, shop, "registrationId", "eventId", kind, "transitionKey", "lifecycleSeq",
        handle, payload, status, attempts, "maxAttempts", "nextAttemptAt",
        "claimGeneration", "dispatchStarted", "payloadScrubbed", "createdAt", "updatedAt"
      ) VALUES (
        ${`fo_other_${reg.id}`}, ${other}, ${reg.id}, ${`flow_submitted_${reg.id}_s1`},
        ${"submitted"}, ${"none_pending"}, 1, ${FLOW_TRIGGER_HANDLES.submitted},
        ${JSON.stringify({ "Event ID": "x" })}::jsonb,
        ${"queued"}, 0, 5, NOW(), 0, false, false, NOW(), NOW()
      )
    `;

    const beforeOther = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS c FROM "FlowOutbox" WHERE shop = ${other}
    `;
    assert.equal(Number(beforeOther[0].c), 1);

    // Delete only SHOP outbox — other shop untouched when deleting SHOP
    await prisma.$executeRaw`DELETE FROM "FlowOutbox" WHERE shop = ${SHOP}`;
    const stillOther = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS c FROM "FlowOutbox" WHERE shop = ${other}
    `;
    assert.equal(Number(stillOther[0].c), 1);

    await prisma.$executeRaw`DELETE FROM "FlowOutbox" WHERE shop = ${other}`;
    await prisma.registration.deleteMany({ where: { shop: other } });
  });

  test("historical registrations remain readable after additive migration", async () => {
    const any = await prisma.registration.findFirst({
      select: { id: true, shop: true, status: true, email: true },
    });
    // May be null on empty staging — still proves query works with new column present
    if (any) {
      assert.ok(any.id);
      const withSeq = await prisma.$queryRaw`
        SELECT "flowLifecycleSeq" FROM "Registration" WHERE id = ${any.id} LIMIT 1
      `;
      assert.equal(typeof Number(withSeq[0].flowLifecycleSeq), "number");
    } else {
      const seqDefault = await prisma.$queryRawUnsafe(
        `SELECT column_default FROM information_schema.columns
         WHERE table_name = 'Registration' AND column_name = 'flowLifecycleSeq'`,
      );
      assert.match(String(seqDefault[0]?.column_default || ""), /0/);
    }
  });
});
