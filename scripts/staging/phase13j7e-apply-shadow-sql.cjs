#!/usr/bin/env node
"use strict";
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { resolvePgToolBinary } = require("../db-backup/backup-guard.cjs");

const psql = resolvePgToolBinary("psql").binaryPath;
const sqlFile = path.resolve(
  __dirname,
  "../../prisma/migrations/20261207023000_phase13j7e_offline_token_refresh_lease/migration.sql",
);
const r = spawnSync(
  psql,
  [
    "-h",
    "127.0.0.1",
    "-p",
    "55433",
    "-U",
    "postgres",
    "-d",
    "approvefy_v2_shadow",
    "-v",
    "ON_ERROR_STOP=1",
    "-f",
    sqlFile,
  ],
  { encoding: "utf8" },
);
if (r.status !== 0) {
  console.error(r.stderr || r.stdout);
  process.exit(r.status || 1);
}
const c = spawnSync(
  psql,
  [
    "-h",
    "127.0.0.1",
    "-p",
    "55433",
    "-U",
    "postgres",
    "-d",
    "approvefy_v2_shadow",
    "-t",
    "-A",
    "-c",
    "SELECT COUNT(*)::text FROM information_schema.tables WHERE table_schema='public' AND table_name='OfflineTokenRefreshLease'",
  ],
  { encoding: "utf8" },
);
console.log(JSON.stringify({ ok: true, shadowTablePresent: c.stdout.trim() === "1" }, null, 2));
