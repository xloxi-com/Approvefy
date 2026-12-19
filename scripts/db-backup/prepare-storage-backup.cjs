#!/usr/bin/env node
"use strict";

/**
 * Dry-run-by-default, strictly READ-ONLY Supabase Storage backup script for Approvefy.
 *
 * Security & reliability properties:
 * - Never modifies, moves, renames, deletes, or changes permissions on source Storage objects.
 * - Automatically reads SUPABASE_URL & DIRECT_URL read-only from `.env` (for project-ref
 *   verification) when BACKUP_SUPABASE_URL is not already set — never modifies `.env` and
 *   never substitutes SUPABASE_ANON_KEY for a privileged secret key.
 * - Validates supplied `sb_secret_...` or legacy `service_role` JWT before making network calls.
 * - Refuses to overwrite existing snapshot directories or files (exclusive create `wx`).
 * - Validates every object path against path traversal, symlinks, control chars,
 *   Windows reserved device names, and case-insensitive filename collisions.
 * - Stores every object as a collision-proof, AES-256-GCM authenticated encrypted blob
 *   (`objects/<sha256>.afyenc`) while preserving original bucket, path, content-type,
 *   size, metadata, timestamps, and plaintext SHA-256 inside an AES-256-GCM encrypted manifest.
 * - Handles bucket listing, recursive pagination (`limit=100`, `offset`), and downloads with
 *   exponential-backoff retries, bounded 30s per-request timeouts, and safe redacted error-cause logging.
 * - Runs a post-download reconciliation pass AND an in-memory authenticated decryption + SHA-256
 *   verification of every object and manifest (zero plaintext left on disk).
 * - Never reports success if any object fails download, path validation, decryption, or checksum verification.
 *
 * Dry-run example:
 *   node scripts/db-backup/prepare-storage-backup.cjs --out-dir="D:\backups\approvefy-storage" --bucket=b2b-uploads
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  evaluateStorageBackupAuth,
  loadDotEnvReadOnly,
  validateStorageObjectPath,
  resolveEncryptedStorageArtifactPath,
  formatSafeErrorDetails,
} = require("./backup-guard.cjs");
const {
  readPassphraseFromFile,
  encryptBufferAuthenticated,
  decryptBufferAuthenticated,
  sha256File,
  verifyChecksumManifest,
} = require("./crypto-archive.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const PAGE_LIMIT = 100;
const MAX_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 30000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withRetry(label, fn, redactStrings = []) {
  let lastErr;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_RETRIES) {
        await sleep(500 * Math.pow(2, attempt - 1));
      }
    }
  }
  const details = formatSafeErrorDetails(lastErr, redactStrings);
  throw new Error(`${label} failed after ${MAX_RETRIES} attempts: ${details}`);
}

/**
 * Builds a fetch wrapper with bounded per-request timeout while preserving full TLS verification.
 */
function createBoundedFetch(baseFetch = global.fetch, timeoutMs = REQUEST_TIMEOUT_MS) {
  return async (input, init = {}) => {
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (init && init.signal) signals.push(init.signal);
    const signal = typeof AbortSignal.any === "function" ? AbortSignal.any(signals) : signals[0];
    return baseFetch(input, { ...init, signal });
  };
}

/**
 * Enumerates all Storage buckets with retries and redacted error-cause reporting.
 */
async function listBucketsWithRetry(storageApi, redactStrings = []) {
  return withRetry(
    "listBuckets()",
    async () => {
      const { data, error } = await storageApi.listBuckets();
      if (error) throw error;
      return data || [];
    },
    redactStrings
  );
}

/**
 * Recursively enumerates all objects in a Supabase Storage bucket using paginated `list()`.
 * Strictly read-only.
 */
async function listAllObjectsPaginated(storageBucket, prefix = "", redactStrings = []) {
  const results = [];
  let offset = 0;
  for (;;) {
    const items = await withRetry(
      `list(${prefix || "/"}@${offset})`,
      async () => {
        const { data, error } = await storageBucket.list(prefix, {
          limit: PAGE_LIMIT,
          offset,
          sortBy: { column: "name", order: "asc" },
        });
        if (error) throw error;
        return data || [];
      },
      redactStrings
    );

    for (const item of items) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      // Supabase returns `id === null` for virtual folder prefixes.
      if (item.id === null) {
        const nested = await listAllObjectsPaginated(storageBucket, fullPath, redactStrings);
        results.push(...nested);
      } else {
        results.push({
          path: fullPath,
          id: item.id,
          updatedAt: item.updated_at || null,
          createdAt: item.created_at || null,
          contentType: (item.metadata && item.metadata.mimetype) || null,
          declaredSize: (item.metadata && item.metadata.size) || null,
          metadata: item.metadata || null,
        });
      }
    }

    if (items.length < PAGE_LIMIT) break;
    offset += PAGE_LIMIT;
  }
  return results;
}

