import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const identity = require(path.join(repoRoot, "scripts", "staging", "staging-db-identity.cjs"));
const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const runner = require(path.join(repoRoot, "scripts", "staging", "run-staging-prisma.cjs"));
const { resolvePgToolBinary } = require(path.join(repoRoot, "scripts", "db-backup", "backup-guard.cjs"));

const SETUP_SCRIPT = path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs");
const STAGING_DB = "approvefy_v2_staging";
const PORT = String(staging.STAGING_PORT);
const MARKER = identity.STAGING_MARKER_VALUE;
const PROD_LIKE_URL = "postgresql://postgres@db.yxdupqvjaubmqrolppkx.supabase.co:5432/postgres";

function psqlQuery(sql) {
  const psql = resolvePgToolBinary("psql").binaryPath;
  if (!psql) return { ok: false };
  const r = spawnSync(
    psql,
    ["-h", "127.0.0.1", "-p", PORT, "-U", "postgres", "-d", STAGING_DB, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql],
    { encoding: "utf8", env: { ...process.env, PGCONNECT_TIMEOUT: "5" } }
  );
  return r.status === 0 ? { ok: true, out: r.stdout.trim() } : { ok: false };
}

function stagingReachable() {
  return psqlQuery("SELECT 1").ok;
}

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  if (!("APPROVEFY_STAGING_PG_CONTAINER_PORT" in extra)) delete env.APPROVEFY_STAGING_PG_CONTAINER_PORT;
  return env;
}

describe("Phase 2.2.1 — staging server identity (client endpoint vs internal server port + provisioned marker)", () => {
  test("native staging server reporting the client port and provisioned marker is accepted without any declaration", () => {
    const v = identity.verifyStagingServerIdentity({
      actual: `${STAGING_DB}|${PORT}|false|${MARKER}`,
      expectedDb: STAGING_DB,
      clientPort: PORT,
      env: {},
    });
    assert.equal(v.ok, true);
    assert.equal(v.containerMapped, false);
  });

  test("Docker internal port 5432 is rejected unless explicitly declared", () => {
    const v = identity.verifyStagingServerIdentity({
      actual: `${STAGING_DB}|5432|false|${MARKER}`,
      expectedDb: STAGING_DB,
      clientPort: PORT,
      env: {},
    });
    assert.equal(v.ok, false);
    assert.match(v.error, /Unexpected staging DB identity: approvefy_v2_staging@5432/);
  });

  test("Docker internal port 5432 is accepted when APPROVEFY_STAGING_PG_CONTAINER_PORT=5432 and marker matches", () => {
    const v = identity.verifyStagingServerIdentity({
      actual: `${STAGING_DB}|5432|false|${MARKER}`,
      expectedDb: STAGING_DB,
      clientPort: PORT,
      env: { APPROVEFY_STAGING_PG_CONTAINER_PORT: "5432" },
    });
    assert.equal(v.ok, true);
    assert.equal(v.serverPort, "5432");
    assert.equal(v.containerMapped, true);
  });

  test("another PostgreSQL server with matching host, port, and database name is rejected without the provisioned marker", () => {
    const scenarios = [
      [{}, [PORT]],
      [{ APPROVEFY_STAGING_PG_CONTAINER_PORT: "5432" }, [PORT, "5432"]],
    ];
    for (const [env, ports] of scenarios) {
      for (const port of ports) {
        for (const badMarker of ["", "unprovisioned", "other_cluster", "true"]) {
          const v = identity.verifyStagingServerIdentity({
            actual: `${STAGING_DB}|${port}|false|${badMarker}`,
            expectedDb: STAGING_DB,
            clientPort: PORT,
            env,
          });
          assert.equal(v.ok, false, `marker "${badMarker}" on port ${port} must be rejected`);
          assert.match(v.error, /missing or invalid provisioned staging instance marker/);
        }
      }
    }
  });

  test("legacy 3-field identity output without the provisioned marker field is rejected", () => {
    const v = identity.verifyStagingServerIdentity({
      actual: `${STAGING_DB}|${PORT}|false`,
      expectedDb: STAGING_DB,
      clientPort: PORT,
      env: {},
    });
    assert.equal(v.ok, false);
  });

  test("IDENTITY_SQL enforces on-disk pg_file_settings marker rather than session GUC alone", () => {
    assert.match(identity.IDENTITY_SQL, /FROM pg_file_settings/);
    assert.match(identity.IDENTITY_SQL, /AND applied/);
    assert.match(identity.IDENTITY_SQL, new RegExp(identity.STAGING_MARKER_GUC.replace(".", "\\.")));
  });

  test("declared container port does not accept other server ports (e.g. 6543 pooler)", () => {
    const v = identity.verifyStagingServerIdentity({
      actual: `${STAGING_DB}|6543|false|${MARKER}`,
      expectedDb: STAGING_DB,
      clientPort: PORT,
      env: { APPROVEFY_STAGING_PG_CONTAINER_PORT: "5432" },
    });
    assert.equal(v.ok, false);
  });

  test("database name mismatch is rejected even with a declared container port and valid marker", () => {
    const v = identity.verifyStagingServerIdentity({
      actual: `postgres|5432|false|${MARKER}`,
      expectedDb: STAGING_DB,
      clientPort: PORT,
      env: { APPROVEFY_STAGING_PG_CONTAINER_PORT: "5432" },
    });
    assert.equal(v.ok, false);
  });

  test("Supabase-managed schemas or roles on the server are rejected even if marker matches", () => {
    for (const env of [{}, { APPROVEFY_STAGING_PG_CONTAINER_PORT: "5432" }]) {
      for (const port of [PORT, "5432"]) {
        const v = identity.verifyStagingServerIdentity({
          actual: `${STAGING_DB}|${port}|true|${MARKER}`,
          expectedDb: STAGING_DB,
          clientPort: PORT,
          env,
        });
        assert.equal(v.ok, false);
      }
    }
  });

  test("malformed identity output and invalid container port declarations fail closed", () => {
    assert.equal(
      identity.verifyStagingServerIdentity({ actual: `${STAGING_DB}@${PORT}`, expectedDb: STAGING_DB, clientPort: PORT, env: {} }).ok,
      false
    );
    assert.equal(
      identity.verifyStagingServerIdentity({ actual: "", expectedDb: STAGING_DB, clientPort: PORT, env: {} }).ok,
      false
    );
    for (const bad of ["abc", "0", "70000", "5432,6543", "*", "-1"]) {
      const v = identity.verifyStagingServerIdentity({
        actual: `${STAGING_DB}|5432|false|${MARKER}`,
        expectedDb: STAGING_DB,
        clientPort: PORT,
        env: { APPROVEFY_STAGING_PG_CONTAINER_PORT: bad },
      });
      assert.equal(v.ok, false, `container port "${bad}" must be rejected`);
    }
  });
});

