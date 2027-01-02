#!/usr/bin/env node
"use strict";

/**
 * Isolated local recovery rehearsal runner for Approvefy.
 *
 * Default mode is validation-only. Live restore requires explicit flags.
 * Real backup archives additionally require backup-specific owner authorization
 * bound to the exact backup ID and checksum.
 * Production .env credentials are never loaded into the rehearsal process.
 *
 * Ordinary workspace deletion is not secure erasure.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { extractArgValue } = require("../dev-safety-guard.cjs");
const { resolvePgToolBinary, isPathInsideDir } = require("./backup-guard.cjs");
const {
  verifyFileChecksum,
  inspectEncryptedFileHeader,
  decryptFileAuthenticated,
  readPassphraseFromFile,
  sha256File,
} = require("./crypto-archive.cjs");
const {
  verifyEncryptionAtRestForPaths,
  createRecoveryWorkspace,
  cleanupRecoveryWorkspace,
  defaultRecoveryParentDir,
  assertPathInsideRecoveryRoot,
  installLoopbackOnlyNetwork,
  isReparsePoint,
  canonicalPath,
  confineClusterUnixSockets,
  REPO_ROOT,
  STAGING_ROOT,
} = require("./recovery-workspace.cjs");
const {
  DEFAULT_RECOVERY_PORT,
  RECOVERY_CLIENT_HOST,
  RECOVERY_MARKER_GUC,
  RECOVERY_DB_NAME_PATTERN,
  RECOVERY_MARKER_VALUE_PATTERN,
  verifyRecoveryClientEndpoint,
  verifyOwnedClusterFiles,
  rejectUnsafeRecoveryTarget,
  assertLiveRecoveryIdentity,
} = require("./recovery-identity.cjs");

const ALLOWED_CHILD_ENV_KEYS = [
  "PATH",
  "Path",
  "PATHEXT",
  "SYSTEMROOT",
  "SystemRoot",
  "WINDIR",
  "COMSPEC",
  "ComSpec",
  "TEMP",
  "TMP",
  "TMPDIR",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "USERNAME",
  "USERDOMAIN",
  "USER",
  "APPDATA",
  "LOCALAPPDATA",
  "ProgramFiles",
  "ProgramFiles(x86)",
  "ProgramW6432",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
  "LANG",
  "LC_ALL",
  "TZ",
  "CI",
  "APPROVEFY_PG_BIN_DIR",
  "PG_BIN_DIR",
  "APPROVEFY_BACKUP_PASSPHRASE_FILE",
  "APPROVEFY_ALLOW_REAL_BACKUP_RECOVERY",
  "APPROVEFY_RECOVERY_PG_PORT",
];

const SHA256_HEX = /^[0-9a-f]{64}$/i;
const BACKUP_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const DEFAULT_NATIVE_TIMEOUT_MS = 60000;
const RESTRICTED_GRANTEES = new Set(["PUBLIC", "anon", "authenticated", "service_role"]);

function utcStamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString("hex");
}

function sanitizeFailure(message) {
  return String(message || "recovery rehearsal failed")
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-url]")
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, "sb_$1_<redacted>")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "<jwt-redacted>")
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted]")
    .slice(0, 500);
}

function recoveryWorkspacePreload() {
  return path.resolve(__dirname, "recovery-workspace.cjs");
}

function networkIsolateNodeOptions() {
  return `--require "${recoveryWorkspacePreload().replace(/\\/g, "/")}"`;
}

function runNative(binary, args, opts = {}) {
  const result = spawnSync(binary, args, {
    encoding: opts.encoding === undefined ? "utf8" : opts.encoding,
    env: opts.env || process.env,
    cwd: opts.cwd || REPO_ROOT,
    stdio: opts.stdio || "pipe",
    timeout: opts.timeout || DEFAULT_NATIVE_TIMEOUT_MS,
  });
  if (result.error) {
    throw new Error(sanitizeFailure(result.error.message));
  }
  if (result.status !== 0) {
    const detail = sanitizeFailure((result.stderr || result.stdout || "").split(/\r?\n/).filter(Boolean)[0] || "");
    throw new Error(sanitizeFailure(`${path.basename(binary)} failed with exit ${result.status}${detail ? `: ${detail}` : ""}`));
  }
  return result;
}

function sleepMs(ms) {
  spawnSync(process.execPath, ["-e", `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,${Number(ms) || 0})`], {
    stdio: "ignore",
    timeout: Math.max(2000, Number(ms) + 1000),
  });
}

function assertRecoveryPortFreeSync(port) {
  const probe = spawnSync(
    process.execPath,
    [
      "-e",
      `const net=require("net");const s=net.connect({host:"127.0.0.1",port:${Number(port)}});s.setTimeout(800);s.on("connect",()=>process.exit(0));s.on("timeout",()=>process.exit(1));s.on("error",()=>process.exit(1));`,
    ],
    { encoding: "utf8", timeout: 3000, stdio: "ignore" }
  );
  if (probe.status === 0) {
    throw new Error(`Recovery port ${port} is already occupied.`);
  }
}

function waitForPostgres(pgIsReady, port) {
  for (let i = 0; i < 30; i++) {
    const ready = spawnSync(pgIsReady, ["-h", RECOVERY_CLIENT_HOST, "-p", String(port)], {
      encoding: "utf8",
      timeout: 5000,
    });
    if (ready.status === 0) return;
    sleepMs(400);
  }
  throw new Error("Recovery PostgreSQL did not become ready.");
}

function waitForPortRelease(port) {
  for (let i = 0; i < 20; i++) {
    try {
      assertRecoveryPortFreeSync(port);
      return true;
    } catch {
      sleepMs(250);
    }
  }
  return false;
}

function buildIsolatedRecoveryEnv(overrides = {}, sourceEnv = process.env) {
  const env = {};
  for (const key of ALLOWED_CHILD_ENV_KEYS) {
    if (sourceEnv[key] != null && sourceEnv[key] !== "") env[key] = sourceEnv[key];
  }
  env.APPROVEFY_DEV_ENV = "local";
  env.APPROVEFY_RECOVERY_ENV = "isolated-recovery";
  env.APPROVEFY_DISABLE_OUTBOUND_EMAIL = "1";
  env.APPROVEFY_RECOVERY_NETWORK_ISOLATE = "1";
  env.NODE_OPTIONS = networkIsolateNodeOptions();
  env.SUPABASE_URL = "https://example.invalid";
  env.SHOPIFY_APP_URL = "https://example.invalid";
  env.NODE_ENV = "test";
  env.PRISMA_HIDE_UPDATE_MESSAGE = "1";
  Object.assign(env, overrides);
  for (const key of [
    "DATABASE_URL",
    "DIRECT_URL",
    "SHADOW_DATABASE_URL",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_ANON_KEY",
    "SHOPIFY_API_KEY",
    "SHOPIFY_API_SECRET",
    "RESEND_API_KEY",
    "DEEPL_AUTH_KEY",
    "SMTP_PASS",
    "PGPASSWORD",
  ]) {
    if (overrides[key] == null) delete env[key];
  }
  if (overrides.DATABASE_URL) env.DATABASE_URL = overrides.DATABASE_URL;
  if (overrides.DIRECT_URL) env.DIRECT_URL = overrides.DIRECT_URL;
  return env;
}

function assertNoProductionEnvLeak(env) {
  const errors = [];
  for (const key of ["DATABASE_URL", "DIRECT_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "DEEPL_AUTH_KEY", "RESEND_API_KEY"]) {
    const value = String(env[key] || "");
    if (/supabase\.co|pooler\.supabase\.com|deepl\.com/i.test(value)) {
      errors.push(`Isolated recovery env still contains a production-looking ${key}.`);
    }
  }
  if (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || env.DEEPL_AUTH_KEY || env.RESEND_API_KEY || env.SHOPIFY_API_SECRET) {
    errors.push("Isolated recovery env still contains inherited production credentials.");
  }
  if (String(env.APPROVEFY_RECOVERY_NETWORK_ISOLATE || "") !== "1") {
    errors.push("Isolated recovery env is missing outbound network isolation.");
  }
  return errors;
}

function evaluateRecoveryAuthorization(env, argv) {
  const errors = [];
  const synthetic = argv.includes("--synthetic-fixture");
  const execute = argv.includes("--execute");
  const realBackup = argv.includes("--confirm-real-backup-access");

  if (env.VERCEL === "1" || String(env.VERCEL_ENV || "").toLowerCase() === "production") {
    errors.push("Refusing recovery rehearsal inside a Vercel/production runtime.");
  }
  if (execute && !argv.includes("--confirm-isolated-recovery-rehearsal")) {
    errors.push("Live recovery rehearsal requires --confirm-isolated-recovery-rehearsal.");
  }
  if (execute && !synthetic && !realBackup) {
    errors.push("Real backup access requires --confirm-real-backup-access.");
  }
  if (realBackup && String(env.APPROVEFY_ALLOW_REAL_BACKUP_RECOVERY || "").trim() !== "1") {
    errors.push("Real backup access requires APPROVEFY_ALLOW_REAL_BACKUP_RECOVERY=1.");
  }
  if (realBackup && synthetic) {
    errors.push("Synthetic fixture mode cannot be combined with real backup authorization.");
  }
  if (execute && !synthetic && realBackup && !argv.includes("--owner-authorized-isolated-restore")) {
    errors.push("Real isolated restore requires --owner-authorized-isolated-restore.");
  }
  return { ok: errors.length === 0, errors, synthetic, execute, realBackup };
}

function evaluateBackupBoundAuthorization(argv) {
  const errors = [];
  const backupId = String(extractArgValue(argv, ["--backup-id"]) || "").trim();
  const authorizedId = String(extractArgValue(argv, ["--authorized-backup-id"]) || "").trim();
  const checksum = String(extractArgValue(argv, ["--backup-checksum"]) || "").trim().toLowerCase();
  const authorizedChecksum = String(extractArgValue(argv, ["--authorized-backup-checksum"]) || "").trim().toLowerCase();
  if (!BACKUP_ID_PATTERN.test(backupId) || !BACKUP_ID_PATTERN.test(authorizedId)) {
    errors.push("Backup access requires --backup-id and --authorized-backup-id bound to the exact archive.");
  } else if (backupId !== authorizedId) {
    errors.push("Authorized backup ID does not match the requested backup ID.");
  }
  if (!SHA256_HEX.test(checksum) || !SHA256_HEX.test(authorizedChecksum)) {
    errors.push("Backup access requires --backup-checksum and --authorized-backup-checksum as SHA-256 hex.");
  } else if (checksum !== authorizedChecksum) {
    errors.push("Authorized backup checksum does not match the requested backup checksum.");
  }
  return { ok: errors.length === 0, errors, backupId, checksum };
}

function resolveEncryptionVerifier(options, invokedAsCli) {
  if (!options.encryptionVerifier) return {};
  if (invokedAsCli) {
    return { error: "Test-only encryption attestations cannot be activated through the production CLI." };
  }
  if (options.allowTestOnlyEncryptionVerifier !== true) {
    return { error: "Test-only encryption attestations cannot be activated without the in-process test gate." };
  }
  return { verifier: options.encryptionVerifier };
}

function verifyBackupArtifacts({ backupFile, checksum, metadataFile, metadataChecksum, passphraseFile, repoRoot }) {
  const errors = [];
  if (!backupFile || !path.isAbsolute(backupFile)) {
    errors.push("Backup archive path must be absolute.");
  } else if (!fs.existsSync(backupFile)) {
    errors.push("Backup archive was not found.");
  } else {
    const sum = verifyFileChecksum(backupFile, checksum);
    if (!sum.ok) errors.push("Backup checksum verification failed.");
    if (backupFile.endsWith(".afyenc")) {
      const header = inspectEncryptedFileHeader(backupFile);
      if (!header.valid) errors.push("Authenticated encryption header validation failed.");
    } else {
      errors.push("Recovery rehearsal requires an authenticated .afyenc backup archive.");
    }
  }
  if (metadataFile) {
    if (!path.isAbsolute(metadataFile) || !fs.existsSync(metadataFile)) {
      errors.push("Backup metadata archive is missing.");
    } else {
      const metaSum = verifyFileChecksum(metadataFile, metadataChecksum);
      if (!metaSum.ok) errors.push("Backup metadata checksum verification failed.");
      const header = inspectEncryptedFileHeader(metadataFile);
      if (!header.valid) errors.push("Backup metadata authenticated encryption header validation failed.");
    }
  }
  if (!passphraseFile) {
    errors.push("Recovery rehearsal requires APPROVEFY_BACKUP_PASSPHRASE_FILE.");
  } else {
    try {
      if (!path.isAbsolute(passphraseFile) || passphraseFile.startsWith(repoRoot)) {
        errors.push("Passphrase file must be an absolute path outside the repository.");
      } else {
        readPassphraseFromFile(passphraseFile);
      }
    } catch {
      errors.push("Passphrase file could not be read.");
    }
  }
  return { ok: errors.length === 0, errors };
}

function localMigrationChecksums(repoRoot = REPO_ROOT) {
  const dir = path.join(repoRoot, "prisma", "migrations");
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  return entries.map((name) => {
    const file = path.join(dir, name, "migration.sql");
    const lf = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    const hash = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");
    return {
      name,
      sha256: sha256File(file),
      lineEndingChecksums: [hash(lf), hash(lf.replace(/\n/g, "\r\n"))],
    };
  });
}

// Prisma records the checksum of migration.sql as it was on disk and treats CRLF and LF forms
// of the same script as unmodified; migrations first applied from a CRLF checkout before the
// eol=lf policy are recorded with CRLF hashes. Any other difference is a modified migration.
function compareMigrationChecksums(localMigrations, appliedMap) {
  const mismatched = [];
  let lineEndingOnly = 0;
  for (const mig of localMigrations) {
    const recorded = appliedMap.get(mig.name);
    if (recorded === mig.sha256) continue;
    if (recorded && mig.lineEndingChecksums.includes(recorded)) {
      lineEndingOnly += 1;
      continue;
    }
    mismatched.push(mig.name);
  }
  return { mismatched, lineEndingOnly };
}

function psql(psqlPath, env, port, database, sql) {
  const result = runNative(
    psqlPath,
    ["-X", "-w", "-h", RECOVERY_CLIENT_HOST, "-p", String(port), "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql],
    { env, timeout: 30000 }
  );
  return (result.stdout || "").trim();
}

const CLUSTER_AUTH_METHOD = "scram-sha-256";
const CLUSTER_PASSWORD_PATTERN = /^[0-9a-f]{64}$/;
const RECOVERY_HBA_RULE = `host all postgres ${RECOVERY_CLIENT_HOST}/32 ${CLUSTER_AUTH_METHOD}`;

function generateClusterPassword() {
  return crypto.randomBytes(32).toString("hex");
}

/** The superuser password reaches initdb only through --pwfile, never as an argument. */
function buildInitdbArgs({ dataDir, pwFile, marker }) {
  return [
    "-D",
    dataDir,
    "-U",
    "postgres",
    `--pwfile=${pwFile}`,
    `--auth-host=${CLUSTER_AUTH_METHOD}`,
    `--auth-local=${CLUSTER_AUTH_METHOD}`,
    "--encoding=UTF8",
    "--no-locale",
    "-c",
    `${RECOVERY_MARKER_GUC}=${marker}`,
    "-c",
    `password_encryption=${CLUSTER_AUTH_METHOD}`,
    "-c",
    "log_statement=none",
    "-c",
    "log_min_error_statement=panic",
    "-c",
    "archive_mode=off",
  ];
}

