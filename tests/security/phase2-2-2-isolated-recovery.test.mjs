import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const workspace = require(path.join(repoRoot, "scripts", "db-backup", "recovery-workspace.cjs"));
const identity = require(path.join(repoRoot, "scripts", "db-backup", "recovery-identity.cjs"));
const rehearsal = require(path.join(repoRoot, "scripts", "db-backup", "run-isolated-recovery-rehearsal.cjs"));
const cryptoArchive = require(path.join(repoRoot, "scripts", "db-backup", "crypto-archive.cjs"));
const { resolvePgToolBinary } = require(path.join(repoRoot, "scripts", "db-backup", "backup-guard.cjs"));
const stagingIdentity = require(path.join(repoRoot, "scripts", "staging", "staging-db-identity.cjs"));

const SYNTHETIC_PASSPHRASE = "synthetic-recovery-passphrase-not-a-secret-2026!";
const RECOVERY_PORT = identity.DEFAULT_RECOVERY_PORT;
const SOURCE_PORT = "55440";
const STAGING_PORT = "55433";

const FLOWOUTBOX_PROPOSAL_SQL = `
ALTER TABLE "FlowOutbox" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "FlowOutbox" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "FlowOutbox" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "FlowOutbox" FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON TABLE "FlowOutbox" FROM service_role;
  END IF;
END $$;
`;

function allowSyntheticEncryption() {
  return { ok: true, status: "synthetic_test_attestation" };
}

function denyEncryption() {
  return { ok: false, status: "unencrypted", error: "Rehearsal volume is not verified as encrypted at rest." };
}

function tool(name) {
  const resolved = resolvePgToolBinary(name);
  assert.equal(resolved.found, true, `${name} is required for synthetic recovery tests`);
  return resolved.binaryPath;
}

function run(bin, args, opts = {}) {
  const result = spawnSync(bin, args, { encoding: "utf8", ...opts });
  return result;
}

function psql(port, database, sql, extraEnv = {}) {
  const result = run(tool("psql"), [
    "-X", "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-d", database,
    "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql,
  ], { env: { ...process.env, ...extraEnv, PGCONNECT_TIMEOUT: "5" } });
  return result;
}

function waitReady(port) {
  for (let i = 0; i < 30; i++) {
    const ready = run(tool("pg_isready"), ["-h", "127.0.0.1", "-p", String(port)]);
    if (ready.status === 0) return;
    spawnSync(process.execPath, ["-e", "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,400)"]);
  }
  throw new Error(`PostgreSQL on port ${port} did not become ready`);
}

function stagingSnapshot() {
  const ready = run(tool("pg_isready"), ["-h", "127.0.0.1", "-p", STAGING_PORT]);
  if (ready.status !== 0) return { reachable: false };
  const marker = psql(STAGING_PORT, "approvefy_v2_staging", "SELECT COALESCE(current_setting('approvefy.staging_instance_marker', true),'') || '|' || (SELECT count(*) FROM public.\"Registration\");");
  return { reachable: true, marker: marker.stdout.trim() };
}

function writePassphrase(dir) {
  const file = path.join(dir, "synthetic-passphrase.txt");
  fs.writeFileSync(file, SYNTHETIC_PASSPHRASE, { encoding: "utf8", mode: 0o600 });
  return file;
}

function readClusterLog(logFile) {
  try {
    return fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").trim() : "";
  } catch {
    return "";
  }
}

function createSourceCluster(root) {
  const dataDir = path.join(root, "source-pgdata");
  const logFile = path.join(root, "source.log");
  const init = run(tool("initdb"), ["-D", dataDir, "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
  assert.equal(init.status, 0, init.stderr || init.stdout);
  workspace.confineClusterUnixSockets(dataDir);
  rehearsal.assertRecoveryPortFreeSync(SOURCE_PORT);
  const start = spawnSync(tool("pg_ctl"), ["-D", dataDir, "-l", logFile, "-o", `-h 127.0.0.1 -p ${SOURCE_PORT}`, "start"], {
    encoding: "utf8",
    stdio: "ignore",
  });
  const log = readClusterLog(logFile);
  assert.equal(start.status, 0, log ? `source pg_ctl start failed\n${log}` : "source pg_ctl start failed");
  waitReady(SOURCE_PORT);
  return { dataDir, logFile };
}

function sleepMs(ms) {
  spawnSync(process.execPath, ["-e", `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,${Number(ms) || 0})`], {
    stdio: "ignore",
  });
}

function stopCluster(dataDir, port) {
  if (dataDir && fs.existsSync(dataDir)) {
    run(tool("pg_ctl"), ["-D", dataDir, "-m", "fast", "stop"]);
  }
  if (port) {
    for (let i = 0; i < 20; i++) {
      if (run(tool("pg_isready"), ["-h", "127.0.0.1", "-p", String(port)]).status !== 0) return;
      sleepMs(250);
    }
  }
}

function rmRetry(target) {
  for (let i = 0; i < 12; i++) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
      return;
    } catch (err) {
      if (err && (err.code === "EBUSY" || err.code === "EPERM" || err.code === "ENOTEMPTY")) {
        sleepMs(250);
        continue;
      }
      throw err;
    }
  }
  fs.rmSync(target, { recursive: true, force: true });
}

