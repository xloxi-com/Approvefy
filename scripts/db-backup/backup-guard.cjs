"use strict";

/**
 * Fail-closed safety validators for Approvefy database backup, Supabase Storage backup,
 * and non-production disaster recovery restoration scripts.
 *
 * Security invariants:
 * - Dry-run by default; live execution requires explicit CLI + env authorization.
 * - Rejects backup output directories inside the Git repository.
 * - Never embeds credentials in CLI arguments (uses PostgreSQL PG* env variables).
 * - Checks Supabase project identity independently of hostname.
 * - Requires actual backup file SHA-256 verification (never trusts a manually supplied checksum alone).
 * - Enforces authenticated encryption at rest for backups and sensitive manifests.
 * - Rejects path traversal, symlinks, Windows reserved device names, and filename collisions.
 * - Unconditionally blocks restoring a backup over any production database.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  safeParseDbUrlInfo,
  safeParseHostname,
  isLocalHost,
  parseCsvSet,
  extractArgValue,
} = require("../dev-safety-guard.cjs");
const {
  readPassphraseFromFile,
  verifyFileChecksum,
  verifyChecksumManifest,
} = require("./crypto-archive.cjs");

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;
const WINDOWS_RESERVED_NAME_PATTERN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Strictly READ-ONLY parser for a local `.env` file. Never modifies `.env` and never logs values.
 * @param {string} repoRoot
 * @returns {Record<string, string>}
 */
function loadDotEnvReadOnly(repoRoot) {
  const envPath = path.join(repoRoot, ".env");
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq <= 0) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

/**
 * Validates a Supabase Storage privileged key (`sb_secret_...` or legacy `service_role` JWT)
 * without printing or echoing the secret value.
 * @param {string} rawKey
 * @param {string | null} [expectedSupabaseRef]
 * @returns {{ ok: boolean, keyType: string, errors: string[] }}
 */
function validateStorageSecretKey(rawKey, expectedSupabaseRef = null) {
  const errors = [];
  if (typeof rawKey !== "string" || !rawKey.trim()) {
    return { ok: false, keyType: "missing", errors: ["Supabase secret key is empty."] };
  }
  const key = rawKey.trim();
  if (key.length < 20) {
    errors.push(
      `Supplied Supabase secret key is too short (${key.length} chars). Ensure the full sb_secret_... or service_role JWT key was pasted without truncation.`
    );
  }
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    if (code <= 0x20 || code >= 0x7f) {
      errors.push("Supplied Supabase secret key contains whitespace, newline, control, or non-ASCII characters (invalid HTTP header value).");
      break;
    }
  }
  if (key.startsWith("sb_publishable_")) {
    errors.push("Supplied key is a publishable key (sb_publishable_*). A privileged secret key (sb_secret_*) or service_role JWT is required.");
    return { ok: false, keyType: "publishable", errors };
  }
  if (key.startsWith("sb_secret_")) {
    return { ok: errors.length === 0, keyType: "sb_secret", errors };
  }
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      if (payload.role !== "service_role") {
        errors.push(`Supplied JWT key has role "${payload.role || "<unknown>"}" instead of "service_role". Anon keys cannot substitute for privileged backup authorization.`);
      }
      if (expectedSupabaseRef && payload.ref && String(payload.ref).toLowerCase() !== expectedSupabaseRef.toLowerCase()) {
        errors.push("Supplied service_role JWT belongs to a different Supabase project than BACKUP_SUPABASE_URL.");
      }
      return { ok: errors.length === 0, keyType: "legacy_service_role_jwt", errors };
    } catch {
      errors.push("Supplied JWT key payload could not be decoded.");
      return { ok: false, keyType: "invalid_jwt", errors };
    }
  }
  errors.push("Unrecognized Supabase secret key format. Expected a Supabase secret key (sb_secret_...) or legacy service_role JWT.");
  return { ok: false, keyType: "unknown", errors };
}

/**
 * Formats an error (including nested `originalError` and Node `fetch` `cause`) with hostnames
 * and credentials scrubbed so root-cause diagnostics (`code`, `errno`, `syscall`, `statusCode`) are visible safely.
 */