function pgpassLine(port, password) {
  return `${RECOVERY_CLIENT_HOST}:${port}:*:postgres:${password}\n`;
}

function writeOwnerOnlyFile(filePath, content) {
  fs.writeFileSync(filePath, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
}

function recoveryHbaConf() {
  return `# Isolated recovery rehearsal: SCRAM-SHA-256 password over IPv4 loopback only.\n${RECOVERY_HBA_RULE}\n`;
}

function evaluateRecoveryHba(text) {
  const rules = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*/, "").trim().replace(/\s+/g, " "))
    .filter(Boolean);
  const trustRules = rules.filter((rule) => /\btrust\b/i.test(rule)).length;
  const errors = [];
  if (rules.length === 0) errors.push("Recovery pg_hba.conf has no active rules.");
  if (trustRules > 0) errors.push("Recovery pg_hba.conf contains trust authentication.");
  if (rules.some((rule) => rule !== RECOVERY_HBA_RULE)) {
    errors.push("Recovery pg_hba.conf allows something other than loopback SCRAM-SHA-256 for postgres.");
  }
  return { ok: errors.length === 0, errors, ruleCount: rules.length, trustRules };
}

function writeRecoveryHba(dataDir) {
  const hbaFile = path.join(dataDir, "pg_hba.conf");
  if (!fs.existsSync(hbaFile) || isReparsePoint(hbaFile)) {
    throw new Error("Recovery pg_hba.conf is missing or is a reparse point.");
  }
  fs.writeFileSync(hbaFile, recoveryHbaConf(), "utf8");
  const verdict = evaluateRecoveryHba(fs.readFileSync(hbaFile, "utf8"));
  if (!verdict.ok) throw new Error(verdict.errors.join(" "));
  return verdict;
}

