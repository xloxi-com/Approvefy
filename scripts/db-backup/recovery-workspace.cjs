"use strict";

/**
 * Isolated recovery workspace controls for Approvefy restore rehearsals.
 *
 * - Requires verified encryption at rest before any rehearsal files are written.
 * - Restricts filesystem permissions on the rehearsal root.
 * - Confines create/cleanup operations to a single-use rehearsal directory.
 * - Ordinary file deletion is treated as workspace removal only, not secure erasure.
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { isPathInsideDir } = require("./backup-guard.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const STAGING_ROOT = path.resolve(REPO_ROOT, "..", "_approvefy-v2-staging");
const REHEARSAL_BASENAME_PATTERN = /^_approvefy-rehearsal-\d{8}T\d{6}Z-[0-9a-f]{8}$/;

function canonicalPath(targetPath) {
  const resolved = path.resolve(String(targetPath || ""));
  if (fs.existsSync(resolved)) {
    return fs.realpathSync(resolved);
  }
  const parent = path.dirname(resolved);
  if (fs.existsSync(parent)) {
    return path.join(fs.realpathSync(parent), path.basename(resolved));
  }
  return resolved;
}

function normalizeForCompare(targetPath) {
  return path.resolve(String(targetPath || "")).replace(/[\\/]+$/, "").toLowerCase();
}

/**
 * Detects symbolic links, Windows junctions, and other reparse points.
 * Must inspect the original path before realpath resolution.
 */
function isReparsePoint(targetPath) {
  if (!targetPath || !fs.existsSync(targetPath)) return false;
  const st = fs.lstatSync(targetPath);
  if (st.isSymbolicLink()) return true;
  try {
    const resolved = path.resolve(targetPath);
    const real = fs.realpathSync(targetPath);
    if (normalizeForCompare(resolved) !== normalizeForCompare(real)) return true;
  } catch {
    return true;
  }
  return false;
}

function isLoopbackHost(hostname) {
  const host = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "0:0:0:0:0:0:0:1";
}

function extractConnectHost(args) {
  if (!args || args.length === 0) return "";
  const first = args[0];
  if (typeof first === "object" && first) {
    return first.host || first.hostname || "";
  }
  if (typeof first === "number" || /^\d+$/.test(String(first))) {
    return typeof args[1] === "string" ? args[1] : "localhost";
  }
  if (typeof first === "string" && first.startsWith("/")) return "localhost";
  return "";
}

/**
 * Restricts Node child processes to loopback sockets only.
 * Native PostgreSQL tools are separately pinned to 127.0.0.1 by argv.
 */
function installLoopbackOnlyNetwork() {
  if (global.__approvefyRecoveryNetIsolated) return;
  global.__approvefyRecoveryNetIsolated = true;
  const net = require("node:net");
  const tls = require("node:tls");
  const dns = require("node:dns");

  const refuse = (host) => {
    const err = new Error(`Recovery network isolation refused non-loopback host "${host || "<empty>"}".`);
    err.code = "APPROVEFY_RECOVERY_NETWORK_ISOLATED";
    throw err;
  };

  const wrapConnect = (original) =>
    function patchedConnect(...args) {
      const host = extractConnectHost(args);
      if (host && !isLoopbackHost(host)) refuse(host);
      return original.apply(this, args);
    };

  net.Socket.prototype.connect = wrapConnect(net.Socket.prototype.connect);
  net.connect = wrapConnect(net.connect.bind(net));
  net.createConnection = wrapConnect(net.createConnection.bind(net));
  tls.connect = wrapConnect(tls.connect);

  const wrapLookup = (original) =>
    function patchedLookup(hostname, options, callback) {
      const cb = typeof options === "function" ? options : callback;
      if (!isLoopbackHost(hostname)) {
        const err = new Error(`Recovery network isolation refused DNS lookup for "${hostname}".`);
        err.code = "APPROVEFY_RECOVERY_NETWORK_ISOLATED";
        if (typeof cb === "function") {
          process.nextTick(() => cb(err));
          return;
        }
        throw err;
      }
      return original.call(this, hostname, options, callback);
    };
  dns.lookup = wrapLookup(dns.lookup.bind(dns));
  if (dns.promises && typeof dns.promises.lookup === "function") {
    const originalPromiseLookup = dns.promises.lookup.bind(dns.promises);
    dns.promises.lookup = async (hostname, options) => {
      if (!isLoopbackHost(hostname)) {
        const err = new Error(`Recovery network isolation refused DNS lookup for "${hostname}".`);
        err.code = "APPROVEFY_RECOVERY_NETWORK_ISOLATED";
        throw err;
      }
      return originalPromiseLookup(hostname, options);
    };
  }
}