function formatSafeErrorDetails(err, redactStrings = []) {
  const scrub = (s) => {
    let out = String(s || "");
    for (const r of redactStrings) {
      if (r && r.length >= 4) out = out.split(r).join("<redacted>");
    }
    out = out.replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, "sb_$1_<redacted>");
    out = out.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "<jwt-redacted>");
    return out;
  };
  if (!err || typeof err !== "object") return scrub(err);
  const parts = [];
  if (err.name) parts.push(`name=${err.name}`);
  if (err.statusCode || err.status) parts.push(`status=${err.statusCode || err.status}`);
  if (err.message) parts.push(`message=${scrub(err.message)}`);
  const orig = err.originalError || err.cause;
  if (orig && typeof orig === "object") {
    const inner = orig.cause && typeof orig.cause === "object" ? orig.cause : orig;
    if (inner.code) parts.push(`causeCode=${inner.code}`);
    if (inner.errno) parts.push(`causeErrno=${inner.errno}`);
    if (inner.syscall) parts.push(`causeSyscall=${inner.syscall}`);
    if (inner.message && scrub(inner.message) !== scrub(err.message)) {
      parts.push(`causeMessage=${scrub(inner.message)}`);
    }
    if (Array.isArray(inner.errors) && inner.errors.length > 0) {
      parts.push(
        `subErrors=[${inner.errors.map((e) => `${e.code || "ERR"}:${scrub(e.message)}`).join(", ")}]`
      );
    }
  }
  return parts.join(" | ");
}

/**
 * Checks whether `candidatePath` is located inside (or equal to) `parentDir`.
 */
