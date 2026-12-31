import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const stagingPrismaRunner = require(path.join(repoRoot, "scripts", "staging", "run-staging-prisma.cjs"));
const backfillMod = require(path.join(repoRoot, "scripts", "staging", "backfill-v2-metadata.cjs"));
const { resolvePgToolBinary } = require(path.join(repoRoot, "scripts", "db-backup", "backup-guard.cjs"));
const { PrismaClient } = require("@prisma/client");

const b2bPersistence = await loadTsModule("app/lib/b2b-persistence.server.ts", {
  keepServerModules: ["form-customer-tags.server"],
});
const auditMod = await loadTsModule("app/lib/approval-audit.server.ts", {
  keepServerModules: ["b2b-persistence.server", "form-customer-tags.server"],
});
const filesMod = await loadTsModule("app/lib/registration-files.server.ts", {
  keepServerModules: ["b2b-persistence.server", "security.server", "supabase.server", "form-customer-tags.server"],
});
const storageMod = await loadTsModule("app/lib/supabase.server.ts", {
  keepServerModules: ["security.server"],
});
const gdprMod = await loadTsModule("app/lib/gdpr-compliance.server.ts", {
  keepServerModules: [
    "security.server",
    "supabase.server",
    "gdpr-data-request.server",
    "crypto.server",
    "privacy-settings",
    "personal-data-access-log.server",
    "b2b-persistence.server",
  ],
});
const cryptoMod = await loadTsModule("app/lib/crypto.server.ts");

const NEW_MIGRATION_NAME = "20261204153000_phase03c_additive_b2b_audit_and_files";
const NEW_MIGRATION_SQL_PATH = path.join(repoRoot, "prisma", "migrations", NEW_MIGRATION_NAME, "migration.sql");
/** Latest additive migration (Resend email delivery). Fresh DBs must apply all historical + this. */
const LATEST_MIGRATION_NAME = "20270101020000_resend_email_delivery";
const EXPECTED_MIGRATION_COUNT = "37";

function makePngBuffer(seed = 0x42) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(48, seed),
  ]);
}