describe("Phase 2.2.2 isolated recovery safety (synthetic only)", () => {
  test("successful recovery target validation accepts a unique disposable loopback target", () => {
    const db = "approvefy_disposable_rehearsal_20261220T101500Z_abcd1234";
    const url = `postgresql://postgres@127.0.0.1:${RECOVERY_PORT}/${db}`;
    const endpoint = identity.verifyRecoveryClientEndpoint(url, RECOVERY_PORT, db);
    assert.equal(endpoint.ok, true, endpoint.error);
    const rejected = identity.rejectUnsafeRecoveryTarget({}, url);
    assert.deepEqual(rejected, []);
    const auth = rehearsal.evaluateRecoveryAuthorization(
      { APPROVEFY_BACKUP_PASSPHRASE_FILE: "unused" },
      ["--synthetic-fixture"]
    );
    assert.equal(auth.ok, true, auth.errors.join("; "));
  });

  test("production, pooler, shared staging, shadow, remote, and unexpected ports are rejected", () => {
    const cases = [
      "postgresql://postgres@db.yxdupqvjaubmqrolppkx.supabase.co:5432/postgres",
      "postgresql://postgres.yxdupqvjaubmqrolppkx@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
      `postgresql://postgres@127.0.0.1:${STAGING_PORT}/approvefy_v2_staging`,
      `postgresql://postgres@127.0.0.1:${STAGING_PORT}/approvefy_v2_shadow`,
      `postgresql://postgres@127.0.0.1:5432/approvefy_disposable_rehearsal_20261220T101500Z_abcd1234`,
      `postgresql://postgres@localhost:${RECOVERY_PORT}/approvefy_disposable_rehearsal_20261220T101500Z_abcd1234`,
      `postgresql://postgres@192.0.2.10:${RECOVERY_PORT}/approvefy_disposable_rehearsal_20261220T101500Z_abcd1234`,
    ];
    for (const url of cases) {
      const endpoint = identity.verifyRecoveryClientEndpoint(
        url,
        RECOVERY_PORT,
        "approvefy_disposable_rehearsal_20261220T101500Z_abcd1234"
      );
      const unsafe = identity.rejectUnsafeRecoveryTarget(
        { SUPABASE_URL: "https://yxdupqvjaubmqrolppkx.supabase.co" },
        url
      );
      assert.ok(endpoint.ok === false || unsafe.length > 0, `expected rejection for ${url}`);
    }
    const stagingDir = identity.verifyRecoveryServerIdentity({
      actual: `approvefy_disposable_rehearsal_20261220T101500Z_abcd1234|${RECOVERY_PORT}|127.0.0.1|false|approvefy_recovery_0123456789abcdef|approvefy_recovery_0123456789abcdef|D:/data/_approvefy-v2-staging/pgdata`,
      expectedDb: "approvefy_disposable_rehearsal_20261220T101500Z_abcd1234",
      expectedPort: RECOVERY_PORT,
      expectedMarker: "approvefy_recovery_0123456789abcdef",
    });
    assert.equal(stagingDir.ok, false);
  });

  test("missing or forged identity markers are rejected and markers are never written over TCP", () => {
    const expected = "approvefy_recovery_0123456789abcdef";
    const missing = identity.verifyRecoveryServerIdentity({
      actual: `approvefy_disposable_rehearsal_20261220T101500Z_abcd1234|${RECOVERY_PORT}|127.0.0.1|false|||D:/tmp/pgdata`,
      expectedDb: "approvefy_disposable_rehearsal_20261220T101500Z_abcd1234",
      expectedPort: RECOVERY_PORT,
      expectedMarker: expected,
    });
    assert.equal(missing.ok, false);
    const forgedRuntime = identity.verifyRecoveryServerIdentity({
      actual: `approvefy_disposable_rehearsal_20261220T101500Z_abcd1234|${RECOVERY_PORT}|127.0.0.1|false|${expected}|forged|D:/tmp/pgdata`,
      expectedDb: "approvefy_disposable_rehearsal_20261220T101500Z_abcd1234",
      expectedPort: RECOVERY_PORT,
      expectedMarker: expected,
    });
    assert.equal(forgedRuntime.ok, false);
    const src = fs.readFileSync(path.join(repoRoot, "scripts", "db-backup", "recovery-identity.cjs"), "utf8");
    assert.match(src, /never creates a marker over TCP/);
    assert.doesNotMatch(src, /ALTER SYSTEM/);
  });

  test("invalid backup checksum, missing owner authorization, and unencrypted workspace fail closed", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-recovery-neg-"));
    try {
      const dump = path.join(tmp, "synthetic.dump.afyenc");
      fs.writeFileSync(dump, Buffer.concat([Buffer.from("AFYENC1\0"), crypto.randomBytes(80)]));
      const bad = rehearsal.verifyBackupArtifacts({
        backupFile: dump,
        checksum: "0".repeat(64),
        passphraseFile: writePassphrase(tmp),
        repoRoot,
      });
      assert.equal(bad.ok, false);

      const missingAuth = rehearsal.evaluateRecoveryAuthorization({}, ["--execute", "--confirm-real-backup-access"]);
      assert.equal(missingAuth.ok, false);
      assert.ok(missingAuth.errors.some((e) => /owner|real backup|isolated-recovery/i.test(e)));

      const ungated = rehearsal.runIsolatedRecoveryRehearsal({
        argv: ["--synthetic-fixture"],
        env: rehearsal.buildIsolatedRecoveryEnv(),
        encryptionVerifier: allowSyntheticEncryption,
        parentDir: path.resolve(repoRoot, ".."),
      });
      assert.equal(ungated.ok, false);
      assert.ok(ungated.errors.some((e) => /test-only encryption/i.test(e)));

      const denied = rehearsal.runIsolatedRecoveryRehearsal({
        argv: ["--synthetic-fixture"],
        env: rehearsal.buildIsolatedRecoveryEnv(),
        encryptionVerifier: denyEncryption,
        allowTestOnlyEncryptionVerifier: true,
        parentDir: path.resolve(repoRoot, ".."),
      });
      assert.equal(denied.ok, false);
      assert.ok(denied.errors.some((e) => /encrypt/i.test(e)));

      const real = workspace.verifyEncryptionAtRest(path.resolve(repoRoot, ".."));
      if (!real.ok) {
        const cli = rehearsal.runIsolatedRecoveryRehearsal({
          argv: ["--synthetic-fixture"],
          env: rehearsal.buildIsolatedRecoveryEnv(),
          parentDir: path.resolve(repoRoot, ".."),
        });
        assert.equal(cli.ok, false);
        assert.ok(cli.errors.some((e) => /encrypt/i.test(e)));
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("path traversal, staging directory reuse, and unsafe cleanup are rejected", () => {
    const parent = path.resolve(repoRoot, "..");
    const traversal = workspace.assertSafeRecoveryRoot(path.join(parent, "_approvefy-rehearsal-20261220T101500Z-abcd1234", "..", "_approvefy-v2-staging"));
    assert.equal(traversal.ok, false);
    const staging = workspace.assertSafeRecoveryRoot(path.join(parent, "_approvefy-v2-staging"));
    assert.equal(staging.ok, false);
    const cleanup = workspace.cleanupRecoveryWorkspace(path.join(parent, "_approvefy-v2-staging"));
    assert.equal(cleanup.ok, false);
    assert.equal(cleanup.secureErasure, false);
    const inside = workspace.assertPathInsideRecoveryRoot(
      path.join(parent, "_approvefy-rehearsal-20261220T101500Z-abcd1234", "..", "escape.txt"),
      path.join(parent, "_approvefy-rehearsal-20261220T101500Z-abcd1234")
    );
    assert.equal(inside.ok, false);
  });

  test("isolated recovery env strips inherited production credentials", () => {
    const env = rehearsal.buildIsolatedRecoveryEnv();
    assert.equal(env.DATABASE_URL, undefined);
    assert.equal(env.DIRECT_URL, undefined);
    assert.equal(env.SUPABASE_SECRET_KEY, undefined);
    assert.equal(env.DEEPL_AUTH_KEY, undefined);
    assert.equal(env.RESEND_API_KEY, undefined);
    assert.equal(env.SHOPIFY_API_SECRET, undefined);
    assert.equal(env.APPROVEFY_DISABLE_OUTBOUND_EMAIL, "1");
    assert.equal(env.APPROVEFY_RECOVERY_NETWORK_ISOLATE, "1");
    assert.equal(env.SUPABASE_URL, "https://example.invalid");
    assert.match(env.NODE_OPTIONS, /recovery-workspace\.cjs/);
    assert.deepEqual(rehearsal.assertNoProductionEnvLeak(env), []);
  });

  test("backup-specific authorization is required before any archive access", () => {
    const missingFile = path.join(os.tmpdir(), "approvefy-missing-backup.afyenc");
    const report = rehearsal.runIsolatedRecoveryRehearsal({
      argv: [
        "--synthetic-fixture",
        `--backup-file=${missingFile}`,
        `--backup-checksum=${"a".repeat(64)}`,
      ],
      env: rehearsal.buildIsolatedRecoveryEnv(),
      parentDir: path.resolve(repoRoot, ".."),
    });
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => /backup-id|authorized-backup/i.test(e)));
    assert.equal(report.errors.some((e) => /was not found/i.test(e)), false);

    const mismatch = rehearsal.evaluateBackupBoundAuthorization([
      "--backup-id=synthetic-backup-01",
      "--authorized-backup-id=synthetic-backup-02",
      `--backup-checksum=${"b".repeat(64)}`,
      `--authorized-backup-checksum=${"b".repeat(64)}`,
    ]);
    assert.equal(mismatch.ok, false);
  });

  test("production CLI cannot activate test-only encryption attestations", () => {
    const cli = rehearsal.runIsolatedRecoveryRehearsal({
      argv: ["--synthetic-fixture"],
      env: rehearsal.buildIsolatedRecoveryEnv(),
      encryptionVerifier: allowSyntheticEncryption,
      allowTestOnlyEncryptionVerifier: true,
      invokedAsCli: true,
      parentDir: path.resolve(repoRoot, ".."),
    });
    assert.equal(cli.ok, false);
    assert.ok(cli.errors.some((e) => /production CLI/i.test(e)));
  });

  test("--recovery-parent-dir only relocates the workspace and rejects unsafe locations", () => {
    const resolve = (dir) => rehearsal.resolveRecoveryParentDir([`--recovery-parent-dir=${dir}`], {}, repoRoot);
    assert.equal(rehearsal.resolveRecoveryParentDir([], {}, repoRoot).parentDir, path.resolve(repoRoot, ".."));
    assert.equal(resolve("relative/dir").ok, false);
    assert.equal(resolve(path.join(os.tmpdir(), `approvefy-missing-${Date.now()}`)).ok, false);
    assert.match(resolve(repoRoot).errors.join(" "), /Git repository/);
    assert.match(resolve(path.join(repoRoot, "scripts")).errors.join(" "), /Git repository/);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-recovery-parent-"));
    const target = path.join(tmp, "real");
    const link = path.join(tmp, "link");
    fs.mkdirSync(target);
    try {
      fs.symlinkSync(target, link, "junction");
      assert.match(resolve(link).errors.join(" "), /symbolic link, junction/);

      const accepted = resolve(target);
      assert.equal(accepted.ok, true, accepted.errors.join("; "));
      assert.equal(accepted.parentDir, path.resolve(target));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("--recovery-parent-dir is still subject to encryption-at-rest verification", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-recovery-parent-enc-"));
    try {
      const checked = [];
      const allowed = rehearsal.runIsolatedRecoveryRehearsal({
        argv: ["--synthetic-fixture", `--recovery-parent-dir=${tmp}`],
        env: rehearsal.buildIsolatedRecoveryEnv(),
        encryptionVerifier: (p) => {
          checked.push(path.resolve(p));
          return allowSyntheticEncryption();
        },
        allowTestOnlyEncryptionVerifier: true,
      });
      assert.equal(allowed.ok, true, allowed.errors.join("; "));
      assert.deepEqual(checked, [path.resolve(tmp)]);

      const denied = rehearsal.runIsolatedRecoveryRehearsal({
        argv: ["--synthetic-fixture", `--recovery-parent-dir=${tmp}`],
        env: rehearsal.buildIsolatedRecoveryEnv(),
        encryptionVerifier: denyEncryption,
        allowTestOnlyEncryptionVerifier: true,
      });
      assert.equal(denied.ok, false);
      assert.ok(denied.errors.some((e) => /encrypt/i.test(e)));
      assert.deepEqual(fs.readdirSync(tmp), []);

      const unsafe = rehearsal.runIsolatedRecoveryRehearsal({
        argv: ["--synthetic-fixture", `--recovery-parent-dir=${repoRoot}`],
        env: rehearsal.buildIsolatedRecoveryEnv(),
        encryptionVerifier: allowSyntheticEncryption,
        allowTestOnlyEncryptionVerifier: true,
      });
      assert.equal(unsafe.ok, false);
      assert.ok(unsafe.errors.some((e) => /Git repository/.test(e)));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("rehearsal cluster requires SCRAM-SHA-256 and never passes the password as an argument", () => {
    const secret = "f".repeat(64);
    const pwFile = path.join("R:", "rehearsal", "ws", "temp", "initdb-pwfile");
    const args = rehearsal.buildInitdbArgs({
      dataDir: path.join("R:", "rehearsal", "ws", "pgdata"),
      pwFile,
      marker: "approvefy_recovery_feedfacecafebeef",
    });
    assert.ok(args.includes("--auth-host=scram-sha-256"));
    assert.ok(args.includes("--auth-local=scram-sha-256"));
    assert.ok(args.includes(`--pwfile=${pwFile}`));
    assert.ok(args.includes("password_encryption=scram-sha-256"));
    assert.equal(args.includes("-A"), false);
    assert.equal(args.some((a) => /trust/i.test(a)), false);
    assert.equal(args.join(" ").includes(secret), false);

    const strict = rehearsal.evaluateRecoveryHba(rehearsal.recoveryHbaConf());
    assert.deepEqual({ ok: strict.ok, ruleCount: strict.ruleCount, trustRules: strict.trustRules }, { ok: true, ruleCount: 1, trustRules: 0 });
    for (const extra of [
      "host all all 127.0.0.1/32 trust",
      "local all all trust",
      "host all all 0.0.0.0/0 scram-sha-256",
      "host all all ::1/128 scram-sha-256",
      "host all postgres 127.0.0.1/32 md5",
      "host all anon 127.0.0.1/32 scram-sha-256",
      "host replication all 127.0.0.1/32 scram-sha-256",
    ]) {
      assert.equal(rehearsal.evaluateRecoveryHba(`${rehearsal.recoveryHbaConf()}${extra}\n`).ok, false, extra);
    }
    assert.equal(rehearsal.evaluateRecoveryHba("# comments only\n").ok, false);

    assert.equal(rehearsal.pgpassLine("55439", secret), `127.0.0.1:55439:*:postgres:${secret}\n`);
    assert.equal(rehearsal.redactSecret(`prisma failed near ${secret}.`, secret), "prisma failed near [redacted].");

    const src = fs.readFileSync(path.join(repoRoot, "scripts", "db-backup", "run-isolated-recovery-rehearsal.cjs"), "utf8");
    assert.doesNotMatch(src, /"-A",\s*"trust"/);
    assert.doesNotMatch(src, /PGPASSWORD\s*[:=]\s*clusterPassword/);
  });

  test("loopback-only network isolation refuses non-loopback sockets", () => {
    const isolated = rehearsal.buildIsolatedRecoveryEnv();
    const probe = spawnSync(
      process.execPath,
      [
        "-e",
        "const net=require('net'); try { net.connect({host:'1.1.1.1', port:443}); process.exit(2);} catch (err) { process.exit(err.code==='APPROVEFY_RECOVERY_NETWORK_ISOLATED'?0:3);} ",
      ],
      { encoding: "utf8", env: isolated, timeout: 5000 }
    );
    assert.equal(probe.status, 0, probe.stderr || probe.stdout);
  });

  test("Windows junctions and reparse points cannot be used as recovery workspaces", () => {
    const parent = path.resolve(repoRoot, "..");
    const target = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-reparse-target-"));
    const link = path.join(parent, "_approvefy-rehearsal-20261220T101500Z-deadbeef");
    try {
      if (fs.existsSync(link)) fs.rmSync(link, { recursive: true, force: true });
      if (process.platform === "win32") {
        const created = spawnSync("cmd", ["/c", "mklink", "/J", link, target], { encoding: "utf8" });
        assert.equal(created.status, 0, created.stderr || created.stdout);
      } else {
        fs.symlinkSync(target, link);
      }
      assert.equal(workspace.isReparsePoint(link), true);
      const safety = workspace.assertSafeRecoveryRoot(link);
      assert.equal(safety.ok, false);
      const cleanup = workspace.cleanupRecoveryWorkspace(link);
      assert.equal(cleanup.ok, false);
      assert.equal(fs.existsSync(target), true);
    } finally {
      if (fs.existsSync(link)) {
        if (process.platform === "win32") spawnSync("cmd", ["/c", "rmdir", link], { encoding: "utf8" });
        else fs.unlinkSync(link);
      }
      fs.rmSync(target, { recursive: true, force: true });
    }
  });

  test("migration checksums tolerate only CRLF/LF differences, matching Prisma", () => {
    const local = rehearsal.localMigrationChecksums(repoRoot);
    assert.ok(local.length > 0);
    const sha = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");
    const migDir = path.join(repoRoot, "prisma", "migrations");
    const lf = (name) => fs.readFileSync(path.join(migDir, name, "migration.sql"), "utf8").replace(/\r\n/g, "\n");

    const exact = new Map(local.map((m) => [m.name, m.sha256]));
    assert.deepEqual(rehearsal.compareMigrationChecksums(local, exact), { mismatched: [], lineEndingOnly: 0 });

    const crlf = new Map(local.map((m) => [m.name, sha(lf(m.name).replace(/\n/g, "\r\n"))]));
    const crlfResult = rehearsal.compareMigrationChecksums(local, crlf);
    assert.deepEqual(crlfResult.mismatched, []);
    assert.equal(crlfResult.lineEndingOnly, local.filter((m) => crlf.get(m.name) !== m.sha256).length);

    const [first, second, third] = local;
    const tampered = new Map(exact);
    tampered.set(first.name, sha(`${lf(first.name)}\n-- edited after apply\n`));
    tampered.set(second.name, sha(`${lf(second.name)} `.replace(/\n/g, "\r\n")));
    tampered.delete(third.name);
    assert.deepEqual(rehearsal.compareMigrationChecksums(local, tampered).mismatched, [first.name, second.name, third.name]);

    const arbitrary = new Map(exact);
    arbitrary.set(first.name, "0".repeat(64));
    assert.deepEqual(rehearsal.compareMigrationChecksums(local, arbitrary).mismatched, [first.name]);
  });

  test("synthetic restore, migration, sanitization, RLS checks, interrupted cleanup, and staging preservation", () => {
    const before = stagingSnapshot();
    const parent = path.resolve(repoRoot, "..");
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-synth-fixture-"));
    const passphraseFile = writePassphrase(fixtureRoot);
    let source = null;
    try {
      source = createSourceCluster(fixtureRoot);
      const trustVerdict = rehearsal.verifyPasswordAuthenticationEnforced({
        psqlPath: tool("psql"),
        env: rehearsal.buildIsolatedRecoveryEnv(),
        port: SOURCE_PORT,
        tempDir: fixtureRoot,
        dataDir: source.dataDir,
      });
      assert.equal(trustVerdict.ok, false, "a trust-auth cluster must fail the SCRAM enforcement check");
      assert.equal(trustVerdict.unauthenticatedRejected, false);
      assert.ok(trustVerdict.trustRules > 0);
      const sourceDb = "approvefy_disposable_source_20261220";
      assert.equal(psql(SOURCE_PORT, "postgres", `CREATE DATABASE "${sourceDb}";`).status, 0);

      const prismaEnv = rehearsal.buildIsolatedRecoveryEnv({
        DATABASE_URL: `postgresql://postgres@127.0.0.1:${SOURCE_PORT}/${sourceDb}`,
        DIRECT_URL: `postgresql://postgres@127.0.0.1:${SOURCE_PORT}/${sourceDb}`,
        APPROVEFY_ALLOW_DB_MIGRATE: "1",
      });
      const prismaEntry = path.join(repoRoot, "node_modules", "prisma", "build", "index.js");
      const migrated = run(process.execPath, [prismaEntry, "migrate", "deploy"], { cwd: repoRoot, env: prismaEnv });
      assert.equal(migrated.status, 0, migrated.stderr || migrated.stdout);
      const [crlfMigration] = rehearsal.localMigrationChecksums(repoRoot);
      assert.equal(psql(SOURCE_PORT, sourceDb, `
        UPDATE public."_prisma_migrations" SET checksum = '${crlfMigration.lineEndingChecksums[1]}'
        WHERE migration_name = '${crlfMigration.name}';
      `).status, 0);

      assert.equal(psql(SOURCE_PORT, sourceDb, `
        INSERT INTO public."AppSettings" ("id","shop","defaultLanguage","languageOptions","merchantPlan","createdAt","updatedAt")
        VALUES ('synth-settings','merchant-synth.myshopify.com','en','["en"]'::jsonb,'standard',NOW(),NOW());
        INSERT INTO public."FormConfig" ("id","shop","name","formType","fields","isDefault","enabled","showProgressBar","customerTags","createdAt","updatedAt")
        VALUES ('synth-form','merchant-synth.myshopify.com','Synth Form','wholesale','[]'::jsonb,true,true,true,'[]'::jsonb,NOW(),NOW());
        INSERT INTO public."Registration" ("id","shop","customerId","email","firstName","lastName","company","status","customData","createdAt","updatedAt")
        VALUES ('synth-reg-1','merchant-synth.myshopify.com','gid://shopify/Customer/1','buyer@synth.invalid','Synth','Buyer','Synth Co','pending','{}'::jsonb,NOW(),NOW());
        INSERT INTO public."Session" ("id","shop","state","isOnline","accessToken")
        VALUES ('synth-session','merchant-synth.myshopify.com','offline',false,'synthetic-session-token');
      `).status, 0);

      const dumpPlain = path.join(fixtureRoot, "synthetic.dump");
      const dumped = run(tool("pg_dump"), [
        "-h", "127.0.0.1", "-p", SOURCE_PORT, "-U", "postgres", "-d", sourceDb,
        "--format=custom", "--no-owner", "--no-acl", "--schema=public", "--file", dumpPlain,
      ]);
      assert.equal(dumped.status, 0, dumped.stderr || dumped.stdout);

      const metadata = {
        public_tables: [
          { table_name: "Registration", rowsecurity: false },
          { table_name: "Session", rowsecurity: false },
          { table_name: "FlowOutbox", rowsecurity: false },
        ],
        public_grants: [],
        public_policies: [],
        registration_file_count: 0,
      };
      const metaPlain = path.join(fixtureRoot, "metadata.json");
      fs.writeFileSync(metaPlain, JSON.stringify(metadata));

      const dumpEnc = `${dumpPlain}.afyenc`;
      const metaEnc = `${metaPlain}.afyenc`;
      cryptoArchive.encryptFileAuthenticated(dumpPlain, dumpEnc, SYNTHETIC_PASSPHRASE);
      cryptoArchive.encryptFileAuthenticated(metaPlain, metaEnc, SYNTHETIC_PASSPHRASE);
      fs.rmSync(dumpPlain, { force: true });
      fs.rmSync(metaPlain, { force: true });

      const stamp = "20261220T121500Z";
      const suffix = "a1b2c3d4";
      const dumpChecksum = cryptoArchive.sha256File(dumpEnc);
      const metaChecksum = cryptoArchive.sha256File(metaEnc);
      const report = rehearsal.runIsolatedRecoveryRehearsal({
        argv: [
          "--execute",
          "--synthetic-fixture",
          "--confirm-isolated-recovery-rehearsal",
          "--backup-id=synthetic-backup-20261220",
          "--authorized-backup-id=synthetic-backup-20261220",
          `--backup-file=${dumpEnc}`,
          `--backup-checksum=${dumpChecksum}`,
          `--authorized-backup-checksum=${dumpChecksum}`,
          `--metadata-file=${metaEnc}`,
          `--metadata-checksum=${metaChecksum}`,
        ],
        env: rehearsal.buildIsolatedRecoveryEnv({
          APPROVEFY_BACKUP_PASSPHRASE_FILE: passphraseFile,
        }),
        encryptionVerifier: allowSyntheticEncryption,
        allowTestOnlyEncryptionVerifier: true,
        parentDir: parent,
        stamp,
        suffix,
        database: `approvefy_disposable_rehearsal_${stamp}_${suffix}`,
        marker: "approvefy_recovery_feedfacecafebeef",
        port: RECOVERY_PORT,
        storageManifest: { registration_file_count: 0 },
      });
      assert.equal(report.ok, true, (report.errors || []).join("; "));
      assert.equal(report.migrations.applied, report.migrations.local);
      assert.equal(report.migrations.lineEndingOnlyChecksums, 1);
      assert.deepEqual(report.authentication, {
        method: "scram-sha-256",
        unauthenticatedRejected: true,
        wrongPasswordRejected: true,
        trustRules: 0,
        activeRules: 1,
        liveRulesAllScram: true,
        passwordStoredAsScram: true,
        ok: true,
      });
      assert.doesNotMatch(JSON.stringify(report), /[0-9a-f]{64}/);
      assert.equal(report.cleanup.ok, true);
      assert.equal(report.cleanup.secureErasure, false);
      assert.equal(report.cleanup.portReleased, true);
      assert.equal(fs.existsSync(path.join(parent, `_approvefy-rehearsal-${stamp}-${suffix}`)), false);

      const interrupted = rehearsal.runIsolatedRecoveryRehearsal({
        argv: [
          "--execute",
          "--synthetic-fixture",
          "--confirm-isolated-recovery-rehearsal",
          "--backup-id=synthetic-backup-20261220",
          "--authorized-backup-id=synthetic-backup-20261220",
          `--backup-file=${dumpEnc}`,
          `--backup-checksum=${dumpChecksum}`,
          `--authorized-backup-checksum=${dumpChecksum}`,
          `--metadata-file=${metaEnc}`,
          `--metadata-checksum=${metaChecksum}`,
        ],
        env: rehearsal.buildIsolatedRecoveryEnv({
          APPROVEFY_BACKUP_PASSPHRASE_FILE: passphraseFile,
        }),
        encryptionVerifier: allowSyntheticEncryption,
        allowTestOnlyEncryptionVerifier: true,
        interruptAfterDecrypt: true,
        parentDir: parent,
        stamp: "20261220T121600Z",
        suffix: "b2c3d4e5",
        database: "approvefy_disposable_rehearsal_20261220T121600Z_b2c3d4e5",
        marker: "approvefy_recovery_feedfacecafebe01",
        port: RECOVERY_PORT,
      });
      assert.equal(interrupted.ok, false);
      assert.equal(interrupted.cleanup.ok, true);
      assert.equal(interrupted.cleanup.portReleased, true);
      assert.equal(fs.existsSync(path.join(parent, "_approvefy-rehearsal-20261220T121600Z-b2c3d4e5")), false);
      assert.notEqual(run(tool("pg_isready"), ["-h", "127.0.0.1", "-p", RECOVERY_PORT]).status, 0);

      const after = stagingSnapshot();
      assert.equal(after.reachable, before.reachable);
      if (before.reachable) assert.equal(after.marker, before.marker);
    } finally {
      if (source) stopCluster(source.dataDir, SOURCE_PORT);
      rmRetry(fixtureRoot);
    }
  });

  test("FlowOutbox additive security proposal preserves Prisma owner access and blocks restricted roles", () => {
    const before = stagingSnapshot();
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-flowoutbox-proposal-"));
    let source = null;
    try {
      source = createSourceCluster(fixtureRoot);
      const db = "approvefy_disposable_flow_20261220";
      assert.equal(psql(SOURCE_PORT, "postgres", `CREATE DATABASE "${db}";`).status, 0);
      const prismaEnv = rehearsal.buildIsolatedRecoveryEnv({
        DATABASE_URL: `postgresql://postgres@127.0.0.1:${SOURCE_PORT}/${db}`,
        DIRECT_URL: `postgresql://postgres@127.0.0.1:${SOURCE_PORT}/${db}`,
        APPROVEFY_ALLOW_DB_MIGRATE: "1",
      });
      const prismaEntry = path.join(repoRoot, "node_modules", "prisma", "build", "index.js");
      const migrated = run(process.execPath, [prismaEntry, "migrate", "deploy"], { cwd: repoRoot, env: prismaEnv });
      assert.equal(migrated.status, 0, migrated.stderr || migrated.stdout);

      assert.equal(psql(SOURCE_PORT, db, `CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;`).status, 0);
      const beforeRls = psql(SOURCE_PORT, db, `SELECT relrowsecurity::text FROM pg_class WHERE relname = 'FlowOutbox';`);
      assert.equal(beforeRls.stdout.trim(), "false");

      const applied = psql(SOURCE_PORT, db, FLOWOUTBOX_PROPOSAL_SQL);
      assert.equal(applied.status, 0, applied.stderr || applied.stdout);
      const afterRls = psql(SOURCE_PORT, db, `SELECT relrowsecurity::text || '|' || relforcerowsecurity::text FROM pg_class WHERE relname = 'FlowOutbox';`);
      assert.equal(afterRls.stdout.trim(), "true|false");

      assert.equal(
        psql(SOURCE_PORT, db, `SELECT has_table_privilege('anon', 'public."FlowOutbox"', 'SELECT')::text || '|' || has_table_privilege('authenticated', 'public."FlowOutbox"', 'SELECT')::text || '|' || has_table_privilege('service_role', 'public."FlowOutbox"', 'SELECT')::text || '|' || (SELECT rolbypassrls::text FROM pg_roles WHERE rolname = 'service_role');`).stdout.trim(),
        "false|false|false|true"
      );

      assert.equal(psql(SOURCE_PORT, db, `
        INSERT INTO public."AppSettings" ("id","shop","defaultLanguage","languageOptions","merchantPlan","createdAt","updatedAt")
        VALUES ('flow-settings','merchant-flow.myshopify.com','en','["en"]'::jsonb,'standard',NOW(),NOW());
        INSERT INTO public."Registration" ("id","shop","email","firstName","lastName","status","createdAt","updatedAt")
        VALUES ('flow-reg-1','merchant-flow.myshopify.com','buyer@flow.invalid','Flow','Buyer','pending',NOW(),NOW());
        INSERT INTO public."FlowOutbox" ("id","shop","registrationId","eventId","kind","transitionKey","lifecycleSeq","handle","payload","status","nextAttemptAt","createdAt","updatedAt")
        VALUES ('flow-outbox-1','merchant-flow.myshopify.com','flow-reg-1','flow_submitted_flow-reg-1_s1','submitted','none_pending',1,'approvefy-registration-submitted','{"Event ID":"flow_submitted_flow-reg-1_s1"}'::jsonb,'queued',NOW(),NOW(),NOW());
      `).status, 0);

      const ownerCount = psql(SOURCE_PORT, db, `SELECT count(*) FROM public."FlowOutbox";`);
      assert.equal(ownerCount.stdout.trim(), "1");
      const dup = psql(SOURCE_PORT, db, `
        INSERT INTO public."FlowOutbox" ("id","shop","registrationId","eventId","kind","transitionKey","lifecycleSeq","handle","payload","status","nextAttemptAt","createdAt","updatedAt")
        VALUES ('flow-outbox-2','merchant-flow.myshopify.com','flow-reg-1','flow_submitted_flow-reg-1_s1','submitted','none_pending',1,'approvefy-registration-submitted','{}'::jsonb,'queued',NOW(),NOW(),NOW());
      `);
      assert.notEqual(dup.status, 0, "idempotent unique event id must still reject duplicates");

      const tracked = fs.readdirSync(path.join(repoRoot, "prisma", "migrations")).filter((n) => fs.statSync(path.join(repoRoot, "prisma", "migrations", n)).isDirectory());
      assert.equal(tracked.length, 36);
      assert.equal(tracked.includes("20261206163000_phase04c_flow_outbox"), true);

      const after = stagingSnapshot();
      if (before.reachable) assert.equal(after.marker, before.marker);
    } finally {
      if (source) stopCluster(source.dataDir, SOURCE_PORT);
      rmRetry(fixtureRoot);
      run(tool("pg_isready"), ["-h", "127.0.0.1", "-p", SOURCE_PORT]);
    }
  });

  test("occupied recovery ports are refused before a cluster is started", () => {
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-occupied-port-"));
    let source = null;
    try {
      const dataDir = path.join(fixtureRoot, "occupied-pgdata");
      const logFile = path.join(fixtureRoot, "occupied.log");
      const init = run(tool("initdb"), ["-D", dataDir, "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
      assert.equal(init.status, 0, init.stderr || init.stdout);
      workspace.confineClusterUnixSockets(dataDir);
      const start = spawnSync(tool("pg_ctl"), ["-D", dataDir, "-l", logFile, "-o", `-h 127.0.0.1 -p ${RECOVERY_PORT}`, "start"], {
        encoding: "utf8",
        stdio: "ignore",
      });
      const occupiedLog = readClusterLog(logFile);
      assert.equal(start.status, 0, occupiedLog ? `occupied-port fixture failed to start\n${occupiedLog}` : "occupied-port fixture failed to start");
      waitReady(RECOVERY_PORT);
      source = { dataDir };
      assert.throws(() => rehearsal.assertRecoveryPortFreeSync(RECOVERY_PORT), /occupied/);
    } finally {
      if (source) stopCluster(source.dataDir, RECOVERY_PORT);
      rmRetry(fixtureRoot);
    }
  });

  test("staging identity module remains unchanged in its staging-port contract", () => {
    assert.equal(stagingIdentity.STAGING_MARKER_VALUE, "approvefy_isolated_staging_v1");
    const verdict = stagingIdentity.verifyStagingClientEndpoint(
      "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging",
      "55433"
    );
    assert.equal(verdict.ok, true);
  });
});
