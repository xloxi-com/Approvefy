import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const backupGuard = require("../../scripts/db-backup/backup-guard.cjs");
const cryptoArchive = require("../../scripts/db-backup/crypto-archive.cjs");
const storageBackup = require("../../scripts/db-backup/prepare-storage-backup.cjs");

const FAKE_REPO_ROOT = path.resolve("D:\\mock-workspace\\b2b-customer-valid");
const OUTSIDE_BACKUP_DIR = path.resolve("D:\\mock-backups\\approvefy-db");
const SYNTHETIC_PASSPHRASE = "synthetic-test-passphrase-not-a-secret-2026!";

describe("Database & Storage backup/restore safety guards (fail-closed, mock/synthetic-only)", () => {
  test("rejects backup output directories inside the Git repository or relative paths", () => {
    const insidePath = path.join(FAKE_REPO_ROOT, "backups");
    const errs = backupGuard.validateBackupOutputDir(insidePath, FAKE_REPO_ROOT);
    assert.ok(errs.length > 0);
    assert.ok(errs.some((e) => e.includes("inside the Git repository")));

    const relativeErrs = backupGuard.validateBackupOutputDir("./backups", FAKE_REPO_ROOT);
    assert.ok(relativeErrs.length > 0);

    const outsideErrs = backupGuard.validateBackupOutputDir(OUTSIDE_BACKUP_DIR, FAKE_REPO_ROOT);
    assert.equal(outsideErrs.length, 0, outsideErrs.join("; "));
  });

  test("converts PostgreSQL URL to PG* env vars without exposing password in sanitizedTarget", () => {
    const res = backupGuard.buildPgEnvFromUrl(
      "postgresql://mock_user:SUPER_SECRET_PASS_123@db.mockprojref12345.supabase.co:5432/postgres"
    );
    assert.equal(res.ok, true);
    assert.equal(res.pgEnv.PGHOST, "db.mockprojref12345.supabase.co");
    assert.equal(res.pgEnv.PGPORT, "5432");
    assert.equal(res.pgEnv.PGUSER, "mock_user");
    assert.equal(res.pgEnv.PGPASSWORD, "SUPER_SECRET_PASS_123");
    assert.equal(res.pgEnv.PGDATABASE, "postgres");
    assert.equal(res.pgEnv.PGSSLMODE, "require");
    assert.ok(!res.sanitizedTarget.includes("SUPER_SECRET_PASS_123"));
  });

  test("PG backup defaults to dry-run and blocks live execution without explicit auth, direct port, and strong passphrase file", () => {
    const dryRun = backupGuard.evaluatePgBackupAuth({}, [`--out-dir=${OUTSIDE_BACKUP_DIR}`], FAKE_REPO_ROOT);
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.mode, "dry-run");

    const blockedPooler = backupGuard.evaluatePgBackupAuth(
      {
        DIRECT_URL: "postgresql://postgres.mockproj12345:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
        APPROVEFY_ALLOW_DB_BACKUP: "1",
      },
      [`--out-dir=${OUTSIDE_BACKUP_DIR}`, "--execute", "--confirm-read-only-source-backup"],
      FAKE_REPO_ROOT
    );
    assert.equal(blockedPooler.ok, false);
    assert.ok(blockedPooler.errors.some((e) => e.includes("6543")));
    assert.ok(blockedPooler.errors.some((e) => e.includes("APPROVEFY_BACKUP_PASSPHRASE_FILE")));

    const tmpPass = path.join(os.tmpdir(), `approvefy-mock-pass-${Date.now()}.txt`);
    fs.writeFileSync(tmpPass, SYNTHETIC_PASSPHRASE, "utf8");
    try {
      const authorized = backupGuard.evaluatePgBackupAuth(
        {
          DIRECT_URL: "postgresql://postgres:pw@db.mockproj12345.supabase.co:5432/postgres",
          APPROVEFY_ALLOW_DB_BACKUP: "1",
          APPROVEFY_BACKUP_PASSPHRASE_FILE: tmpPass,
        },
        [`--out-dir=${OUTSIDE_BACKUP_DIR}`, "--execute", "--confirm-read-only-source-backup"],
        FAKE_REPO_ROOT
      );
      assert.equal(authorized.ok, true, authorized.errors.join("; "));
      assert.equal(authorized.mode, "execute");
    } finally {
      fs.rmSync(tmpPass, { force: true });
    }
  });

  test("Storage backup defaults to dry-run, rejects anon-key-only by default, and requires encryption passphrase", () => {
    const dryRun = backupGuard.evaluateStorageBackupAuth(
      {},
      [`--out-dir=${OUTSIDE_BACKUP_DIR}`, "--bucket=b2b-uploads"],
      FAKE_REPO_ROOT
    );
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.mode, "dry-run");
    assert.equal(dryRun.bucket, "b2b-uploads");

    const tmpPass = path.join(os.tmpdir(), `approvefy-storage-pass-${Date.now()}.txt`);
    fs.writeFileSync(tmpPass, SYNTHETIC_PASSPHRASE, "utf8");
    try {
      const anonOnlyBlocked = backupGuard.evaluateStorageBackupAuth(
        {
          BACKUP_SUPABASE_URL: "https://mockproj12345.supabase.co",
          SUPABASE_ANON_KEY: "mock-anon-key",
          APPROVEFY_ALLOW_STORAGE_BACKUP: "1",
          APPROVEFY_BACKUP_PASSPHRASE_FILE: tmpPass,
        },
        [`--out-dir=${OUTSIDE_BACKUP_DIR}`, "--bucket=b2b-uploads", "--execute", "--confirm-read-only-storage-backup"],
        FAKE_REPO_ROOT
      );
      assert.equal(anonOnlyBlocked.ok, false);
      assert.ok(anonOnlyBlocked.errors.some((e) => e.includes("service-role")));

      const authorizedLive = backupGuard.evaluateStorageBackupAuth(
        {
          BACKUP_SUPABASE_URL: "https://mockproj12345.supabase.co",
          BACKUP_SUPABASE_SERVICE_ROLE_KEY: "sb_secret_mock_valid_length_key_1234567890",
          APPROVEFY_ALLOW_STORAGE_BACKUP: "1",
          APPROVEFY_BACKUP_PASSPHRASE_FILE: tmpPass,
        },
        [`--out-dir=${OUTSIDE_BACKUP_DIR}`, "--bucket=b2b-uploads", "--execute", "--confirm-read-only-storage-backup"],
        FAKE_REPO_ROOT
      );
      assert.equal(authorizedLive.ok, true, authorizedLive.errors.join("; "));
    } finally {
      fs.rmSync(tmpPass, { force: true });
    }
  });

  test("Storage secret key validator accepts sb_secret_ and matching service_role JWT, and rejects anon/publishable/truncated/malformed keys", () => {
    const okSecret = backupGuard.validateStorageSecretKey("sb_secret_mock_valid_secret_key_1234567890", "mockproj12345");
    assert.equal(okSecret.ok, true);
    assert.equal(okSecret.keyType, "sb_secret");

    const makeMockJwt = (payload) =>
      `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.mock_sig_1234567890`;

    const okLegacy = backupGuard.validateStorageSecretKey(
      makeMockJwt({ role: "service_role", ref: "mockproj12345" }),
      "mockproj12345"
    );
    assert.equal(okLegacy.ok, true);
    assert.equal(okLegacy.keyType, "legacy_service_role_jwt");

    const wrongRefJwt = backupGuard.validateStorageSecretKey(
      makeMockJwt({ role: "service_role", ref: "otherproj99999" }),
      "mockproj12345"
    );
    assert.equal(wrongRefJwt.ok, false);
    assert.ok(wrongRefJwt.errors.some((e) => e.includes("different Supabase project")));

    const anonJwt = backupGuard.validateStorageSecretKey(
      makeMockJwt({ role: "anon", ref: "mockproj12345" }),
      "mockproj12345"
    );
    assert.equal(anonJwt.ok, false);

    const publishable = backupGuard.validateStorageSecretKey("sb_publishable_mock_key_1234567890", "mockproj12345");
    assert.equal(publishable.ok, false);

    const truncated = backupGuard.validateStorageSecretKey("s", "mockproj12345");
    assert.equal(truncated.ok, false);
    assert.ok(truncated.errors.some((e) => e.includes("too short")));

    const withNewline = backupGuard.validateStorageSecretKey("sb_secret_mock_line1\nline2_1234567890", "mockproj12345");
    assert.equal(withNewline.ok, false);
  });

  test("Storage listBuckets retries transient fetch errors and formats redacted cause codes cleanly", async () => {
    let attempts = 0;
    const flakyStorage = {
      async listBuckets() {
        attempts++;
        if (attempts < 3) {
          const err = new Error("fetch failed");
          err.originalError = Object.assign(new TypeError("fetch failed"), {
            cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET", syscall: "read" }),
          });
          return { data: null, error: err };
        }
        return { data: [{ id: "b2b-uploads", name: "b2b-uploads", public: true }], error: null };
      },
    };
    const buckets = await storageBackup.listBucketsWithRetry(flakyStorage, ["secret-host.supabase.co"]);
    assert.equal(attempts, 3);
    assert.equal(buckets.length, 1);
    assert.equal(buckets[0].name, "b2b-uploads");

    const diag = backupGuard.formatSafeErrorDetails(
      {
        name: "StorageUnknownError",
        message: "fetch failed",
        originalError: {
          cause: { code: "UND_ERR_CONNECT_TIMEOUT", syscall: "connect", message: "connect timeout secret-host.supabase.co sb_secret_TOPSECRET123" },
        },
      },
      ["secret-host.supabase.co"]
    );
    assert.ok(diag.includes("causeCode=UND_ERR_CONNECT_TIMEOUT"));
    assert.ok(!diag.includes("secret-host.supabase.co"));
    assert.ok(!diag.includes("TOPSECRET123"));
  });

  test("Authenticated AES-256-GCM archive encryption round-trips synthetic data, rejects 1-bit tamper, rejects wrong key, and never overwrites", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-aead-test-"));
    try {
      const plainPath = path.join(tmpDir, "synthetic.dump");
      const encPath = path.join(tmpDir, "synthetic.dump.afyenc");
      const decPath = path.join(tmpDir, "synthetic.restored.dump");
      const tamperedPath = path.join(tmpDir, "synthetic.tampered.afyenc");
      const tamperedOutPath = path.join(tmpDir, "synthetic.tampered.out");
      const wrongKeyOutPath = path.join(tmpDir, "synthetic.wrongkey.out");

      // Multi-chunk synthetic binary payload (>128 KB)
      const syntheticPayload = crypto.randomBytes(150 * 1024);
      fs.writeFileSync(plainPath, syntheticPayload);
      const originalSha = cryptoArchive.sha256File(plainPath);

      // Encrypt & verify header
      cryptoArchive.encryptFileAuthenticated(plainPath, encPath, SYNTHETIC_PASSPHRASE);
      const hdr = cryptoArchive.inspectEncryptedFileHeader(encPath);
      assert.equal(hdr.valid, true);
      assert.equal(hdr.cipher, "aes-256-gcm");

      // No-overwrite guard on encrypt
      assert.throws(() => {
        cryptoArchive.encryptFileAuthenticated(plainPath, encPath, SYNTHETIC_PASSPHRASE);
      }, /Refusing to overwrite/);

      // Decrypt & verify byte-for-byte SHA-256 parity
      cryptoArchive.decryptFileAuthenticated(encPath, decPath, SYNTHETIC_PASSPHRASE);
      assert.equal(cryptoArchive.sha256File(decPath), originalSha);

      // Single-bit ciphertext tamper MUST fail authentication AND remove partial output
      const tampered = Buffer.from(fs.readFileSync(encPath));
      tampered[cryptoArchive.HEADER_LEN + 10] ^= 0x01;
      fs.writeFileSync(tamperedPath, tampered);
      assert.throws(() => {
        cryptoArchive.decryptFileAuthenticated(tamperedPath, tamperedOutPath, SYNTHETIC_PASSPHRASE);
      }, /Authenticated decryption failed/);
      assert.equal(fs.existsSync(tamperedOutPath), false, "Failed decryption must not leave partial output behind");

      // Single-bit header AAD tamper MUST also fail authentication
      const headerTamperedPath = path.join(tmpDir, "synthetic.hdrtampered.afyenc");
      const hdrTampered = Buffer.from(fs.readFileSync(encPath));
      hdrTampered[cryptoArchive.HEADER_LEN - 1] ^= 0x80; // flip IV bit covered by AAD
      fs.writeFileSync(headerTamperedPath, hdrTampered);
      assert.throws(() => {
        cryptoArchive.decryptFileAuthenticated(headerTamperedPath, wrongKeyOutPath, SYNTHETIC_PASSPHRASE);
      }, /Authenticated decryption failed/);

      // Wrong passphrase MUST fail authentication
      assert.throws(() => {
        cryptoArchive.decryptFileAuthenticated(encPath, wrongKeyOutPath, "completely-wrong-passphrase-value!");
      }, /Authenticated decryption failed/);
      assert.equal(fs.existsSync(wrongKeyOutPath), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("Storage object path validator blocks traversal, drive letters, backslashes, control chars, and Windows reserved names", () => {
    const unsafePaths = [
      "../escape.pdf",
      "registrations/../../etc/passwd",
      "/leading-slash.pdf",
      "C:/windows/system32/cmd.exe",
      "registrations\\backslash.pdf",
      "registrations/CON.pdf",
      "registrations/nul",
      "registrations/COM1.txt",
      "registrations/LPT9.doc",
      "registrations/trailing-dot.",
      "registrations/trailing-space ",
      "registrations/bad\0null.pdf",
    ];
    for (const p of unsafePaths) {
      const res = backupGuard.validateStorageObjectPath(p);
      assert.equal(res.ok, false, `Expected "${p}" to be rejected`);
    }

    const safe = backupGuard.validateStorageObjectPath("registrations/2026/sample-certificate_01.pdf");
    assert.equal(safe.ok, true);
    assert.equal(safe.normalizedPath, "registrations/2026/sample-certificate_01.pdf");
  });

  test("Storage backup encrypts objects + manifest, handles case-insensitive collisions, reconciles changes, and refuses overwrite", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-storage-synth-"));
    try {
      const files = new Map([
        ["Docs/Invoice.pdf", { data: Buffer.from("synthetic-pdf-UPPER"), mimetype: "application/pdf", updated_at: "2026-12-01T00:00:00Z", id: "id-1" }],
        ["docs/invoice.pdf", { data: Buffer.from("synthetic-pdf-lower"), mimetype: "application/pdf", updated_at: "2026-12-02T00:00:00Z", id: "id-2" }],
      ]);

      let listCalls = 0;
      const mockBucketClient = {
        async list(prefix, { offset }) {
          listCalls++;
          if (offset > 0) return { data: [], error: null };
          if (prefix === "") {
            return {
              data: [
                { name: "Docs", id: null },
                { name: "docs", id: null },
              ],
              error: null,
            };
          }
          if (prefix === "Docs") {
            const f = files.get("Docs/Invoice.pdf");
            return { data: [{ name: "Invoice.pdf", id: f.id, updated_at: f.updated_at, metadata: { mimetype: f.mimetype, size: f.data.length } }], error: null };
          }
          if (prefix === "docs") {
            const f = files.get("docs/invoice.pdf");
            return { data: [{ name: "invoice.pdf", id: f.id, updated_at: f.updated_at, metadata: { mimetype: f.mimetype, size: f.data.length } }], error: null };
          }
          return { data: [], error: null };
        },
        async download(objPath) {
          const entry = files.get(objPath);
          if (!entry) return { data: null, error: { message: "Not found" } };
          return {
            data: { async arrayBuffer() { return entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.data.byteLength); } },
            error: null,
          };
        },
      };

      const snapDir = path.join(tmpDir, "snap-1");
      const res = await storageBackup.backupBucketEncrypted({
        bucketName: "mock-bucket",
        bucketClient: mockBucketClient,
        snapshotDir: snapDir,
        passphrase: SYNTHETIC_PASSPHRASE,
        sourceHost: "mock.supabase.invalid",
      });

      assert.equal(res.ok, true);
      assert.equal(res.summary.totalDiscovered, 2);
      assert.equal(res.summary.totalBackedUp, 2);
      assert.equal(res.summary.caseInsensitiveCollisionsHandled, 1);
      assert.equal(res.reconciliationConsistent, true);
      assert.ok(listCalls >= 6, "Must perform both initial listing and post-download reconciliation listing");

      // Plaintext manifest must NOT exist on disk; encrypted manifest MUST decrypt cleanly
      assert.equal(fs.existsSync(path.join(snapDir, "storage-manifest.json")), false);
      const manifestDec = JSON.parse(
        cryptoArchive
          .decryptBufferAuthenticated(
            fs.readFileSync(path.join(snapDir, "storage-manifest.json.afyenc")),
            SYNTHETIC_PASSPHRASE
          )
          .toString("utf8")
      );
      assert.equal(manifestDec.objects.length, 2);
      // Both case-colliding synthetic objects must decrypt to their distinct original bytes!
      for (const entry of manifestDec.objects) {
        const encBytes = fs.readFileSync(path.join(snapDir, entry.encryptedArtifactPath));
        const plainBytes = cryptoArchive.decryptBufferAuthenticated(encBytes, SYNTHETIC_PASSPHRASE);
        assert.deepEqual(plainBytes, files.get(entry.path).data);
      }

      // Refuses to overwrite existing snapshot directory
      await assert.rejects(
        () =>
          storageBackup.backupBucketEncrypted({
            bucketName: "mock-bucket",
            bucketClient: mockBucketClient,
            snapshotDir: snapDir,
            passphrase: SYNTHETIC_PASSPHRASE,
          }),
        /Refusing to overwrite/
      );

      // Reconciliation detects concurrent upload during backup window and marks ok=false
      const recon = storageBackup.reconcileObjectSnapshots(
        [{ path: "a.pdf", id: "1", updatedAt: "t1", declaredSize: 10 }],
        [
          { path: "a.pdf", id: "1", updatedAt: "t1", declaredSize: 10 },
          { path: "b.pdf", id: "2", updatedAt: "t2", declaredSize: 20 },
        ]
      );
      assert.equal(recon.consistent, false);
      assert.equal(recon.addedCount, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("Restore target validator blocks prod hosts, independent Supabase ref collisions, and manual-checksum-only calls without verified files", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-restore-test-"));
    try {
      const backupFile = path.join(tmpDir, "synthetic.dump.afyenc");
      fs.writeFileSync(backupFile, Buffer.from("synthetic-archive-content"));
      const actualSha = cryptoArchive.sha256File(backupFile);
      const manifestFile = path.join(tmpDir, "SHA256SUMS.txt");
      fs.writeFileSync(manifestFile, `${actualSha}  synthetic.dump.afyenc\n`, "utf8");

      // 1. Manual checksum WITHOUT --backup-file must be rejected
      const manualChecksumOnly = backupGuard.evaluateRestoreTargetSafety(
        {
          APPROVEFY_RECOVERY_ENV: "local",
          RECOVERY_DIRECT_URL: "postgresql://dev:dev@127.0.0.1:5432/approvefy_recovery_test",
        },
        ["--confirm-empty-recovery-target", `--backup-checksum=${actualSha}`]
      );
      assert.equal(manualChecksumOnly.ok, false);
      assert.ok(manualChecksumOnly.errors.some((e) => e.includes("--backup-file")));

      // 2. Mismatched file checksum must be rejected
      const wrongChecksum = backupGuard.evaluateRestoreTargetSafety(
        {
          APPROVEFY_RECOVERY_ENV: "local",
          RECOVERY_DIRECT_URL: "postgresql://dev:dev@127.0.0.1:5432/approvefy_recovery_test",
        },
        ["--confirm-empty-recovery-target", `--backup-file=${backupFile}`, `--backup-checksum=${"f".repeat(64)}`]
      );
      assert.equal(wrongChecksum.ok, false);
      assert.ok(wrongChecksum.errors.some((e) => e.includes("SHA-256 mismatch")));

      // 3. Independent Supabase project ref check (even when hostnames differ!)
      const independentRefCollision = backupGuard.evaluateRestoreTargetSafety(
        {
          APPROVEFY_RECOVERY_ENV: "staging",
          SOURCE_PROD_SUPABASE_URL: "https://prodref987654.supabase.co",
          RECOVERY_SUPABASE_REF: "prodref987654",
          RECOVERY_DIRECT_URL: "postgresql://postgres:pw@aws-0-us-east-1.pooler.supabase.com:5432/postgres",
          APPROVEFY_SAFE_RECOVERY_DB_HOST: "aws-0-us-east-1.pooler.supabase.com",
        },
        ["--confirm-empty-recovery-target", `--backup-file=${backupFile}`, `--checksum-manifest=${manifestFile}`]
      );
      assert.equal(independentRefCollision.ok, false);
      assert.ok(independentRefCollision.errors.some((e) => e.includes("independently of hostname")));

      // 4. Denylisted prod Supabase ref blocked
      const prodDenylisted = backupGuard.evaluateRestoreTargetSafety(
        {
          APPROVEFY_RECOVERY_ENV: "isolated-recovery",
          RECOVERY_DIRECT_URL: "postgresql://postgres:pw@db.prodref123456.supabase.co:5432/postgres",
          APPROVEFY_PROD_SUPABASE_REF_DENYLIST: "prodref123456",
          APPROVEFY_SAFE_RECOVERY_DB_HOST: "db.prodref123456.supabase.co",
        },
        ["--confirm-empty-recovery-target", `--backup-file=${backupFile}`, `--checksum-manifest=${manifestFile}`]
      );
      assert.equal(prodDenylisted.ok, false);
      assert.ok(prodDenylisted.errors.some((e) => e.includes("strictly prohibited")));

      // 5. Valid local recovery target + verified file + checksum manifest succeeds
      const validLocalRecovery = backupGuard.evaluateRestoreTargetSafety(
        {
          APPROVEFY_RECOVERY_ENV: "local",
          RECOVERY_DIRECT_URL: "postgresql://dev:dev@127.0.0.1:5432/approvefy_recovery_test",
        },
        ["--confirm-empty-recovery-target", `--backup-file=${backupFile}`, `--checksum-manifest=${manifestFile}`]
      );
      assert.equal(validLocalRecovery.ok, true, validLocalRecovery.errors.join("; "));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