/**
 * Compares before/after bucket listings to detect concurrent uploads, edits, or deletions
 * that occurred while the backup was running.
 */
function reconcileObjectSnapshots(initialObjects, finalObjects) {
  const beforeMap = new Map(initialObjects.map((o) => [o.path, o]));
  const afterMap = new Map(finalObjects.map((o) => [o.path, o]));

  const addedDuringBackup = [];
  const modifiedDuringBackup = [];
  const removedDuringBackup = [];

  for (const [objPath, afterObj] of afterMap.entries()) {
    const beforeObj = beforeMap.get(objPath);
    if (!beforeObj) {
      addedDuringBackup.push(objPath);
    } else if (
      beforeObj.updatedAt !== afterObj.updatedAt ||
      beforeObj.declaredSize !== afterObj.declaredSize ||
      beforeObj.id !== afterObj.id
    ) {
      modifiedDuringBackup.push(objPath);
    }
  }
  for (const objPath of beforeMap.keys()) {
    if (!afterMap.has(objPath)) {
      removedDuringBackup.push(objPath);
    }
  }

  return {
    consistent: addedDuringBackup.length === 0 && modifiedDuringBackup.length === 0 && removedDuringBackup.length === 0,
    addedCount: addedDuringBackup.length,
    modifiedCount: modifiedDuringBackup.length,
    removedCount: removedDuringBackup.length,
    addedDuringBackup,
    modifiedDuringBackup,
    removedDuringBackup,
  };
}

/**
 * Verifies an encrypted Storage backup snapshot in memory (zero plaintext written to disk):
 * - Validates SHA256SUMS.txt against every file on disk.
 * - Authenticates & decrypts `storage-manifest.json.afyenc`.
 * - Authenticates & decrypts every `.afyenc` object and verifies byte size + plaintext SHA-256.
 */