function volumeRootFor(targetPath) {
  const resolved = path.resolve(targetPath);
  const parsed = path.parse(resolved);
  return parsed.root;
}

function parseBitLockerStatus(output) {
  const text = String(output || "");
  const conversion = (text.match(/Conversion Status:\s*(.+)/i) || [])[1];
  const protection = (text.match(/Protection Status:\s*(.+)/i) || [])[1];
  return {
    conversion: conversion ? conversion.trim() : "",
    protection: protection ? protection.trim() : "",
  };
}

/**
 * Fail-closed encryption-at-rest verification for the volume that will hold
 * rehearsal database files, decrypted archives, WAL, and logs.
 * Unverifiable status is treated as failure.
 *
 * @param {string} targetPath
 * @param {{ verifier?: (p: string) => { ok: boolean, status: string, error?: string } }} [opts]
 */
function verifyEncryptionAtRest(targetPath, opts = {}) {
  if (typeof opts.verifier === "function") {
    return opts.verifier(targetPath);
  }

  if (!targetPath) {
    return { ok: false, status: "unverified", error: "Encryption-at-rest check requires a workspace path." };
  }

  if (process.platform === "win32") {
    const root = volumeRootFor(targetPath);
    const drive = root.replace(/[\\/]+$/, "");
    const result = spawnSync("manage-bde", ["-status", drive], { encoding: "utf8", timeout: 15000 });
    const combined = `${result.stdout || ""}\n${result.stderr || ""}`;
    if (result.status !== 0) {
      return {
        ok: false,
        status: "unverified",
        error:
          "Encrypted-at-rest storage could not be verified for the rehearsal volume. " +
          "Refusing to write recovery files.",
      };
    }
    const parsed = parseBitLockerStatus(combined);
    const fullyEncrypted = /fully encrypted/i.test(parsed.conversion);
    const protectionOn = /protection on/i.test(parsed.protection);
    if (!fullyEncrypted || !protectionOn) {
      return {
        ok: false,
        status: "unencrypted_or_unprotected",
        error: "Rehearsal volume is not verified as fully encrypted with BitLocker protection on.",
      };
    }
    return { ok: true, status: "bitlocker_fully_encrypted", conversion: parsed.conversion, protection: parsed.protection };
  }

  const resolved = canonicalPath(targetPath);
  const findmnt = spawnSync("findmnt", ["-n", "-o", "SOURCE,FSTYPE", "--target", resolved], { encoding: "utf8", timeout: 10000 });
  if (findmnt.status !== 0 || !findmnt.stdout.trim()) {
    return {
      ok: false,
      status: "unverified",
      error: "Encrypted-at-rest storage could not be verified for the rehearsal volume.",
    };
  }
  const [source, fstype] = findmnt.stdout.trim().split(/\s+/);
  const cryptsetup = spawnSync("cryptsetup", ["status", path.basename(source || "")], { encoding: "utf8", timeout: 10000 });
  const mapperLooksEncrypted = /\/mapper\//.test(source || "") || /^dm-/.test(path.basename(source || ""));
  if (cryptsetup.status === 0 && /type:\s*LUKS/i.test(cryptsetup.stdout || "")) {
    return { ok: true, status: "luks_active", source, fstype };
  }
  if (mapperLooksEncrypted) {
    const dm = spawnSync("lsblk", ["-n", "-o", "TYPE", source], { encoding: "utf8", timeout: 10000 });
    if (dm.status === 0 && /\bcrypt\b/.test(dm.stdout || "")) {
      return { ok: true, status: "dm_crypt_active", source, fstype };
    }
  }
  return {
    ok: false,
    status: "unverified",
    error: "Encrypted-at-rest storage could not be verified for the rehearsal volume.",
  };
}