function probeRecoveryLogin(psqlPath, env, port, passFile) {
  const probeEnv = { ...env, PGPASSFILE: passFile, PGCONNECT_TIMEOUT: "5" };
  delete probeEnv.PGPASSWORD;
  const result = spawnSync(
    psqlPath,
    ["-X", "-w", "-h", RECOVERY_CLIENT_HOST, "-p", String(port), "-U", "postgres", "-d", "postgres", "-t", "-A", "-c", "SELECT 1;"],
    { encoding: "utf8", env: probeEnv, timeout: 15000 }
  );
  return { connected: result.status === 0 && (result.stdout || "").trim() === "1" };
}

/**
 * Proves the running cluster refuses logins without the generated password
 * before any backup data is decrypted into it.
 */
function verifyPasswordAuthenticationEnforced({ psqlPath, env, port, tempDir, dataDir }) {
  const missingPassFile = path.join(tempDir, `absent-pgpass-${randomHex(4)}`);
  const wrongPassFile = path.join(tempDir, `wrong-pgpass-${randomHex(4)}`);
  const unauthenticated = probeRecoveryLogin(psqlPath, env, port, missingPassFile);
  let wrongPassword;
  writeOwnerOnlyFile(wrongPassFile, pgpassLine(port, generateClusterPassword()));
  try {
    wrongPassword = probeRecoveryLogin(psqlPath, env, port, wrongPassFile);
  } finally {
    fs.rmSync(wrongPassFile, { force: true });
  }
  const hba = evaluateRecoveryHba(fs.readFileSync(path.join(dataDir, "pg_hba.conf"), "utf8"));
  const liveRules = psql(
    psqlPath,
    env,
    port,
    "postgres",
    `SELECT count(*) || '|' || count(*) FILTER (WHERE error IS NOT NULL OR type <> 'host' OR auth_method <> '${CLUSTER_AUTH_METHOD}') FROM pg_hba_file_rules;`
  );
  const scramStored = psql(
    psqlPath,
    env,
    port,
    "postgres",
    "SELECT COALESCE(bool_and(rolpassword LIKE 'SCRAM-SHA-256$%'), false) FROM pg_authid WHERE rolname = 'postgres';"
  );
  const result = {
    method: CLUSTER_AUTH_METHOD,
    unauthenticatedRejected: !unauthenticated.connected,
    wrongPasswordRejected: !wrongPassword.connected,
    trustRules: hba.trustRules,
    activeRules: hba.ruleCount,
    liveRulesAllScram: liveRules === "1|0",
    passwordStoredAsScram: scramStored === "t",
  };
  result.ok =
    hba.ok &&
    result.unauthenticatedRejected &&
    result.wrongPasswordRejected &&
    result.liveRulesAllScram &&
    result.passwordStoredAsScram;
  return result;
}

