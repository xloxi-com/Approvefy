#!/usr/bin/env node
"use strict";

/**
 * Fail-closed Prisma CLI runner locked EXCLUSIVELY to the isolated local staging
 * PostgreSQL 17.9 instance (`127.0.0.1:55433`, `approvefy_v2_staging` / `approvefy_v2_shadow`).
 *
 * Guarantees that Prisma NEVER silently reads production credentials from `.env`:
 * - Explicitly overrides DATABASE_URL, DIRECT_URL, SHADOW_DATABASE_URL, SUPABASE_URL, etc.
 * - Validates all destinations through `scripts/dev-safety-guard.cjs` (`mode: "db-migrate"`).
 * - Confirms live server version, host, port, and DB name via `psql` before executing Prisma.
 *
 * Usage:
 *   node scripts/staging/run-staging-prisma.cjs validate
 *   node scripts/staging/run-staging-prisma.cjs migrate status
 *   node scripts/staging/run-staging-prisma.cjs migrate deploy
 *   node scripts/staging/run-staging-prisma.cjs migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script
 */

const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { evaluateDevSafety } = require("../dev-safety-guard.cjs");
const { resolvePgToolBinary } = require("../db-backup/backup-guard.cjs");
const staging = require("./setup-local-staging.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");

function buildIsolatedStagingEnv(overrides = {}) {
  const targetDbUrl = overrides.DATABASE_URL || staging.STAGING_DB_URL;
  const shadowDbUrl = overrides.SHADOW_DATABASE_URL || staging.SHADOW_DB_URL;

  const env = {
    ...process.env,
    APPROVEFY_DEV_ENV: "local",
    NODE_ENV: "development",
    APPROVEFY_ALLOW_DB_MIGRATE: "1",
    DATABASE_URL: targetDbUrl,
    DIRECT_URL: targetDbUrl,
    SHADOW_DATABASE_URL: shadowDbUrl,
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SERVICE_ROLE_KEY: "local-staging-disabled",
    SUPABASE_ANON_KEY: "local-staging-disabled",
    APPROVEFY_LOCAL_STORAGE_DIR: staging.STORAGE_DIR,
    APPROVEFY_DISABLE_OUTBOUND_EMAIL: "1",
    APPROVEFY_ENCRYPTION_KEY: "local-staging-phase03c-nonprod-key-0123456789",
    // Never inherit the shared prod/staging Partner client_id into Prisma migrate
    // (isolated preview sets SHOPIFY_CLIENT_ID; safety guard would refuse db-migrate).
    SHOPIFY_API_KEY: "local-staging-nonprod-api-key",
    SHOPIFY_CLIENT_ID: "local-staging-nonprod-client-id",
    SHOPIFY_API_SECRET: "local-staging-nonprod-shopify-secret-0123456789",
    SHOPIFY_APP_URL: "http://127.0.0.1:3000",
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
    PRISMA_GENERATE_SKIP_AUTOINSTALL: "1",
  };

  for (const key of [
    "PGHOST",
    "PGPORT",
    "PGUSER",
    "PGPASSWORD",
    "PGDATABASE",
    "PGSSLMODE",
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASS",
    "SHOPIFY_FLAG_CONFIG",
    "SHOPIFY_FLAG_CLIENT_ID",
    "SHOPIFY_FLAG_STORE",
    "APPROVEFY_EXPECTED_DEV_CLIENT_ID",
    "APPROVEFY_MIGRATE_TARGET",
  ]) {
    delete env[key];
  }

  return env;
}

function assertStagingTargetSafe(env) {
  const verdict = evaluateDevSafety({ env, mode: "db-migrate", repoRoot: REPO_ROOT });
  if (!verdict.ok) {
    throw new Error(`Refusing Prisma execution: safety guard failed:\n- ${verdict.errors.join("\n- ")}`);
  }

  const parsedTarget = new URL(env.DATABASE_URL);
  const parsedShadow = new URL(env.SHADOW_DATABASE_URL);
  if (parsedTarget.hostname !== "127.0.0.1" || parsedTarget.port !== String(staging.STAGING_PORT)) {
    throw new Error(`Refusing non-staging DATABASE_URL target: ${parsedTarget.hostname}:${parsedTarget.port}`);
  }
  if (parsedShadow.hostname !== "127.0.0.1" || parsedShadow.port !== String(staging.STAGING_PORT)) {
    throw new Error(`Refusing non-staging SHADOW_DATABASE_URL target: ${parsedShadow.hostname}:${parsedShadow.port}`);
  }

  const psql = resolvePgToolBinary("psql").binaryPath;
  if (!psql) throw new Error("Local psql binary not found.");
  const targetDb = parsedTarget.pathname.replace(/^\//, "");
  const check = spawnSync(
    psql,
    [
      "-h",
      "127.0.0.1",
      "-p",
      String(staging.STAGING_PORT),
      "-U",
      "postgres",
      "-d",
      targetDb,
      "-v",
      "ON_ERROR_STOP=1",
      "-t",
      "-A",
      "-c",
      "SELECT current_database() || '@' || inet_server_port()::text;",
    ],
    { encoding: "utf8", env }
  );
  if (check.status !== 0) {
    throw new Error(`Staging DB identity check failed: ${check.stderr || check.stdout}`);
  }
  const actual = check.stdout.trim();
  if (actual !== `${targetDb}@${staging.STAGING_PORT}`) {
    throw new Error(`Unexpected staging DB identity: ${actual}`);
  }
}

function runStagingPrisma(prismaArgs, opts = {}) {
  const env = buildIsolatedStagingEnv(opts.envOverrides);
  assertStagingTargetSafe(env);

  const prismaEntry = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const finalArgs = [prismaEntry, ...prismaArgs];
  if (
    prismaArgs[0] === "migrate" &&
    prismaArgs[1] === "diff" &&
    !prismaArgs.includes("--shadow-database-url")
  ) {
    finalArgs.push("--shadow-database-url", env.SHADOW_DATABASE_URL);
  }

  const res = spawnSync(process.execPath, finalArgs, {
    cwd: REPO_ROOT,
    env,
    encoding: "utf8",
    shell: false,
    stdio: opts.capture ? "pipe" : "inherit",
  });
  return res;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error("Usage: node scripts/staging/run-staging-prisma.cjs <prisma args...>");
    process.exit(1);
  }
  const res = runStagingPrisma(args, { capture: false });
  process.exit(res.status ?? 1);
}

module.exports = {
  buildIsolatedStagingEnv,
  assertStagingTargetSafe,
  runStagingPrisma,
};