function verifyEncryptionAtRestForPaths(paths, opts = {}) {
  const unique = [...new Set((paths || []).filter(Boolean))];
  if (unique.length === 0) {
    return { ok: false, status: "unverified", error: "Encryption-at-rest check requires workspace paths." };
  }
  for (const target of unique) {
    const verdict = verifyEncryptionAtRest(target, opts);
    if (!verdict.ok) return verdict;
  }
  return { ok: true, status: "verified_for_all_recovery_paths", checked: unique.length };
}

function restrictDirectoryPermissions(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") {
    const user = process.env.USERNAME;
    const domain = process.env.USERDOMAIN;
    if (!user) {
      throw new Error("Cannot restrict rehearsal directory ACL: USERNAME is unset.");
    }
    const principal = domain ? `${domain}\\${user}` : user;
    const result = spawnSync(
      "icacls",
      [dirPath, "/inheritance:r", "/grant:r", `${principal}:(OI)(CI)(F)`],
      { encoding: "utf8", timeout: 15000 }
    );
    if (result.status !== 0) {
      throw new Error("Failed to restrict rehearsal directory ACL.");
    }
    return;
  }
  fs.chmodSync(dirPath, 0o700);
}

function assertSafeRecoveryRoot(rootPath, repoRoot = REPO_ROOT) {
  const errors = [];
  if (!rootPath || !path.isAbsolute(rootPath)) {
    errors.push("Recovery workspace must be an absolute path outside the repository.");
    return { ok: false, errors };
  }
  if (fs.existsSync(rootPath) && isReparsePoint(rootPath)) {
    errors.push("Recovery workspace must not be a symbolic link, junction, or other reparse point.");
  }
  const resolved = canonicalPath(rootPath);
  const base = path.basename(path.resolve(rootPath));
  if (!REHEARSAL_BASENAME_PATTERN.test(base)) {
    errors.push("Recovery workspace basename is not a single-use rehearsal directory.");
  }
  if (path.basename(resolved) !== base) {
    errors.push("Recovery workspace canonical path does not match the owned rehearsal directory name.");
  }
  if (isPathInsideDir(resolved, repoRoot)) {
    errors.push("Recovery workspace must be outside the Git repository.");
  }
  if (isPathInsideDir(resolved, STAGING_ROOT) || resolved === canonicalPath(STAGING_ROOT)) {
    errors.push("Recovery workspace must not use the shared _approvefy-v2-staging directory.");
  }
  if (resolved.includes(`${path.sep}_approvefy-v2-staging${path.sep}`) || resolved.endsWith(`${path.sep}_approvefy-v2-staging`)) {
    errors.push("Recovery workspace path contains the shared staging directory.");
  }
  if (fs.existsSync(resolved) && isReparsePoint(resolved)) {
    errors.push("Recovery workspace canonical path must not be a reparse point.");
  }
  return { ok: errors.length === 0, errors, resolved };
}

function assertPathInsideRecoveryRoot(candidatePath, recoveryRoot) {
  const rootCheck = assertSafeRecoveryRoot(recoveryRoot);
  if (!rootCheck.ok) return rootCheck;
  if (fs.existsSync(candidatePath) && isReparsePoint(candidatePath)) {
    const realCandidate = canonicalPath(candidatePath);
    if (!isPathInsideDir(realCandidate, canonicalPath(recoveryRoot))) {
      return { ok: false, errors: ["Reparse point escapes the rehearsal workspace."] };
    }
  }
  const resolvedCandidate = canonicalPath(candidatePath);
  const resolvedRoot = canonicalPath(recoveryRoot);
  if (!isPathInsideDir(resolvedCandidate, resolvedRoot)) {
    return { ok: false, errors: ["Path escapes the rehearsal workspace."] };
  }
  if (resolvedCandidate.includes("..")) {
    return { ok: false, errors: ["Path traversal is not allowed in the rehearsal workspace."] };
  }
  return { ok: true, errors: [], resolved: resolvedCandidate };
}

