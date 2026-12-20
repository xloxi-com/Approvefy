#!/usr/bin/env node
"use strict";

/**
 * Provisions and verifies an isolated local PostgreSQL 17.9 staging + shadow database
 * outside the Git repository, applies all 26 existing Prisma migrations cleanly,
 * seeds two independent synthetic merchant tenants (zero production data/PII/tokens),
 * and initializes an isolated local private Storage directory.
 *
 * Usage:
 *   node scripts/staging/setup-local-staging.cjs --start-and-seed
 *   node scripts/staging/setup-local-staging.cjs --stop
 *   node scripts/staging/setup-local-staging.cjs --status
 *   node scripts/staging/setup-local-staging.cjs --seed-only   (existing migrated server, e.g. CI Docker)
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { resolvePgToolBinary } = require("../db-backup/backup-guard.cjs");
const { evaluateDevSafety } = require("../dev-safety-guard.cjs");
const {
  STAGING_MARKER_GUC,
  STAGING_MARKER_VALUE,
  assertLiveStagingIdentity,
} = require("./staging-db-identity.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const STAGING_ROOT = path.resolve(REPO_ROOT, "..", "_approvefy-v2-staging");
const PG_DATA_DIR = path.join(STAGING_ROOT, "pgdata");
const PG_LOG_FILE = path.join(STAGING_ROOT, "pg-staging.log");
const STORAGE_DIR = path.join(STAGING_ROOT, "storage");
const STAGING_PORT = process.env.APPROVEFY_STAGING_PG_PORT || "55433";
const STAGING_DB = "approvefy_v2_staging";
const SHADOW_DB = "approvefy_v2_shadow";

const STAGING_DB_URL = `postgresql://postgres@127.0.0.1:${STAGING_PORT}/${STAGING_DB}`;
const SHADOW_DB_URL = `postgresql://postgres@127.0.0.1:${STAGING_PORT}/${SHADOW_DB}`;

const initdb = resolvePgToolBinary("initdb").binaryPath;
const pgCtl = resolvePgToolBinary("pg_ctl").binaryPath;
const psql = resolvePgToolBinary("psql").binaryPath;

function ensureTools() {
  if (!initdb || !pgCtl || !psql) {
    throw new Error("Local PostgreSQL 17.9 binaries (initdb/pg_ctl/psql) not found.");
  }
}

function isServerRunning() {
  if (!fs.existsSync(PG_DATA_DIR)) return false;
  const r = spawnSync(pgCtl, ["-D", PG_DATA_DIR, "status"], { encoding: "utf8" });
  return r.status === 0;
}

function runPsql(dbName, sql) {
  const r = spawnSync(
    psql,
    ["-h", "127.0.0.1", "-p", STAGING_PORT, "-U", "postgres", "-d", dbName, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql],
    { encoding: "utf8", env: { ...process.env, PGCONNECT_TIMEOUT: "10" } }
  );
  if (r.status !== 0) {
    throw new Error(`psql (${dbName}) failed: ${r.stderr || r.stdout}`);
  }
  return (r.stdout || "").trim();
}

/**
 * Writes the staging instance marker directly into the owned local `PG_DATA_DIR/postgresql.conf`
 * on disk (never over TCP/SQL against an unverified database). If the owned cluster is already
 * running (`pg_ctl -D PG_DATA_DIR status`), reloads its configuration in-place.
 */