describe("Phase 2.2.1 — staging client endpoint pinning", () => {
  test("only 127.0.0.1 on the staging port is accepted as a client endpoint", () => {
    assert.equal(identity.verifyStagingClientEndpoint(staging.STAGING_DB_URL, PORT).ok, true);
    for (const url of [
      PROD_LIKE_URL,
      "postgresql://postgres@127.0.0.1:5432/approvefy_v2_staging",
      "postgresql://postgres@127.0.0.1:6543/approvefy_v2_staging",
      "postgresql://postgres@localhost:55433/approvefy_v2_staging",
      "postgresql://postgres@10.0.0.5:55433/approvefy_v2_staging",
      "postgresql://postgres@host.docker.internal:55433/approvefy_v2_staging",
      "postgresql://postgres@127.0.0.1/approvefy_v2_staging",
      "mysql://root@127.0.0.1:55433/approvefy_v2_staging",
      "postgresql://postgres@127.0.0.1:55433/bad;db",
      "not a url",
    ]) {
      assert.equal(identity.verifyStagingClientEndpoint(url, PORT).ok, false, `must reject ${url}`);
    }
  });

  test("container-port declaration never widens the client endpoint", () => {
    const env = { APPROVEFY_STAGING_PG_CONTAINER_PORT: "5432" };
    assert.equal(identity.resolveAcceptedServerPorts(env, PORT).ok, true);
    assert.equal(
      identity.verifyStagingClientEndpoint("postgresql://postgres@127.0.0.1:5432/approvefy_v2_staging", PORT).ok,
      false
    );
  });
});

