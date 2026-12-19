#!/usr/bin/env node
"use strict";

/**
 * Phase 13J.7E — fail-closed env gate + staging/shadow pg_dump backup + restore rehearsal.
 * Never prints connection strings or Session token values.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const staging = require("./setup-local-staging.cjs");
const { evaluateDevSafety } = require("../dev-safety-guard.cjs");
const { resolvePgToolBinary } = require("../db-backup/backup-guard.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const BACKUP_ROOT = path.join(staging.STAGING_ROOT, "backups");
const STAMP = "phase13j7e-20261207-021900";
const SNAPSHOT_DIR = path.join(BACKUP_ROOT, STAMP);

function sha256File(filePath) {
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(filePath));
  return h.digest("hex").toUpperCase();
}

function runPsql(db, sql) {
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
      db,
      "-v",
      "ON_ERROR_STOP=1",
      "-t",
      "-A",
      "-c",
      sql,
    ],
    { encoding: "utf8", env: { ...process.env, PGCONNECT_TIMEOUT: "10" } },
  );
  if (r.status !== 0) throw new Error(`psql failed: ${(r.stderr || r.stdout || "").slice(0, 400)}`);
  return (r.stdout || "").trim();
}

function main() {
  const branch = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if ((branch.stdout || "").trim() !== "feature/approvefy-v2") {
    throw new Error(`Refusing: branch is ${(branch.stdout || "").trim()}`);
  }

  const env = {
    ...process.env,
    APPROVEFY_DEV_ENV: "local",
    NODE_ENV: "development",
    DATABASE_URL: staging.STAGING_DB_URL,
    DIRECT_URL: staging.STAGING_DB_URL,
    SHADOW_DATABASE_URL: staging.SHADOW_DB_URL,
    SUPABASE_URL: "http://127.0.0.1:54321",
  };
  const verdict = evaluateDevSafety({ env, mode: "db-migrate", repoRoot: REPO_ROOT });
  if (!verdict.ok) {
    throw new Error(`Safety guard failed:\n- ${(verdict.errors || []).join("\n- ")}`);
  }

  const stagingId = runPsql(
    staging.STAGING_DB,
    "SELECT current_database() || '@' || inet_server_port()::text || '|v=' || current_setting('server_version')",
  );
  const shadowId = runPsql(
    staging.SHADOW_DB,
    "SELECT current_database() || '@' || inet_server_port()::text",
  );
  const migCount = runPsql(staging.STAGING_DB, "SELECT COUNT(*)::text FROM _prisma_migrations");
  const sessionCount = runPsql(staging.STAGING_DB, 'SELECT COUNT(*)::text FROM "Session"');
  const regCount = runPsql(staging.STAGING_DB, 'SELECT COUNT(*)::text FROM "Registration"');

  if (!stagingId.startsWith(`${staging.STAGING_DB}@${staging.STAGING_PORT}`)) {
    throw new Error(`Unexpected staging identity: ${stagingId}`);
  }
  if (!shadowId.startsWith(`${staging.SHADOW_DB}@${staging.STAGING_PORT}`)) {
    throw new Error(`Unexpected shadow identity: ${shadowId}`);
  }
  if (migCount !== "32") {
    throw new Error(`Expected 32 migrations before 13J.7E, found ${migCount}`);
  }

  // Production marker checks (path/host only — never print secrets).
  const prodMarkers = ["yxdupqvjaubmqrolppkx", "6543", "supabase.co", "approvefy.vercel.app"];
  for (const marker of prodMarkers) {
    if (staging.STAGING_DB_URL.includes(marker) || staging.SHADOW_DB_URL.includes(marker)) {
      throw new Error("Production/remote marker detected in staging URLs");
    }
  }

  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true, mode: 0o700 });
  const stagingDump = path.join(SNAPSHOT_DIR, "approvefy_v2_staging.dump");
  const shadowDump = path.join(SNAPSHOT_DIR, "approvefy_v2_shadow.dump");

  const pgDump = resolvePgToolBinary("pg_dump").binaryPath;
  const pgRestore = resolvePgToolBinary("pg_restore").binaryPath;
  if (!pgDump || !pgRestore) throw new Error("pg_dump/pg_restore not found");

  for (const [db, out] of [
    [staging.STAGING_DB, stagingDump],
    [staging.SHADOW_DB, shadowDump],
  ]) {
    if (fs.existsSync(out)) {
      // Idempotent re-run after partial failure: keep existing dump if checksums later verify.
      continue;
    }
    const dump = spawnSync(
      pgDump,
      [
        "-h",
        "127.0.0.1",
        "-p",
        String(staging.STAGING_PORT),
        "-U",
        "postgres",
        "-d",
        db,
        "--format=custom",
        "--compress=9",
        "--no-owner",
        "--no-acl",
        "--schema=public",
        "--file",
        out,
      ],
      { encoding: "utf8" },
    );
    if (dump.status !== 0) throw new Error(`pg_dump ${db} failed: ${(dump.stderr || "").slice(0, 400)}`);
  }
  if (!fs.existsSync(stagingDump) || !fs.existsSync(shadowDump)) {
    throw new Error("Backup dumps missing after pg_dump");
  }

  const hashes = {
    staging: sha256File(stagingDump),
    shadow: sha256File(shadowDump),
  };
  fs.writeFileSync(
    path.join(SNAPSHOT_DIR, "SHA256SUMS.txt"),
    `${hashes.staging}  approvefy_v2_staging.dump\n${hashes.shadow}  approvefy_v2_shadow.dump\n`,
    { mode: 0o600 },
  );

  // Readability
  for (const dump of [stagingDump, shadowDump]) {
    const list = spawnSync(pgRestore, ["--list", dump], { encoding: "utf8" });
    if (list.status !== 0) throw new Error(`pg_restore --list failed for ${path.basename(dump)}`);
  }

  // Isolated restore rehearsal into disposable DB (not staging/shadow).
  const rehearsalDb = "approvefy_v2_restore_rehearsal_13j7e";
  runPsql("postgres", `DROP DATABASE IF EXISTS ${rehearsalDb}`);
  runPsql("postgres", `CREATE DATABASE ${rehearsalDb}`);
  // Empty DB still has public; dump also emits CREATE SCHEMA public.
  runPsql(rehearsalDb, "DROP SCHEMA IF EXISTS public CASCADE;");
  const restore = spawnSync(
    pgRestore,
    [
      "-h",
      "127.0.0.1",
      "-p",
      String(staging.STAGING_PORT),
      "-U",
      "postgres",
      "-d",
      rehearsalDb,
      "--no-owner",
      "--no-acl",
      "--exit-on-error",
      stagingDump,
    ],
    { encoding: "utf8" },
  );
  if (restore.status !== 0) {
    throw new Error(`Restore rehearsal failed: ${(restore.stderr || restore.stdout || "").slice(0, 500)}`);
  }
  const restoredMigs = runPsql(rehearsalDb, "SELECT COUNT(*)::text FROM _prisma_migrations");
  const restoredSessions = runPsql(rehearsalDb, 'SELECT COUNT(*)::text FROM "Session"');
  if (restoredMigs !== migCount) throw new Error("Restore rehearsal migration count mismatch");
  if (restoredSessions !== sessionCount) throw new Error("Restore rehearsal Session count mismatch");
  runPsql("postgres", `DROP DATABASE IF EXISTS ${rehearsalDb}`);

  const report = {
    ok: true,
    phase: "13J.7E",
    branch: "feature/approvefy-v2",
    stagingId,
    shadowId,
    migrationCountBefore: migCount,
    sessionCount,
    registrationCount: regCount,
    storageExists: fs.existsSync(staging.STORAGE_DIR),
    backupDir: SNAPSHOT_DIR,
    sha256: hashes,
    restoreRehearsal: {
      ok: true,
      disposableDb: rehearsalDb,
      migrations: restoredMigs,
      sessions: restoredSessions,
      dropped: true,
    },
    note: "Dump files contain Session credentials — treat as secret; contents not printed.",
  };
  fs.writeFileSync(path.join(SNAPSHOT_DIR, "backup-report.json"), JSON.stringify(report, null, 2), {
    mode: 0o600,
  });
  console.log(JSON.stringify(report, null, 2));
}

main();