function redactSecret(message, secret) {
  if (!secret) return String(message);
  return String(message).split(secret).join("[redacted]");
}

function provisionMarkerLocally(dataDir, marker) {
  const confFile = path.join(dataDir, "postgresql.conf");
  const line = `${RECOVERY_MARKER_GUC} = '${marker}'`;
  const raw = fs.readFileSync(confFile, "utf8");
  if (!raw.split(/\r?\n/).map((l) => l.trim()).includes(line)) {
    fs.appendFileSync(confFile, `\n# Provisioned locally by isolated recovery rehearsal\n${line}\n`, "utf8");
  }
}

function startOwnedCluster({ pgCtl, dataDir, logFile, port }) {
  confineClusterUnixSockets(dataDir);
  // On Windows, pg_ctl start can hang under spawnSync if the server inherits pipes.
  const result = spawnSync(
    pgCtl,
    ["-D", dataDir, "-l", logFile, "-o", `-h ${RECOVERY_CLIENT_HOST} -p ${port}`, "start"],
    { encoding: "utf8", stdio: "ignore", timeout: 20000 }
  );
  if (result.error || result.status !== 0) {
    let log = "";
    try {
      if (fs.existsSync(logFile)) log = fs.readFileSync(logFile, "utf8").trim();
    } catch {
      log = "";
    }
    throw new Error(log ? `Recovery PostgreSQL failed to start.\n${log}` : "Recovery PostgreSQL failed to start.");
  }
}

function stopOwnedCluster(pgCtl, dataDir, recoveryRoot) {
  if (!pgCtl || !dataDir || !recoveryRoot) return;
  if (!fs.existsSync(dataDir) || !fs.existsSync(recoveryRoot)) return;
  if (isReparsePoint(dataDir) || isReparsePoint(recoveryRoot)) return;
  const resolvedData = path.resolve(dataDir);
  const resolvedRoot = path.resolve(recoveryRoot);
  if (!resolvedData.startsWith(resolvedRoot + path.sep) && resolvedData !== resolvedRoot) return;
  if (!fs.existsSync(path.join(resolvedData, "PG_VERSION"))) return;
  spawnSync(pgCtl, ["-D", resolvedData, "-m", "fast", "stop"], { encoding: "utf8", stdio: "ignore", timeout: 20000 });
}

function listPublicTables(psqlPath, env, port, database) {
  return psql(
    psqlPath,
    env,
    port,
    database,
    `SELECT COALESCE(string_agg(tablename, ',' ORDER BY tablename), '') FROM pg_tables WHERE schemaname = 'public';`
  )
    .split(",")
    .filter(Boolean);
}