function verifyEncryptedStorageSnapshot(snapshotDir, passphrase) {
  const errors = [];
  const checksumPath = path.join(snapshotDir, "SHA256SUMS.txt");
  const manifestEncPath = path.join(snapshotDir, "storage-manifest.json.afyenc");

  const sumRes = verifyChecksumManifest(checksumPath, snapshotDir);
  if (!sumRes.ok) {
    errors.push(...sumRes.errors);
    return { ok: false, verifiedChecksums: sumRes.verifiedCount, decryptedObjects: 0, totalObjects: 0, errors };
  }

  if (fs.existsSync(path.join(snapshotDir, "storage-manifest.json"))) {
    errors.push("Unexpected plaintext storage-manifest.json found in backup snapshot.");
  }

  let manifest;
  try {
    const plainManifestBuf = decryptBufferAuthenticated(fs.readFileSync(manifestEncPath), passphrase);
    manifest = JSON.parse(plainManifestBuf.toString("utf8"));
  } catch (err) {
    errors.push(`Encrypted manifest decryption failed: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, verifiedChecksums: sumRes.verifiedCount, decryptedObjects: 0, totalObjects: 0, errors };
  }

  let decryptedObjects = 0;
  for (const obj of manifest.objects || []) {
    try {
      const encPath = path.join(snapshotDir, obj.encryptedArtifactPath);
      const plain = decryptBufferAuthenticated(fs.readFileSync(encPath), passphrase);
      const sha = crypto.createHash("sha256").update(plain).digest("hex");
      if (plain.length !== obj.downloadedBytes) {
        errors.push(`Decrypted byte-size mismatch for artifact ${obj.artifactId} (expected ${obj.downloadedBytes}, got ${plain.length}).`);
      } else if (sha !== obj.plaintextSha256) {
        errors.push(`Decrypted SHA-256 mismatch for artifact ${obj.artifactId}.`);
      } else {
        decryptedObjects++;
      }
    } catch (err) {
      errors.push(`Object decryption failed for artifact ${obj.artifactId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    ok: errors.length === 0 && decryptedObjects === (manifest.objects || []).length,
    verifiedChecksums: sumRes.verifiedCount,
    decryptedObjects,
    totalObjects: (manifest.objects || []).length,
    errors,
  };
}

/**
 * Executes an encrypted, collision-safe, reconciled, decryption-verified backup of a single bucket client
 * (exported for synthetic/mock testing).
 */
async function backupBucketEncrypted({
  bucketName,
  bucketConfig = null,
  bucketClient,
  snapshotDir,
  passphrase,
  sourceHost = "<sanitized>",
  redactStrings = [],
}) {
  if (fs.existsSync(snapshotDir)) {
    throw new Error(`Refusing to overwrite existing snapshot directory: "${snapshotDir}".`);
  }
  const objectsDir = path.join(snapshotDir, "objects");
  fs.mkdirSync(objectsDir, { recursive: true, mode: 0o700 });

  const initialObjects = await listAllObjectsPaginated(bucketClient, "", redactStrings);
  const manifestEntries = [];
  const failedObjects = [];
  const checksumLines = [];
  const seenExact = new Set();
  const seenCaseFolded = new Map();
  const caseCollisions = [];
  let totalPlaintextBytes = 0;

  for (const obj of initialObjects) {
    const pathCheck = validateStorageObjectPath(obj.path);
    if (!pathCheck.ok) {
      failedObjects.push({ path: obj.path, error: `Unsafe object path rejected: ${pathCheck.errors.join("; ")}` });
      continue;
    }
    const normalizedPath = pathCheck.normalizedPath;
    if (seenExact.has(normalizedPath)) {
      failedObjects.push({ path: normalizedPath, error: "Duplicate object path returned during listing." });
      continue;
    }
    seenExact.add(normalizedPath);

    const folded = normalizedPath.toLowerCase();
    if (seenCaseFolded.has(folded)) {
      caseCollisions.push({ existing: seenCaseFolded.get(folded), colliding: normalizedPath });
    } else {
      seenCaseFolded.set(folded, normalizedPath);
    }

    try {
      const buf = await withRetry(
        `download(${normalizedPath})`,
        async () => {
          const { data, error } = await bucketClient.download(normalizedPath);
          if (error) throw error;
          const ab = await data.arrayBuffer();
          return Buffer.from(ab);
        },
        redactStrings
      );

      const plaintextSha256 = crypto.createHash("sha256").update(buf).digest("hex");
      const encryptedBuf = encryptBufferAuthenticated(buf, passphrase);
      const { artifactId, artifactRel, artifactAbs } = resolveEncryptedStorageArtifactPath(
        objectsDir,
        bucketName,
        normalizedPath
      );

      // Exclusive create prevents any silent overwrite.
      fs.writeFileSync(artifactAbs, encryptedBuf, { flag: "wx", mode: 0o600 });
      const encryptedSha256 = sha256File(artifactAbs);
      totalPlaintextBytes += buf.length;

      manifestEntries.push({
        bucket: bucketName,
        path: normalizedPath,
        artifactId,
        encryptedArtifactPath: artifactRel,
        contentType: obj.contentType,
        declaredSize: obj.declaredSize,
        downloadedBytes: buf.length,
        encryptedBytes: encryptedBuf.length,
        updatedAt: obj.updatedAt,
        createdAt: obj.createdAt,
        metadata: obj.metadata || null,
        plaintextSha256,
        encryptedSha256,
      });
      checksumLines.push(`${encryptedSha256}  ${artifactRel}`);
    } catch (err) {
      failedObjects.push({
        path: normalizedPath,
        error: formatSafeErrorDetails(err, redactStrings),
      });
    }
  }

  // Reconciliation pass to detect concurrent uploads/edits/deletions during backup window
  const finalObjects = await listAllObjectsPaginated(bucketClient, "", redactStrings);
  const reconciliation = reconcileObjectSnapshots(initialObjects, finalObjects);

  // Encrypt the detailed manifest (contains object paths & metadata) with AES-256-GCM
  const sensitiveManifest = {
    createdAt: new Date().toISOString(),
    encryption: "AFYENC1 (AES-256-GCM + scrypt)",
    bucket: bucketName,
    bucketConfig,
    sourceHost,
    totalDiscovered: initialObjects.length,
    totalBackedUp: manifestEntries.length,
    totalPlaintextBytes,
    totalFailed: failedObjects.length,
    caseInsensitiveCollisionsHandled: caseCollisions.length,
    reconciliation,
    objects: manifestEntries,
    failedObjects,
  };
  const manifestEncPath = path.join(snapshotDir, "storage-manifest.json.afyenc");
  const manifestEncBuf = encryptBufferAuthenticated(
    Buffer.from(JSON.stringify(sensitiveManifest, null, 2) + "\n", "utf8"),
    passphrase
  );
  fs.writeFileSync(manifestEncPath, manifestEncBuf, { flag: "wx", mode: 0o600 });
  checksumLines.push(`${sha256File(manifestEncPath)}  storage-manifest.json.afyenc`);

  // Non-sensitive aggregate summary (ZERO customer filenames or object contents)
  const publicSummary = {
    createdAt: sensitiveManifest.createdAt,
    encryption: sensitiveManifest.encryption,
    bucket: bucketName,
    bucketConfig,
    sourceHost,
    totalDiscovered: initialObjects.length,
    totalBackedUp: manifestEntries.length,
    totalPlaintextBytes,
    totalFailed: failedObjects.length,
    caseInsensitiveCollisionsHandled: caseCollisions.length,
    reconciliationConsistent: reconciliation.consistent,
    reconciliationCounts: {
      added: reconciliation.addedCount,
      modified: reconciliation.modifiedCount,
      removed: reconciliation.removedCount,
    },
  };
  const summaryPath = path.join(snapshotDir, "storage-summary.json");
  fs.writeFileSync(summaryPath, JSON.stringify(publicSummary, null, 2) + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });
  checksumLines.push(`${sha256File(summaryPath)}  storage-summary.json`);

  const checksumPath = path.join(snapshotDir, "SHA256SUMS.txt");
  fs.writeFileSync(checksumPath, checksumLines.join("\n") + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });

  // Verify checksums AND in-memory authenticated decryption of every backed-up object & manifest
  const verifyRes = verifyEncryptedStorageSnapshot(snapshotDir, passphrase);
  const ok = failedObjects.length === 0 && verifyRes.ok && reconciliation.consistent;

  return {
    ok,
    snapshotDir,
    summary: publicSummary,
    checksumVerifiedCount: verifyRes.verifiedChecksums,
    decryptedVerifiedCount: verifyRes.decryptedObjects,
    checksumErrors: verifyRes.errors,
    failedCount: failedObjects.length,
    reconciliationConsistent: reconciliation.consistent,
  };
}

