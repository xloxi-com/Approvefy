#!/usr/bin/env node
"use strict";

/**
 * Shared isolated V2 Shopify preview environment helpers.
 *
 * Shopify CLI does not reliably forward parent process env vars (APPROVEFY_*,
 * DATABASE_URL) into the React Router web process started from shopify.web.toml.
 * The isolated runner writes a validated bridge file; web-dev.cjs reloads it.
 *
 * Never prints secrets. Never reads production .env credentials.
 */

const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { safeParseDbUrlInfo, isLocalHost } = require("../dev-safety-guard.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const STAGING_ROOT = path.resolve(REPO_ROOT, "..", "_approvefy-v2-staging");

// Isolated local preview uses the dedicated Approvefy Preview client on the authorized test store.
// Never use the production Approvefy client or production credentials for local preview.
// Shopify CLI 5.x store-specific Next-Gen preview may rewrite URLs for that store only.
// Production TOML files, production stores, and hosted Approvefy Preview stay unchanged.
const AUTHORIZED_PREVIEW_APP_ID = "d45d785991a477fcd9ce2bdca1d1d691";
const AUTHORIZED_PREVIEW_STORE = "test-kqnmlfaz.myshopify.com";
const LOCAL_STAGING_DB =
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";
const LOCAL_STORAGE_DIR = path.join(STAGING_ROOT, "storage");
const DEFAULT_BRIDGE_PATH = path.join(STAGING_ROOT, ".isolated-web-env.json");

/** Keys restored into the web process from the bridge (plus Shopify CLI-injected secrets). */
const BRIDGE_ENV_KEYS = [
  "APPROVEFY_DEV_ENV",
  "APPROVEFY_EXPECTED_DEV_CLIENT_ID",
  "APPROVEFY_DEV_ALLOWED_SHOP",
  "APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP",
  "APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE",
  "APPROVEFY_V2_ISOLATED_WEB_BRIDGE",
  "DATABASE_URL",
  "DIRECT_URL",
  "APPROVEFY_LOCAL_STORAGE_DIR",
  "APPROVEFY_ENCRYPTION_KEY",
  "APPROVEFY_REGISTRATION_PASSWORD_KEY",
  "APPROVEFY_LEGACY_PASSWORD_WORKFLOW",
  "APPROVEFY_DEV_RECOVERY_TOKEN",
  "APPROVEFY_DISABLE_OUTBOUND_EMAIL",
  "SHOPIFY_APP_SUBSCRIPTION_TEST",
  "APPROVEFY_PREVIEW_TEST_BILLING",
  "APPROVEFY_DURABLE_RATE_LIMIT",
  "APPROVEFY_RATE_LIMIT_PEPPER",
  "APPROVEFY_ANALYTICS_COLLECTION",
  "SHOPIFY_API_KEY",
  "SHOPIFY_CLIENT_ID",
  "APPROVEFY_ISOLATED_TEST",
];

function resolveBridgePath(env = process.env) {
  const override = (env.APPROVEFY_ISOLATED_WEB_BRIDGE_PATH || "").trim();
  return override || DEFAULT_BRIDGE_PATH;
}

/**
 * Validates that a candidate env is the authorized local V2 staging preview.
 * @returns {string[]} errors (empty when ok)
 */
function validateIsolatedPreviewEnv(env) {
  const errors = [];
  const devEnv = (env.APPROVEFY_DEV_ENV || "").trim().toLowerCase();
  if (devEnv !== "local") {
    errors.push(
      `Isolated preview requires APPROVEFY_DEV_ENV=local (got "${devEnv || "<unset>"}"); remote staging mode is not used for 127.0.0.1:55433.`
    );
  }

  const dbInfo = safeParseDbUrlInfo(env.DATABASE_URL);
  if (!dbInfo) {
    errors.push("DATABASE_URL missing or invalid for isolated preview.");
  } else {
    if (!isLocalHost(dbInfo.hostname)) {
      errors.push(`DATABASE_URL host "${dbInfo.hostname}" is not local loopback.`);
    }
    if (dbInfo.port && dbInfo.port !== "55433") {
      errors.push(`DATABASE_URL port "${dbInfo.port}" is not the isolated staging port 55433.`);
    }
    if (dbInfo.database !== "approvefy_v2_staging") {
      errors.push(
        `DATABASE_URL database "${dbInfo.database || "<empty>"}" is not approvefy_v2_staging.`
      );
    }
  }

  const clientId = (env.SHOPIFY_API_KEY || env.SHOPIFY_CLIENT_ID || "").trim();
  const expected = (env.APPROVEFY_EXPECTED_DEV_CLIENT_ID || "").trim();
  const authApp = (env.APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP || "").trim();
  const authStore = (env.APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE || "").trim().toLowerCase();
  const allowedShop = (env.APPROVEFY_DEV_ALLOWED_SHOP || "").trim().toLowerCase();

  if (!clientId || clientId !== AUTHORIZED_PREVIEW_APP_ID) {
    errors.push("SHOPIFY_API_KEY/CLIENT_ID is not the authorized isolated preview app id.");
  }
  if (expected && expected !== AUTHORIZED_PREVIEW_APP_ID) {
    errors.push("APPROVEFY_EXPECTED_DEV_CLIENT_ID is not the authorized isolated preview app id.");
  }
  if (authApp !== AUTHORIZED_PREVIEW_APP_ID) {
    errors.push("APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP is missing or not authorized.");
  }
  if (authStore !== AUTHORIZED_PREVIEW_STORE) {
    errors.push("APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE is missing or not the authorized store.");
  }
  if (allowedShop && allowedShop !== AUTHORIZED_PREVIEW_STORE) {
    errors.push(`APPROVEFY_DEV_ALLOWED_SHOP "${allowedShop}" is not the authorized store.`);
  }

  return errors;
}

/**
 * Builds the env overlay the React Router web process must receive.
 */
function buildIsolatedWebEnvOverlay(sourceEnv) {
  const overlay = {};
  for (const key of BRIDGE_ENV_KEYS) {
    if (sourceEnv[key] != null && String(sourceEnv[key]).length > 0) {
      overlay[key] = String(sourceEnv[key]);
    }
  }
  overlay.APPROVEFY_V2_ISOLATED_WEB_BRIDGE = "1";
  overlay.APPROVEFY_ISOLATED_TEST = overlay.APPROVEFY_ISOLATED_TEST || "0";
  return overlay;
}

function writeIsolatedWebEnvBridge(sourceEnv, env = process.env) {
  const errors = validateIsolatedPreviewEnv(sourceEnv);
  if (errors.length > 0) {
    const err = new Error(
      `Refusing to write isolated web env bridge:\n  - ${errors.join("\n  - ")}`
    );
    err.errors = errors;
    throw err;
  }

  const bridgePath = resolveBridgePath(env);
  fs.mkdirSync(path.dirname(bridgePath), { recursive: true });
  const payload = {
    version: 1,
    writtenAt: new Date().toISOString(),
    writerPid: process.pid,
    env: buildIsolatedWebEnvOverlay(sourceEnv),
  };
  fs.writeFileSync(bridgePath, JSON.stringify(payload, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
  return bridgePath;
}

function clearIsolatedWebEnvBridge(env = process.env) {
  const bridgePath = resolveBridgePath(env);
  try {
    if (fs.existsSync(bridgePath)) fs.unlinkSync(bridgePath);
  } catch {
    // best-effort cleanup
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
  }
}

/**
 * Resolves true when a TCP connection to host:port succeeds within timeoutMs.
 */
function probeTcpPort(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * The bridge is only valid while the isolated runner that wrote it is alive.
 * A runner killed without cleanup (closed terminal, tree-kill) leaves the file
 * behind; reusing it would point a plain `shopify app dev` at a staging
 * Postgres that nobody started.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ isProcessAlive?: (pid: number) => boolean }} [options]
 * @returns {{ ok: true, env: Record<string,string>, bridgePath: string } | { ok: false, reason: string }}
 */
function loadIsolatedWebEnvBridge(env = process.env, options = {}) {
  const checkAlive = options.isProcessAlive || isProcessAlive;
  const bridgePath = resolveBridgePath(env);
  if (!fs.existsSync(bridgePath)) {
    return { ok: false, reason: "bridge-missing" };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(bridgePath, "utf8"));
  } catch {
    return { ok: false, reason: "bridge-unreadable" };
  }
  if (!parsed || parsed.version !== 1 || !parsed.env || typeof parsed.env !== "object") {
    return { ok: false, reason: "bridge-invalid" };
  }
  const errors = validateIsolatedPreviewEnv(parsed.env);
  if (errors.length > 0) {
    return { ok: false, reason: "bridge-rejected", errors };
  }
  if (!checkAlive(parsed.writerPid)) {
    return { ok: false, reason: "bridge-stale", bridgePath };
  }
  return { ok: true, env: parsed.env, bridgePath };
}

/**
 * Merge CLI-injected process env with the isolated bridge overlay.
 * Shopify-managed runtime vars (secret, host, ports) from `baseEnv` win.
 */
function mergeIsolatedWebProcessEnv(baseEnv, bridgeEnv) {
  const cliKeep = {
    SHOPIFY_API_SECRET: baseEnv.SHOPIFY_API_SECRET,
    SHOPIFY_APP_URL: baseEnv.SHOPIFY_APP_URL,
    HOST: baseEnv.HOST,
    PORT: baseEnv.PORT,
    FRONTEND_PORT: baseEnv.FRONTEND_PORT,
    BACKEND_PORT: baseEnv.BACKEND_PORT,
    SCOPES: baseEnv.SCOPES,
    SHOPIFY_FLAG_THEME_APP_EXTENSION_PORT: baseEnv.SHOPIFY_FLAG_THEME_APP_EXTENSION_PORT,
  };

  const merged = {
    ...baseEnv,
    ...bridgeEnv,
  };

  for (const [k, v] of Object.entries(cliKeep)) {
    if (v != null && String(v).trim() !== "") {
      merged[k] = v;
    }
  }

  // Keep API key aligned with the verified bridge / authorized preview app.
  if (bridgeEnv.SHOPIFY_API_KEY) {
    merged.SHOPIFY_API_KEY = bridgeEnv.SHOPIFY_API_KEY;
  }
  if (bridgeEnv.SHOPIFY_CLIENT_ID) {
    merged.SHOPIFY_CLIENT_ID = bridgeEnv.SHOPIFY_CLIENT_ID;
  }

  return merged;
}

module.exports = {
  REPO_ROOT,
  STAGING_ROOT,
  AUTHORIZED_PREVIEW_APP_ID,
  AUTHORIZED_PREVIEW_STORE,
  LOCAL_STAGING_DB,
  LOCAL_STORAGE_DIR,
  DEFAULT_BRIDGE_PATH,
  BRIDGE_ENV_KEYS,
  resolveBridgePath,
  validateIsolatedPreviewEnv,
  buildIsolatedWebEnvOverlay,
  writeIsolatedWebEnvBridge,
  clearIsolatedWebEnvBridge,
  loadIsolatedWebEnvBridge,
  mergeIsolatedWebProcessEnv,
  isProcessAlive,
  probeTcpPort,
};