function runLocalPsql(dbName, sql) {
  const psql = resolvePgToolBinary("psql").binaryPath;
  const r = spawnSync(
    psql,
    [
      "-h",
      "127.0.0.1",
      "-p",
      String(staging.STAGING_PORT),
      "-U",
      "postgres",
      "-d",
      dbName,
      "-v",
      "ON_ERROR_STOP=1",
      "-t",
      "-A",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  );
  if (r.status !== 0) {
    throw new Error(`psql (${dbName}) failed: ${r.stderr || r.stdout}`);
  }
  return r.stdout.replace(/\r\n/g, "\n").trim();
}

describe("Phase 03C — 1. Application & Unit Tests (Dual-Read, Strict B2B Default, Audit Sanitization, Legacy Crypto)", () => {
  test("additive migration SQL contains zero destructive DDL statements", () => {
    const sql = fs.readFileSync(NEW_MIGRATION_SQL_PATH, "utf8");
    const forbiddenPatterns = [
      /\bDROP\s+TABLE\b/i,
      /\bDROP\s+COLUMN\b/i,
      /\bDROP\s+INDEX\b/i,
      /\bTRUNCATE\b/i,
      /\bDELETE\s+FROM\b/i,
      /\bRENAME\s+TO\b/i,
      /\bALTER\s+COLUMN\b[\s\S]*?\bTYPE\b/i,
    ];
    for (const re of forbiddenPatterns) {
      assert.equal(re.test(sql), false, `Destructive SQL detected matching ${re}`);
    }
    assert.match(sql, /ALTER TABLE "ApprovalAuditLog" ENABLE ROW LEVEL SECURITY;/);
    assert.match(sql, /ALTER TABLE "RegistrationFile" ENABLE ROW LEVEL SECURITY;/);
    assert.match(sql, /ON DELETE RESTRICT/);
  });

  test("dual-read prefers structured V2 columns and falls back safely to legacy customData keys", () => {
    // Legacy-only row (all V2 columns null)
    const legacy = b2bPersistence.readRegistrationCompanyIds({
      shopifyCompanyId: null,
      shopifyCompanyLocationId: null,
      shopifyCompanyContactId: null,
      customData: {
        _shopifyCompanyId: "gid://shopify/Company/101",
        _shopifyCompanyLocationId: "gid://shopify/CompanyLocation/202",
        _shopifyCompanyContactId: "gid://shopify/CompanyContact/303",
        _approvefyFormType: "company",
      },
    });
    assert.deepEqual(legacy, {
      shopifyCompanyId: "gid://shopify/Company/101",
      shopifyCompanyLocationId: "gid://shopify/CompanyLocation/202",
      shopifyCompanyContactId: "gid://shopify/CompanyContact/303",
    });
    assert.equal(
      b2bPersistence.readRegistrationType({ registrationType: null, customData: { _approvefyFormType: "company" } }),
      "company",
    );

    // Structured V2 columns take precedence over legacy customData
    const structured = b2bPersistence.readRegistrationCompanyIds({
      shopifyCompanyId: "gid://shopify/Company/999",
      shopifyCompanyLocationId: "gid://shopify/CompanyLocation/888",
      shopifyCompanyContactId: null,
      customData: {
        _shopifyCompanyId: "gid://shopify/Company/101",
        _shopifyCompanyContactId: "gid://shopify/CompanyContact/303",
      },
    });
    assert.deepEqual(structured, {
      shopifyCompanyId: "gid://shopify/Company/999",
      shopifyCompanyLocationId: "gid://shopify/CompanyLocation/888",
      shopifyCompanyContactId: "gid://shopify/CompanyContact/303",
    });

    // Numeric & GID customer identifiers both normalized cleanly
    assert.deepEqual(b2bPersistence.normalizeShopifyCustomerIdentifiers("424242"), {
      numericId: "424242",
      gid: "gid://shopify/Customer/424242",
      variants: ["gid://shopify/Customer/424242", "424242"],
    });
    assert.deepEqual(b2bPersistence.normalizeShopifyCustomerIdentifiers("gid://shopify/Customer/424242"), {
      numericId: "424242",
      gid: "gid://shopify/Customer/424242",
      variants: ["gid://shopify/Customer/424242", "424242"],
    });
  });

  test("Strict B2B Mode defaults to false when null, empty, or unset", () => {
    assert.equal(b2bPersistence.parseB2bAccessSettings(null).strictB2bMode, false);
    assert.equal(b2bPersistence.parseB2bAccessSettings(undefined).strictB2bMode, false);
    assert.equal(b2bPersistence.parseB2bAccessSettings({}).strictB2bMode, false);
    assert.equal(b2bPersistence.parseB2bAccessSettings({ strictB2bMode: "true" }).strictB2bMode, false);
    assert.equal(b2bPersistence.parseB2bAccessSettings({ strictB2bMode: true }).strictB2bMode, true);
  });

  test("audit metadata sanitizer strips tokens, passwords, SMTP secrets, and PII", () => {
    const clean = auditMod.sanitizeAuditMetadata({
      step: "company_role",
      retryCount: 2,
      accessToken: "shpat_secret_123",
      password: "plaintext-password",
      smtpSecret: "smtp-pass",
      email: "buyer@example.test",
      phone: "+15551234567",
      diagnostic: "shpat_leaked_in_value",
      nested: { safeFlag: true, customer_email: "hidden@example.test" },
    });
    assert.deepEqual(clean, {
      step: "company_role",
      retryCount: 2,
      diagnostic: "[REDACTED]",
      nested: { safeFlag: true },
    });
  });

  test("legacy encryption compatibility preserved across dedicated key transition (no bulk re-encryption)", () => {
    const prevEnc = process.env.APPROVEFY_ENCRYPTION_KEY;
    const prevShopify = process.env.SHOPIFY_API_SECRET;
    try {
      const legacySecret = "previous-valid-shopify-secret-key-987654";
      process.env.SHOPIFY_API_SECRET = legacySecret;
      process.env.APPROVEFY_ENCRYPTION_KEY = "new-dedicated-v2-key-phase03c-0123456789";

      // Encrypt legacy CBC with old SHOPIFY_API_SECRET
      const legacyKey = crypto.scryptSync(legacySecret, "b2b-smtp-salt", 32);
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv("aes-256-cbc", legacyKey, iv);
      let ct = cipher.update("merchant-smtp-secret-value", "utf8", "hex");
      ct += cipher.final("hex");
      const legacyStored = `enc:${iv.toString("hex")}:${ct}`;

      // New dedicated key still decrypts legacy row AND encrypts new writes with AES-256-GCM
      assert.equal(cryptoMod.decryptSecretCompat(legacyStored, "smtp"), "merchant-smtp-secret-value");
      const freshV2 = cryptoMod.encryptSecretV2("merchant-smtp-secret-value", "smtp");
      assert.ok(freshV2.startsWith("enc:v2:"));
      assert.equal(cryptoMod.decryptSecretCompat(freshV2, "smtp"), "merchant-smtp-secret-value");
    } finally {
      if (prevEnc === undefined) delete process.env.APPROVEFY_ENCRYPTION_KEY;
      else process.env.APPROVEFY_ENCRYPTION_KEY = prevEnc;
      if (prevShopify === undefined) delete process.env.SHOPIFY_API_SECRET;
      else process.env.SHOPIFY_API_SECRET = prevShopify;
    }
  });

  test("production destination rejection enforced by backfill utility and staging Prisma runner", async () => {
    await assert.rejects(
      () =>
        backfillMod.runBackfill({
          apply: false,
          databaseUrl: "postgresql://postgres:secret@db.yxduprodrefkx.supabase.co:5432/postgres",
        }),
      /safety guard/i,
    );

    assert.throws(() => {
      stagingPrismaRunner.assertStagingTargetSafe({
        APPROVEFY_DEV_ENV: "local",
        DATABASE_URL: "postgresql://postgres:secret@db.yxduprodrefkx.supabase.co:5432/postgres",
        DIRECT_URL: "postgresql://postgres:secret@db.yxduprodrefkx.supabase.co:5432/postgres",
        SHADOW_DATABASE_URL: staging.SHADOW_DB_URL,
        SUPABASE_URL: "https://yxduprodrefkx.supabase.co",
      });
    }, /safety guard|Refusing/i);
  });
});

describe("Phase 03C — 2. Mocked Integration Tests (Failed Upload Recovery & Zero Orphaned Storage Objects)", () => {
  test("rolls back uploaded Storage object when RegistrationFile DB insert fails", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-03c-rollback-"));
    const prevLocalDir = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = tmpDir;
      let capturedRef = null;
      const mockDb = {
        registration: {
          findFirst: async () => ({ id: "reg-synthetic-1" }),
        },
        registrationFile: {
          create: async (args) => {
            capturedRef = `storage://${args.data.bucket}/${args.data.objectPath}`;
            throw new Error("Simulated DB failure after upload");
          },
        },
      };

      const res = await filesMod.uploadAndRecordRegistrationFile(
        {
          shop: "merchant-alpha.myshopify.com",
          registrationId: "reg-synthetic-1",
          fieldKey: "tax_certificate",
          buffer: makePngBuffer(0x55),
          originalFilename: "tax-cert.png",
          declaredMimeType: "image/png",
        },
        { db: mockDb },
      );

      assert.equal(res.file, null);
      assert.match(res.error || "", /Simulated DB failure/);
      assert.ok(capturedRef, "upload should have occurred before simulated DB error");

      // Storage object MUST have been rolled back cleanly (zero orphans)
      const dlAfter = await storageMod.downloadFileFromStorage(capturedRef);
      assert.equal(dlAfter.ok, false);
      assert.equal(dlAfter.status, 404);
    } finally {
      if (prevLocalDir === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocalDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Phase 03C — 3. Real Local PostgreSQL 17.9 Database Integration Tests (Isolated Staging Only)", () => {
  test("fresh database bootstrap (37/37 migrations) and existing database upgrade (36 -> 37) preserve legacy records", async () => {
    const freshDb = "approvefy_v2_phase03c_fresh";
    const upgradeDb = "approvefy_v2_phase03c_upgrade";
    const freshUrl = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${freshDb}`;
    const upgradeUrl = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${upgradeDb}`;

    const dropIfExists = (db) => {
      try {
        runLocalPsql("postgres", `DROP DATABASE IF EXISTS "${db}" WITH (FORCE);`);
      } catch {
        // ignore
      }
    };

    dropIfExists(freshDb);
    dropIfExists(upgradeDb);

    try {
      // 1. Fresh DB bootstrap using all migrations (includes Phase 03C + 04C)
      runLocalPsql("postgres", `CREATE DATABASE "${freshDb}";`);
      const freshDeploy = stagingPrismaRunner.runStagingPrisma(["migrate", "deploy"], {
        envOverrides: { DATABASE_URL: freshUrl },
        capture: true,
      });
      assert.equal(freshDeploy.status, 0, `Fresh migrate deploy failed: ${freshDeploy.stderr || freshDeploy.stdout}`);

      const freshCount = runLocalPsql(
        freshDb,
        'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;',
      );
      assert.equal(freshCount, EXPECTED_MIGRATION_COUNT, `Fresh DB must have all ${EXPECTED_MIGRATION_COUNT} migrations applied`);

      // Repeat deploy is idempotent
      const freshRepeat = stagingPrismaRunner.runStagingPrisma(["migrate", "deploy"], {
        envOverrides: { DATABASE_URL: freshUrl },
        capture: true,
      });
      assert.equal(freshRepeat.status, 0);

      // 2. Existing DB upgrade from (n-1)-migration baseline with legacy records
      runLocalPsql("postgres", `CREATE DATABASE "${upgradeDb}";`);
      const migDir = path.join(repoRoot, "prisma", "migrations");
      const allMigs = fs
        .readdirSync(migDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
      assert.ok(allMigs.includes(NEW_MIGRATION_NAME), "Phase 03C migration must remain present");
      assert.ok(allMigs.includes("20261220120000_billing_verified_snapshot"), "Billing verified snapshot migration must be present");
      assert.ok(allMigs.includes(LATEST_MIGRATION_NAME), "Resend email delivery migration must be present");
      assert.ok(
        allMigs.includes("20261208060000_phase18_merchant_agreement_acceptance"),
        "Phase 18 merchant agreement acceptance migration must remain present",
      );
      assert.ok(
        allMigs.includes("20261208050000_phase17_pcd_privacy_controls"),
        "Phase 17 PCD privacy controls migration must remain present",
      );
      assert.ok(
        allMigs.includes("20261207023000_phase13j7e_offline_token_refresh_lease"),
        "Phase 13J.7E OfflineTokenRefreshLease migration must remain present",
      );
      assert.ok(
        allMigs.includes("20261206204500_phase13f2_registration_analytics_session"),
        "Phase 13F.2 RegistrationAnalyticsSession migration must remain present",
      );
      assert.ok(
        allMigs.includes("20261206210000_phase13b_rate_limit_bucket"),
        "Phase 13B RateLimitBucket migration must remain present",
      );
      assert.ok(
        allMigs.includes("20261206190000_phase12_form_config_revision"),
        "Phase 12 FormConfigRevision migration must remain present",
      );
      const baselinePrior = allMigs.filter((m) => m !== LATEST_MIGRATION_NAME);
      assert.equal(baselinePrior.length, Number(EXPECTED_MIGRATION_COUNT) - 1);

      // Bootstrap _prisma_migrations table & apply ONLY historical migrations before latest
      runLocalPsql(
        upgradeDb,
        `CREATE TABLE public."_prisma_migrations" (
          id VARCHAR(36) PRIMARY KEY NOT NULL,
          checksum VARCHAR(64) NOT NULL,
          finished_at TIMESTAMPTZ,
          migration_name VARCHAR(255) NOT NULL,
          logs TEXT,
          rolled_back_at TIMESTAMPTZ,
          started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          applied_steps_count INTEGER NOT NULL DEFAULT 0
        );`,
      );
      const psql = resolvePgToolBinary("psql").binaryPath;
      for (const m of baselinePrior) {
        const sqlPath = path.join(migDir, m, "migration.sql");
        const sha = crypto.createHash("sha256").update(fs.readFileSync(sqlPath)).digest("hex");
        const execRes = spawnSync(
          psql,
          ["-h", "127.0.0.1", "-p", String(staging.STAGING_PORT), "-U", "postgres", "-d", upgradeDb, "-v", "ON_ERROR_STOP=1", "-f", sqlPath],
          { encoding: "utf8" },
        );
        assert.equal(execRes.status, 0, `Baseline migration ${m} failed: ${execRes.stderr}`);
        runLocalPsql(
          upgradeDb,
          `INSERT INTO public."_prisma_migrations" (id, checksum, finished_at, migration_name, applied_steps_count)
           VALUES ('${crypto.randomUUID()}', '${sha}', now(), '${m}', 1);`,
        );
      }

      // Seed synthetic legacy Registration & AppSettings BEFORE applying latest migration
      runLocalPsql(
        upgradeDb,
        `INSERT INTO public."AppSettings" ("id", "shop", "merchantPlan", "updatedAt")
         VALUES ('legacy-settings-1', 'legacy-merchant.myshopify.com', 'premium', now());
         INSERT INTO public."Registration" ("id", "shop", "customerId", "email", "firstName", "lastName", "status", "customData", "updatedAt")
         VALUES (
           'legacy-reg-1',
           'legacy-merchant.myshopify.com',
           'gid://shopify/Customer/777001',
           'legacy-buyer@synthetic.test',
           'Legacy',
           'Buyer',
           'approved',
           '{"_shopifyCompanyId":"gid://shopify/Company/555","_approvefyFormType":"company","customField":"preserved-value"}'::jsonb,
           now()
         );`,
      );

      // Apply latest migration (Phase 12) via Prisma migrate deploy
      const upDeploy = stagingPrismaRunner.runStagingPrisma(["migrate", "deploy"], {
        envOverrides: { DATABASE_URL: upgradeUrl },
        capture: true,
      });
      assert.equal(upDeploy.status, 0, `Upgrade migrate deploy failed: ${upDeploy.stderr || upDeploy.stdout}`);

      const upgradedCount = runLocalPsql(
        upgradeDb,
        'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;',
      );
      assert.equal(upgradedCount, EXPECTED_MIGRATION_COUNT);

      // Verify existing records, status, customData, and default Strict B2B disabled are 100% preserved
      const preserved = runLocalPsql(
        upgradeDb,
        `SELECT r."status" || '|' || r."approvalVersion"::text || '|' || COALESCE(r."shopifyCompanyId",'NULL') || '|' || (r."customData"->>'customField') || '|' || COALESCE(a."b2bAccessSettings"::text,'NULL') || '|' || r."flowLifecycleSeq"::text
         FROM public."Registration" r
         JOIN public."AppSettings" a ON a."shop" = r."shop"
         WHERE r."id" = 'legacy-reg-1';`,
      );
      assert.equal(preserved, "approved|0|NULL|preserved-value|NULL|0");

      const flowTable = runLocalPsql(
        upgradeDb,
        `SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='FlowOutbox';`,
      );
      assert.equal(flowTable, "1");

      const revisionTable = runLocalPsql(
        upgradeDb,
        `SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='FormConfigRevision';`,
      );
      assert.equal(revisionTable, "1");

      const saveGenCol = runLocalPsql(
        upgradeDb,
        `SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='FormConfig' AND column_name='saveGeneration';`,
      );
      assert.equal(saveGenCol, "1");

      // Test dry-run & idempotent apply of backfill utility on upgraded DB
      const drySummary = await backfillMod.runBackfill({ apply: false, databaseUrl: upgradeUrl });
      assert.equal(drySummary.mode, "DRY_RUN");
      assert.equal(drySummary.candidatesWithBackfillData, 1);
      assert.equal(drySummary.updatedRows, 0);

      const applySummary1 = await backfillMod.runBackfill({ apply: true, databaseUrl: upgradeUrl });
      assert.equal(applySummary1.updatedRows, 1);
      const applySummary2 = await backfillMod.runBackfill({ apply: true, databaseUrl: upgradeUrl });
      assert.equal(applySummary2.updatedRows, 0, "Backfill must be idempotent on repeat execution");

      const afterBackfill = runLocalPsql(
        upgradeDb,
        `SELECT "shopifyCompanyId" || '|' || "registrationType" || '|' || ("customData"->>'customField') FROM public."Registration" WHERE "id" = 'legacy-reg-1';`,
      );
      assert.equal(afterBackfill, "gid://shopify/Company/555|company|preserved-value");
    } finally {
      dropIfExists(freshDb);
      dropIfExists(upgradeDb);
    }
  });

  test("live staging DB verifies dual-write, tenant-scoped audit logs, DB composite FK, leases, private Storage, GDPR, and local PG RLS", async () => {
    const db = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });
    const tmpStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-03c-live-storage-"));
    const prevLocalDir = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    const testShopA = "merchant-alpha.myshopify.com";
    const testShopB = "merchant-beta.myshopify.com";
    const gdprShop = "phase03c-gdpr-synthetic.myshopify.com";

    let createdRegAId = null;
    let createdFileIdA = null;
    let createdAuditOpId = `op-phase03c-${Date.now()}`;

    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = tmpStorageDir;

      // 1. Strict B2B Mode disabled by default for existing staging merchants
      const alphaSettings = await b2bPersistence.getB2bAccessSettingsForShop(testShopA, db);
      assert.equal(alphaSettings.settings.strictB2bMode, false);

      // 2. Create synthetic registration for Alpha with unrelated customData keys
      const regA = await db.registration.create({
        data: {
          shop: testShopA,
          email: `phase03c-alpha-${Date.now()}@synthetic.test`,
          firstName: "Phase03C",
          lastName: "Alpha",
          status: "pending",
          customData: { customTaxNote: "keep-me-intact" },
        },
      });
      createdRegAId = regA.id;

      // 3. Dual-write preserves unrelated customData while populating V2 columns & legacy keys
      const dw = await b2bPersistence.dualWriteRegistrationB2bPersistence(
        testShopA,
        regA.id,
        {
          shopifyCompanyId: "gid://shopify/Company/7001",
          shopifyCompanyLocationId: "gid://shopify/CompanyLocation/7002",
          shopifyCompanyContactId: "gid://shopify/CompanyContact/7003",
          registrationType: "company",
          approvalState: "completed",
          approvalVerifiedAt: new Date(),
        },
        db,
      );
      assert.equal(dw.updated, true);

      // Cross-tenant dual-write MUST affect 0 rows
      const crossDw = await b2bPersistence.dualWriteRegistrationB2bPersistence(
        testShopB,
        regA.id,
        { shopifyCompanyId: "gid://shopify/Company/9999" },
        db,
      );
      assert.equal(crossDw.updated, false);

      const reloadedA = await db.registration.findFirst({ where: { id: regA.id, shop: testShopA } });
      assert.equal(reloadedA?.shopifyCompanyId, "gid://shopify/Company/7001");
      assert.equal(reloadedA?.registrationType, "company");
      assert.equal(reloadedA?.customData?.customTaxNote, "keep-me-intact");
      assert.equal(reloadedA?.customData?._shopifyCompanyId, "gid://shopify/Company/7001");

      // 4. Optimistic concurrency & lease acquisition
      const lease1 = await b2bPersistence.acquireRegistrationApprovalLease(testShopA, regA.id, "op-lease-1", 60_000, db);
      assert.equal(lease1.acquired, true);
      const leaseOverlap = await b2bPersistence.acquireRegistrationApprovalLease(testShopA, regA.id, "op-lease-2", 60_000, db);
      assert.equal(leaseOverlap.acquired, false);
      assert.equal(leaseOverlap.reason, "lease_active");
      const leaseCross = await b2bPersistence.acquireRegistrationApprovalLease(testShopB, regA.id, "op-lease-3", 60_000, db);
      assert.equal(leaseCross.acquired, false);
      assert.equal(leaseCross.reason, "not_found_or_cross_tenant");
      const leaseSame = await b2bPersistence.acquireRegistrationApprovalLease(testShopA, regA.id, "op-lease-1", 60_000, db);
      assert.equal(leaseSame.acquired, true);
      const released = await b2bPersistence.releaseRegistrationApprovalLease(
        testShopA,
        regA.id,
        "op-lease-1",
        { approvalState: "completed", approvalError: null, approvalVerifiedAt: new Date() },
        db,
      );
      assert.equal(released.released, true);

      // 5. Append-only ApprovalAuditLog: idempotency & cross-tenant rejection
      const audit1 = await auditMod.appendApprovalAuditLog(
        {
          shop: testShopA,
          registrationId: regA.id,
          operationId: createdAuditOpId,
          eventType: "approval_completed",
          previousState: "in_progress",
          newState: "completed",
          outcome: "succeeded",
          actorType: "merchant_admin",
          actorId: "staff:42",
          metadata: { attempt: 1, accessToken: "shpat_must_be_stripped" },
        },
        db,
      );
      assert.equal(audit1.created, true);

      // Repeat append with identical (shop, operationId, eventType) is idempotent
      const auditRepeat = await auditMod.appendApprovalAuditLog(
        {
          shop: testShopA,
          registrationId: regA.id,
          operationId: createdAuditOpId,
          eventType: "approval_completed",
          outcome: "succeeded",
          actorType: "merchant_admin",
        },
        db,
      );
      assert.equal(auditRepeat.created, false);
      assert.equal(auditRepeat.id, audit1.id);

      // Cross-tenant audit write referencing Alpha's registrationId MUST be rejected
      await assert.rejects(
        () =>
          auditMod.appendApprovalAuditLog(
            {
              shop: testShopB,
              registrationId: regA.id,
              operationId: `cross-${Date.now()}`,
              eventType: "approval_completed",
              outcome: "succeeded",
              actorType: "merchant_admin",
            },
            db,
          ),
        /Cross-tenant|non-existent/i,
      );

      // Cross-tenant audit read returns 0 rows
      const betaAuditRead = await auditMod.listApprovalAuditLogsForRegistration(testShopB, regA.id, 50, db);
      assert.equal(betaAuditRead.length, 0);

      // 6. RegistrationFile + Private Storage integration + DB-enforced cross-tenant composite FK
      const uploaded = await filesMod.uploadAndRecordRegistrationFile(
        {
          shop: testShopA,
          registrationId: regA.id,
          fieldKey: "resale_cert",
          buffer: makePngBuffer(0x33),
          originalFilename: "resale-cert.png",
          declaredMimeType: "image/png",
        },
        { db },
      );
      assert.equal(uploaded.error, null);
      assert.ok(uploaded.file);
      createdFileIdA = uploaded.file.id;
      assert.equal(uploaded.file.byteSize, 56);
      assert.equal(uploaded.file.sha256.length, 64);

      // Owner can download; Beta gets 404
      const dlOwner = await filesMod.downloadOwnedRegistrationFileById(testShopA, createdFileIdA, db);
      assert.equal(dlOwner.ok, true);
      const dlBeta = await filesMod.downloadOwnedRegistrationFileById(testShopB, createdFileIdA, db);
      assert.equal(dlBeta.ok, false);
      assert.equal(dlBeta.status, 404);

      // DB-LEVEL composite FK test: Beta CANNOT insert a RegistrationFile referencing Alpha's registrationId!
      await assert.rejects(
        () =>
          db.registrationFile.create({
            data: {
              shop: testShopB,
              registrationId: regA.id,
              fieldKey: "hijack",
              bucket: "b2b-uploads",
              objectPath: `tenants/beta/registrations/hijack-${Date.now()}.png`,
              originalFilename: "hijack.png",
              mimeType: "image/png",
              byteSize: 16,
            },
          }),
        /Foreign key constraint|P2003/i,
      );

      // ON DELETE RESTRICT prevents accidental blind delete of Registration while RegistrationFile exists
      await assert.rejects(
        () => db.registration.delete({ where: { id: regA.id } }),
        /Foreign key constraint|P2003/i,
      );

      // 7. GDPR compliance for newly introduced tables (RegistrationFile + ApprovalAuditLog + Registration)
      const gdprReg = await db.registration.create({
        data: {
          shop: gdprShop,
          customerId: "gid://shopify/Customer/999888",
          email: "gdpr-phase03c@synthetic.test",
          firstName: "Gdpr",
          lastName: "Subject",
          status: "pending",
        },
      });
      const gdprFile = await filesMod.uploadAndRecordRegistrationFile(
        {
          shop: gdprShop,
          registrationId: gdprReg.id,
          fieldKey: "id_doc",
          buffer: makePngBuffer(0x77),
          originalFilename: "gdpr-doc.png",
          declaredMimeType: "image/png",
        },
        { db },
      );
      assert.ok(gdprFile.file);
      await auditMod.appendApprovalAuditLog(
        {
          shop: gdprShop,
          registrationId: gdprReg.id,
          operationId: `gdpr-op-${Date.now()}`,
          eventType: "approval_started",
          outcome: "started",
          actorType: "system",
        },
        db,
      );

      // customers/redact cleans RegistrationFile + Storage object + ApprovalAuditLog + Registration cleanly!
      const redactRes = await gdprMod.processComplianceWebhook(
        "customers/redact",
        { shop_domain: gdprShop, customer: { id: 999888, email: "gdpr-phase03c@synthetic.test" } },
        { db },
      );
      assert.equal(redactRes.deletedRegistrations, 1);
      assert.equal(redactRes.deletedTables.RegistrationFile, 1);
      assert.equal(redactRes.deletedTables.ApprovalAuditLog, 1);
      assert.equal((await storageMod.downloadFileFromStorage(gdprFile.file.storageRef)).ok, false);

      // Idempotent shop/redact
      const shopRedact = await gdprMod.processComplianceWebhook("shop/redact", { shop_domain: gdprShop }, { db });
      assert.equal(shopRedact.deletedRegistrations, 0);

      // 8. Local PostgreSQL 17.9 RLS & isolated non-superuser role enforcement test
      // (Explicitly local PG role/RLS verification — NOT real Supabase PostgREST/JWT integration.)
      const rlsFlags = runLocalPsql(
        staging.STAGING_DB,
        `SELECT tablename || '=' || rowsecurity::text FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('ApprovalAuditLog', 'RegistrationFile') ORDER BY tablename;`,
      );
      assert.equal(rlsFlags, "ApprovalAuditLog=true\nRegistrationFile=true");

      runLocalPsql(
        staging.STAGING_DB,
        `DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'approvefy_phase03c_unpriv') THEN
            CREATE ROLE approvefy_phase03c_unpriv NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
          END IF;
        END $$;`,
      );
      try {
        // Without GRANT, unprivileged role gets permission denied on both tables
        const deniedCheck = runLocalPsql(
          staging.STAGING_DB,
          `DO $$
          DECLARE
            denied_audit boolean := false;
            denied_files boolean := false;
            rls_zero_audit int := -1;
            rls_zero_files int := -1;
          BEGIN
            SET LOCAL ROLE approvefy_phase03c_unpriv;
            BEGIN
              PERFORM 1 FROM public."ApprovalAuditLog" LIMIT 1;
            EXCEPTION WHEN insufficient_privilege THEN
              denied_audit := true;
            END;
            BEGIN
              PERFORM 1 FROM public."RegistrationFile" LIMIT 1;
            EXCEPTION WHEN insufficient_privilege THEN
              denied_files := true;
            END;
            RESET ROLE;

            IF NOT denied_audit OR NOT denied_files THEN
              RAISE EXCEPTION 'Expected insufficient_privilege for unprivileged role';
            END IF;

            -- Even if SELECT were granted, deny-by-default RLS must return 0 rows
            GRANT USAGE ON SCHEMA public TO approvefy_phase03c_unpriv;
            GRANT SELECT ON public."ApprovalAuditLog", public."RegistrationFile" TO approvefy_phase03c_unpriv;
            SET LOCAL ROLE approvefy_phase03c_unpriv;
            SELECT count(*) INTO rls_zero_audit FROM public."ApprovalAuditLog";
            SELECT count(*) INTO rls_zero_files FROM public."RegistrationFile";
            RESET ROLE;
            REVOKE ALL ON public."ApprovalAuditLog", public."RegistrationFile" FROM approvefy_phase03c_unpriv;
            REVOKE USAGE ON SCHEMA public FROM approvefy_phase03c_unpriv;

            IF rls_zero_audit <> 0 OR rls_zero_files <> 0 THEN
              RAISE EXCEPTION 'Expected 0 rows under deny-by-default RLS, got %, %', rls_zero_audit, rls_zero_files;
            END IF;
          END $$;
          SELECT 'LOCAL_RLS_OK';`,
        );
        assert.ok(deniedCheck.includes("LOCAL_RLS_OK"));
      } finally {
        runLocalPsql(staging.STAGING_DB, `DROP ROLE IF EXISTS approvefy_phase03c_unpriv;`);
      }
    } finally {
      // Clean up synthetic test records from staging cleanly
      if (createdRegAId) {
        await filesMod.deleteRegistrationFilesForRegistrations(testShopA, [createdRegAId], { db }).catch(() => {});
        await auditMod.redactApprovalAuditLogsForGdpr(testShopA, { registrationIds: [createdRegAId] }, db).catch(() => {});
        await db.registration.deleteMany({ where: { id: createdRegAId, shop: testShopA } }).catch(() => {});
      }
      await db.$disconnect();
      if (prevLocalDir === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocalDir;
      fs.rmSync(tmpStorageDir, { recursive: true, force: true });
    }
  });
});