/**
 * Builds effective env by loading ONLY non-secret endpoint metadata (`SUPABASE_URL`, `DIRECT_URL`,
 * `SUPABASE_UPLOAD_BUCKET`) read-only from `.env` if unset in `process.env`.
 * Never modifies `.env` and never loads `SUPABASE_ANON_KEY` as a substitute for a secret key.
 */
function buildEffectiveStorageEnv(procEnv = process.env, repoRoot = REPO_ROOT) {
  const effective = { ...procEnv };
  if (!effective.BACKUP_SUPABASE_URL && !effective.SUPABASE_URL) {
    const dotEnv = loadDotEnvReadOnly(repoRoot);
    if (dotEnv.SUPABASE_URL) effective.SUPABASE_URL = dotEnv.SUPABASE_URL;
    if (!effective.DIRECT_URL && !effective.BACKUP_DIRECT_URL && dotEnv.DIRECT_URL) {
      effective.DIRECT_URL = dotEnv.DIRECT_URL;
    }
    if (!effective.SUPABASE_UPLOAD_BUCKET && dotEnv.SUPABASE_UPLOAD_BUCKET) {
      effective.SUPABASE_UPLOAD_BUCKET = dotEnv.SUPABASE_UPLOAD_BUCKET;
    }
  } else if (!effective.DIRECT_URL && !effective.BACKUP_DIRECT_URL) {
    const dotEnv = loadDotEnvReadOnly(repoRoot);
    if (dotEnv.DIRECT_URL) effective.DIRECT_URL = dotEnv.DIRECT_URL;
  }
  return effective;
}

