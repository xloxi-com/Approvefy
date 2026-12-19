#!/usr/bin/env node
"use strict";

/**
 * Explicit guarded wrapper around `prisma migrate deploy` for manual CLI use (`npm run db:migrate`).
 * Prevents accidental migration runs against unverified or production databases.
 * Production migrations require both environment flags AND explicit CLI confirmation flags
 * (`--confirm-production-migration --backup-checksum=<64-hex-sha256>`).
 */

const { spawnSync } = require("node:child_process");
const { evaluateMigrateSafety } = require("./dev-safety-guard.cjs");

const userArgs = process.argv.slice(2);
const check = evaluateMigrateSafety(process.env, userArgs);

if (!check.ok) {
  console.error("\n[APPROVEFY SAFETY GUARD] Blocked `db:migrate` (fail-closed):\n");
  for (const err of check.errors) {
    console.error(`  - ${err}`);
  }
  console.error("\nNo database migrations were executed.\n");
  process.exit(1);
}

// Strip Approvefy guard-only flags before invoking Prisma CLI.
const prismaArgs = [];
for (let i = 0; i < userArgs.length; i++) {
  const a = userArgs[i];
  if (a === "--confirm-production-migration") continue;
  if (a === "--backup-checksum") {
    i++;
    continue;
  }
  if (a.startsWith("--backup-checksum=")) continue;
  prismaArgs.push(a);
}

const result = spawnSync("npx", ["prisma", "migrate", "deploy", ...prismaArgs], {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

process.exit(result.status === null ? 1 : result.status);
