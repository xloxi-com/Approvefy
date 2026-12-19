#!/usr/bin/env node
"use strict";

/**
 * Fail-closed restore target validator & rehearsal planner for Approvefy.
 *
 * - Never executes destructive restore operations automatically.
 * - Verifies target database is strictly separated from production (including independent Supabase ref checks).
 * - Requires an actual backup archive file on disk AND verifies its computed SHA-256 digest
 *   against `--backup-checksum` or `--checksum-manifest` (never accepts a manual checksum alone).
 * - Verifies AFYENC1 authenticated encryption header when the archive ends with `.afyenc`.
 *
 * Example (dry-run validation):
 *   node scripts/db-backup/validate-restore-target.cjs \
 *     --backup-file="D:\backups\approvefy-public.dump.afyenc" \
 *     --checksum-manifest="D:\backups\SHA256SUMS.txt" \
 *     --confirm-empty-recovery-target
 */

const path = require("node:path");
const { evaluateRestoreTargetSafety } = require("./backup-guard.cjs");
const { inspectEncryptedFileHeader } = require("./crypto-archive.cjs");

function main() {
  const argv = process.argv.slice(2);
  const check = evaluateRestoreTargetSafety(process.env, argv);
  const errors = [...check.errors];

  let encInfo = null;
  if (check.ok && check.backupFile && check.backupFile.endsWith(".afyenc")) {
    encInfo = inspectEncryptedFileHeader(check.backupFile);
    if (!encInfo.valid) {
      errors.push(`Encrypted archive header check failed: ${encInfo.error}`);
    }
  }

  if (errors.length > 0) {
    console.error("\n[APPROVEFY RESTORE GUARD] Blocked restoration pre-flight (fail-closed):\n");
    for (const err of errors) console.error(`  - ${err}`);
    console.error("\nNo database changes were made.\n");
    process.exit(1);
  }

  console.log("\n=== APPROVEFY RESTORE PRE-FLIGHT VERIFIED (NO DATABASE CHANGES MADE) ===");
  console.log(`Recovery target (sanitized): ${check.sanitizedTarget}`);
  console.log(`Backup archive verified:     ${path.resolve(check.backupFile)} (SHA-256 verified against file on disk)`);
  if (encInfo) {
    console.log(`Authenticated encryption:    ${encInfo.cipher} / ${encInfo.kdf} (AFYENC1 header valid)`);
  }
  console.log("Recommended isolated rehearsal steps (against verified empty recovery DB using PG* env vars):");
  console.log("  1. Verify target public schema has 0 existing Approvefy tables.");
  console.log("  2. Decrypt .afyenc archive outside the repository with decryptFileAuthenticated() and verify pg_restore --list.");
  console.log("  3. pg_restore --no-owner --no-acl --single-transaction --exit-on-error --verbose <decrypted.dump>");
  console.log("  4. Verify schema, constraints, indexes, triggers, _prisma_migrations, JSON data, and row counts.");
  console.log("  5. Keep all outbound Shopify/SMTP/billing integrations disabled; never launch app with live prod session tokens.\n");
}

if (require.main === module) {
  main();
}