async function main() {
  const argv = process.argv.slice(2);
  const effectiveEnv = buildEffectiveStorageEnv(process.env, REPO_ROOT);
  const auth = evaluateStorageBackupAuth(effectiveEnv, argv, REPO_ROOT);
  if (!auth.ok) {
    console.error("\n[APPROVEFY STORAGE BACKUP] Blocked (fail-closed):\n");
    for (const err of auth.errors) console.error(`  - ${err}`);
    console.error("\nNo Supabase Storage request was made.\n");
    process.exit(1);
  }

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const snapshotDir = path.join(auth.outDir, `storage-${auth.allBuckets ? "all-buckets" : auth.bucket}-${ts}`);
  const redactedHost = auth.sanitizedHost.replace(/^[^.]+/, "<redacted-ref>");

  if (auth.mode === "dry-run") {
    console.log("\n=== APPROVEFY SUPABASE STORAGE BACKUP PLAN (DRY-RUN — NO NETWORK CALLS) ===");
    console.log(`Source host (redacted):  ${redactedHost}`);
    console.log(`Target bucket(s):        ${auth.allBuckets ? "ALL buckets discovered via listBuckets()" : auth.bucket}`);
    console.log(`Snapshot output dir:     ${snapshotDir}`);
    console.log(`Encryption at rest:      AFYENC1 (AES-256-GCM + scrypt) for every object AND manifest`);
    console.log(`Path safety:             Collision-proof content-addressed blobs; traversal/symlink/Windows-reserved names rejected`);
    console.log(`Pagination & retries:    limit=${PAGE_LIMIT}/page, maxRetries=${MAX_RETRIES} (exponential backoff, ${REQUEST_TIMEOUT_MS}ms timeout)`);
    console.log("Reconciliation pass:     Second paginated listing compares added/modified/removed objects");
    console.log("Post-backup verify:      SHA256SUMS + in-memory authenticated decryption parity check");
    console.log("Operations:              READ-ONLY (listBuckets + list + download only)");
    for (const w of auth.warnings) console.log(`Warning:                 ${w}`);
    console.log("\nDry-run complete. Re-run with explicit owner authorization flags only during an approved backup window.\n");
    return;
  }

  const passphrase = readPassphraseFromFile(effectiveEnv.APPROVEFY_BACKUP_PASSPHRASE_FILE);
  const { createClient } = require("@supabase/supabase-js");
  const supabaseUrl = (effectiveEnv.BACKUP_SUPABASE_URL || effectiveEnv.SUPABASE_URL || "").trim();
  const supabaseKey = (
    effectiveEnv.BACKUP_SUPABASE_SERVICE_ROLE_KEY ||
    effectiveEnv.SUPABASE_SERVICE_ROLE_KEY ||
    effectiveEnv.SUPABASE_SECRET_KEY ||
    ""
  ).trim();
  const redactStrings = [auth.sanitizedHost, supabaseUrl, supabaseKey].filter(Boolean);

  // Explicit headers compatible with both new `sb_secret_...` and legacy `service_role` JWT keys
  // on @supabase/supabase-js@2.98.0 + Supabase Storage gateway, with bounded timeout and strict TLS.
  const client = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: createBoundedFetch(global.fetch, REQUEST_TIMEOUT_MS),
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
    },
  });

  let bucketsToBackup = [{ name: auth.bucket, config: null }];

  if (auth.allBuckets) {
    const bucketList = await listBucketsWithRetry(client.storage, redactStrings);
    bucketsToBackup = bucketList.map((b) => ({
      name: b.name,
      config: { id: b.id, public: b.public, fileSizeLimit: b.file_size_limit, allowedMimeTypes: b.allowed_mime_types },
    }));
  }

  let anyFailure = false;
  for (const b of bucketsToBackup) {
    const targetDir = auth.allBuckets ? path.join(snapshotDir, b.name) : snapshotDir;
    const result = await backupBucketEncrypted({
      bucketName: b.name,
      bucketConfig: b.config,
      bucketClient: client.storage.from(b.name),
      snapshotDir: targetDir,
      passphrase,
      sourceHost: redactedHost,
      redactStrings,
    });
    console.log(
      `[APPROVEFY STORAGE BACKUP] Bucket="${b.name}" Snapshot="${targetDir}" Discovered=${result.summary.totalDiscovered} BackedUp=${result.summary.totalBackedUp} Bytes=${result.summary.totalPlaintextBytes} Failed=${result.failedCount} Reconciled=${result.reconciliationConsistent} ChecksumsOK=${result.checksumVerifiedCount} DecryptOK=${result.decryptedVerifiedCount}/${result.summary.totalBackedUp}`
    );
    if (!result.ok) {
      for (const err of result.checksumErrors) console.error(`  - Verify error: ${err}`);
      anyFailure = true;
    }
  }

  if (anyFailure) {
    console.error("[APPROVEFY STORAGE BACKUP] Incomplete or inconsistent backup detected. Do NOT mark Storage backup complete.");
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("[APPROVEFY STORAGE BACKUP] Fatal:", formatSafeErrorDetails(err));
    process.exit(1);
  });
}

module.exports = {
  withRetry,
  createBoundedFetch,
  listBucketsWithRetry,
  listAllObjectsPaginated,
  reconcileObjectSnapshots,
  verifyEncryptedStorageSnapshot,
  backupBucketEncrypted,
  buildEffectiveStorageEnv,
  PAGE_LIMIT,
  MAX_RETRIES,
};