describe("Phase 2.2.1 — run-staging-prisma refuses production and unauthorized targets before any connection", () => {
  const cases = [
    ["production Supabase direct host", PROD_LIKE_URL],
    ["production Supabase pooler", "postgresql://postgres.yxdupqvjaubmqrolppkx@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"],
    ["loopback on non-staging port", "postgresql://postgres@127.0.0.1:5432/approvefy_v2_staging"],
    ["remote host on staging port", "postgresql://postgres@db.example.com:55433/approvefy_v2_staging"],
  ];
  for (const [label, url] of cases) {
    for (const containerPort of [undefined, "5432"]) {
      test(`${label} is refused (container port ${containerPort ?? "unset"})`, () => {
        const prev = process.env.APPROVEFY_STAGING_PG_CONTAINER_PORT;
        if (containerPort) process.env.APPROVEFY_STAGING_PG_CONTAINER_PORT = containerPort;
        else delete process.env.APPROVEFY_STAGING_PG_CONTAINER_PORT;
        try {
          const env = runner.buildIsolatedStagingEnv({ DATABASE_URL: url });
          env.DIRECT_URL = url;
          assert.throws(() => runner.assertStagingTargetSafe(env), /Refusing|safety guard/i);
        } finally {
          if (prev === undefined) delete process.env.APPROVEFY_STAGING_PG_CONTAINER_PORT;
          else process.env.APPROVEFY_STAGING_PG_CONTAINER_PORT = prev;
        }
      });
    }
  }

  test("shadow database endpoint is pinned independently of the target", () => {
    const env = runner.buildIsolatedStagingEnv({
      SHADOW_DATABASE_URL: "postgresql://postgres@127.0.0.1:5432/approvefy_v2_shadow",
    });
    assert.throws(() => runner.assertStagingTargetSafe(env), /SHADOW_DATABASE_URL|Refusing|safety guard/i);
  });
});

