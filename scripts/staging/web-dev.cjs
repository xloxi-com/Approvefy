#!/usr/bin/env node
"use strict";

/**
 * React Router web entry for Shopify CLI (`shopify.web.toml` → commands.dev).
 *
 * When the isolated V2 runner has written a validated env bridge, restore
 * APPROVEFY_* + local staging DATABASE_URL before the safety guard runs.
 * Without a bridge, behave like the previous inline guard + react-router command
 * (plain localhost / non-isolated workflows).
 */

const path = require("node:path");
const { spawn } = require("node:child_process");
const { assertSafeDevEnvironment, safeParseDbUrlInfo } = require("../dev-safety-guard.cjs");
const {
  REPO_ROOT,
  loadIsolatedWebEnvBridge,
  clearIsolatedWebEnvBridge,
  mergeIsolatedWebProcessEnv,
  probeTcpPort,
} = require("./isolated-preview-env.cjs");

const RUNNER_HINT =
  "Quit this `shopify app dev` session and start the isolated preview with:\n" +
  "  node scripts/staging/run-shopify-dev-isolated.cjs --store=test-kqnmlfaz.myshopify.com";

async function main() {
  const bridge = loadIsolatedWebEnvBridge(process.env);
  let env = { ...process.env };

  if (bridge.ok) {
    env = mergeIsolatedWebProcessEnv(process.env, bridge.env);
    const db = safeParseDbUrlInfo(env.DATABASE_URL);
    const dbPort = Number(db.port || 5432);
    if (!(await probeTcpPort(db.hostname, dbPort))) {
      console.error(
        `[APPROVEFY V2 WEB] Staging Postgres is not reachable on ${db.hostname}:${dbPort}. ` +
          "Shopify session loads would fail (MissingSessionTableError → Admin HTTP 500 / App Proxy auth errors).\n" +
          RUNNER_HINT,
      );
      process.exit(1);
    }
    console.log(
      "[APPROVEFY V2 WEB] Restored isolated staging env bridge for React Router " +
        `(db=127.0.0.1:55433/approvefy_v2_staging, store=${env.APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE}).`
    );
  } else if (bridge.reason === "bridge-stale") {
    clearIsolatedWebEnvBridge(process.env);
    console.error(
      "[APPROVEFY V2 WEB] Removed a stale isolated env bridge left by an isolated runner that is no longer running.\n" +
        RUNNER_HINT,
    );
    process.exit(1);
  } else if (bridge.reason === "bridge-rejected") {
    console.error("[APPROVEFY V2 WEB] Isolated env bridge present but rejected:");
    for (const err of bridge.errors || []) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  // localhost mode: web process is React Router on loopback; shopify-dev mode is
  // asserted by run-shopify-dev-isolated before Shopify CLI starts.
  assertSafeDevEnvironment({ mode: "localhost", env, argv: process.argv.slice(2) });

  const rrBin = path.join(REPO_ROOT, "node_modules", "@react-router", "dev", "bin.js");
  const proc = spawn(process.execPath, [rrBin, "dev"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env,
    shell: false,
  });

  proc.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error("[APPROVEFY V2 WEB] Failed to start:", err?.message || err);
  process.exit(1);
});
