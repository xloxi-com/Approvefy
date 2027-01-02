#!/usr/bin/env node
"use strict";

/**
 * Explicit guarded wrapper around `prisma migrate deploy` for manual CLI use (`npm run db:migrate`).
 * Prevents accidental migration runs against unverified or production databases.
 * Production migrations require both environment flags AND explicit CLI confirmation flags
 * (`--confirm-production-migration --backup-file=<verified archive> --backup-checksum=<64-hex-sha256>`).
 */

const { spawnSync } = require("node:child_process");
const { evaluateMigrateSafety } = require("./dev-safety-guard.cjs");

const GUARD_FLAGS = ["--confirm-production-migration"];
const GUARD_VALUE_FLAGS = ["--backup-checksum", "--backup-file"];

/** Removes Approvefy guard-only flags; Prisma rejects options it does not know. */
function toPrismaMigrateArgs(userArgs) {
  const prismaArgs = [];
  for (let i = 0; i < userArgs.length; i++) {
    const a = userArgs[i];
    if (GUARD_FLAGS.includes(a)) continue;
    if (GUARD_VALUE_FLAGS.includes(a)) {
      i++;
      continue;
    }
    if (GUARD_VALUE_FLAGS.some((flag) => a.startsWith(`${flag}=`))) continue;
    prismaArgs.push(a);
  }
  return prismaArgs;
}

function main() {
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

  const result = spawnSync("npx", ["prisma", "migrate", "deploy", ...toPrismaMigrateArgs(userArgs)], {
    stdio: "inherit",
    shell: true,
    env: process.env,
  });

  process.exit(result.status === null ? 1 : result.status);
}

if (require.main === module) {
  main();
}

module.exports = { toPrismaMigrateArgs };
