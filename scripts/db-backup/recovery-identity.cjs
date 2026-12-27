"use strict";

/**
 * Fail-closed identity verification for an isolated, single-use recovery cluster.
 *
 * This validator is intentionally separate from the shared staging identity module.
 * It never accepts staging port 55433, staging/shadow database names, or the
 * staging instance marker. The recovery marker is an accidental-target guard,
 * not cryptographic server authentication.
 *
 * Identity markers are provisioned only by local initdb/file writes against an
 * owned data directory. This module never creates a marker over TCP.
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { safeParseDbUrlInfo } = require("../dev-safety-guard.cjs");
const { extractSupabaseProjectRef, isPathInsideDir } = require("./backup-guard.cjs");
const { canonicalPath, isReparsePoint, STAGING_ROOT } = require("./recovery-workspace.cjs");

const RECOVERY_CLIENT_HOST = "127.0.0.1";
const DEFAULT_RECOVERY_PORT = "55439";
const STAGING_PORT = "55433";
const STAGING_DATABASES = new Set(["approvefy_v2_staging", "approvefy_v2_shadow"]);
const RECOVERY_MARKER_GUC = "approvefy.recovery_instance_marker";
const RECOVERY_DB_NAME_PATTERN = /^approvefy_disposable_rehearsal_\d{8}T\d{6}Z_[0-9a-f]{8}$/;
const RECOVERY_MARKER_VALUE_PATTERN = /^approvefy_recovery_[0-9a-f]{16}$/;
const FORBIDDEN_PORTS = new Set(["5432", "5433", "55433", "6543"]);

function parsePort(raw) {
  const s = String(raw ?? "").trim();
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 65535 ? String(n) : null;
}

function isAmbiguousUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return true;
  if (/\s/.test(raw)) return true;
  if ((raw.match(/@/g) || []).length > 1) return true;
  try {
    const u = new URL(raw);
    if (u.hash) return true;
    if ([...u.searchParams.keys()].length > 0) return true;
    if (!u.port) return true;
    if ((u.pathname.match(/\//g) || []).length !== 1) return true;
  } catch {
    return true;
  }
  return false;
}

function collectProductionRefs(env) {
  const refs = new Set();
  for (const raw of [
    env.SOURCE_PROD_SUPABASE_REF,
    env.APPROVEFY_PROD_SUPABASE_REF_DENYLIST,
    extractSupabaseProjectRef(env.SOURCE_PROD_SUPABASE_URL || ""),
    extractSupabaseProjectRef(env.SOURCE_PROD_DIRECT_URL || ""),
    extractSupabaseProjectRef(env.SOURCE_PROD_DATABASE_URL || ""),
    extractSupabaseProjectRef(env.PROD_DIRECT_URL || ""),
    extractSupabaseProjectRef(env.PROD_DATABASE_URL || ""),
    extractSupabaseProjectRef(env.SUPABASE_URL || ""),
  ]) {
    if (!raw) continue;
    for (const part of String(raw).split(",")) {
      const v = part.trim().toLowerCase();
      if (v) refs.add(v);
    }
  }
  return refs;
}

function collectProductionHosts(env) {
  const hosts = new Set();
  for (const raw of [
    env.APPROVEFY_PROD_DB_HOST_DENYLIST,
    env.SOURCE_PROD_DIRECT_URL,
    env.SOURCE_PROD_DATABASE_URL,
    env.PROD_DIRECT_URL,
    env.PROD_DATABASE_URL,
  ]) {
    if (!raw) continue;
    for (const part of String(raw).split(",")) {
      const info = safeParseDbUrlInfo(part.trim());
      if (info && info.hostname) hosts.add(info.hostname);
      else if (part.trim() && !part.includes("://")) hosts.add(part.trim().toLowerCase());
    }
  }
  return hosts;
}

function verifyRecoveryClientEndpoint(rawUrl, expectedPort, expectedDatabase) {
  if (isAmbiguousUrl(rawUrl)) {
    return { ok: false, error: "Recovery database URL is ambiguous or missing an explicit port." };
  }
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    return { ok: false, error: "Recovery database URL is not a valid URL." };
  }
  if (!/^postgres(ql)?:$/i.test(parsed.protocol)) {
    return { ok: false, error: `Unsupported recovery database protocol "${parsed.protocol}".` };
  }
  const port = parsePort(expectedPort);
  if (!port) return { ok: false, error: "Recovery port is invalid." };
  if (parsed.hostname !== RECOVERY_CLIENT_HOST || parsed.port !== port) {
    return {
      ok: false,
      error: `Refusing non-recovery database endpoint: ${parsed.hostname}:${parsed.port || "<default>"}`,
    };
  }
  if (parsed.port === STAGING_PORT || FORBIDDEN_PORTS.has(parsed.port)) {
    return { ok: false, error: `Refusing recovery endpoint on forbidden port ${parsed.port}.` };
  }
  const database = parsed.pathname.replace(/^\//, "");
  if (expectedDatabase && database !== expectedDatabase) {
    return { ok: false, error: "Recovery database name does not match the expected disposable name." };
  }
  if (STAGING_DATABASES.has(database)) {
    return { ok: false, error: "Refusing shared staging or shadow database as a recovery target." };
  }
  if (database !== "postgres" && !RECOVERY_DB_NAME_PATTERN.test(database)) {
    return { ok: false, error: "Recovery database name is not a unique disposable rehearsal identifier." };
  }
  return { ok: true, database, port };
}

function identitySql() {
  const fileExpr =
    `COALESCE((SELECT setting FROM pg_file_settings WHERE name = '${RECOVERY_MARKER_GUC}' AND applied ORDER BY seqno DESC LIMIT 1), '')`;
  return (
    "SELECT current_database() || '|' || inet_server_port()::text || '|' || " +
    "COALESCE(inet_server_addr()::text, '') || '|' || " +
    "(to_regnamespace('auth') IS NOT NULL OR to_regnamespace('storage') IS NOT NULL OR " +
    "EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('supabase_admin','supabase_storage_admin','supabase_auth_admin')))::text || '|' || " +
    `COALESCE(current_setting('${RECOVERY_MARKER_GUC}', true), '') || '|' || ${fileExpr} || '|' || ` +
    "current_setting('data_directory');"
  );
}

function verifyRecoveryServerIdentity({ actual, expectedDb, expectedPort, expectedMarker, expectedDataDir }) {
  const parts = String(actual || "").trim().split("|");
  if (parts.length !== 7) {
    return { ok: false, error: "Unexpected recovery DB identity output." };
  }
  const [db, serverPort, serverAddr, supabaseManaged, runtimeMarker, fileMarker, dataDir] = parts;
  if (db !== expectedDb) {
    return { ok: false, error: `Unexpected recovery DB identity: ${db}@${serverPort}` };
  }
  if (serverPort !== String(expectedPort) || serverPort === STAGING_PORT) {
    return { ok: false, error: `Unexpected recovery server port ${serverPort}.` };
  }
  const normalizedAddr = String(serverAddr || "").replace(/\/\d+$/, "");
  if (normalizedAddr && normalizedAddr !== "127.0.0.1" && normalizedAddr !== "::1") {
    return { ok: false, error: "Recovery server is not bound exclusively to loopback." };
  }
  if (supabaseManaged !== "false") {
    return { ok: false, error: "Refusing recovery target: Supabase-managed schemas or roles detected." };
  }
  if (!expectedMarker || !RECOVERY_MARKER_VALUE_PATTERN.test(expectedMarker)) {
    return { ok: false, error: "Recovery identity marker is missing or malformed." };
  }
  if (runtimeMarker !== expectedMarker || fileMarker !== expectedMarker) {
    return { ok: false, error: "Refusing recovery target: missing, forged, or mismatched recovery identity marker." };
  }
  if (expectedDataDir) {
    const actualDir = canonicalPath(dataDir);
    const wanted = canonicalPath(expectedDataDir);
    if (actualDir !== wanted) {
      return { ok: false, error: "Recovery server data directory does not match the owned rehearsal path." };
    }
  }
  if (dataDir && (isPathInsideDir(dataDir, STAGING_ROOT) || /_approvefy-v2-staging/i.test(dataDir))) {
    return { ok: false, error: "Refusing recovery target located in shared staging storage." };
  }
  return { ok: true, serverPort, dataDirectory: dataDir };
}

function verifyOwnedClusterFiles({ dataDir, recoveryRoot, expectedMarker }) {
  const errors = [];
  if (!dataDir || !recoveryRoot) {
    return { ok: false, errors: ["Owned recovery cluster path is required."] };
  }
  if (isReparsePoint(dataDir) || isReparsePoint(recoveryRoot)) {
    errors.push("Recovery cluster paths must not be symbolic links, junctions, or other reparse points.");
  }
  const resolvedData = canonicalPath(dataDir);
  const resolvedRoot = canonicalPath(recoveryRoot);
  if (!isPathInsideDir(resolvedData, resolvedRoot)) {
    errors.push("Recovery data directory is outside the rehearsal workspace.");
  }
  if (isPathInsideDir(resolvedData, STAGING_ROOT) || /_approvefy-v2-staging/i.test(resolvedData)) {
    errors.push("Recovery data directory resolves inside shared staging storage.");
  }
  const versionFile = path.join(resolvedData, "PG_VERSION");
  const confFile = path.join(resolvedData, "postgresql.conf");
  if (!fs.existsSync(versionFile) || !fs.existsSync(confFile)) {
    errors.push("Owned recovery cluster files are missing.");
    return { ok: false, errors };
  }
  if (isReparsePoint(resolvedData) || isReparsePoint(confFile) || isReparsePoint(versionFile)) {
    errors.push("Recovery cluster files must not be symbolic links, junctions, or other reparse points.");
  }
  const conf = fs.readFileSync(confFile, "utf8");
  const markerLine = `${RECOVERY_MARKER_GUC} = '${expectedMarker}'`;
  const active = conf
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  if (!active.includes(markerLine)) {
    errors.push("Owned recovery postgresql.conf is missing the provisioned identity marker.");
  }
  return { ok: errors.length === 0, errors };
}

function rejectUnsafeRecoveryTarget(env, rawUrl) {
  const errors = [];
  const info = safeParseDbUrlInfo(rawUrl);
  if (!info) {
    errors.push("Recovery target URL is missing or invalid.");
    return errors;
  }
  if (info.hostname !== RECOVERY_CLIENT_HOST) {
    errors.push(`Refusing remote or non-loopback recovery host "${info.hostname}".`);
  }
  if (!info.port || info.port === STAGING_PORT || FORBIDDEN_PORTS.has(info.port)) {
    errors.push(`Refusing recovery target port "${info.port || "<default>"}".`);
  }
  if (STAGING_DATABASES.has(info.database)) {
    errors.push("Refusing shared staging or shadow database.");
  }
  if (info.hostname.endsWith(".supabase.co") || info.hostname.endsWith(".pooler.supabase.com") || info.supabaseRef) {
    errors.push("Refusing production Supabase host, project reference, or pooler endpoint.");
  }
  const prodHosts = collectProductionHosts(env);
  const prodRefs = collectProductionRefs(env);
  if (prodHosts.has(info.hostname)) {
    errors.push("Refusing denylisted or configured production database host.");
  }
  if (info.supabaseRef && prodRefs.has(info.supabaseRef)) {
    errors.push("Refusing production Supabase project reference.");
  }
  return errors;
}

function assertLiveRecoveryIdentity({ psqlPath, database, port, marker, dataDir, env }) {
  if (!psqlPath) throw new Error("Local psql binary not found.");
  const psqlEnv = { ...env };
  delete psqlEnv.PGOPTIONS;
  const check = spawnSync(
    psqlPath,
    [
      "-X",
      "-w",
      "-h",
      RECOVERY_CLIENT_HOST,
      "-p",
      String(port),
      "-U",
      "postgres",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "-t",
      "-A",
      "-c",
      identitySql(),
    ],
    { encoding: "utf8", env: psqlEnv, timeout: 15000 }
  );
  if (check.status !== 0) {
    throw new Error("Recovery DB identity check failed.");
  }
  const verdict = verifyRecoveryServerIdentity({
    actual: check.stdout,
    expectedDb: database,
    expectedPort: port,
    expectedMarker: marker,
    expectedDataDir: dataDir,
  });
  if (!verdict.ok) throw new Error(verdict.error);
  return verdict;
}

module.exports = {
  RECOVERY_CLIENT_HOST,
  DEFAULT_RECOVERY_PORT,
  STAGING_PORT,
  STAGING_DATABASES,
  RECOVERY_MARKER_GUC,
  RECOVERY_DB_NAME_PATTERN,
  RECOVERY_MARKER_VALUE_PATTERN,
  parsePort,
  isAmbiguousUrl,
  verifyRecoveryClientEndpoint,
  identitySql,
  verifyRecoveryServerIdentity,
  verifyOwnedClusterFiles,
  rejectUnsafeRecoveryTarget,
  assertLiveRecoveryIdentity,
};