function ensureProvisionedMarkerInOwnedPgData() {
  const resolvedData = path.resolve(PG_DATA_DIR);
  const resolvedRoot = path.resolve(STAGING_ROOT);
  if (!resolvedData.startsWith(resolvedRoot + path.sep)) {
    throw new Error("Refusing marker provisioning outside owned STAGING_ROOT.");
  }
  const pgVersionFile = path.join(resolvedData, "PG_VERSION");
  const pgConfFile = path.join(resolvedData, "postgresql.conf");
  if (!fs.existsSync(pgVersionFile) || !fs.existsSync(pgConfFile)) {
    return false;
  }
  const confLine = `${STAGING_MARKER_GUC} = '${STAGING_MARKER_VALUE}'`;
  const raw = fs.readFileSync(pgConfFile, "utf8");
  const activeLines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const alreadyPresent = activeLines.some((l) => l === confLine);
  if (!alreadyPresent) {
    fs.appendFileSync(pgConfFile, `\n# Provisioned by setup-local-staging.cjs\n${confLine}\n`, "utf8");
  }
  if (!alreadyPresent && pgCtl && isServerRunning()) {
    const reloadRes = spawnSync(pgCtl, ["-D", PG_DATA_DIR, "reload"], { encoding: "utf8" });
    if (reloadRes.status !== 0) {
      throw new Error("pg_ctl reload failed: " + (reloadRes.stderr || reloadRes.stdout));
    }
  }
  return !alreadyPresent;
}

function ensureStagingServer() {
  ensureTools();
  fs.mkdirSync(STAGING_ROOT, { recursive: true, mode: 0o700 });
  fs.mkdirSync(STORAGE_DIR, { recursive: true, mode: 0o700 });
  if (process.platform === "win32" && process.env.USERDOMAIN && process.env.USERNAME) {
    spawnSync("icacls", [
      STAGING_ROOT,
      "/inheritance:r",
      "/grant:r",
      `${process.env.USERDOMAIN}\\${process.env.USERNAME}:(OI)(CI)(F)`,
    ], { encoding: "utf8" });
  }

  if (!fs.existsSync(path.join(PG_DATA_DIR, "PG_VERSION"))) {
    const initRes = spawnSync(
      initdb,
      [
        "-D",
        PG_DATA_DIR,
        "-U",
        "postgres",
        "-A",
        "trust",
        "--encoding=UTF8",
        "--no-locale",
        "-c",
        `${STAGING_MARKER_GUC}=${STAGING_MARKER_VALUE}`,
      ],
      { encoding: "utf8" }
    );
    if (initRes.status !== 0) {
      throw new Error("initdb failed: " + (initRes.stderr || initRes.stdout));
    }
  } else {
    ensureProvisionedMarkerInOwnedPgData();
  }

  if (!isServerRunning()) {
    const startRes = spawnSync(
      pgCtl,
      ["-D", PG_DATA_DIR, "-l", PG_LOG_FILE, "-o", `-h 127.0.0.1 -p ${STAGING_PORT}`, "start"],
      { stdio: "ignore" }
    );
    if (startRes.status !== 0) {
      throw new Error("pg_ctl start failed with exit " + startRes.status);
    }
  }
}

function ensureDatabaseExists(dbName) {
  const existing = runPsql("postgres", `SELECT datname FROM pg_database WHERE datname = '${dbName}';`);
  if (existing !== dbName) {
    runPsql("postgres", `CREATE DATABASE "${dbName}";`);
  }
}

function buildStagingSafetyEnv() {
  return {
    ...process.env,
    APPROVEFY_DEV_ENV: "local",
    APPROVEFY_ALLOW_DB_MIGRATE: "1",
    DATABASE_URL: STAGING_DB_URL,
    DIRECT_URL: STAGING_DB_URL,
    SHADOW_DATABASE_URL: SHADOW_DB_URL,
    SUPABASE_URL: "",
    APPROVEFY_LOCAL_STORAGE_DIR: STORAGE_DIR,
    APPROVEFY_DISABLE_OUTBOUND_EMAIL: "1",
  };
}

function applyExistingMigrationsToStaging() {
  // Validate destination through fail-closed dev-safety-guard BEFORE touching DB
  const safetyEnv = buildStagingSafetyEnv();
  const guard = evaluateDevSafety({ env: safetyEnv, mode: "db-migrate", repoRoot: REPO_ROOT });
  if (!guard.ok) {
    throw new Error("Safety guard blocked staging migration: " + guard.errors.join("; "));
  }

  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const r = spawnSync(npxCmd, ["prisma", "migrate", "deploy"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
    env: safetyEnv,
  });
  if (r.status !== 0) {
    throw new Error("prisma migrate deploy on staging failed:\n" + (r.stderr || r.stdout));
  }
}

