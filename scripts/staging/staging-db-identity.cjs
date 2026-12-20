"use strict";

/**
 * Fail-closed identity verification for the isolated staging PostgreSQL instance.
 *
 * The client endpoint (what DATABASE_URL points at) and the server's internal listening
 * port (what `inet_server_port()` reports) are distinct values:
 * - Native local PostgreSQL (`setup-local-staging.cjs`): client 127.0.0.1:55433, server port 55433.
 * - Docker-published PostgreSQL (GitHub Actions `-p 127.0.0.1:55433:5432`): client
 *   127.0.0.1:55433, server port 5432.
 *
 * The client endpoint is always pinned to loopback + the staging port. A differing internal
 * server port is accepted ONLY when explicitly declared via APPROVEFY_STAGING_PG_CONTAINER_PORT,
 * and the live server must additionally carry no Supabase-managed schemas or roles and must
 * expose the provisioned postgresql.conf marker. The marker is an accidental-target safety
 * guard, not cryptographic server authentication.
 */

const { spawnSync } = require("node:child_process");

const STAGING_CLIENT_HOST = "127.0.0.1";
const CONTAINER_PORT_ENV = "APPROVEFY_STAGING_PG_CONTAINER_PORT";
const STAGING_MARKER_GUC = "approvefy.staging_instance_marker";
const STAGING_MARKER_VALUE = "approvefy_isolated_staging_v1";

const FILE_MARKER_EXPR =
  `COALESCE((SELECT setting FROM pg_file_settings ` +
  `WHERE name = '${STAGING_MARKER_GUC}' AND applied ORDER BY seqno DESC LIMIT 1), '')`;

const IDENTITY_SQL =
  "SELECT current_database() || '|' || inet_server_port()::text || '|' || " +
  "(to_regnamespace('auth') IS NOT NULL OR to_regnamespace('storage') IS NOT NULL OR " +
  "EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('supabase_admin','supabase_storage_admin','supabase_auth_admin')))::text || '|' || " +
  `CASE WHEN COALESCE(current_setting('${STAGING_MARKER_GUC}', true), '') = '${STAGING_MARKER_VALUE}' ` +
  `AND ${FILE_MARKER_EXPR} = '${STAGING_MARKER_VALUE}' ` +
  `THEN '${STAGING_MARKER_VALUE}' ELSE ${FILE_MARKER_EXPR} END;`;

function parsePort(raw) {
  const s = String(raw ?? "").trim();
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 65535 ? String(n) : null;
}

/**
 * Returns the set of internal server ports accepted for the configured client port.
 * @param {Record<string, string | undefined>} env
 * @param {string | number} clientPort
 * @returns {{ ok: true, ports: Set<string> } | { ok: false, error: string }}
 */
function resolveAcceptedServerPorts(env, clientPort) {
  const client = parsePort(clientPort);
  if (!client) return { ok: false, error: `Invalid staging client port "${clientPort}".` };
  const ports = new Set([client]);
  const declaredRaw = (env[CONTAINER_PORT_ENV] || "").trim();
  if (declaredRaw) {
    const declared = parsePort(declaredRaw);
    if (!declared) {
      return { ok: false, error: `${CONTAINER_PORT_ENV} must be a TCP port between 1 and 65535.` };
    }
    ports.add(declared);
  }
  return { ok: true, ports };
}

/**
 * Validates the configured client endpoint: loopback host + exact staging port.
 * @param {string} rawUrl
 * @param {string | number} stagingPort
 * @returns {{ ok: true, database: string } | { ok: false, error: string }}
 */
function verifyStagingClientEndpoint(rawUrl, stagingPort) {
  let u;
  try {
    u = new URL(String(rawUrl || ""));
  } catch {
    return { ok: false, error: "Staging database URL is not a valid URL." };
  }
  if (!/^postgres(ql)?:$/i.test(u.protocol)) {
    return { ok: false, error: `Unsupported staging database protocol "${u.protocol}".` };
  }
  if (u.hostname !== STAGING_CLIENT_HOST || u.port !== String(stagingPort)) {
    return { ok: false, error: `Refusing non-staging database endpoint: ${u.hostname}:${u.port || "<default>"}` };
  }
  const database = u.pathname.replace(/^\//, "");
  if (!/^[a-zA-Z0-9_]+$/.test(database)) {
    return { ok: false, error: "Staging database name must be a plain identifier." };
  }
  return { ok: true, database };
}

/**
 * Validates the raw `IDENTITY_SQL` output reported by the live server.
 * @param {{ actual: string, expectedDb: string, clientPort: string | number, env: Record<string, string | undefined> }} args
 * @returns {{ ok: true, serverPort: string, containerMapped: boolean } | { ok: false, error: string }}
 */
function verifyStagingServerIdentity({ actual, expectedDb, clientPort, env }) {
  const accepted = resolveAcceptedServerPorts(env, clientPort);
  if (!accepted.ok) return accepted;
  const parts = String(actual || "").trim().split("|");
  if (parts.length !== 4) {
    return { ok: false, error: `Unexpected staging DB identity output: ${String(actual || "").trim()}` };
  }
  const [db, serverPort, supabaseManaged, instanceMarker] = parts;
  if (db !== expectedDb) {
    return { ok: false, error: `Unexpected staging DB identity: ${db}@${serverPort}` };
  }
  if (!accepted.ports.has(serverPort)) {
    return {
      ok: false,
      error:
        `Unexpected staging DB identity: ${db}@${serverPort} (accepted server ports: ` +
        `${[...accepted.ports].join(", ")}; declare ${CONTAINER_PORT_ENV} only for a Docker-published staging server)`,
    };
  }
  if (supabaseManaged !== "false") {
    return { ok: false, error: "Refusing staging target: Supabase-managed schemas or roles detected." };
  }
  if (instanceMarker !== STAGING_MARKER_VALUE) {
    return {
      ok: false,
      error:
        `Refusing staging target: missing or invalid provisioned staging instance marker ` +
        `(expected postgresql.conf ${STAGING_MARKER_GUC}=${STAGING_MARKER_VALUE}).`,
    };
  }
  return { ok: true, serverPort, containerMapped: serverPort !== String(clientPort) };
}

/**
 * Queries the live server through the pinned loopback endpoint and verifies its identity.
 * Throws on any mismatch.
 */
function assertLiveStagingIdentity({ psqlPath, database, stagingPort, env }) {
  if (!psqlPath) throw new Error("Local psql binary not found.");
  const psqlEnv = { ...env };
  delete psqlEnv.PGOPTIONS;
  const check = spawnSync(
    psqlPath,
    [
      "-X",
      "-h",
      STAGING_CLIENT_HOST,
      "-p",
      String(stagingPort),
      "-U",
      "postgres",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "-t",
      "-A",
      "-c",
      IDENTITY_SQL,
    ],
    { encoding: "utf8", env: psqlEnv }
  );
  if (check.status !== 0) {
    throw new Error(`Staging DB identity check failed: ${check.stderr || check.stdout}`);
  }
  const verdict = verifyStagingServerIdentity({
    actual: check.stdout,
    expectedDb: database,
    clientPort: stagingPort,
    env,
  });
  if (!verdict.ok) throw new Error(verdict.error);
  return verdict;
}

module.exports = {
  STAGING_CLIENT_HOST,
  CONTAINER_PORT_ENV,
  STAGING_MARKER_GUC,
  STAGING_MARKER_VALUE,
  IDENTITY_SQL,
  resolveAcceptedServerPorts,
  verifyStagingClientEndpoint,
  verifyStagingServerIdentity,
  assertLiveStagingIdentity,
};