function applyMetadataAcl(psqlPath, env, port, database, metadata) {
  const tables = listPublicTables(psqlPath, env, port, database);
  for (const name of tables) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
    psql(psqlPath, env, port, database, `REVOKE ALL ON TABLE public."${name}" FROM PUBLIC;`);
    psql(
      psqlPath,
      env,
      port,
      database,
      `DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON TABLE public."${name}" FROM anon; END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON TABLE public."${name}" FROM authenticated; END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN REVOKE ALL ON TABLE public."${name}" FROM service_role; END IF;
      END $$;`
    );
  }
  const metadataTables = Array.isArray(metadata.public_tables) ? metadata.public_tables : [];
  for (const table of metadataTables) {
    const name = String(table.table_name || "");
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
    if (table.rowsecurity === true) {
      psql(psqlPath, env, port, database, `ALTER TABLE public."${name}" ENABLE ROW LEVEL SECURITY;`);
    }
  }
  const grants = Array.isArray(metadata.public_grants) ? metadata.public_grants : [];
  for (const grant of grants) {
    const table = String(grant.table_name || "");
    const grantee = String(grant.grantee || "");
    const priv = String(grant.privilege_type || "").toUpperCase();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) continue;
    if (!["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"].includes(priv)) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(grantee)) continue;
    if (RESTRICTED_GRANTEES.has(grantee)) continue;
    psql(psqlPath, env, port, database, `GRANT ${priv} ON TABLE public."${table}" TO "${grantee}";`);
  }
}

function ensureStubRoles(psqlPath, env, port, database) {
  psql(
    psqlPath,
    env,
    port,
    database,
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT; END IF;
    END $$;`
  );
}

function restrictedRoleChecks(psqlPath, env, port, database, metadata) {
  const tables = listPublicTables(psqlPath, env, port, database);
  const failures = [];
  const bypass = psql(
    psqlPath,
    env,
    port,
    database,
    `SELECT COALESCE((SELECT rolbypassrls::text FROM pg_roles WHERE rolname = 'service_role'), 'missing');`
  );
  for (const role of ["anon", "authenticated", "service_role"]) {
    const roleExists = psql(psqlPath, env, port, database, `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}')::text;`);
    if (roleExists !== "true") continue;
    for (const table of tables) {
      const priv = psql(
        psqlPath,
        env,
        port,
        database,
        `SELECT has_table_privilege('${role}', 'public."${table}"', 'SELECT')::text;`
      );
      if (priv === "true") failures.push(`${role} retains SELECT on ${table}`);
    }
  }
  const metadataTables = Array.isArray(metadata.public_tables) ? metadata.public_tables : [];
  for (const table of metadataTables) {
    const name = String(table.table_name || "");
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || table.rowsecurity !== true) continue;
    const rls = psql(
      psqlPath,
      env,
      port,
      database,
      `SELECT relrowsecurity::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = '${name}';`
    );
    if (rls !== "true") failures.push(`RLS was not restored on ${name}`);
  }
  return {
    ok: failures.length === 0,
    failures,
    tableCount: tables.length,
    serviceRoleBypassRls: bypass === "true",
  };
}

function sanitizeRestoredData(psqlPath, env, port, database) {
  const statements = [
    {
      table: "Session",
      sql: `UPDATE public."Session" SET "accessToken" = 'redacted_' || md5(id), "refreshToken" = NULL, email = CASE WHEN email IS NULL THEN NULL ELSE 'session-' || substr(md5(id),1,12) || '@rehearsal.invalid' END, "firstName" = CASE WHEN "firstName" IS NULL THEN NULL ELSE 'Redacted' END, "lastName" = CASE WHEN "lastName" IS NULL THEN NULL ELSE 'User' END;`,
    },
    {
      table: "SmtpSettings",
      sql: `UPDATE public."SmtpSettings" SET "passwordEncrypted" = NULL, "user" = NULL, "fromEmail" = 'redacted-' || substr(md5(id),1,8) || '@rehearsal.invalid';`,
    },
    {
      table: "Registration",
      sql: `UPDATE public."Registration" SET email = 'reg-' || substr(md5(id),1,12) || '@rehearsal.invalid', "firstName" = 'Redacted', "lastName" = 'Buyer', phone = NULL, "passwordHash" = NULL, note = NULL, "customData" = CASE WHEN "customData" IS NULL THEN NULL ELSE '{}'::jsonb END;`,
    },
    {
      table: "FlowOutbox",
      sql: `UPDATE public."FlowOutbox" SET payload = jsonb_build_object('redacted', true, 'Event ID', COALESCE(payload->>'Event ID', "eventId")), "lastError" = NULL;`,
    },
  ];
  for (const item of statements) {
    const exists = psql(psqlPath, env, port, database, `SELECT to_regclass('public."${item.table}"') IS NOT NULL;`);
    if (exists === "t" || exists === "true") {
      psql(psqlPath, env, port, database, item.sql);
    }
  }
}