describe("Phase 2.2.1 — synthetic tenant fixture", () => {
  test("seed SQL is synthetic-only and idempotent", () => {
    const sql = staging.SYNTHETIC_TENANT_SEED_SQL;
    const inserts = sql.match(/INSERT INTO/g) || [];
    const conflicts = sql.match(/ON CONFLICT \([^)]+\) DO NOTHING/g) || [];
    assert.ok(inserts.length >= 3);
    assert.equal(conflicts.length, inserts.length, "every INSERT must be ON CONFLICT DO NOTHING");
    assert.doesNotMatch(sql, /"Session"|"SmtpSettings"|accessToken|passwordEncrypted|UPDATE |DELETE |TRUNCATE|DROP /i);
    const shops = new Set(sql.match(/[a-z0-9-]+\.myshopify\.com/g));
    assert.deepEqual([...shops].sort(), ["merchant-alpha.myshopify.com", "merchant-beta.myshopify.com"]);
    for (const email of sql.match(/[a-z0-9._-]+@[a-z0-9.-]+/gi) || []) {
      assert.match(email, /\.invalid$/, `seed email ${email} must use the reserved .invalid TLD`);
    }
  });

  test("CI workflow provisions the exact staging instance marker via POSTGRES_INITDB_ARGS and seeds before security suites", () => {
    const ciYaml = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
    assert.match(
      ciYaml,
      new RegExp(`POSTGRES_INITDB_ARGS:\\s*"-c ${identity.STAGING_MARKER_GUC.replace(".", "\\.")}=${MARKER}"`),
      "ci.yml services.postgres must provision the staging instance marker via initdb -c"
    );
    assert.match(ciYaml, /APPROVEFY_STAGING_PG_CONTAINER_PORT:\s*"5432"/);
    assert.match(ciYaml, /net\.ipv4\.ip_local_reserved_ports=55433,55439,55440/);
    assert.match(ciYaml, /postgresql-17/);
    assert.match(ciYaml, /APPROVEFY_PG_BIN_DIR=\/usr\/lib\/postgresql\/17\/bin/);
    assert.match(ciYaml, /cargo build --manifest-path extensions\/checkout-validation\/Cargo.toml --target wasm32-unknown-unknown --release --locked/);
    assert.match(ciYaml, /shopify-function-trampoline-x86_64-linux-v2\.0\.1\.gz/);
    assert.match(ciYaml, /function-runner-x86_64-linux-v9\.2\.4\.gz/);
    assert.match(ciYaml, /FUNCTION_RUNNER_BIN=/);
    assert.match(ciYaml, /node --test --test-concurrency=1/);
    assert.match(ciYaml, /node --test --test-concurrency=1 "tests\/\*\*\/\*\.test\.mjs"/);
    const migrateIdx = ciYaml.indexOf("npx prisma migrate deploy");
    const seedIdx = ciYaml.indexOf("node scripts/staging/setup-local-staging.cjs --seed-only");
    const secIdx = ciYaml.indexOf("tests/security/phase03b-security-remediation.test.mjs");
    assert.ok(migrateIdx > 0 && seedIdx > migrateIdx && secIdx > seedIdx, "seed step must run after migrate deploy and before phase03b");
  });

  test("--seed-only refuses an invalid container-port declaration without writing", () => {
    const r = spawnSync(process.execPath, [SETUP_SCRIPT, "--seed-only"], {
      cwd: repoRoot,
      encoding: "utf8",
      env: cleanEnv({ APPROVEFY_STAGING_PG_CONTAINER_PORT: "not-a-port" }),
    });
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.stdout, /STAGING_SYNTHETIC_TENANTS=/);
  });

  test("--seed-only is idempotent against a live staging server and creates both tenants", (t) => {
    if (!stagingReachable()) {
      t.skip("Staging PostgreSQL is not reachable on 127.0.0.1:" + PORT);
      return;
    }
    const countSql =
      "SELECT (SELECT count(*) FROM public.\"Registration\" WHERE shop='merchant-alpha.myshopify.com') || ',' || " +
      "(SELECT count(*) FROM public.\"Registration\" WHERE shop='merchant-beta.myshopify.com') || ',' || " +
      "(SELECT count(*) FROM public.\"AppSettings\" WHERE shop IN ('merchant-alpha.myshopify.com','merchant-beta.myshopify.com'))";

    // Native local staging reports server port 55433. Docker-published CI Postgres reports
    // inet_server_port()=5432 and is accepted only when the workflow declaration is preserved.
    const declaredContainerPort = process.env.APPROVEFY_STAGING_PG_CONTAINER_PORT;
    const run = () =>
      spawnSync(process.execPath, [SETUP_SCRIPT, "--seed-only"], {
        cwd: repoRoot,
        encoding: "utf8",
        env: cleanEnv(
          declaredContainerPort
            ? { APPROVEFY_STAGING_PG_CONTAINER_PORT: declaredContainerPort }
            : {}
        ),
      });

    const first = run();
    assert.equal(first.status, 0, first.stderr || first.stdout);
    assert.match(first.stdout, /STAGING_SYNTHETIC_TENANTS=2/);
    const afterFirst = psqlQuery(countSql);
    assert.equal(afterFirst.ok, true);

    const second = run();
    assert.equal(second.status, 0, second.stderr || second.stdout);
    const afterSecond = psqlQuery(countSql);
    assert.equal(afterSecond.out, afterFirst.out, "second seed must not change row counts");

    const [alpha, beta, settings] = afterSecond.out.split(",").map(Number);
    assert.ok(alpha >= 1 && beta >= 1);
    assert.equal(settings, 2);

    // Confirm on-disk pg_file_settings marker is active and client PGOPTIONS spoofing cannot override it
    const fileMarker = psqlQuery(
      `SELECT setting || ':' || applied::text FROM pg_file_settings WHERE name='${identity.STAGING_MARKER_GUC}' ORDER BY seqno DESC LIMIT 1`
    );
    assert.equal(fileMarker.ok, true);
    assert.equal(fileMarker.out, `${MARKER}:true`);

    assert.throws(
      () =>
        identity.assertLiveStagingIdentity({
          psqlPath: resolvePgToolBinary("psql").binaryPath,
          database: "nonexistent_db_999999",
          stagingPort: PORT,
          env: { PGOPTIONS: `-c ${identity.STAGING_MARKER_GUC}=${MARKER}` },
        }),
      /Staging DB identity check failed/
    );
  });
});
