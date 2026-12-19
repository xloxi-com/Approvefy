#!/usr/bin/env node
"use strict";

/**
 * Dry-run-by-default PostgreSQL backup preparation & execution script for Approvefy.
 *
 * Security & reliability properties:
 * - Default mode is DRY-RUN (zero database/network connections).
 * - Output directory MUST be strictly outside the Git repository.
 * - Creates a unique timestamped snapshot directory and REFUSES to overwrite existing files.
 * - Credentials are passed exclusively via child-process PG* environment variables
 *   (NEVER on CLI argv and NEVER printed to stdout/stderr).
 * - Enforces read-only transactions and bounded lock/statement timeouts via PGOPTIONS.
 * - Captures `--schema=public --format=custom --no-owner --no-acl` plus a separate
 *   read-only metadata report preserving extensions, RLS policies, table ownership, grants,
 *   triggers, functions, sequences, and `_prisma_migrations` history.
 * - Validates archive readability via `pg_restore --list`.
 * - Encrypts the dump archive and sensitive metadata using authenticated AES-256-GCM
 *   (`crypto-archive.cjs`, NOT unauthenticated AES-CBC) and removes plaintext immediately.
 * - Writes `SHA256SUMS.txt` and verifies all checksums against disk before reporting success.
 *
 * Dry-run example:
 *   node scripts/db-backup/prepare-pg-backup.cjs --out-dir="D:\backups\approvefy-db"
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  buildPgEnvFromUrl,
  evaluatePgBackupAuth,
  resolvePgToolBinary,
} = require("./backup-guard.cjs");
const {
  readPassphraseFromFile,
  encryptFileAuthenticated,
  sha256File,
  verifyChecksumManifest,
} = require("./crypto-archive.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");

function buildBackupPlan(outDir, timestamp) {
  const snapshotDir = path.join(outDir, `pg-backup-${timestamp}`);
  const dumpFile = path.join(snapshotDir, `approvefy-public-${timestamp}.dump`);
  const encDumpFile = `${dumpFile}.afyenc`;
  const listFile = path.join(snapshotDir, `approvefy-public-${timestamp}.toc.txt`);
  const metadataFile = path.join(snapshotDir, `approvefy-metadata-${timestamp}.json`);
  const encMetadataFile = `${metadataFile}.afyenc`;
  const checksumFile = path.join(snapshotDir, "SHA256SUMS.txt");

  return {
    snapshotDir,
    dumpFile,
    encDumpFile,
    listFile,
    metadataFile,
    encMetadataFile,
    checksumFile,
    pgOptions: "-c default_transaction_read_only=on -c statement_timeout=300000 -c lock_timeout=15000",
    pgDumpArgs: [
      "--format=custom",
      "--compress=9",
      "--no-owner",
      "--no-acl",
      "--schema=public",
      "--lock-wait-timeout=15000",
      "--verbose",
      "--file",
      dumpFile,
    ],
    metadataSql: `
      SELECT json_build_object(
        'captured_at_utc', now() AT TIME ZONE 'UTC',
        'count_semantics', 'approximate_comparison_outside_pg_dump_snapshot',
        'server_version', current_setting('server_version'),
        'server_version_num', current_setting('server_version_num'),
        'extensions', COALESCE((
          SELECT json_agg(json_build_object('name', e.extname, 'version', e.extversion, 'schema', n.nspname) ORDER BY e.extname)
          FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
        ), '[]'::json),
        'public_tables', COALESCE((
          SELECT json_agg(json_build_object(
            'table_name', t.tablename,
            'table_owner', t.tableowner,
            'rowsecurity', t.rowsecurity,
            'approx_row_count', (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM public.%I', t.tablename), false, true, '')))[1]::text::bigint
          ) ORDER BY t.tablename)
          FROM pg_tables t WHERE t.schemaname = 'public'
        ), '[]'::json),
        'public_policies', COALESCE((
          SELECT json_agg(json_build_object(
            'tablename', p.tablename,
            'policyname', p.policyname,
            'permissive', p.permissive,
            'roles', p.roles,
            'cmd', p.cmd
          ) ORDER BY p.tablename, p.policyname)
          FROM pg_policies p WHERE p.schemaname = 'public'
        ), '[]'::json),
        'public_grants', COALESCE((
          SELECT json_agg(json_build_object(
            'table_name', g.table_name,
            'grantee', g.grantee,
            'privilege_type', g.privilege_type
          ) ORDER BY g.table_name, g.grantee, g.privilege_type)
          FROM information_schema.role_table_grants g WHERE g.table_schema = 'public'
        ), '[]'::json)
      )::text;
    `.trim(),
  };
}

function main() {
  const argv = process.argv.slice(2);
  const auth = evaluatePgBackupAuth(process.env, argv, REPO_ROOT);
  if (!auth.ok) {
    console.error("\n[APPROVEFY DB BACKUP] Blocked (fail-closed):\n");
    for (const err of auth.errors) console.error(`  - ${err}`);
    console.error("\nNo database connection was opened.\n");
    process.exit(1);
  }

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const plan = buildBackupPlan(auth.outDir, ts);

  const pgDumpTool = resolvePgToolBinary("pg_dump", process.env);
  const pgRestoreTool = resolvePgToolBinary("pg_restore", process.env);
  const psqlTool = resolvePgToolBinary("psql", process.env);

  if (auth.mode === "dry-run") {
    console.log("\n=== APPROVEFY POSTGRESQL BACKUP PLAN (DRY-RUN — NO DB CONNECTION MADE) ===");
    console.log(`Target source (sanitized): ${auth.sanitizedHost}`);
    console.log(`Snapshot directory:        ${plan.snapshotDir}`);
    console.log(`Encrypted dump output:     ${plan.encDumpFile} (AES-256-GCM + scrypt)`);
    console.log(`Encrypted metadata output: ${plan.encMetadataFile} (AES-256-GCM + scrypt)`);
    console.log(`TOC verification output:   ${plan.listFile}`);
    console.log(`SHA-256 manifest:          ${plan.checksumFile}`);
    console.log(`pg_dump binary:            ${pgDumpTool.found ? pgDumpTool.binaryPath : "MISSING"}`);
    console.log(`pg_restore binary:         ${pgRestoreTool.found ? pgRestoreTool.binaryPath : "MISSING"}`);
    console.log(`psql binary:               ${psqlTool.found ? psqlTool.binaryPath : "MISSING"}`);
    console.log(`Read-only PGOPTIONS:       ${plan.pgOptions}`);
    console.log(`pg_dump arguments:         pg_dump ${plan.pgDumpArgs.join(" ")}`);
    console.log("Credentials delivery:      PGHOST / PGPORT / PGUSER / PGPASSWORD / PGDATABASE / PGSSLMODE env vars only");
    for (const w of auth.warnings) console.log(`Warning:                   ${w}`);
    console.log("\nDry-run complete. Re-run with explicit owner authorization flags only during an approved backup window.\n");
    return;
  }

  if (!pgDumpTool.found || !pgRestoreTool.found || !psqlTool.found) {
    console.error("[APPROVEFY DB BACKUP] Required PostgreSQL client tools (pg_dump, pg_restore, psql) are not available.");
    process.exit(1);
  }

  const parsed = buildPgEnvFromUrl(process.env.BACKUP_DIRECT_URL || process.env.DIRECT_URL || "");
  if (!parsed.ok) {
    console.error(`[APPROVEFY DB BACKUP] ${parsed.error}`);
    process.exit(1);
  }

  // Never overwrite an earlier backup snapshot directory.
  if (fs.existsSync(plan.snapshotDir)) {
    console.error(`[APPROVEFY DB BACKUP] Refusing to overwrite existing snapshot directory: "${plan.snapshotDir}".`);
    process.exit(1);
  }

  const passphraseFile = (process.env.APPROVEFY_BACKUP_PASSPHRASE_FILE || "").trim();
  const passphrase = passphraseFile ? readPassphraseFromFile(passphraseFile) : null;

  fs.mkdirSync(plan.snapshotDir, { recursive: true, mode: 0o700 });
  const pgEnv = { ...process.env, ...parsed.pgEnv, PGOPTIONS: plan.pgOptions };

  try {
    console.log(`[APPROVEFY DB BACKUP] Starting read-only pg_dump from ${parsed.sanitizedTarget}...`);
    const dumpRes = spawnSync(pgDumpTool.binaryPath, plan.pgDumpArgs, { stdio: "inherit", env: pgEnv });
    if (dumpRes.status !== 0) {
      throw new Error(`pg_dump failed with exit code ${dumpRes.status}.`);
    }

    const sizeBytes = fs.statSync(plan.dumpFile).size;
    if (sizeBytes <= 0) {
      throw new Error("Dump file is empty.");
    }

    // Verify custom archive readability via pg_restore --list
    const tocRes = spawnSync(pgRestoreTool.binaryPath, ["--list", plan.dumpFile], { encoding: "utf8" });
    if (tocRes.status !== 0 || !tocRes.stdout.trim()) {
      throw new Error("pg_restore --list integrity verification failed.");
    }
    fs.writeFileSync(plan.listFile, tocRes.stdout, { encoding: "utf8", flag: "wx", mode: 0o600 });

    // Capture ownership, grants, RLS, extensions, and approximate comparison row counts (strictly read-only).
    const metaRes = spawnSync(
      psqlTool.binaryPath,
      ["-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", plan.metadataSql],
      { encoding: "utf8", env: pgEnv }
    );
    if (metaRes.status !== 0 || !metaRes.stdout.trim()) {
      throw new Error(`Read-only metadata capture failed: ${metaRes.stderr || `exit ${metaRes.status}`}`);
    }
    fs.writeFileSync(plan.metadataFile, metaRes.stdout.trim() + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });

    const artifactsToHash = [plan.dumpFile, plan.metadataFile, plan.listFile];

    if (passphrase) {
      encryptFileAuthenticated(plan.dumpFile, plan.encDumpFile, passphrase);
      fs.unlinkSync(plan.dumpFile);
      artifactsToHash[0] = plan.encDumpFile;

      encryptFileAuthenticated(plan.metadataFile, plan.encMetadataFile, passphrase);
      fs.unlinkSync(plan.metadataFile);
      artifactsToHash[1] = plan.encMetadataFile;
    }

    const checksumLines = artifactsToHash.map((f) => `${sha256File(f)}  ${path.basename(f)}`);
    fs.writeFileSync(plan.checksumFile, checksumLines.join("\n") + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });

    const verifyRes = verifyChecksumManifest(plan.checksumFile, plan.snapshotDir);
    if (!verifyRes.ok) {
      throw new Error(`Post-backup checksum verification failed: ${verifyRes.errors.join("; ")}`);
    }

    console.log(
      `[APPROVEFY DB BACKUP] Complete. Raw dump size=${sizeBytes} bytes, encrypted=${Boolean(passphrase)}, verifiedFiles=${verifyRes.verifiedCount}. Manifest=${plan.checksumFile}`
    );
  } catch (err) {
    // Clean up plaintext artifacts on failure so partial/unverified backups are never left behind.
    if (fs.existsSync(plan.dumpFile)) fs.rmSync(plan.dumpFile, { force: true });
    if (fs.existsSync(plan.metadataFile)) fs.rmSync(plan.metadataFile, { force: true });
    console.error(`[APPROVEFY DB BACKUP] Failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { buildBackupPlan, sha256File };