function createRecoveryWorkspace(parentDir, stamp, suffix) {
  const basename = `_approvefy-rehearsal-${stamp}-${suffix}`;
  const root = path.resolve(parentDir, basename);
  const safety = assertSafeRecoveryRoot(root);
  if (!safety.ok) {
    const err = new Error(safety.errors.join(" "));
    err.errors = safety.errors;
    throw err;
  }
  if (fs.existsSync(root)) {
    throw new Error("Refusing to reuse an existing rehearsal workspace.");
  }
  restrictDirectoryPermissions(root);
  for (const child of ["pgdata", "temp", "logs", "wal-placeholder"]) {
    restrictDirectoryPermissions(path.join(root, child));
  }
  return root;
}

/**
 * Removes only a verified single-use rehearsal workspace.
 * This is ordinary deletion, not a guarantee of secure erasure.
 */
function findEscapingReparsePoint(rootPath) {
  const root = path.resolve(rootPath);
  if (!fs.existsSync(root)) return null;
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return current;
    }
    for (const entry of entries) {
      const child = path.join(current, entry.name);
      if (isReparsePoint(child)) {
        const real = canonicalPath(child);
        if (!isPathInsideDir(real, canonicalPath(root)) && real !== canonicalPath(root)) {
          return child;
        }
        continue;
      }
      if (entry.isDirectory()) stack.push(child);
    }
  }
  return null;
}

function cleanupRecoveryWorkspace(rootPath, repoRoot = REPO_ROOT) {
  const safety = assertSafeRecoveryRoot(rootPath, repoRoot);
  if (!safety.ok) {
    return { ok: false, errors: safety.errors, secureErasure: false };
  }
  if (fs.existsSync(rootPath) && isReparsePoint(rootPath)) {
    return { ok: false, errors: ["Refusing cleanup of a reparse-point recovery workspace."], secureErasure: false };
  }
  const resolved = path.resolve(rootPath);
  if (!fs.existsSync(resolved)) {
    return { ok: true, removed: false, secureErasure: false };
  }
  const escaping = findEscapingReparsePoint(resolved);
  if (escaping) {
    return {
      ok: false,
      errors: ["Refusing cleanup because a reparse point escapes the owned rehearsal workspace."],
      secureErasure: false,
    };
  }
  fs.rmSync(resolved, { recursive: true, force: true });
  return { ok: true, removed: true, secureErasure: false };
}

function defaultRecoveryParentDir(repoRoot = REPO_ROOT) {
  return path.resolve(repoRoot, "..");
}

/**
 * Debian/Ubuntu PostgreSQL packages default unix_socket_directories to
 * /var/run/postgresql, which an unprivileged CI runner cannot write. Keep
 * sockets inside the owned cluster directory. Windows already defaults to no
 * Unix sockets, so leave that platform unchanged.
 */
function confineClusterUnixSockets(dataDir) {
  if (process.platform === "win32") return;
  const confFile = path.join(dataDir, "postgresql.conf");
  if (!fs.existsSync(confFile)) {
    throw new Error("postgresql.conf is missing from the isolated cluster data directory.");
  }
  const socketDir = path.resolve(dataDir).replace(/\\/g, "/").replace(/'/g, "''");
  fs.appendFileSync(
    confFile,
    `\n# Keep Unix sockets inside the owned cluster directory.\nunix_socket_directories = '${socketDir}'\n`,
    "utf8"
  );
}

module.exports = {
  REPO_ROOT,
  STAGING_ROOT,
  REHEARSAL_BASENAME_PATTERN,
  canonicalPath,
  isReparsePoint,
  isLoopbackHost,
  installLoopbackOnlyNetwork,
  verifyEncryptionAtRest,
  verifyEncryptionAtRestForPaths,
  restrictDirectoryPermissions,
  assertSafeRecoveryRoot,
  assertPathInsideRecoveryRoot,
  createRecoveryWorkspace,
  cleanupRecoveryWorkspace,
  defaultRecoveryParentDir,
  parseBitLockerStatus,
  findEscapingReparsePoint,
  confineClusterUnixSockets,
};

if (process.env.APPROVEFY_RECOVERY_NETWORK_ISOLATE === "1") {
  installLoopbackOnlyNetwork();
}