// Strictly synthetic data for two independent tenants — ZERO production PII/sessions/tokens/SMTP creds
const SYNTHETIC_TENANT_SEED_SQL = `
    INSERT INTO public."AppSettings" ("id","shop","defaultLanguage","languageOptions","merchantPlan","createdAt","updatedAt")
    VALUES
      ('staging-settings-alpha','merchant-alpha.myshopify.com','en','["en"]'::jsonb,'premium',NOW(),NOW()),
      ('staging-settings-beta','merchant-beta.myshopify.com','en','["en"]'::jsonb,'standard',NOW(),NOW())
    ON CONFLICT ("shop") DO NOTHING;

    INSERT INTO public."FormConfig" ("id","shop","name","formType","fields","isDefault","enabled","showProgressBar","customerTags","createdAt","updatedAt")
    VALUES
      ('staging-form-alpha','merchant-alpha.myshopify.com','Alpha B2B Registration','company','[]'::jsonb,true,true,true,'["b2b-alpha"]'::jsonb,NOW(),NOW()),
      ('staging-form-beta','merchant-beta.myshopify.com','Beta Wholesale Registration','wholesale','[]'::jsonb,true,true,true,'["b2b-beta"]'::jsonb,NOW(),NOW())
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO public."Registration" ("id","shop","customerId","email","firstName","lastName","company","status","customData","createdAt","updatedAt")
    VALUES
      ('staging-reg-alpha-1','merchant-alpha.myshopify.com','gid://shopify/Customer/900001','buyer1@alpha-synthetic.invalid','Alice','Synthetic','Alpha Corp Synthetic','pending','{"_approvefyFormType":"company","tax_doc":"{\\"name\\":\\"alpha-license.pdf\\",\\"type\\":\\"application/pdf\\",\\"url\\":\\"storage://b2b-uploads-staging/tenants/alpha/registrations/alpha-doc.pdf\\"}"}'::jsonb,NOW(),NOW()),
      ('staging-reg-beta-1','merchant-beta.myshopify.com','gid://shopify/Customer/900002','buyer1@beta-synthetic.invalid','Bob','Synthetic','Beta LLC Synthetic','pending','{"_approvefyFormType":"wholesale","tax_doc":"{\\"name\\":\\"beta-license.pdf\\",\\"type\\":\\"application/pdf\\",\\"url\\":\\"storage://b2b-uploads-staging/tenants/beta/registrations/beta-doc.pdf\\"}"}'::jsonb,NOW(),NOW())
    ON CONFLICT ("id") DO NOTHING;
  `;

function seedSyntheticTenants() {
  runPsql(STAGING_DB, SYNTHETIC_TENANT_SEED_SQL);

  // Create synthetic local private storage files matching the seeded paths
  const alphaFile = path.join(STORAGE_DIR, "b2b-uploads-staging", "tenants", "alpha", "registrations", "alpha-doc.pdf");
  const betaFile = path.join(STORAGE_DIR, "b2b-uploads-staging", "tenants", "beta", "registrations", "beta-doc.pdf");
  fs.mkdirSync(path.dirname(alphaFile), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.dirname(betaFile), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(alphaFile)) fs.writeFileSync(alphaFile, Buffer.from("%PDF-1.4\n% synthetic alpha staging pdf\n"));
  if (!fs.existsSync(betaFile)) fs.writeFileSync(betaFile, Buffer.from("%PDF-1.4\n% synthetic beta staging pdf\n"));
}

/**
 * Seeds synthetic tenants into an already-running, already-migrated staging server
 * (e.g. the Docker PostgreSQL service in CI). Requires only `psql`; never runs
 * initdb/pg_ctl or migrations, and refuses any target that fails the safety guard or
 * the live staging identity check.
 */
