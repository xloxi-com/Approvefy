import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const guard = require("../../scripts/dev-safety-guard.cjs");
const { buildIsolatedEnv, ISOLATED_ENV_OVERRIDES } = require("../../scripts/run-isolated.cjs");
const { evaluateDiagThemeSafety } = await import("../../scripts/diag-theme-template.mjs");

const MOCK_LOCAL_ENV = {
  NODE_ENV: "development",
  APPROVEFY_DEV_ENV: "local",
  DATABASE_URL: "postgresql://blocked:blocked@127.0.0.1:1/blocked",
  DIRECT_URL: "postgresql://blocked:blocked@127.0.0.1:1/blocked",
  SUPABASE_URL: "",
  SHOPIFY_API_KEY: "mock-dev-client-id-1234",
  SHOPIFY_CLIENT_ID: "mock-dev-client-id-1234",
  SHOPIFY_API_SECRET: "mock-dev-secret",
  SHOPIFY_APP_URL: "http://127.0.0.1:8099",
};

describe("Development safety guard (fail-closed)", () => {
  test("fails closed when APPROVEFY_DEV_ENV is unset even if NODE_ENV=development", () => {
    const res = guard.evaluateDevSafety({
      mode: "localhost",
      env: { ...MOCK_LOCAL_ENV, APPROVEFY_DEV_ENV: undefined, NODE_ENV: "development" },
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("NODE_ENV alone is not trusted")));
  });

  test("allows positively identified local dev environment with local DB", () => {
    const res = guard.evaluateDevSafety({
      mode: "localhost",
      env: MOCK_LOCAL_ENV,
    });
    assert.equal(res.ok, true, res.errors.join("; "));
  });

  test("blocks remote/cloud database URL unless staging host is explicitly allowlisted", () => {
    const remoteDb = "postgresql://user:pass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres";
    const blocked = guard.evaluateDevSafety({
      mode: "localhost",
      env: { ...MOCK_LOCAL_ENV, DATABASE_URL: remoteDb },
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.errors.some((e) => e.includes("pooler.supabase.com")));
    // Must never echo raw password/connection string in error messages
    assert.ok(blocked.errors.every((e) => !e.includes("user:pass")));

    const allowedStaging = guard.evaluateDevSafety({
      mode: "localhost",
      env: {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_DEV_ENV: "staging",
        DATABASE_URL: remoteDb,
        DIRECT_URL: remoteDb,
        APPROVEFY_SAFE_DEV_DB_HOST: "aws-0-ap-southeast-1.pooler.supabase.com",
      },
    });
    assert.equal(allowedStaging.ok, true, allowedStaging.errors.join("; "));
  });

  test("blocks unverified remote SUPABASE_URL", () => {
    const blocked = guard.evaluateDevSafety({
      mode: "localhost",
      env: { ...MOCK_LOCAL_ENV, SUPABASE_URL: "https://mockprodproj.supabase.co" },
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.errors.some((e) => e.includes("SUPABASE_URL")));
  });

  test("blocks known production Shopify client_id and production app URLs", () => {
    const prodClientRes = guard.evaluateDevSafety({
      mode: "localhost",
      env: { ...MOCK_LOCAL_ENV, SHOPIFY_API_KEY: "d915bdc3b1b08393f68636970989c5e8" },
    });
    assert.equal(prodClientRes.ok, false);

    const prodUrlRes = guard.evaluateDevSafety({
      mode: "localhost",
      env: { ...MOCK_LOCAL_ENV, SHOPIFY_APP_URL: "https://approvefy.vercel.app/app" },
    });
    assert.equal(prodUrlRes.ok, false);

    const workerProdUrlRes = guard.evaluateDevSafety({
      mode: "localhost",
      env: { ...MOCK_LOCAL_ENV, SHOPIFY_APP_URL: "https://approvefy-production.nirojannirojan68.workers.dev/app" },
    });
    assert.equal(workerProdUrlRes.ok, false);
  });

  test("blocks shopify-dev when --config is omitted (defaults to production shopify.app.toml) or names a prod TOML", () => {
    const omitted = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env: MOCK_LOCAL_ENV,
      argv: [],
    });
    assert.equal(omitted.ok, false);
    assert.ok(omitted.errors.some((e) => e.includes("shopify.app.toml")));

    const explicitProd = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env: MOCK_LOCAL_ENV,
      argv: ["--config=shopify.app.customer-b2b.toml"],
    });
    assert.equal(explicitProd.ok, false);

    const shorthandProd = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env: MOCK_LOCAL_ENV,
      argv: ["-c", "approvefy"],
    });
    assert.equal(shorthandProd.ok, false);
  });

  test("allows shopify-dev with a dedicated non-production dev TOML and rejects a dev TOML reusing prod client_id", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-guard-test-"));
    try {
      const safeToml = path.join(tmpDir, "shopify.app.dev.toml");
      fs.writeFileSync(
        safeToml,
        'client_id = "mock-dev-client-id-1234"\napplication_url = "https://dev.example.invalid/app"\n',
        "utf8",
      );
      const okRes = guard.evaluateDevSafety({
        mode: "shopify-dev",
        env: MOCK_LOCAL_ENV,
        argv: ["--config=shopify.app.dev.toml"],
        cwd: tmpDir,
      });
      assert.equal(okRes.ok, true, okRes.errors.join("; "));

      const unsafeToml = path.join(tmpDir, "shopify.app.bad.toml");
      fs.writeFileSync(
        unsafeToml,
        'client_id = "d915bdc3b1b08393f68636970989c5e8"\napplication_url = "https://dev.example.invalid/app"\n',
        "utf8",
      );
      const badRes = guard.evaluateDevSafety({
        mode: "shopify-dev",
        env: MOCK_LOCAL_ENV,
        argv: ["--config=shopify.app.bad.toml"],
        cwd: tmpDir,
      });
      assert.equal(badRes.ok, false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("blocks db-reset without explicit confirmation or against remote DB even in staging mode", () => {
    const noConfirm = guard.evaluateDevSafety({
      mode: "db-reset",
      env: MOCK_LOCAL_ENV,
    });
    assert.equal(noConfirm.ok, false);

    const remoteStaging = guard.evaluateDevSafety({
      mode: "db-reset",
      env: {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_DEV_ENV: "staging",
        APPROVEFY_ALLOW_DB_RESET: "yes-wipe-disposable-local-db",
        DATABASE_URL: "postgresql://u:p@staging.db.example.invalid:5432/app",
        DIRECT_URL: "postgresql://u:p@staging.db.example.invalid:5432/app",
        APPROVEFY_SAFE_DEV_DB_HOST: "staging.db.example.invalid",
      },
    });
    assert.equal(remoteStaging.ok, false);

    const safeLocalReset = guard.evaluateDevSafety({
      mode: "db-reset",
      env: {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_ALLOW_DB_RESET: "yes-wipe-disposable-local-db",
      },
    });
    assert.equal(safeLocalReset.ok, true, safeLocalReset.errors.join("; "));
  });

  test("blocks db:migrate without explicit APPROVEFY_ALLOW_DB_MIGRATE=1 and requires backup verification for production", () => {
    assert.equal(guard.evaluateMigrateSafety(MOCK_LOCAL_ENV).ok, false);

    assert.equal(
      guard.evaluateMigrateSafety({ ...MOCK_LOCAL_ENV, APPROVEFY_ALLOW_DB_MIGRATE: "1" }).ok,
      true,
    );

    const prodNoBackup = guard.evaluateMigrateSafety({
      ...MOCK_LOCAL_ENV,
      APPROVEFY_ALLOW_DB_MIGRATE: "1",
      APPROVEFY_MIGRATE_TARGET: "production",
    });
    assert.equal(prodNoBackup.ok, false);

    const prodWithBackup = guard.evaluateMigrateSafety({
      ...MOCK_LOCAL_ENV,
      APPROVEFY_ALLOW_DB_MIGRATE: "1",
      APPROVEFY_MIGRATE_TARGET: "production",
      APPROVEFY_PRODUCTION_BACKUP_VERIFIED: "1",
    });
    // Ambient environment flags alone must NOT authorize production migrations
    assert.equal(prodWithBackup.ok, false);
    assert.ok(prodWithBackup.errors.some((e) => e.includes("--confirm-production-migration")));

    // Manual checksum without an actual verified backup file on disk must ALSO be rejected
    const prodManualChecksumOnly = guard.evaluateMigrateSafety(
      {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_ALLOW_DB_MIGRATE: "1",
        APPROVEFY_MIGRATE_TARGET: "production",
        APPROVEFY_PRODUCTION_BACKUP_VERIFIED: "1",
      },
      ["--confirm-production-migration", `--backup-checksum=${"a".repeat(64)}`]
    );
    assert.equal(prodManualChecksumOnly.ok, false);
    assert.ok(prodManualChecksumOnly.errors.some((e) => e.includes("--backup-file")));

    // Real synthetic backup file + matching SHA-256 passes
    const tmpBackup = path.join(os.tmpdir(), `approvefy-migrate-guard-test-${Date.now()}.dump.afyenc`);
    fs.writeFileSync(tmpBackup, Buffer.from("synthetic-backup-bytes-for-migrate-test"));
    try {
      const crypto = require("node:crypto");
      const actualSha = crypto.createHash("sha256").update(fs.readFileSync(tmpBackup)).digest("hex");
      const prodWithCliConfirm = guard.evaluateMigrateSafety(
        {
          ...MOCK_LOCAL_ENV,
          APPROVEFY_ALLOW_DB_MIGRATE: "1",
          APPROVEFY_MIGRATE_TARGET: "production",
          APPROVEFY_PRODUCTION_BACKUP_VERIFIED: "1",
        },
        ["--confirm-production-migration", `--backup-file=${tmpBackup}`, `--backup-checksum=${actualSha}`]
      );
      assert.equal(prodWithCliConfirm.ok, true, prodWithCliConfirm.errors.join("; "));
    } finally {
      fs.rmSync(tmpBackup, { force: true });
    }
  });

  test("db:migrate passes only Prisma options through after the production guard", () => {
    const { toPrismaMigrateArgs } = require("../../scripts/safe-db-migrate.cjs");
    const sha = "a".repeat(64);
    assert.deepEqual(
      toPrismaMigrateArgs([
        "--confirm-production-migration",
        "--backup-file=D:\\backups\\prod db\\approvefy-public.dump.afyenc",
        `--backup-checksum=${sha}`,
        "--schema",
        "prisma/schema.prisma",
      ]),
      ["--schema", "prisma/schema.prisma"],
    );
    assert.deepEqual(
      toPrismaMigrateArgs(["--backup-file", "D:\\backups\\x.dump.afyenc", "--backup-checksum", sha, "--confirm-production-migration"]),
      [],
    );
  });

  test("rejects denylisted prod hosts, wildcard allowlists, split DATABASE_URL/DIRECT_URL, and SSH-tunnel db-reset", () => {
    const denylisted = guard.evaluateDevSafety({
      mode: "localhost",
      env: {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_DEV_ENV: "staging",
        DATABASE_URL: "postgresql://postgres.prodref123456:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
        DIRECT_URL: "postgresql://postgres:pw@db.prodref123456.supabase.co:5432/postgres",
        APPROVEFY_SAFE_DEV_DB_HOST: "aws-0-ap-southeast-1.pooler.supabase.com,db.prodref123456.supabase.co",
        APPROVEFY_PROD_SUPABASE_REF_DENYLIST: "prodref123456",
      },
    });
    assert.equal(denylisted.ok, false);
    assert.ok(denylisted.errors.some((e) => e.includes("denylisted production Supabase project ref")));

    const wildcard = guard.evaluateDevSafety({
      mode: "localhost",
      env: {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_DEV_ENV: "staging",
        DATABASE_URL: "postgresql://u:p@db.mockstaging123.supabase.co:5432/postgres",
        APPROVEFY_SAFE_DEV_DB_HOST: "*.supabase.co",
      },
    });
    assert.equal(wildcard.ok, false);
    assert.ok(wildcard.errors.some((e) => e.includes("wildcards are prohibited")));

    const splitEnv = guard.evaluateDevSafety({
      mode: "localhost",
      env: {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_DEV_ENV: "staging",
        DATABASE_URL: "postgresql://dev:dev@127.0.0.1:5432/approvefy_dev",
        DIRECT_URL: "postgresql://postgres:pw@db.mockstaging123.supabase.co:5432/postgres",
        APPROVEFY_SAFE_DEV_DB_HOST: "db.mockstaging123.supabase.co",
      },
    });
    assert.equal(splitEnv.ok, false);
    assert.ok(splitEnv.errors.some((e) => e.includes("different environments")));

    const sshTunnelReset = guard.evaluateDevSafety({
      mode: "db-reset",
      env: {
        ...MOCK_LOCAL_ENV,
        APPROVEFY_ALLOW_DB_RESET: "yes-wipe-disposable-local-db",
        DATABASE_URL: "postgresql://postgres:pw@127.0.0.1:6543/postgres",
        DIRECT_URL: "postgresql://postgres:pw@127.0.0.1:5432/postgres",
      },
    });
    assert.equal(sshTunnelReset.ok, false);
    assert.ok(sshTunnelReset.errors.some((e) => e.includes("6543")));
    assert.ok(sshTunnelReset.errors.some((e) => e.includes("not marked disposable")));
  });

  test("detects SHOPIFY_FLAG_CONFIG, SHOPIFY_FLAG_CLIENT_ID, and production app_proxy URLs in dev TOML", () => {
    const viaEnvFlag = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env: { ...MOCK_LOCAL_ENV, SHOPIFY_FLAG_CONFIG: "shopify.app.toml" },
      argv: [],
    });
    assert.equal(viaEnvFlag.ok, false);

    const viaClientFlag = guard.evaluateDevSafety({
      mode: "localhost",
      env: { ...MOCK_LOCAL_ENV, SHOPIFY_FLAG_CLIENT_ID: "d915bdc3b1b08393f68636970989c5e8" },
    });
    assert.equal(viaClientFlag.ok, false);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-toml-proxy-test-"));
    try {
      fs.writeFileSync(
        path.join(tmpDir, "shopify.app.dev.toml"),
        'client_id = "mock-dev-id"\napplication_url = "https://dev.example.invalid/app"\n[app_proxy]\nurl = "https://approvefy.vercel.app/api"\n',
        "utf8"
      );
      const res = guard.evaluateDevSafety({
        mode: "shopify-dev",
        env: MOCK_LOCAL_ENV,
        argv: ["--config=shopify.app.dev.toml"],
        cwd: tmpDir,
      });
      assert.equal(res.ok, false);
      assert.ok(res.errors.some((e) => e.includes("approvefy.vercel.app")));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("isolated runner scrubs inherited PG*, SMTP*, and custom production credentials", () => {
    const isolated = buildIsolatedEnv({
      PGHOST: "db.prod.supabase.co",
      PGPASSWORD: "prod-pg-password",
      SMTP_PASS: "prod-smtp-pass",
      APPROVEFY_ALLOW_DB_MIGRATE: "1",
      APPROVEFY_PRODUCTION_BACKUP_VERIFIED: "1",
      CUSTOM_SAFE_VAR: "keep-me",
    });
    assert.equal(isolated.PGHOST, undefined);
    assert.equal(isolated.PGPASSWORD, undefined);
    assert.equal(isolated.SMTP_PASS, undefined);
    assert.equal(isolated.APPROVEFY_ALLOW_DB_MIGRATE, undefined);
    assert.equal(isolated.APPROVEFY_PRODUCTION_BACKUP_VERIFIED, undefined);
    assert.equal(isolated.CUSTOM_SAFE_VAR, "keep-me");
  });

  test("prisma-generate-safe refuses stale Prisma Client reuse when schema hash mismatches", () => {
    const prismaSafe = require("../../scripts/prisma-generate-safe.cjs");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-prisma-meta-"));
    try {
      fs.mkdirSync(path.join(tmpDir, "prisma"), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, "node_modules", "@prisma", "client"), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, "node_modules", ".prisma", "client"), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, "prisma", "schema.prisma"), "model A { id String @id }\n", "utf8");
      fs.writeFileSync(
        path.join(tmpDir, "node_modules", "@prisma", "client", "package.json"),
        JSON.stringify({ version: "6.19.2" }),
        "utf8"
      );
      fs.writeFileSync(path.join(tmpDir, "node_modules", ".prisma", "client", "index.js"), "// mock\n", "utf8");

      // Missing metadata -> refuse reuse
      assert.equal(prismaSafe.canReuseGeneratedClient(tmpDir).reusable, false);

      // Write matching metadata -> allowed
      prismaSafe.writeGenerateMeta(tmpDir);
      assert.equal(prismaSafe.canReuseGeneratedClient(tmpDir).reusable, true);

      // Mutate schema.prisma -> stale -> refuse reuse
      fs.writeFileSync(path.join(tmpDir, "prisma", "schema.prisma"), "model A { id String @id\n name String? }\n", "utf8");
      assert.equal(prismaSafe.canReuseGeneratedClient(tmpDir).reusable, false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("diag-theme-template requires explicit allowlisted dev shop and defaults to read-only", () => {
    const noShop = evaluateDiagThemeSafety({}, []);
    assert.equal(noShop.ok, false);

    const mismatched = evaluateDiagThemeSafety(
      { APPROVEFY_DEV_STORE: "allowed-dev.myshopify.com" },
      ["--shop=other-store.myshopify.com"],
    );
    assert.equal(mismatched.ok, false);

    const readOnlyOk = evaluateDiagThemeSafety(
      { APPROVEFY_DEV_STORE: "allowed-dev.myshopify.com" },
      ["--shop=allowed-dev.myshopify.com"],
    );
    assert.equal(readOnlyOk.ok, true);
    assert.equal(readOnlyOk.writesAuthorized, false);

    const writeFlagWithoutEnv = evaluateDiagThemeSafety(
      { APPROVEFY_DEV_STORE: "allowed-dev.myshopify.com" },
      ["--shop=allowed-dev.myshopify.com", "--allow-theme-write"],
    );
    assert.equal(writeFlagWithoutEnv.ok, false);

    const writeAuthorized = evaluateDiagThemeSafety(
      {
        APPROVEFY_DEV_STORE: "allowed-dev.myshopify.com",
        APPROVEFY_ALLOW_DIAG_THEME_WRITE: "1",
      },
      ["--shop=allowed-dev.myshopify.com", "--allow-theme-write"],
    );
    assert.equal(writeAuthorized.ok, true);
    assert.equal(writeAuthorized.writesAuthorized, true);
  });

  test("print-vercel-env-vars never leaks credential prefixes", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-envcheck-test-"));
    try {
      const secretMarker = "SUPERSECRET_PREFIX_DO_NOT_LEAK_99999";
      fs.writeFileSync(
        path.join(tmpDir, ".env"),
        [
          `SHOPIFY_API_KEY=${secretMarker}`,
          `SHOPIFY_API_SECRET=${secretMarker}`,
          `SCOPES=read_customers`,
          `SHOPIFY_APP_URL=https://mock.example.invalid`,
          `DATABASE_URL=postgresql://u:${secretMarker}@127.0.0.1:6543/db?pgbouncer=true`,
          `DIRECT_URL=postgresql://u:${secretMarker}@127.0.0.1:5432/db`,
          `SUPABASE_URL=https://mock.supabase.invalid`,
          `SUPABASE_ANON_KEY=${secretMarker}`,
          `SUPABASE_SECRET_KEY=${secretMarker}`,
          `SUPABASE_UPLOAD_BUCKET=mock-bucket`,
          `RESEND_API_KEY=${secretMarker}`,
          `RESEND_FROM_EMAIL=noreply@example.invalid`,
        ].join("\n"),
        "utf8",
      );
      const scriptPath = path.resolve("scripts/print-vercel-env-vars.cjs");
      const out = spawnSync(process.execPath, [scriptPath], { cwd: tmpDir, encoding: "utf8" });
      assert.equal(out.status, 0, out.stderr);
      assert.ok(!out.stdout.includes("SUPERSECRET"), "stdout must not contain any secret prefix");
      assert.ok(!out.stdout.includes("postgresql://"), "stdout must not contain DB connection string");
      assert.ok(out.stdout.includes("[OK] SHOPIFY_API_SECRET (configured)"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("isolated runner overrides production-like inherited env vars with blocked local endpoints", () => {
    const isolated = buildIsolatedEnv({
      DATABASE_URL: "postgresql://prod:secret@prod.supabase.com:6543/postgres",
      DIRECT_URL: "postgresql://prod:secret@prod.supabase.com:5432/postgres",
      SUPABASE_URL: "https://prod.supabase.co",
      SHOPIFY_API_KEY: "d915bdc3b1b08393f68636970989c5e8",
      VERCEL: "1",
    });
    assert.equal(isolated.DATABASE_URL, ISOLATED_ENV_OVERRIDES.DATABASE_URL);
    assert.equal(isolated.DIRECT_URL, ISOLATED_ENV_OVERRIDES.DIRECT_URL);
    assert.equal(isolated.SUPABASE_URL, "");
    assert.equal(isolated.SHOPIFY_API_KEY, "placeholder-isolated-api-key");
    assert.equal(isolated.APPROVEFY_ISOLATED_TEST, "1");
    assert.equal(isolated.VERCEL, "");
  });
});