function isPathInsideDir(candidatePath, parentDir) {
  if (!candidatePath || !parentDir) return false;
  const resolvedCandidate = path.resolve(candidatePath);
  const resolvedParent = path.resolve(parentDir);
  const rel = path.relative(resolvedParent, resolvedCandidate);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Extracts a Supabase project ref from direct DB URL, pooler DB URL, or Supabase API URL.
 * Works independently of shared pooler hostnames.
 */
function extractSupabaseProjectRef(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  const dbInfo = safeParseDbUrlInfo(rawUrl);
  if (dbInfo && dbInfo.supabaseRef) return dbInfo.supabaseRef;
  try {
    const u = new URL(rawUrl.trim());
    const h = (u.hostname || "").toLowerCase();
    const apiMatch = h.match(/^([a-z0-9]{10,})\.supabase\.co$/i);
    if (apiMatch && apiMatch[1] !== "db") {
      return apiMatch[1].toLowerCase();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Resolves a PostgreSQL client executable (`pg_dump`, `pg_restore`, `psql`) from:
 * 1. Explicit `APPROVEFY_PG_BIN_DIR` / `PG_BIN_DIR`
 * 2. Current `PATH`
 * 3. Standard Windows PostgreSQL installation directories (`C:\Program Files\PostgreSQL\<ver>\bin`)
 * Never installs software.
 */
function resolvePgToolBinary(toolName, env = process.env) {
  const exeName = process.platform === "win32" && !toolName.endsWith(".exe") ? `${toolName}.exe` : toolName;
  const explicitDir = (env.APPROVEFY_PG_BIN_DIR || env.PG_BIN_DIR || "").trim();
  if (explicitDir) {
    const cand = path.join(explicitDir, exeName);
    if (fs.existsSync(cand)) return { found: true, binaryPath: cand, source: "PG_BIN_DIR" };
  }

  const whichCmd = process.platform === "win32" ? "where" : "which";
  const pathCheck = spawnSync(whichCmd, [toolName], { encoding: "utf8" });
  if (pathCheck.status === 0 && pathCheck.stdout.trim()) {
    const first = pathCheck.stdout.trim().split(/\r?\n/)[0].trim();
    if (first && fs.existsSync(first)) {
      return { found: true, binaryPath: first, source: "PATH" };
    }
  }

  if (process.platform === "win32") {
    const pgRoot = "C:\\Program Files\\PostgreSQL";
    if (fs.existsSync(pgRoot)) {
      const versions = fs
        .readdirSync(pgRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^\d+$/.test(d.name))
        .map((d) => Number(d.name))
        .sort((a, b) => b - a);
      for (const v of versions) {
        const cand = path.join(pgRoot, String(v), "bin", exeName);
        if (fs.existsSync(cand)) {
          return { found: true, binaryPath: cand, source: `PostgreSQL-${v}` };
        }
      }
    }
  }

  return { found: false, binaryPath: null, source: null };
}

/**
 * Validates that a backup output directory is absolute, strictly outside the repository,
 * and not a symlink pointing inside the repository.
 */
function validateBackupOutputDir(outDir, repoRoot) {
  const errors = [];
  if (!outDir || !outDir.trim()) {
    errors.push("Backup output directory (--out-dir) is required and must point outside the repository.");
    return errors;
  }
  if (!path.isAbsolute(outDir)) {
    errors.push(`Backup output directory "${outDir}" must be an absolute path outside the repository.`);
    return errors;
  }
  if (isPathInsideDir(outDir, repoRoot)) {
    errors.push(
      `Backup output directory "${outDir}" is inside the Git repository ("${repoRoot}"). Refusing to write database or storage backups inside the repository.`
    );
  }
  if (fs.existsSync(outDir)) {
    const st = fs.lstatSync(outDir);
    if (st.isSymbolicLink()) {
      errors.push(`Backup output directory "${outDir}" is a symbolic link. Symlinked backup targets are rejected.`);
    } else {
      const realOut = fs.realpathSync(outDir);
      const realRepo = fs.existsSync(repoRoot) ? fs.realpathSync(repoRoot) : path.resolve(repoRoot);
      if (isPathInsideDir(realOut, realRepo)) {
        errors.push(`Backup output directory "${outDir}" resolves inside the Git repository.`);
      }
    }
  }
  return errors;
}

/**
 * Validates that a remote Storage object path cannot escape the backup or recovery root
 * via path traversal, drive letters, backslashes, control chars, or Windows reserved names.
 */
function validateStorageObjectPath(rawObjectPath) {
  const errors = [];
  if (typeof rawObjectPath !== "string" || !rawObjectPath.trim()) {
    return { ok: false, normalizedPath: null, errors: ["Storage object path is empty."] };
  }
  for (let i = 0; i < rawObjectPath.length; i++) {
    const code = rawObjectPath.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      errors.push("Storage object path contains NUL or control characters.");
      break;
    }
  }
  if (rawObjectPath.includes("\\")) {
    errors.push("Storage object path contains backslash separators.");
  }
  if (/^[a-zA-Z]:/.test(rawObjectPath) || rawObjectPath.startsWith("/")) {
    errors.push("Storage object path must be relative (absolute or drive-letter paths rejected).");
  }
  const segments = rawObjectPath.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      errors.push(`Storage object path contains unsafe segment "${seg}".`);
      break;
    }
    if (WINDOWS_RESERVED_NAME_PATTERN.test(seg)) {
      errors.push(`Storage object path contains Windows reserved device name "${seg}".`);
      break;
    }
    if (/[. ]$/.test(seg)) {
      errors.push(`Storage object path segment "${seg}" ends with a dot or space (unsafe on Windows).`);
      break;
    }
    if (/[<>:"|?*]/.test(seg)) {
      errors.push(`Storage object path segment "${seg}" contains Windows-invalid characters.`);
      break;
    }
  }
  if (errors.length > 0) {
    return { ok: false, normalizedPath: null, errors };
  }
  return { ok: true, normalizedPath: segments.join("/"), errors: [] };
}

/**
 * Maps a validated Storage object `(bucket, normalizedPath)` to a collision-proof,
 * traversal-proof encrypted filename under `objectsDir`, ensuring it cannot escape
 * `objectsDir` or collide case-insensitively on Windows.
 */
function resolveEncryptedStorageArtifactPath(objectsDir, bucket, normalizedPath) {
  const digest = crypto.createHash("sha256").update(`${bucket}\0${normalizedPath}`, "utf8").digest("hex");
  const artifactRel = `objects/${digest}.afyenc`;
  const artifactAbs = path.resolve(objectsDir, `${digest}.afyenc`);
  if (!isPathInsideDir(artifactAbs, objectsDir)) {
    throw new Error("Resolved encrypted storage artifact escaped objectsDir.");
  }
  return { artifactId: digest, artifactRel, artifactAbs };
}

/**
 * Parses a PostgreSQL connection URL into libpq PG* environment variables so passwords
 * are NEVER placed on the process command line (`argv`).
 */
function buildPgEnvFromUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { ok: false, error: "PostgreSQL URL is empty." };
  }
  try {
    const u = new URL(rawUrl.trim());
    if (!/^postgres(ql)?:$/i.test(u.protocol)) {
      return { ok: false, error: `Unsupported protocol "${u.protocol}" (expected postgresql://).` };
    }
    const hostname = (u.hostname || "").toLowerCase();
    const port = u.port || "5432";
    const database = (u.pathname || "").replace(/^\/+/, "").split("/")[0] || "postgres";
    const user = decodeURIComponent(u.username || "");
    const password = decodeURIComponent(u.password || "");
    const sslmode = u.searchParams.get("sslmode") || (isLocalHost(hostname) ? "prefer" : "require");

    if (!hostname) return { ok: false, error: "PostgreSQL URL is missing hostname." };
    if (!user) return { ok: false, error: "PostgreSQL URL is missing username." };

    const pgEnv = {
      PGHOST: hostname,
      PGPORT: port,
      PGUSER: user,
      PGDATABASE: database,
      PGSSLMODE: sslmode,
    };
    if (password) {
      pgEnv.PGPASSWORD = password;
    }
    return {
      ok: true,
      pgEnv,
      sanitizedTarget: `${hostname}:${port}/${database} (sslmode=${sslmode})`,
    };
  } catch {
    return { ok: false, error: "Invalid PostgreSQL URL syntax." };
  }
}