function seedExistingStagingServer() {
  if (!psql) throw new Error("Local psql binary not found.");
  const safetyEnv = buildStagingSafetyEnv();
  const guard = evaluateDevSafety({ env: safetyEnv, mode: "db-migrate", repoRoot: REPO_ROOT });
  if (!guard.ok) {
    throw new Error("Safety guard blocked staging seed: " + guard.errors.join("; "));
  }
  const identity = assertLiveStagingIdentity({
    psqlPath: psql,
    database: STAGING_DB,
    stagingPort: STAGING_PORT,
    env: safetyEnv,
  });
  const migCount = runPsql(
    STAGING_DB,
    'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;'
  );
  if (!/^\d+$/.test(migCount) || Number(migCount) === 0) {
    throw new Error("Staging database has no applied migrations; run `prisma migrate deploy` first.");
  }
  seedSyntheticTenants();
  const tenants = runPsql(
    STAGING_DB,
    "SELECT count(DISTINCT shop) FROM public.\"Registration\" WHERE shop IN ('merchant-alpha.myshopify.com','merchant-beta.myshopify.com');"
  );
  console.log("STAGING_SERVER_PORT=" + identity.serverPort + " CONTAINER_MAPPED=" + identity.containerMapped);
  console.log("STAGING_APPLIED_MIGRATIONS=" + migCount);
  console.log("STAGING_SYNTHETIC_TENANTS=" + tenants);
}

function stopStagingServer() {
  ensureTools();
  if (isServerRunning()) {
    spawnSync(pgCtl, ["-D", PG_DATA_DIR, "-m", "fast", "stop"], { stdio: "ignore" });
    console.log("STAGING_PG_STOPPED=true");
  } else {
    console.log("STAGING_PG_ALREADY_STOPPED=true");
  }
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--stop")) {
    stopStagingServer();
    return;
  }
  if (args.includes("--ensure-local-marker")) {
    ensureTools();
    const updated = ensureProvisionedMarkerInOwnedPgData();
    console.log("STAGING_LOCAL_MARKER_UPDATED=" + updated);
    return;
  }
  if (args.includes("--seed-only")) {
    seedExistingStagingServer();
    return;
  }
  if (args.includes("--status")) {
    console.log("STAGING_PG_RUNNING=" + isServerRunning());
    console.log("STAGING_ROOT=" + STAGING_ROOT);
    return;
  }

  ensureStagingServer();
  ensureDatabaseExists(STAGING_DB);
  ensureDatabaseExists(SHADOW_DB);
  applyExistingMigrationsToStaging();
  seedSyntheticTenants();

  const identity = runPsql(
    STAGING_DB,
    "SELECT current_setting('server_version') || '|' || COALESCE(inet_server_addr()::text,'local') || '|' || inet_server_port()::text || '|' || current_database();"
  );
  const migCount = runPsql(STAGING_DB, 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;');
  const regCount = runPsql(STAGING_DB, 'SELECT count(*) FROM public."Registration";');
  const tenants = runPsql(STAGING_DB, 'SELECT count(DISTINCT shop) FROM public."Registration";');
  const sessionCount = runPsql(STAGING_DB, 'SELECT count(*) FROM public."Session";');
  const smtpCount = runPsql(STAGING_DB, 'SELECT count(*) FROM public."SmtpSettings";');

  console.log("STAGING_IDENTITY=" + identity);
  console.log("SHADOW_DB_VERIFIED=" + (runPsql(SHADOW_DB, "SELECT current_database();") === SHADOW_DB));
  console.log("STAGING_APPLIED_MIGRATIONS=" + migCount);
  console.log("STAGING_SYNTHETIC_REGISTRATIONS=" + regCount + " TENANTS=" + tenants);
  console.log("STAGING_PROD_SESSIONS=" + sessionCount + " STAGING_SMTP_ROWS=" + smtpCount);
  console.log("STAGING_LOCAL_STORAGE_DIR=" + STORAGE_DIR);
}

if (require.main === module) {
  main();
}

module.exports = {
  SYNTHETIC_TENANT_SEED_SQL,
  ensureProvisionedMarkerInOwnedPgData,
  seedExistingStagingServer,
  STAGING_ROOT,
  STORAGE_DIR,
  STAGING_DB_URL,
  SHADOW_DB_URL,
  STAGING_PORT,
  STAGING_DB,
  SHADOW_DB,
};