function tableCounts(psqlPath, env, port, database) {
  const raw = psql(
    psqlPath,
    env,
    port,
    database,
    `SELECT COALESCE(json_object_agg(relname, n_live_tup)::text, '{}') FROM pg_stat_user_tables;`
  );
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

function reconcileStorageOwnership(psqlPath, env, port, database, manifest) {
  if (!manifest) return { ok: true, skipped: true };
  const dbCount = psql(
    psqlPath,
    env,
    port,
    database,
    `SELECT count(*) FROM public."RegistrationFile";`
  );
  const expected = Number(manifest.registration_file_count || 0);
  return { ok: Number(dbCount) === expected, dbCount: Number(dbCount), expected };
}

function runPrismaMigrate(env, databaseUrl, clusterPassword) {
  const prismaEntry = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  if (!/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/approvefy_disposable_rehearsal_/.test(databaseUrl)) {
    throw new Error("Prisma migrate refused a non-recovery database URL.");
  }
  if (!CLUSTER_PASSWORD_PATTERN.test(String(clusterPassword || ""))) {
    throw new Error("Prisma migrate requires the generated recovery cluster password.");
  }
  // Prisma cannot read PGPASSFILE, so the password travels only in the child environment.
  const authenticated = new URL(databaseUrl);
  authenticated.password = clusterPassword;
  const childEnv = buildIsolatedRecoveryEnv(
    {
      DATABASE_URL: authenticated.toString(),
      DIRECT_URL: authenticated.toString(),
      APPROVEFY_ALLOW_DB_MIGRATE: "1",
    },
    env
  );
  const leak = assertNoProductionEnvLeak(childEnv);
  if (leak.length) throw new Error(leak.join(" "));
  runNative(process.execPath, ["-r", recoveryWorkspacePreload(), prismaEntry, "migrate", "deploy"], {
    env: childEnv,
    timeout: 180000,
  });
}

/**
 * Chooses the directory that will hold the single-use rehearsal workspace.
 * `--recovery-parent-dir` lets the owner point at a dedicated encrypted volume
 * (for example a BitLocker VHDX drive letter); it only selects the location,
 * and the same encryption-at-rest verification still runs against it.
 */
function resolveRecoveryParentDir(argv, options = {}, repoRoot = REPO_ROOT) {
  if (options.parentDir) return { ok: true, parentDir: options.parentDir, errors: [] };
  const requested = String(extractArgValue(argv, ["--recovery-parent-dir"]) || "").trim();
  if (!requested) return { ok: true, parentDir: defaultRecoveryParentDir(repoRoot), errors: [] };

  const errors = [];
  if (!path.isAbsolute(requested)) {
    errors.push("--recovery-parent-dir must be an absolute path (for example R:\\rehearsal).");
  } else if (!fs.existsSync(requested) || !fs.statSync(requested).isDirectory()) {
    errors.push("--recovery-parent-dir must be an existing directory.");
  } else if (isReparsePoint(requested)) {
    errors.push("--recovery-parent-dir must not be a symbolic link, junction, or mounted folder.");
  } else {
    const resolved = canonicalPath(requested);
    const forbidden = [
      ["the Git repository", repoRoot],
      ["the shared staging directory", STAGING_ROOT],
      ["the backup store", path.resolve(repoRoot, "..", "_approvefy-v2-backups")],
    ];
    for (const [label, dir] of forbidden) {
      if (isPathInsideDir(resolved, dir)) errors.push(`--recovery-parent-dir must not be inside ${label}.`);
    }
  }
  return { ok: errors.length === 0, parentDir: errors.length ? null : path.resolve(requested), errors };
}

function encryptionPathsFor(parentDir, root) {
  const paths = [parentDir];
  if (root) {
    paths.push(root, path.join(root, "pgdata"), path.join(root, "temp"), path.join(root, "logs"), path.join(root, "wal-placeholder"));
  }
  return paths;
}

/**
 * @param {object} options
 */
function runIsolatedRecoveryRehearsal(options = {}) {
  const argv = options.argv || process.argv.slice(2);
  const env = options.env || process.env;
  const repoRoot = options.repoRoot || REPO_ROOT;
  const invokedAsCli = options.invokedAsCli === true;
  const report = {
    ok: false,
    mode: argv.includes("--execute") ? "execute" : "validate",
    errors: [],
    secureErasure: false,
    networkIsolation: "loopback-only-node-and-pinned-native-tools",
  };

  const auth = evaluateRecoveryAuthorization(env, argv);
  if (!auth.ok) {
    report.errors.push(...auth.errors);
    return report;
  }

  const port = String(options.port || env.APPROVEFY_RECOVERY_PG_PORT || DEFAULT_RECOVERY_PORT);
  const stamp = options.stamp || utcStamp();
  const suffix = options.suffix || randomHex(4);
  const database = options.database || `approvefy_disposable_rehearsal_${stamp}_${suffix}`;
  const marker = options.marker || `approvefy_recovery_${randomHex(8)}`;
  const parent = resolveRecoveryParentDir(argv, options, repoRoot);
  if (!parent.ok) {
    report.errors.push(...parent.errors);
    return report;
  }
  const parentDir = parent.parentDir;
  const recoveryUrl = `postgresql://postgres@${RECOVERY_CLIENT_HOST}:${port}/${database}`;

  if (!RECOVERY_DB_NAME_PATTERN.test(database) || !RECOVERY_MARKER_VALUE_PATTERN.test(marker)) {
    report.errors.push("Generated recovery database name or marker is invalid.");
    return report;
  }

  const endpoint = verifyRecoveryClientEndpoint(recoveryUrl, port, database);
  if (!endpoint.ok) {
    report.errors.push(endpoint.error);
    return report;
  }
  report.errors.push(...rejectUnsafeRecoveryTarget(env, recoveryUrl));
  if (report.errors.length) return report;

  const backupFile = extractArgValue(argv, ["--backup-file"]);
  const backupChecksum = extractArgValue(argv, ["--backup-checksum"]);
  const metadataFile = extractArgValue(argv, ["--metadata-file"]);
  const metadataChecksum = extractArgValue(argv, ["--metadata-checksum"]);
  const passphraseFile = (env.APPROVEFY_BACKUP_PASSPHRASE_FILE || "").trim();

  if (backupFile || auth.execute) {
    const bound = evaluateBackupBoundAuthorization(argv);
    if (!bound.ok) {
      report.errors.push(...bound.errors);
      return report;
    }
    if (backupChecksum && bound.checksum !== String(backupChecksum).trim().toLowerCase()) {
      report.errors.push("Authorized backup checksum does not match the requested backup checksum.");
      return report;
    }
  }

  if (backupFile) {
    const artifacts = verifyBackupArtifacts({
      backupFile,
      checksum: backupChecksum,
      metadataFile,
      metadataChecksum,
      passphraseFile,
      repoRoot,
    });
    if (!artifacts.ok) {
      report.errors.push(...artifacts.errors);
      return report;
    }
  } else if (auth.execute) {
    report.errors.push("Live recovery rehearsal requires --backup-file.");
    return report;
  }

  const verifier = resolveEncryptionVerifier(options, invokedAsCli);
  if (verifier.error) {
    report.errors.push(verifier.error);
    return report;
  }
  const encryption = verifyEncryptionAtRestForPaths(
    encryptionPathsFor(parentDir, null),
    verifier.verifier ? { verifier: verifier.verifier } : {}
  );
  report.encryption = { ok: encryption.ok, status: encryption.status };
  if (!encryption.ok) {
    report.errors.push(encryption.error || "Encrypted-at-rest storage could not be verified.");
    return report;
  }

  if (!auth.execute) {
    report.ok = true;
    report.planned = { database, port, markerProvisionedLocally: true };
    return report;
  }

  const tools = {
    initdb: resolvePgToolBinary("initdb", env).binaryPath,
    pgCtl: resolvePgToolBinary("pg_ctl", env).binaryPath,
    psql: resolvePgToolBinary("psql", env).binaryPath,
    pgRestore: resolvePgToolBinary("pg_restore", env).binaryPath,
    pgIsReady: resolvePgToolBinary("pg_isready", env).binaryPath,
  };
  if (!tools.initdb || !tools.pgCtl || !tools.psql || !tools.pgRestore || !tools.pgIsReady) {
    report.errors.push("Required PostgreSQL tools are not available.");
    return report;
  }

  try {
    assertRecoveryPortFreeSync(port);
  } catch (err) {
    report.errors.push(sanitizeFailure(err instanceof Error ? err.message : String(err)));
    return report;
  }

  installLoopbackOnlyNetwork();

  let root = null;
  let clusterPassword = null;
  const isolatedEnv = buildIsolatedRecoveryEnv({}, env);
  const leak = assertNoProductionEnvLeak(isolatedEnv);
  if (leak.length) {
    report.errors.push(...leak);
    return report;
  }

  try {
    root = createRecoveryWorkspace(parentDir, stamp, suffix);
    const workspaceEncryption = verifyEncryptionAtRestForPaths(
      encryptionPathsFor(parentDir, root),
      verifier.verifier ? { verifier: verifier.verifier } : {}
    );
    if (!workspaceEncryption.ok) {
      throw new Error(workspaceEncryption.error || "Encrypted-at-rest storage could not be verified for recovery workspace paths.");
    }

    const dataDir = path.join(root, "pgdata");
    const tempDir = path.join(root, "temp");
    const logFile = path.join(root, "logs", "postgres.log");
    fs.rmSync(dataDir, { recursive: true, force: true });

    clusterPassword = generateClusterPassword();
    const pwFile = path.join(tempDir, "initdb-pwfile");
    const passFile = path.join(tempDir, "pgpass");
    for (const authFile of [pwFile, passFile]) {
      const inside = assertPathInsideRecoveryRoot(authFile, root);
      if (!inside.ok) throw new Error(inside.errors.join(" "));
    }
    writeOwnerOnlyFile(pwFile, `${clusterPassword}\n`);
    try {
      runNative(tools.initdb, buildInitdbArgs({ dataDir, pwFile, marker }), { env: isolatedEnv, timeout: 120000 });
    } finally {
      fs.rmSync(pwFile, { force: true });
    }
    writeRecoveryHba(dataDir);
    provisionMarkerLocally(dataDir, marker);
    const owned = verifyOwnedClusterFiles({ dataDir, recoveryRoot: root, expectedMarker: marker });
    if (!owned.ok) throw new Error(owned.errors.join(" "));
    writeOwnerOnlyFile(passFile, pgpassLine(port, clusterPassword));
    isolatedEnv.PGPASSFILE = passFile;

    assertRecoveryPortFreeSync(port);
    startOwnedCluster({ pgCtl: tools.pgCtl, dataDir, logFile, port });
    waitForPostgres(tools.pgIsReady, port);

    assertLiveRecoveryIdentity({
      psqlPath: tools.psql,
      database: "postgres",
      port,
      marker,
      dataDir,
      env: isolatedEnv,
    });

    const authentication = verifyPasswordAuthenticationEnforced({
      psqlPath: tools.psql,
      env: isolatedEnv,
      port,
      tempDir,
      dataDir,
    });
    report.authentication = authentication;
    if (!authentication.ok) {
      throw new Error("Recovery PostgreSQL did not enforce SCRAM-SHA-256 password authentication.");
    }

    const dbExists = psql(tools.psql, isolatedEnv, port, "postgres", `SELECT datname FROM pg_database WHERE datname = '${database}';`);
    if (dbExists) throw new Error("Disposable recovery database already exists.");
    psql(tools.psql, isolatedEnv, port, "postgres", `CREATE DATABASE "${database}";`);

    assertLiveRecoveryIdentity({
      psqlPath: tools.psql,
      database,
      port,
      marker,
      dataDir,
      env: isolatedEnv,
    });
    const tableCount = psql(
      tools.psql,
      isolatedEnv,
      port,
      database,
      `SELECT count(*) FROM pg_tables WHERE schemaname = 'public';`
    );
    if (tableCount !== "0") throw new Error("Recovery database is not empty before restore.");
    psql(tools.psql, isolatedEnv, port, database, "DROP SCHEMA IF EXISTS public CASCADE;");

    const passphrase = readPassphraseFromFile(passphraseFile);
    const decryptedDump = path.join(tempDir, "restore.dump");
    const dumpCheck = assertPathInsideRecoveryRoot(decryptedDump, root);
    if (!dumpCheck.ok) throw new Error(dumpCheck.errors.join(" "));
    decryptFileAuthenticated(backupFile, decryptedDump, passphrase);
    const decryptedEncryption = verifyEncryptionAtRestForPaths(
      [decryptedDump, tempDir, logFile, dataDir],
      verifier.verifier ? { verifier: verifier.verifier } : {}
    );
    if (!decryptedEncryption.ok) {
      throw new Error(decryptedEncryption.error || "Encrypted-at-rest storage could not be verified for decrypted recovery files.");
    }

    let metadata = { public_tables: [], public_grants: [], public_policies: [] };
    if (metadataFile) {
      const decryptedMeta = path.join(tempDir, "metadata.json");
      decryptFileAuthenticated(metadataFile, decryptedMeta, passphrase);
      metadata = JSON.parse(fs.readFileSync(decryptedMeta, "utf8"));
    }

    if (options.interruptAfterDecrypt === true && options.allowTestOnlyEncryptionVerifier === true && !invokedAsCli) {
      throw new Error("Synthetic interruption after decrypt.");
    }

    runNative(
      tools.pgRestore,
      [
        "--no-owner",
        "--no-acl",
        "--no-password",
        "--single-transaction",
        "--exit-on-error",
        "-h",
        RECOVERY_CLIENT_HOST,
        "-p",
        String(port),
        "-U",
        "postgres",
        "-d",
        database,
        decryptedDump,
      ],
      { env: isolatedEnv, timeout: 180000 }
    );

    fs.rmSync(decryptedDump, { force: true });
    if (metadataFile) fs.rmSync(path.join(tempDir, "metadata.json"), { force: true });

    ensureStubRoles(tools.psql, isolatedEnv, port, "postgres");
    applyMetadataAcl(tools.psql, isolatedEnv, port, database, metadata);
    const beforeCounts = tableCounts(tools.psql, isolatedEnv, port, database);

    runPrismaMigrate(isolatedEnv, recoveryUrl, clusterPassword);

    const applied = psql(
      tools.psql,
      isolatedEnv,
      port,
      database,
      `SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;`
    );
    const localMigrations = localMigrationChecksums(repoRoot);
    if (Number(applied) !== localMigrations.length) {
      throw new Error("Restored migration count does not match the local migration set.");
    }
    const appliedRows = psql(
      tools.psql,
      isolatedEnv,
      port,
      database,
      `SELECT COALESCE(string_agg(migration_name || ':' || checksum, ',' ORDER BY migration_name), '') FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;`
    );
    const appliedMap = new Map(
      appliedRows
        .split(",")
        .filter(Boolean)
        .map((row) => {
          const idx = row.lastIndexOf(":");
          return [row.slice(0, idx), row.slice(idx + 1)];
        })
    );
    const checksumCheck = compareMigrationChecksums(localMigrations, appliedMap);
    if (checksumCheck.mismatched.length > 0) {
      throw new Error(
        `Restored migration checksum does not match the local migration file: ${checksumCheck.mismatched.join(", ")}.`
      );
    }

    const roleCheck = restrictedRoleChecks(tools.psql, isolatedEnv, port, database, metadata);
    sanitizeRestoredData(tools.psql, isolatedEnv, port, database);
    const afterCounts = tableCounts(tools.psql, isolatedEnv, port, database);
    const storage = reconcileStorageOwnership(
      tools.psql,
      isolatedEnv,
      port,
      database,
      options.storageManifest || null
    );

    report.ok = roleCheck.ok && storage.ok;
    report.counts = { before: beforeCounts, after: afterCounts };
    report.migrations = {
      applied: Number(applied),
      local: localMigrations.length,
      lineEndingOnlyChecksums: checksumCheck.lineEndingOnly,
    };
    report.restrictedRoles = {
      ok: roleCheck.ok,
      failureCount: roleCheck.failures.length,
      serviceRoleBypassRls: roleCheck.serviceRoleBypassRls,
    };
    report.storage = storage;
    if (!roleCheck.ok) report.errors.push("Restricted-role privilege checks failed.");
    if (!storage.ok) report.errors.push("Storage ownership reconciliation failed.");
    return report;
  } catch (err) {
    report.ok = false;
    report.errors.push(sanitizeFailure(err instanceof Error ? err.message : String(err)));
    return report;
  } finally {
    if (root) {
      stopOwnedCluster(tools.pgCtl, path.join(root, "pgdata"), root);
      const released = waitForPortRelease(port);
      for (const authFile of ["initdb-pwfile", "pgpass"]) {
        fs.rmSync(path.join(root, "temp", authFile), { force: true });
      }
      const cleaned = cleanupRecoveryWorkspace(root, repoRoot);
      report.cleanup = {
        ok: cleaned.ok && released,
        removed: cleaned.removed,
        portReleased: released,
        secureErasure: false,
      };
      if (!released) {
        report.ok = false;
        report.errors.push("Recovery port was not released after cluster shutdown.");
      }
    }
    delete isolatedEnv.PGPASSFILE;
    if (clusterPassword) {
      const secret = clusterPassword;
      report.errors = report.errors.map((e) => redactSecret(e, secret));
      clusterPassword = null;
    }
  }
}

function main() {
  const report = runIsolatedRecoveryRehearsal({ invokedAsCli: true });
  if (!report.ok) {
    console.error("[APPROVEFY ISOLATED RECOVERY] Fail-closed refusal:");
    for (const err of report.errors) console.error(`  - ${sanitizeFailure(err)}`);
    console.error("No production restore was performed.");
    process.exit(1);
  }
  console.log("[APPROVEFY ISOLATED RECOVERY] Validation succeeded. No sensitive values were printed.");
  if (report.mode === "validate") {
    console.log("Dry-run complete. Re-run with explicit synthetic or owner-authorized flags to execute.");
    return;
  }
  const summary = {
    rowCountsBeforeMigrate: report.counts && report.counts.before,
    rowCountsAfterSanitize: report.counts && report.counts.after,
    migrations: report.migrations,
    authentication: report.authentication,
    restrictedRoles: report.restrictedRoles,
    storage: report.storage,
    cleanup: report.cleanup,
  };
  console.log(JSON.stringify(summary, null, 2));
}

if (require.main === module) {
  main();
}

module.exports = {
  utcStamp,
  randomHex,
  sanitizeFailure,
  buildIsolatedRecoveryEnv,
  assertNoProductionEnvLeak,
  evaluateRecoveryAuthorization,
  evaluateBackupBoundAuthorization,
  verifyBackupArtifacts,
  resolveRecoveryParentDir,
  buildInitdbArgs,
  recoveryHbaConf,
  evaluateRecoveryHba,
  pgpassLine,
  redactSecret,
  verifyPasswordAuthenticationEnforced,
  localMigrationChecksums,
  compareMigrationChecksums,
  runIsolatedRecoveryRehearsal,
  assertRecoveryPortFreeSync,
  DEFAULT_RECOVERY_PORT,
};