function validatePassphraseFileOption(env, argv, repoRoot, allowUnencryptedLocalOnly) {
  const errors = [];
  const passphraseFile = (env.APPROVEFY_BACKUP_PASSPHRASE_FILE || "").trim();
  if (!passphraseFile) {
    if (!allowUnencryptedLocalOnly) {
      errors.push(
        "Authenticated encryption required: set APPROVEFY_BACKUP_PASSPHRASE_FILE pointing to a local passphrase file (>=16 chars) outside the Git repository."
      );
    }
    return errors;
  }
  if (!path.isAbsolute(passphraseFile)) {
    errors.push("APPROVEFY_BACKUP_PASSPHRASE_FILE must be an absolute path outside the Git repository.");
    return errors;
  }
  if (isPathInsideDir(passphraseFile, repoRoot)) {
    errors.push("APPROVEFY_BACKUP_PASSPHRASE_FILE must be stored outside the Git repository.");
    return errors;
  }
  try {
    readPassphraseFromFile(passphraseFile);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  return errors;
}

/**
 * Validates safety and authorization for PostgreSQL backup preparation / execution.
 */
function evaluatePgBackupAuth(env, argv, repoRoot) {
  const errors = [];
  const warnings = [];
  const execute = argv.includes("--execute");
  const outDir = extractArgValue(argv, ["--out-dir"]);
  errors.push(...validateBackupOutputDir(outDir, repoRoot));

  const sourceUrl = (env.BACKUP_DIRECT_URL || env.DIRECT_URL || "").trim();
  const info = safeParseDbUrlInfo(sourceUrl);

  if (execute) {
    if (!info) {
      errors.push("Valid BACKUP_DIRECT_URL or DIRECT_URL is required when --execute is specified.");
    } else if (info.port === "6543") {
      errors.push(
        "Backup source uses port 6543 (PgBouncer transaction pooler). pg_dump requires the direct PostgreSQL connection (port 5432) or Supabase session-mode pooler."
      );
    }
    if ((env.APPROVEFY_ALLOW_DB_BACKUP || "").trim() !== "1") {
      errors.push("Live database backup requires APPROVEFY_ALLOW_DB_BACKUP=1.");
    }
    if (!argv.includes("--confirm-read-only-source-backup")) {
      errors.push("Live database backup requires explicit CLI flag --confirm-read-only-source-backup.");
    }
    const allowUnencryptedLocal =
      argv.includes("--allow-unencrypted-local-only") && Boolean(info && isLocalHost(info.hostname));
    errors.push(...validatePassphraseFileOption(env, argv, repoRoot, allowUnencryptedLocal));
  } else {
    if (info && info.port === "6543") {
      warnings.push("Detected port 6543 (transaction pooler) in env; use direct port 5432 or session-mode pooler for pg_dump.");
    }
  }

  return {
    ok: errors.length === 0,
    mode: execute ? "execute" : "dry-run",
    outDir: outDir ? path.resolve(outDir) : null,
    sanitizedHost: info ? `${info.hostname}:${info.port || "5432"}/${info.database}` : "<placeholder>",
    supabaseRef: info ? info.supabaseRef : null,
    errors,
    warnings,
  };
}

/**
 * Validates safety and authorization for Supabase Storage read-only backup.
 */
function evaluateStorageBackupAuth(env, argv, repoRoot) {
  const errors = [];
  const warnings = [];
  const execute = argv.includes("--execute");
  const outDir = extractArgValue(argv, ["--out-dir"]);
  const bucket = (extractArgValue(argv, ["--bucket"]) || env.SUPABASE_UPLOAD_BUCKET || "b2b-uploads").trim();
  const allBuckets = argv.includes("--all-buckets");

  errors.push(...validateBackupOutputDir(outDir, repoRoot));
  if (!allBuckets && (!bucket || /[^a-zA-Z0-9._-]/.test(bucket))) {
    errors.push(`Invalid storage bucket name "${bucket || "<empty>"}".`);
  }

  const sbUrl = (env.BACKUP_SUPABASE_URL || env.SUPABASE_URL || "").trim();
  const sbHost = safeParseHostname(sbUrl);
  const sbRef = extractSupabaseProjectRef(sbUrl);
  const directRef = extractSupabaseProjectRef(env.BACKUP_DIRECT_URL || env.DIRECT_URL || "");

  if (execute) {
    if (!sbHost) {
      errors.push("Valid BACKUP_SUPABASE_URL or SUPABASE_URL is required when --execute is specified.");
    } else if (directRef && sbRef && directRef !== sbRef) {
      errors.push("BACKUP_SUPABASE_URL/SUPABASE_URL project ref does not match production DIRECT_URL project ref.");
    }
    const serviceKey = (
      env.BACKUP_SUPABASE_SERVICE_ROLE_KEY ||
      env.SUPABASE_SERVICE_ROLE_KEY ||
      env.SUPABASE_SECRET_KEY ||
      ""
    ).trim();
    const anonKey = (env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || "").trim();
    const allowAnon = argv.includes("--allow-anon-key-partial-risk");

    if (!serviceKey) {
      if (anonKey && allowAnon) {
        warnings.push("Using anon key (--allow-anon-key-partial-risk): RLS may hide objects; backup cannot be treated as complete without service-role verification.");
      } else {
        errors.push(
          "Supabase secret/service-role credential (BACKUP_SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY) is required for complete read-only Storage backup. Anon key alone is rejected by default because RLS may hide objects."
        );
      }
    } else {
      const keyCheck = validateStorageSecretKey(serviceKey, sbRef);
      if (!keyCheck.ok) {
        errors.push(...keyCheck.errors);
      }
    }
    if ((env.APPROVEFY_ALLOW_STORAGE_BACKUP || "").trim() !== "1") {
      errors.push("Live storage backup requires APPROVEFY_ALLOW_STORAGE_BACKUP=1.");
    }
    if (!argv.includes("--confirm-read-only-storage-backup")) {
      errors.push("Live storage backup requires explicit CLI flag --confirm-read-only-storage-backup.");
    }
    errors.push(...validatePassphraseFileOption(env, argv, repoRoot, false));
  }

  return {
    ok: errors.length === 0,
    mode: execute ? "execute" : "dry-run",
    bucket,
    allBuckets,
    outDir: outDir ? path.resolve(outDir) : null,
    sanitizedHost: sbHost || "<placeholder-supabase-host>",
    supabaseRef: sbRef,
    errors,
    warnings,
  };
}

/**
 * Unconditionally blocks restoring a backup over any production database.
 * - Verifies Supabase project identity independently of hostname.
 * - Requires an actual existing backup file whose computed SHA-256 matches
 *   `--backup-checksum` or `--checksum-manifest`.
 */
function evaluateRestoreTargetSafety(env, argv) {
  const errors = [];
  const targetUrl = (env.RECOVERY_DIRECT_URL || "").trim();
  const info = safeParseDbUrlInfo(targetUrl);

  if (!info) {
    errors.push("RECOVERY_DIRECT_URL must be set to a valid non-production PostgreSQL URL.");
    return { ok: false, sanitizedTarget: "<unset>", errors };
  }

  if (env.VERCEL === "1" || (env.VERCEL_ENV || "").toLowerCase() === "production") {
    errors.push("Refusing database restoration inside a Vercel/production runtime.");
  }

  const targetEnv = (env.APPROVEFY_RECOVERY_ENV || env.APPROVEFY_DEV_ENV || "").trim().toLowerCase();
  if (targetEnv !== "local" && targetEnv !== "staging" && targetEnv !== "isolated-recovery") {
    errors.push(
      `Recovery environment is not positively identified (got "${targetEnv || "<unset>"}"). ` +
        `Set APPROVEFY_RECOVERY_ENV=local, staging, or isolated-recovery.`
    );
  }

  if (info.port === "6543") {
    errors.push("RECOVERY_DIRECT_URL uses port 6543 (transaction pooler). pg_restore requires a direct PostgreSQL connection (port 5432).");
  }

  const prodHostDenylist = parseCsvSet(env.APPROVEFY_PROD_DB_HOST_DENYLIST);
  const prodRefDenylist = parseCsvSet(env.APPROVEFY_PROD_SUPABASE_REF_DENYLIST);

  // Collect all recovery Supabase project identities (URL, explicit env ref, recovery Supabase URL)
  const recoveryRefs = new Set();
  for (const r of [
    info.supabaseRef,
    extractSupabaseProjectRef(env.RECOVERY_SUPABASE_URL),
    (env.RECOVERY_SUPABASE_REF || "").trim().toLowerCase() || null,
  ]) {
    if (r) recoveryRefs.add(r);
  }

  if (prodHostDenylist.has(info.hostname)) {
    errors.push(`RECOVERY_DIRECT_URL targets denylisted production database host "${info.hostname}". Restore over production is strictly prohibited.`);
  }
  for (const ref of recoveryRefs) {
    if (prodRefDenylist.has(ref)) {
      errors.push(`Recovery target shares denylisted production Supabase project ref "${ref}". Restore over production is strictly prohibited.`);
    }
  }

  // Collect all known production source refs & endpoints independently of hostname.
  const prodSourceRefs = new Set();
  for (const r of [
    (env.SOURCE_PROD_SUPABASE_REF || "").trim().toLowerCase() || null,
    extractSupabaseProjectRef(env.SOURCE_PROD_SUPABASE_URL),
    extractSupabaseProjectRef(env.SOURCE_PROD_DIRECT_URL),
    extractSupabaseProjectRef(env.SOURCE_PROD_DATABASE_URL),
    extractSupabaseProjectRef(env.PROD_DIRECT_URL),
    extractSupabaseProjectRef(env.PROD_DATABASE_URL),
  ]) {
    if (r) prodSourceRefs.add(r);
  }

  for (const ref of recoveryRefs) {
    if (prodSourceRefs.has(ref)) {
      errors.push(`Recovery target shares Supabase project ref "${ref}" with production (checked independently of hostname). Refusing restore.`);
    }
  }

  const prodSourceCandidates = [
    env.SOURCE_PROD_DIRECT_URL,
    env.SOURCE_PROD_DATABASE_URL,
    env.PROD_DATABASE_URL,
    env.PROD_DIRECT_URL,
  ];
  for (const cand of prodSourceCandidates) {
    const pInfo = safeParseDbUrlInfo(cand);
    if (!pInfo) continue;
    if (pInfo.hostname === info.hostname && pInfo.database === info.database) {
      errors.push("RECOVERY_DIRECT_URL matches a production source endpoint. Production and recovery targets MUST be completely separate.");
    }
    if (pInfo.supabaseRef && info.supabaseRef && pInfo.supabaseRef === info.supabaseRef) {
      errors.push(`RECOVERY_DIRECT_URL shares Supabase project ref "${info.supabaseRef}" with production. Refusing restore.`);
    }
  }

  // For remote non-local recovery hosts, require explicit exact hostname allowlist.
  if (!isLocalHost(info.hostname)) {
    const allowedRecoveryHost = (env.APPROVEFY_SAFE_RECOVERY_DB_HOST || "").trim().toLowerCase();
    if (!allowedRecoveryHost || allowedRecoveryHost.includes("*") || allowedRecoveryHost !== info.hostname) {
      errors.push(
        `Remote recovery target "${info.hostname}" is not explicitly allowlisted in APPROVEFY_SAFE_RECOVERY_DB_HOST.`
      );
    }
  }

  if (!argv.includes("--confirm-empty-recovery-target")) {
    errors.push("Restore rehearsal requires explicit CLI flag --confirm-empty-recovery-target.");
  }

  // Require ACTUAL backup file verification against disk (never trust a manual checksum alone).
  const backupFile = (extractArgValue(argv, ["--backup-file"]) || "").trim();
  const backupChecksum = (extractArgValue(argv, ["--backup-checksum"]) || "").trim().toLowerCase();
  const checksumManifest = (extractArgValue(argv, ["--checksum-manifest"]) || "").trim();

  if (!backupFile) {
    errors.push(
      "Restore rehearsal requires --backup-file=<path> pointing to the actual backup archive on disk. A manually supplied checksum alone is not accepted."
    );
  } else if (!fs.existsSync(backupFile)) {
    errors.push(`Backup file not found on disk: "${backupFile}".`);
  } else {
    let expected = backupChecksum;
    if (checksumManifest) {
      const mRes = verifyChecksumManifest(checksumManifest);
      if (!mRes.ok) {
        errors.push(...mRes.errors);
      } else {
        const baseName = path.basename(backupFile);
        const lines = fs.readFileSync(checksumManifest, "utf8").split(/\r?\n/);
        const matchLine = lines.find((l) => {
          const m = l.trim().match(/^([a-f0-9]{64})\s{2}(.+)$/i);
          return m && path.basename(m[2].trim()) === baseName;
        });
        if (!matchLine) {
          errors.push(`Backup file "${baseName}" is not listed in checksum manifest "${checksumManifest}".`);
        } else {
          const manifestHash = matchLine.trim().slice(0, 64).toLowerCase();
          if (expected && expected !== manifestHash) {
            errors.push("--backup-checksum does not match the digest recorded in --checksum-manifest.");
          }
          expected = manifestHash;
        }
      }
    }

    if (!SHA256_HEX_PATTERN.test(expected)) {
      errors.push("Restore rehearsal requires --backup-checksum=<64-char-sha256> or --checksum-manifest=<SHA256SUMS.txt> verified against --backup-file.");
    } else {
      const checkRes = verifyFileChecksum(backupFile, expected);
      if (!checkRes.ok) {
        errors.push(checkRes.error);
      }
    }
  }

  return {
    ok: errors.length === 0,
    sanitizedTarget: `${info.hostname}:${info.port || "5432"}/${info.database}`,
    backupFile: backupFile ? path.resolve(backupFile) : null,
    errors,
  };
}

module.exports = {
  isPathInsideDir,
  loadDotEnvReadOnly,
  validateStorageSecretKey,
  formatSafeErrorDetails,
  extractSupabaseProjectRef,
  resolvePgToolBinary,
  validateBackupOutputDir,
  validateStorageObjectPath,
  resolveEncryptedStorageArtifactPath,
  buildPgEnvFromUrl,
  evaluatePgBackupAuth,
  evaluateStorageBackupAuth,
  evaluateRestoreTargetSafety,
};
