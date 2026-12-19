/**
 * Phase 2 — Basic-Plan 30/Month Registration Quota Concurrency & Atomicity Suite
 *
 * Runs against the isolated local PostgreSQL 17 staging database ONLY
 * (`127.0.0.1:55433/approvefy_v2_staging`, verified via `scripts/dev-safety-guard.cjs`).
 * Never connects to production databases.
 *
 * Proves under genuine PostgreSQL concurrent transactions (`pg_advisory_xact_lock`):
 * 1. 29 existing registrations + 20 simultaneous Basic-plan submissions -> exact 1 succeeds, 19 rejected, total = 30.
 * 2. Exactly 30 existing registrations + concurrent submissions -> 0 succeed, total = 30.
 * 3. Concurrent duplicate guest email & phone submissions -> exact 1 succeeds, duplicates rejected without consuming extra quota.
 * 4. Independent shops submitting concurrently -> zero cross-shop lock starvation or quota interference.
 * 5. Monthly UTC boundary behavior -> prior-month rows do not block new month; new month enforces 30 ceiling cleanly.
 * 6. Transaction rollback and retry -> mid-transaction error or failed upload-intent claim rolls back Registration row cleanly so retry succeeds.
 * 7. Paid-plan (`premium` and `standard`) concurrent submissions -> unlimited registrations preserved past 30.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, before, describe } from "node:test";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const safetyGuard = require(path.join(repoRoot, "scripts", "dev-safety-guard.cjs"));
const { PrismaClient } = require("@prisma/client");

const ISOLATED_DB_URL = staging.STAGING_DB_URL;
assert.ok(
  ISOLATED_DB_URL.includes("127.0.0.1:55433/approvefy_v2_staging"),
  "Quota concurrency tests must target isolated local PostgreSQL on 127.0.0.1:55433 only",
);
const safetyErrors = safetyGuard.validateDatabaseUrlForDev("DATABASE_URL", ISOLATED_DB_URL, {
  APPROVEFY_DEV_ENV: "local",
  NODE_ENV: "test",
});
assert.deepEqual(safetyErrors, [], "dev-safety-guard must approve isolated local DB URL");

process.env.APPROVEFY_DEV_ENV = "local";
process.env.NODE_ENV = "test";
process.env.APPROVEFY_DIRECT_UPLOAD = "1";
process.env.DATABASE_URL = ISOLATED_DB_URL;
process.env.DIRECT_URL = ISOLATED_DB_URL;
process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL = "1";
process.env.APPROVEFY_RATE_LIMIT_PEPPER = "local-quota-test-pepper-0123456789abcdef";
process.env.SUPABASE_URL = "https://isolated-quota-test.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_isolated_quota_test_key_0123456789";

const quotaMod = await loadTsModule("app/lib/registration-quota-concurrency.server.ts", {
  keepServerModules: [
    "security.server",
    "upload-intent.server",
    "shopify-flow-outbox.server",
    "shopify-flow.server",
    "b2b-persistence.server",
    "approval-audit.server",
  ],
});
const uploadMod = await loadTsModule("app/lib/upload-intent.server.ts", {
  keepServerModules: ["security.server", "rate-limit-durable.server", "supabase.server"],
});
const planLimitsMod = await loadTsModule("app/lib/plan-limits.server.ts");

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function uniqueTestShop(prefix) {
  return `p2-quota-${prefix}-${randomBytes(4).toString("hex")}.myshopify.com`;
}

async function cleanupShops(db, shops) {
  if (!shops.length) return;
  await db.registrationUploadIntent.deleteMany({ where: { shop: { in: shops } } }).catch(() => {});
  await db.registrationFile.deleteMany({ where: { shop: { in: shops } } }).catch(() => {});
  await db.$executeRawUnsafe(
    `DELETE FROM "FlowOutbox" WHERE shop = ANY($1::text[])`,
    shops,
  ).catch(() => {});
  await db.approvalAuditLog.deleteMany({ where: { shop: { in: shops } } }).catch(() => {});
  await db.registration.deleteMany({ where: { shop: { in: shops } } }).catch(() => {});
}

async function seedRegistrations(db, shop, count, createdAt = new Date()) {
  if (count <= 0) return;
  const data = Array.from({ length: count }, (_, idx) => ({
    shop,
    email: `seed-${idx}-${randomBytes(3).toString("hex")}@example.com`,
    firstName: "Seed",
    lastName: `User${idx}`,
    status: "pending",
    createdAt,
  }));
  await db.registration.createMany({ data });
}

describe("Phase 2 — Isolated PostgreSQL 17 Registration Quota Concurrency", () => {
  /** @type {import("@prisma/client").PrismaClient} */
  let db;
  const createdShops = [];

  before(async () => {
    db = new PrismaClient({
      datasources: { db: { url: ISOLATED_DB_URL } },
    });
    const [{ current_database: dbName }] = await db.$queryRawUnsafe("SELECT current_database()");
    assert.equal(dbName, "approvefy_v2_staging");
  });

  after(async () => {
    if (db) {
      await cleanupShops(db, createdShops);
      await db.$disconnect();
    }
  });

  test("source invariants: api.register.tsx uses persistNewRegistrationAtomically and never runs external network I/O inside advisory lock", () => {
    const regSrc = fs.readFileSync(path.join(repoRoot, "app/routes/api.register.tsx"), "utf8");
    const lockSrc = fs.readFileSync(
      path.join(repoRoot, "app/lib/registration-quota-concurrency.server.ts"),
      "utf8",
    );
    assert.match(regSrc, /persistNewRegistrationAtomically\(/);
    assert.match(lockSrc, /pg_advisory_xact_lock\(hashtext\(/);
    assert.doesNotMatch(lockSrc, /sendApprovalEmail|admin\.graphql|uploadFileToSupabase/);
  });

  test("1. 29 existing registrations + 20 simultaneous Basic-plan submissions -> exact 1 succeeds, 19 rejected, final count = 30", async () => {
    const shop = uniqueTestShop("29plus20");
    createdShops.push(shop);
    const fixedNow = new Date("2026-12-19T12:00:00.000Z");

    await seedRegistrations(db, shop, 29, new Date("2026-12-10T08:00:00.000Z"));

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        quotaMod.persistNewRegistrationAtomically({
          shop,
          merchantPlan: "basic",
          hasUserEmail: true,
          userEmail: `burst-${i}@acme.example`,
          data: {
            email: `burst-${i}@acme.example`,
            firstName: "Burst",
            lastName: `Applicant${i}`,
            phone: `+1555019${String(1000 + i)}`,
          },
          flowEmitMode: "queue-only",
          now: fixedNow,
          db,
        }),
      ),
    );

    const succeeded = results.filter((r) => r.ok === true);
    const quotaRejected = results.filter((r) => !r.ok && r.reason === "quota_exceeded");

    assert.equal(succeeded.length, 1, "exactly 1 of 20 concurrent requests may claim slot #30");
    assert.equal(quotaRejected.length, 19, "remaining 19 concurrent requests must hit quota_exceeded");

    const finalCount = await planLimitsMod.countShopRegistrationsThisMonth(shop, {
      now: fixedNow,
      db,
    });
    assert.equal(finalCount, 30, "Basic-plan shop must never exceed 30 registrations in UTC month");
  });

  test("2. Exactly 30 existing registrations + 10 simultaneous Basic-plan submissions -> 0 succeed, final count = 30", async () => {
    const shop = uniqueTestShop("exact30");
    createdShops.push(shop);
    const fixedNow = new Date("2026-12-19T13:00:00.000Z");

    await seedRegistrations(db, shop, 30, new Date("2026-12-05T09:00:00.000Z"));

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        quotaMod.persistNewRegistrationAtomically({
          shop,
          merchantPlan: "basic",
          hasUserEmail: true,
          userEmail: `over-${i}@acme.example`,
          data: {
            email: `over-${i}@acme.example`,
            firstName: "Over",
            lastName: `Limit${i}`,
          },
          flowEmitMode: "queue-only",
          now: fixedNow,
          db,
        }),
      ),
    );

    assert.equal(results.filter((r) => r.ok).length, 0);
    assert.equal(results.filter((r) => !r.ok && r.reason === "quota_exceeded").length, 10);

    const finalCount = await planLimitsMod.countShopRegistrationsThisMonth(shop, {
      now: fixedNow,
      db,
    });
    assert.equal(finalCount, 30);
  });

  test("3. Concurrent duplicate email & phone submissions -> exact 1 succeeds, duplicates do not consume extra quota slots", async () => {
    const shop = uniqueTestShop("dups");
    createdShops.push(shop);
    const fixedNow = new Date("2026-12-19T14:00:00.000Z");

    await seedRegistrations(db, shop, 27, new Date("2026-12-04T10:00:00.000Z"));

    // 8 simultaneous identical email submissions (mixed casing) -> 1 succeeds (28/30), 7 duplicate_email
    const emailDupResults = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        quotaMod.persistNewRegistrationAtomically({
          shop,
          merchantPlan: "basic",
          hasUserEmail: true,
          userEmail: i % 2 === 0 ? "Buyer@Duplicate.Example" : "buyer@duplicate.example",
          data: {
            email: "buyer@duplicate.example",
            firstName: "Dup",
            lastName: "Email",
          },
          flowEmitMode: "none",
          now: fixedNow,
          db,
        }),
      ),
    );

    assert.equal(emailDupResults.filter((r) => r.ok).length, 1);
    const emailDups = emailDupResults.filter((r) => !r.ok && r.reason === "duplicate_email");
    assert.equal(emailDups.length, 7);
    for (const d of emailDups) {
      assert.equal(d.errorCode, "email_already_pending_registration");
    }

    // 6 simultaneous identical phone submissions with distinct emails -> 1 succeeds (29/30), 5 duplicate_phone
    const phoneDupResults = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        quotaMod.persistNewRegistrationAtomically({
          shop,
          merchantPlan: "basic",
          hasUserEmail: true,
          userEmail: `phone-dup-${i}@acme.example`,
          data: {
            email: `phone-dup-${i}@acme.example`,
            firstName: "Dup",
            lastName: `Phone${i}`,
            phone: "+15558889999",
          },
          flowEmitMode: "none",
          now: fixedNow,
          db,
        }),
      ),
    );

    assert.equal(phoneDupResults.filter((r) => r.ok).length, 1);
    assert.equal(phoneDupResults.filter((r) => !r.ok && r.reason === "duplicate_phone").length, 5);

    // Slot #30 is STILL available for a legitimate distinct applicant!
    const slot30 = await quotaMod.persistNewRegistrationAtomically({
      shop,
      merchantPlan: "basic",
      hasUserEmail: true,
      userEmail: "legit-slot-30@acme.example",
      data: {
        email: "legit-slot-30@acme.example",
        firstName: "Slot",
        lastName: "Thirty",
        phone: "+15557776666",
      },
      flowEmitMode: "none",
      now: fixedNow,
      db,
    });
    assert.equal(slot30.ok, true);

    const finalCount = await planLimitsMod.countShopRegistrationsThisMonth(shop, {
      now: fixedNow,
      db,
    });
    assert.equal(finalCount, 30);
  });

  test("4. Independent shops submitting concurrently -> strict shop isolation with zero cross-shop interference", async () => {
    const shopAlpha = uniqueTestShop("iso-a");
    const shopBeta = uniqueTestShop("iso-b");
    createdShops.push(shopAlpha, shopBeta);
    const fixedNow = new Date("2026-12-19T15:00:00.000Z");

    await seedRegistrations(db, shopAlpha, 29, new Date("2026-12-03T10:00:00.000Z"));
    await seedRegistrations(db, shopBeta, 20, new Date("2026-12-03T10:00:00.000Z"));

    const [alphaResults, betaResults] = await Promise.all([
      Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          quotaMod.persistNewRegistrationAtomically({
            shop: shopAlpha,
            merchantPlan: "basic",
            hasUserEmail: true,
            userEmail: `alpha-${i}@acme.example`,
            data: { email: `alpha-${i}@acme.example`, firstName: "Alpha", lastName: `${i}` },
            flowEmitMode: "none",
            now: fixedNow,
            db,
          }),
        ),
      ),
      Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          quotaMod.persistNewRegistrationAtomically({
            shop: shopBeta,
            merchantPlan: "basic",
            hasUserEmail: true,
            userEmail: `beta-${i}@acme.example`,
            data: { email: `beta-${i}@acme.example`, firstName: "Beta", lastName: `${i}` },
            flowEmitMode: "none",
            now: fixedNow,
            db,
          }),
        ),
      ),
    ]);

    assert.equal(alphaResults.filter((r) => r.ok).length, 1);
    assert.equal(alphaResults.filter((r) => !r.ok && r.reason === "quota_exceeded").length, 9);
    assert.equal(betaResults.filter((r) => r.ok).length, 8);

    assert.equal(
      await planLimitsMod.countShopRegistrationsThisMonth(shopAlpha, { now: fixedNow, db }),
      30,
    );
    assert.equal(
      await planLimitsMod.countShopRegistrationsThisMonth(shopBeta, { now: fixedNow, db }),
      28,
    );
  });

  test("5. Monthly UTC boundary behavior -> prior UTC month registrations do not block new UTC month", async () => {
    const shop = uniqueTestShop("month-boundary");
    createdShops.push(shop);

    // 30 registrations at the very last millisecond of November 2026 UTC
    const novLastMs = new Date("2026-11-30T23:59:59.999Z");
    await seedRegistrations(db, shop, 30, novLastMs);

    // November check reports 30/30 exceeded
    assert.equal(
      await planLimitsMod.basicPlanRegistrationQuotaExceeded(shop, { now: novLastMs, db }),
      true,
    );

    // First millisecond of December 2026 UTC resets cleanly (0/30 used)
    const decFirstMs = new Date("2026-12-01T00:00:00.000Z");
    assert.equal(
      await planLimitsMod.basicPlanRegistrationQuotaExceeded(shop, { now: decFirstMs, db }),
      false,
    );

    const decFirstSub = await quotaMod.persistNewRegistrationAtomically({
      shop,
      merchantPlan: "basic",
      hasUserEmail: true,
      userEmail: "dec-first@acme.example",
      data: {
        email: "dec-first@acme.example",
        firstName: "Dec",
        lastName: "First",
      },
      flowEmitMode: "none",
      now: decFirstMs,
      db,
    });
    assert.equal(decFirstSub.ok, true);
    assert.equal(
      await planLimitsMod.countShopRegistrationsThisMonth(shop, { now: decFirstMs, db }),
      1,
    );
  });

  test("6. Transaction rollback and retry (mid-tx error + upload-intent claim failure roll back cleanly without leaking quota)", async () => {
    const localStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-quota-claim-"));
    const prevLocalDir = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    process.env.APPROVEFY_LOCAL_STORAGE_DIR = localStorageDir;

    const shop = uniqueTestShop("rollback");
    createdShops.push(shop);
    const fixedNow = new Date("2026-12-19T16:00:00.000Z");

    try {
      await seedRegistrations(db, shop, 29, new Date("2026-12-02T10:00:00.000Z"));

      // 6A) Simulated mid-transaction error AFTER Registration + FlowOutbox insert -> must roll back BOTH
      const rolledBack = await quotaMod.persistNewRegistrationAtomically({
        shop,
        merchantPlan: "basic",
        hasUserEmail: true,
        userEmail: "retry-me@acme.example",
        data: {
          email: "retry-me@acme.example",
          firstName: "Rollback",
          lastName: "Candidate",
        },
        flowEmitMode: "queue-only",
        now: fixedNow,
        db,
        afterCreateInTxForTest: async () => {
          throw new Error("simulated_transient_db_failure");
        },
      });
      assert.equal(rolledBack.ok, false);
      assert.equal(rolledBack.reason, "persistence_failed");

      // Verify count is STILL 29 and zero orphan FlowOutbox rows exist
      assert.equal(
        await planLimitsMod.countShopRegistrationsThisMonth(shop, { now: fixedNow, db }),
        29,
      );
      const [{ count: outboxAfterRollback }] = await db.$queryRawUnsafe(
        `SELECT COUNT(*)::int AS count FROM "FlowOutbox" WHERE shop = $1`,
        shop,
      );
      assert.equal(outboxAfterRollback, 0);

      // 6B) Failed upload-intent claim (wrong attemptId) also rolls back Registration cleanly
      const attempt = uploadMod.mintRegistrationAttemptToken({ shop, formId: "form_rb" });
      const auth = await uploadMod.authorizeDirectUpload(
        {
          shop,
          formId: "form_rb",
          fieldKey: "custom_doc",
          declaredMimeType: "image/png",
          declaredByteSize: PNG_1X1.byteLength,
          originalFilename: "license.png",
          attemptToken: attempt.token,
          merchantPlan: "basic", // test upload intent mechanics directly viapremium below
          fieldEnabled: true,
        },
        { db },
      );
      assert.equal(auth.ok, false, "Basic plan upload authorization remains blocked as expected");

      // Test atomic upload-intent claim rollback with wrong attemptId on a real verified intent
      const authPrem = await uploadMod.authorizeDirectUpload(
        {
          shop,
          formId: "form_rb",
          fieldKey: "custom_doc",
          declaredMimeType: "image/png",
          declaredByteSize: PNG_1X1.byteLength,
          originalFilename: "license.png",
          attemptToken: attempt.token,
          merchantPlan: "premium",
          fieldEnabled: true,
        },
        { db },
      );
      assert.equal(authPrem.ok, true);
      const putRes = await uploadMod.putLocalAuthorizedUpload({
        shop,
        intentId: authPrem.intentId,
        attemptToken: attempt.token,
        body: PNG_1X1,
        db,
      });
      assert.equal(putRes.ok, true);
      const verRes = await uploadMod.verifyDirectUpload({
        shop,
        intentId: authPrem.intentId,
        attemptToken: attempt.token,
        db,
      });
      assert.equal(verRes.ok, true);

      const loadedIntents = await uploadMod.loadVerifiedIntentsForClaim({
        shop,
        formId: "form_rb",
        attemptToken: attempt.token,
        intentIds: [authPrem.intentId],
        db,
      });
      assert.equal(loadedIntents.ok, true);

      // Pass mismatched attemptId so claimVerifiedIntentsInTx returns { ok: false } AFTER tx.registration.create
      const failedClaim = await quotaMod.persistNewRegistrationAtomically({
        shop,
        merchantPlan: "basic",
        hasUserEmail: true,
        userEmail: "retry-me@acme.example",
        data: {
          email: "retry-me@acme.example",
          firstName: "Rollback",
          lastName: "Candidate",
        },
        flowEmitMode: "queue-only",
        claimUploadIntents: {
          attemptId: "wrong_attempt_id_forcing_claim_conflict",
          intents: loadedIntents.intents,
        },
        now: fixedNow,
        db,
      });
      assert.equal(failedClaim.ok, false);
      assert.equal(failedClaim.reason, "upload_claim_failed");
      assert.equal(
        await planLimitsMod.countShopRegistrationsThisMonth(shop, { now: fixedNow, db }),
        29,
        "failed upload-intent claim must roll back Registration row so Basic quota stays at 29",
      );

      // 6C) Immediate valid retry with correct attemptId succeeds and claims slot #30 + RegistrationFile!
      const retrySuccess = await quotaMod.persistNewRegistrationAtomically({
        shop,
        merchantPlan: "basic",
        hasUserEmail: true,
        userEmail: "retry-me@acme.example",
        data: {
          email: "retry-me@acme.example",
          firstName: "Rollback",
          lastName: "Succeeded",
        },
        flowEmitMode: "queue-only",
        claimUploadIntents: {
          attemptId: loadedIntents.attemptId,
          intents: loadedIntents.intents,
        },
        now: fixedNow,
        db,
      });
      assert.equal(retrySuccess.ok, true);
      assert.equal(retrySuccess.intentsClaimed, true);
      assert.equal(retrySuccess.flowQueued, true);
      assert.equal(
        await planLimitsMod.countShopRegistrationsThisMonth(shop, { now: fixedNow, db }),
        30,
      );
      const regFiles = await db.registrationFile.findMany({
        where: { shop, registrationId: retrySuccess.registration.id },
      });
      assert.equal(regFiles.length, 1);
    } finally {
      if (prevLocalDir === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocalDir;
      fs.rmSync(localStorageDir, { recursive: true, force: true });
    }
  });

  test("7. Paid-plan (premium & standard) concurrent submissions -> unlimited registrations preserved past 30", async () => {
    const shop = uniqueTestShop("premium");
    createdShops.push(shop);
    const fixedNow = new Date("2026-12-19T17:00:00.000Z");

    await seedRegistrations(db, shop, 30, new Date("2026-12-01T12:00:00.000Z"));

    const results = await Promise.all(
      Array.from({ length: 15 }, (_, i) =>
        quotaMod.persistNewRegistrationAtomically({
          shop,
          merchantPlan: i % 2 === 0 ? "premium" : "standard",
          hasUserEmail: true,
          userEmail: `paid-${i}@acme.example`,
          data: {
            email: `paid-${i}@acme.example`,
            firstName: "Paid",
            lastName: `Tier${i}`,
          },
          flowEmitMode: "none",
          now: fixedNow,
          db,
        }),
      ),
    );

    assert.equal(results.filter((r) => r.ok).length, 15);
    assert.equal(
      await planLimitsMod.countShopRegistrationsThisMonth(shop, { now: fixedNow, db }),
      45,
    );
  });
});
