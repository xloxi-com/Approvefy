#!/usr/bin/env node
"use strict";

/**
 * Isolated Shopify Development Preview Runner for Approvefy V2 (`feature/approvefy-v2`).
 *
 * Security invariants:
 * - NEVER reads or inherits production `.env` credentials (`DATABASE_URL`, `DIRECT_URL`,
 *   `SUPABASE_*`, `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `RESEND_*`, `VERCEL_*`).
 * - Scrubs all production env vars via `buildIsolatedEnv` before injecting ONLY:
 *   - Local PostgreSQL 17.9 staging DB (`127.0.0.1:55433/approvefy_v2_staging`)
 *   - Isolated local private Storage directory (`_approvefy-v2-staging/storage`)
 *   - Dedicated dev-only encryption key + dev-only grant recovery token
 *   - Outbound email suppression (`APPROVEFY_DISABLE_OUTBOUND_EMAIL=1`)
 *   - Isolated preview billing (`SHOPIFY_APP_SUBSCRIPTION_TEST=true`, `APPROVEFY_PREVIEW_TEST_BILLING=1`)
 *   - Development config `shopify.app.staging-dev.toml` with the dedicated Preview client
 *   - Cargo/Rust toolchain PATH (`~/.cargo/bin`) so the Checkout Validation WASM function builds cleanly
 * - Fails closed if `shopify.app.staging-dev.toml` references any production host (`approvefy.vercel.app`),
 *   uses the production Approvefy client, or is started for any store other than
 *   `test-kqnmlfaz.myshopify.com`.
 *
 * Usage:
 *   node scripts/staging/run-shopify-dev-isolated.cjs --store=test-kqnmlfaz.myshopify.com
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");
const {
  assertSafeDevEnvironment,
  inspectShopifyTomlFile,
  KNOWN_PROD_SHOPIFY_CLIENT_IDS,
  KNOWN_PROD_APP_HOSTS,
} = require("../dev-safety-guard.cjs");
const { buildIsolatedEnv } = require("../run-isolated.cjs");
const {
  AUTHORIZED_PREVIEW_APP_ID,
  AUTHORIZED_PREVIEW_STORE,
  LOCAL_STAGING_DB,
  LOCAL_STORAGE_DIR,
  writeIsolatedWebEnvBridge,
  clearIsolatedWebEnvBridge,
} = require("./isolated-preview-env.cjs");
const { verifyInstalledShopifyCliStoreIsolation } = require("./verify-cli-store-isolation.cjs");
const {
  readDevPreviewTunnelHost,
  lookupHostname,
  waitForTunnelDns,
} = require("./lib/preview-tunnel-health.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CONFIG_FILE = path.join(REPO_ROOT, "shopify.app.staging-dev.toml");
const STAGING_ROOT = path.dirname(LOCAL_STORAGE_DIR);
const DEV_KEY_DIR = path.join(STAGING_ROOT, "_dev-keys");
const STAGING_PG_HOST = "127.0.0.1";
const STAGING_PG_PORT = 55433;
const STAGING_PG_DATA = path.join(STAGING_ROOT, "pgdata");
const STAGING_PG_LOG = path.join(STAGING_ROOT, "pg-staging.log");

const REQUIRED_V2_SCOPES = [
  "read_companies",
  "read_customers",
  "read_locales",
  "read_markets",
  "read_online_store_pages",
  "read_themes",
  "read_validations",
  "write_app_proxy",
  "write_companies",
  "write_customers",
  "write_online_store_pages",
  "write_products",
  "write_themes",
  "write_validations",
  "unauthenticated_write_customers",
];

function ensureDevSecretFile(filename) {
  fs.mkdirSync(DEV_KEY_DIR, { recursive: true });
  const target = path.join(DEV_KEY_DIR, filename);
  if (fs.existsSync(target)) {
    const existing = fs.readFileSync(target, "utf8").trim();
    if (existing.length >= 32) return existing;
  }
  const fresh = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(target, fresh + "\n", { mode: 0o600 });
  return fresh;
}

function buildPathWithCargo(existingPath) {
  const cargoBin = path.join(os.homedir(), ".cargo", "bin");
  const current = existingPath || "";
  if (!fs.existsSync(cargoBin)) return current;
  const sep = process.platform === "win32" ? ";" : ":";
  const parts = current.split(sep).filter(Boolean);
  const alreadyPresent = parts.some((p) => p.toLowerCase() === cargoBin.toLowerCase());
  return alreadyPresent ? current : `${cargoBin}${sep}${current}`;
}

function verifyRustWasmToolchain(env) {
  const cargoCheck = spawnSync("cargo", ["--version"], { env, shell: true, encoding: "utf8" });
  if (cargoCheck.status !== 0) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: `cargo` not found on PATH (even after adding ~/.cargo/bin).");
    process.exit(1);
  }
  const targetCheck = spawnSync("rustup", ["target", "list", "--installed"], {
    env,
    shell: true,
    encoding: "utf8",
  });
  const targets = (targetCheck.stdout || "").split(/\r?\n/).map((s) => s.trim());
  if (targetCheck.status !== 0 || !targets.includes("wasm32-unknown-unknown")) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: Rust target `wasm32-unknown-unknown` is not installed.");
    process.exit(1);
  }
  return cargoCheck.stdout.trim();
}

function validateStagingTomlSettings(configPath) {
  const raw = fs.readFileSync(configPath, "utf8");
  const issues = [];
  if (!/^\s*api_version\s*=\s*"2026-10"/m.test(raw)) {
    issues.push('Missing [webhooks] api_version = "2026-10"');
  }
  if (!/^\s*automatically_update_urls_on_dev\s*=\s*true/m.test(raw)) {
    issues.push(
      "Missing [build] automatically_update_urls_on_dev = true (CLI must rewrite relative webhook URLs to the store-specific tunnel)",
    );
  }
  if (!/^\s*dev_store_url\s*=\s*"test-kqnmlfaz\.myshopify\.com"/m.test(raw)) {
    issues.push('Missing [build] dev_store_url = "test-kqnmlfaz.myshopify.com"');
  }
  const webhookUris = [...raw.matchAll(/^\s*uri\s*=\s*"([^"]+)"/gm)].map((m) => m[1]);
  if (webhookUris.length === 0) {
    issues.push("Missing webhook subscription uri values");
  }
  for (const uri of webhookUris) {
    if (!uri.startsWith("/")) {
      issues.push(`Webhook uri must stay relative so CLI can bind it to the store preview tunnel: ${uri}`);
    }
    if (/example\.invalid|approvefy\.vercel\.app|workers\.dev/i.test(uri)) {
      issues.push(`Webhook uri is not safe for isolated local preview: ${uri}`);
    }
  }
  if (!/^\s*subpath\s*=\s*"customer-approval-preview"/m.test(raw) || !/^\s*prefix\s*=\s*"apps"/m.test(raw)) {
    issues.push('Missing [app_proxy] prefix = "apps" / subpath = "customer-approval-preview"');
  }
  const scopesMatch = raw.match(/^\s*scopes\s*=\s*"([^"]+)"/m);
  const declaredScopes = new Set(
    (scopesMatch ? scopesMatch[1] : "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const missingScopes = REQUIRED_V2_SCOPES.filter((s) => !declaredScopes.has(s));
  if (missingScopes.length > 0) {
    issues.push(`Missing required V2 scopes: ${missingScopes.join(", ")}`);
  }
  return issues;
}

function isPortOpen(host, port, timeoutMs = 1500) {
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

function resolvePgCtl() {
  const override = process.env.APPROVEFY_PG_BIN?.trim();
  if (override) {
    const candidate = path.join(override, process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl");
    if (fs.existsSync(candidate)) return candidate;
  }
  if (process.platform === "win32") {
    const root = path.join(process.env.ProgramFiles || "C:\\Program Files", "PostgreSQL");
    if (fs.existsSync(root)) {
      const versions = fs
        .readdirSync(root)
        .filter((v) => /^\d+$/.test(v))
        .sort((a, b) => Number(b) - Number(a));
      for (const v of versions) {
        const candidate = path.join(root, v, "bin", "pg_ctl.exe");
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return "pg_ctl";
}

async function ensureLocalStagingPostgres() {
  if (await isPortOpen(STAGING_PG_HOST, STAGING_PG_PORT)) return "already running";

  if (!fs.existsSync(path.join(STAGING_PG_DATA, "PG_VERSION"))) {
    console.error(`[APPROVEFY V2 DEV] BLOCKED: staging Postgres data dir not found at ${STAGING_PG_DATA}.`);
    process.exit(1);
  }

  console.log(`[APPROVEFY V2 DEV] Staging Postgres not reachable on ${STAGING_PG_HOST}:${STAGING_PG_PORT}; starting it...`);
  const pgCtl = resolvePgCtl();
  // Detached + ignored stdio: postgres must outlive this runner (and a tree-kill of it),
  // and inherited piped handles would otherwise never close.
  const pgProc = spawn(
    pgCtl,
    [
      "-D", STAGING_PG_DATA,
      "-o", `-p ${STAGING_PG_PORT} -c listen_addresses=${STAGING_PG_HOST}`,
      "-l", STAGING_PG_LOG,
      "-W",
      "start",
    ],
    { stdio: "ignore", windowsHide: true, detached: true }
  );
  pgProc.on("error", () => {});
  pgProc.unref();

  for (let i = 0; i < 60; i++) {
    if (await isPortOpen(STAGING_PG_HOST, STAGING_PG_PORT)) return "started";
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error(
    `[APPROVEFY V2 DEV] BLOCKED: staging Postgres did not come up on ${STAGING_PG_HOST}:${STAGING_PG_PORT}. ` +
      `See ${STAGING_PG_LOG}.`
  );
  process.exit(1);
}

async function seedIsolatedPreviewSimulatedSubscription() {
  const { Client } = require("pg");
  const db = new Client({
    connectionString: LOCAL_STAGING_DB,
    application_name: "approvefy-local-preview-billing-seed",
  });
  await db.connect();
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS "PreviewTestBillingState" (
        "shop" TEXT PRIMARY KEY,
        "plan" TEXT,
        "status" TEXT NOT NULL,
        "trialEndsAt" TIMESTAMPTZ,
        "activatedBy" TEXT NOT NULL,
        "version" INTEGER NOT NULL DEFAULT 1,
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await db.query(
      `INSERT INTO "PreviewTestBillingState"
         ("shop", "plan", "status", "trialEndsAt", "activatedBy", "version", "updatedAt")
       VALUES ($1, 'premium', 'active', NULL, 'isolated-local-preview', 1, NOW())
       ON CONFLICT ("shop") DO UPDATE SET
         "plan" = EXCLUDED."plan",
         "status" = EXCLUDED."status",
         "trialEndsAt" = NULL,
         "activatedBy" = EXCLUDED."activatedBy",
         "version" = "PreviewTestBillingState"."version" + 1,
         "updatedAt" = NOW()`,
      [AUTHORIZED_PREVIEW_STORE],
    );
    console.log("[APPROVEFY V2 DEV] Isolated simulated premium subscription is active for the preview test store.");
  } finally {
    await db.end();
  }
}

async function warnIfLocalOfflineSessionNeedsReauth() {
  const { Client } = require("pg");
  const db = new Client({
    connectionString: LOCAL_STAGING_DB,
    application_name: "approvefy-local-preview-session-check",
    options: "-c default_transaction_read_only=on -c statement_timeout=15000",
  });
  await db.connect();
  try {
    const result = await db.query(
      `SELECT (expires IS NOT NULL AND expires <= now()) AS access_expired,
              ("refreshToken" IS NOT NULL AND length("refreshToken") > 0) AS has_refresh,
              ("refreshTokenExpires" IS NOT NULL AND "refreshTokenExpires" <= now()) AS refresh_expired
         FROM "Session"
        WHERE shop = $1 AND "isOnline" = false
        LIMIT 1`,
      [AUTHORIZED_PREVIEW_STORE],
    );
    const row = result.rows[0];
    if (!row) {
      console.error(
        "[APPROVEFY V2 DEV] No offline Session exists for the preview test store. Open the local embedded admin once to complete OAuth.",
      );
      return;
    }
    if (row.refresh_expired || !row.has_refresh) {
      console.error(
        "[APPROVEFY V2 DEV] The local offline refresh token is missing or expired. Open the local embedded admin once to reauthorize.",
      );
      return;
    }
    if (row.access_expired) {
      console.log(
        "[APPROVEFY V2 DEV] Local offline access token is expired. App Proxy will refresh it with the Preview client. If Shopify returns invalid_grant, reauthorize in the local embedded admin because another Preview environment rotated the shop token.",
      );
    }
  } finally {
    await db.end();
  }
}

function resolveGlobalShopifyBin() {
  if (process.platform === "win32") {
    const appData = process.env.APPDATA?.trim();
    if (appData) {
      const globalCmd = path.join(appData, "npm", "shopify.cmd");
      if (fs.existsSync(globalCmd)) return globalCmd;
    }
  }
  return "shopify";
}

function extractStoreArg(userArgs) {
  const eq = userArgs.find((a) => a.startsWith("--store="));
  if (eq) return eq.slice("--store=".length).trim().toLowerCase();
  const idx = userArgs.findIndex((a) => a === "--store" || a === "-s");
  if (idx >= 0) return String(userArgs[idx + 1] || "").trim().toLowerCase();
  return "";
}

const PRODUCTION_SHOPIFY_CONFIGS = [
  "shopify.app.toml",
  "shopify.app.approvefy.toml",
  "shopify.app.customer-b2b.toml",
];

function hashProtectedShopifyConfigs() {
  const hashes = {};
  for (const rel of PRODUCTION_SHOPIFY_CONFIGS) {
    const fullPath = path.join(REPO_ROOT, rel);
    hashes[rel] = fs.existsSync(fullPath)
      ? crypto.createHash("sha256").update(fs.readFileSync(fullPath)).digest("hex")
      : null;
  }
  const previewToml = path.join(REPO_ROOT, "tests", "fixtures", "shopify-preview", "shopify.app.toml");
  hashes["tests/fixtures/shopify-preview/shopify.app.toml"] = fs.existsSync(previewToml)
    ? crypto.createHash("sha256").update(fs.readFileSync(previewToml)).digest("hex")
    : null;
  return hashes;
}

function diffProtectedShopifyConfigHashes(before, after) {
  const issues = [];
  for (const rel of Object.keys(before)) {
    if (before[rel] !== after[rel]) {
      issues.push(`${rel} changed during local preview`);
    }
  }
  return issues;
}

function validateProtectedShopifyConfigs() {
  const issues = [];
  for (const rel of PRODUCTION_SHOPIFY_CONFIGS) {
    const fullPath = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(fullPath)) {
      issues.push(`Missing production config ${rel}`);
      continue;
    }
    const raw = fs.readFileSync(fullPath, "utf8");
    if (!/application_url\s*=\s*"https:\/\/approvefy\.vercel\.app\/app"/.test(raw)) {
      issues.push(`${rel} production application_url is no longer https://approvefy.vercel.app/app`);
    }
    if (/dev-placeholder\.example\.invalid|trycloudflare\.com/.test(raw)) {
      issues.push(`${rel} contains a local/preview host and must remain production-only`);
    }
    if (/approvefy-production\.nirojannirojan68\.workers\.dev/.test(raw)) {
      issues.push(`${rel} already points at the production Worker; local preview must not run against cutover URLs`);
    }
  }

  const previewToml = path.join(REPO_ROOT, "tests", "fixtures", "shopify-preview", "shopify.app.toml");
  if (!fs.existsSync(previewToml)) {
    issues.push("Missing hosted Preview fixture tests/fixtures/shopify-preview/shopify.app.toml");
  } else {
    const raw = fs.readFileSync(previewToml, "utf8");
    if (!/client_id\s*=\s*"d45d785991a477fcd9ce2bdca1d1d691"/.test(raw)) {
      issues.push("Hosted Approvefy Preview client_id changed");
    }
    if (!/approvefy-preview\.nirojannirojan68\.workers\.dev/.test(raw)) {
      issues.push("Hosted Approvefy Preview Worker URL changed");
    }
    if (!/subpath\s*=\s*"customer-approval-preview"/.test(raw)) {
      issues.push("Hosted Approvefy Preview App Proxy subpath changed");
    }
  }
  return issues;
}

async function main() {
  const userArgs = process.argv.slice(2);
  const storeArg = extractStoreArg(userArgs);

  if (userArgs.some((a) => a === "--no-update" || a.startsWith("--no-update="))) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: --no-update leaves placeholder webhook URLs unresolved.");
    process.exit(1);
  }
  if (userArgs.some((a) => a === "--config" || a.startsWith("--config=") || a === "-c" || a.startsWith("-c="))) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: config override is not allowed; isolated preview always uses shopify.app.staging-dev.toml.");
    process.exit(1);
  }
  if (userArgs.some((a) => a === "--client-id" || a.startsWith("--client-id="))) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: --client-id override is not allowed.");
    process.exit(1);
  }
  if (storeArg !== AUTHORIZED_PREVIEW_STORE) {
    console.error(
      `[APPROVEFY V2 DEV] BLOCKED: isolated preview requires --store=${AUTHORIZED_PREVIEW_STORE}. ` +
        `Refusing store "${storeArg || "<unset>"}".`,
    );
    process.exit(1);
  }

  const tomlInfo = inspectShopifyTomlFile(CONFIG_FILE);
  if (!tomlInfo.exists) {
    console.error("[APPROVEFY V2 DEV] Missing shopify.app.staging-dev.toml.");
    process.exit(1);
  }
  if (!tomlInfo.clientId || tomlInfo.clientId.startsWith("REPLACE_WITH_")) {
    console.error("[APPROVEFY V2 DEV] shopify.app.staging-dev.toml has no linked client_id.");
    process.exit(1);
  }

  if (KNOWN_PROD_SHOPIFY_CLIENT_IDS.has(tomlInfo.clientId)) {
    console.error(
      "[APPROVEFY V2 DEV] BLOCKED: local preview must not use the production Approvefy client or production credentials.",
    );
    process.exit(1);
  }
  if (tomlInfo.clientId !== AUTHORIZED_PREVIEW_APP_ID) {
    console.error(
      `[APPROVEFY V2 DEV] BLOCKED: shopify.app.staging-dev.toml must use the dedicated Preview client.`,
    );
    process.exit(1);
  }

  for (const h of tomlInfo.referencedHosts) {
    if (KNOWN_PROD_APP_HOSTS.has(h)) {
      console.error(`[APPROVEFY V2 DEV] BLOCKED: shopify.app.staging-dev.toml references production host "${h}"!`);
      process.exit(1);
    }
  }

  const tomlIssues = validateStagingTomlSettings(CONFIG_FILE);
  if (tomlIssues.length > 0) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: shopify.app.staging-dev.toml is missing required V2 staging settings:");
    for (const issue of tomlIssues) console.error(`  - ${issue}`);
    process.exit(1);
  }

  const protectedConfigIssues = validateProtectedShopifyConfigs();
  if (protectedConfigIssues.length > 0) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: production or hosted Preview Shopify config is not intact:");
    for (const issue of protectedConfigIssues) console.error(`  - ${issue}`);
    process.exit(1);
  }
  const protectedConfigHashes = hashProtectedShopifyConfigs();
  const assertProtectedConfigsUnchanged = () => {
    const changed = diffProtectedShopifyConfigHashes(
      protectedConfigHashes,
      hashProtectedShopifyConfigs(),
    );
    const intact = validateProtectedShopifyConfigs();
    if (changed.length || intact.length) {
      console.error("[APPROVEFY V2 DEV] BLOCKED: local preview changed production or hosted Preview Shopify config:");
      for (const issue of [...changed, ...intact]) console.error(`  - ${issue}`);
      process.exitCode = 1;
      return false;
    }
    return true;
  };

  const cliIsolation = verifyInstalledShopifyCliStoreIsolation();
  if (!cliIsolation.ok) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: Shopify CLI store-specific URL isolation could not be verified:");
    for (const issue of cliIsolation.errors) console.error(`  - ${issue}`);
    process.exit(1);
  }

  fs.mkdirSync(LOCAL_STORAGE_DIR, { recursive: true });
  const devEncryptionKey = ensureDevSecretFile("dev-encryption.key");
  const devRegistrationPasswordKey = ensureDevSecretFile("dev-registration-password.key");
  const devRecoveryToken = ensureDevSecretFile("dev-recovery.token");
  if (devRegistrationPasswordKey === devEncryptionKey) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: Local Preview password key must differ from APPROVEFY_ENCRYPTION_KEY.");
    process.exit(1);
  }

  // Scrub ALL production env vars first, then inject ONLY isolated local dev values.
  const isolatedBase = buildIsolatedEnv(process.env);
  const pathWithCargo = buildPathWithCargo(isolatedBase.PATH || isolatedBase.Path || process.env.PATH);

  // DeepL only — never load production DATABASE_URL / Shopify secrets from `.env`.
  const deeplFromDotEnv = (() => {
    const envPath = path.join(REPO_ROOT, ".env");
    const out = {};
    if (!fs.existsSync(envPath)) return out;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*(DEEPL_AUTH_KEY|DEEPL_API_KEY|DEEPL_API_URL)\s*=\s*(.*)$/);
      if (!m) continue;
      let v = m[2].trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      if (v) out[m[1]] = v;
    }
    return out;
  })();

  const devEnv = {
    ...isolatedBase,
    ...deeplFromDotEnv,
    PATH: pathWithCargo,
    Path: pathWithCargo,
    APPROVEFY_ISOLATED_TEST: "0",
    APPROVEFY_DEV_ENV: "local",
    APPROVEFY_EXPECTED_DEV_CLIENT_ID: tomlInfo.clientId,
    APPROVEFY_DEV_ALLOWED_SHOP: storeArg || AUTHORIZED_PREVIEW_STORE,
    APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP: AUTHORIZED_PREVIEW_APP_ID,
    APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE: AUTHORIZED_PREVIEW_STORE,
    DATABASE_URL: LOCAL_STAGING_DB,
    DIRECT_URL: LOCAL_STAGING_DB,
    APPROVEFY_LOCAL_STORAGE_DIR: LOCAL_STORAGE_DIR,
    APPROVEFY_ENCRYPTION_KEY: devEncryptionKey,
    APPROVEFY_REGISTRATION_PASSWORD_KEY: devRegistrationPasswordKey,
    // Stay off until Classic account support and unauthenticated_write_customers are verified.
    APPROVEFY_LEGACY_PASSWORD_WORKFLOW: "0",
    // Phase 13B: durable RL on isolated staging only (never production secrets).
    APPROVEFY_DURABLE_RATE_LIMIT: "1",
    APPROVEFY_RATE_LIMIT_PEPPER:
      process.env.APPROVEFY_RATE_LIMIT_PEPPER ||
      "local-staging-rate-limit-pepper-do-not-use-in-prod-01234567",
    // Phase 13F.2: session analytics collection on isolated staging only (fail-closed elsewhere).
    APPROVEFY_ANALYTICS_COLLECTION: "1",
    APPROVEFY_DEV_RECOVERY_TOKEN: devRecoveryToken,
    APPROVEFY_DISABLE_OUTBOUND_EMAIL: "1",
    SHOPIFY_APP_SUBSCRIPTION_TEST: "true",
    APPROVEFY_PREVIEW_TEST_BILLING: "1",
    SHOPIFY_CLI_NO_UPDATE_CHECK: "1",
    SHOPIFY_API_KEY: tomlInfo.clientId,
    SHOPIFY_CLIENT_ID: tomlInfo.clientId,
  };

  // Delete placeholder values for variables that Shopify CLI injects dynamically for the linked app.
  delete devEnv.HOST;
  delete devEnv.SHOPIFY_API_SECRET;
  delete devEnv.SHOPIFY_APP_URL;
  delete devEnv.SCOPES;
  delete devEnv.SHOPIFY_FLAG_THEME_APP_EXTENSION_PORT;

  const cargoVersion = verifyRustWasmToolchain(devEnv);

  const devArgs = ["--config=staging-dev", ...userArgs];
  assertSafeDevEnvironment({ mode: "shopify-dev", argv: devArgs, env: devEnv });

  const pgStatus = await ensureLocalStagingPostgres();
  await seedIsolatedPreviewSimulatedSubscription();
  await warnIfLocalOfflineSessionNeedsReauth();

  // Shopify CLI does not forward APPROVEFY_*/DATABASE_URL into shopify.web.toml's
  // React Router process. Persist a validated bridge for scripts/staging/web-dev.cjs.
  const bridgePath = writeIsolatedWebEnvBridge(devEnv);
  const clearBridge = () => {
    try {
      clearIsolatedWebEnvBridge();
    } catch {
      // ignore
    }
  };
  process.on("exit", () => {
    clearBridge();
    assertProtectedConfigsUnchanged();
  });
  process.on("SIGINT", () => {
    clearBridge();
    assertProtectedConfigsUnchanged();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    clearBridge();
    assertProtectedConfigsUnchanged();
    process.exit(143);
  });

  console.log("[APPROVEFY V2 DEV] Starting isolated Shopify development preview:");
  console.log(`  Config:          shopify.app.staging-dev.toml`);
  console.log(`  Client ID:       ${tomlInfo.clientId} (store-isolated dev preview ONLY)`);
  console.log(`  Allowed Store:   ${devEnv.APPROVEFY_DEV_ALLOWED_SHOP} (all other stores rejected with 403)`);
  console.log(`  Shopify CLI:     ${cliIsolation.version} (store-specific URL overrides verified)`);
  console.log("  URL Overrides:   chosen store preview only (production stores unchanged)");
  console.log("  Hosted Preview:  blocked on this store until `shopify app dev clean --config=staging-dev`");
  console.log(`  Rust/WASM:       ${cargoVersion} (wasm32-unknown-unknown ready)`);
  console.log(`  Database:        127.0.0.1:55433/approvefy_v2_staging (local PG 17.9, ${pgStatus})`);
  console.log(`  Storage:         ${LOCAL_STORAGE_DIR} (isolated local private adapter)`);
  console.log(`  Web env bridge:  ${bridgePath}`);
  console.log(`  Billing Mode:    TEST ONLY (SHOPIFY_APP_SUBSCRIPTION_TEST=true)`);
  console.log(`  Outbound Email:  SUPPRESSED (APPROVEFY_DISABLE_OUTBOUND_EMAIL=1)`);

  const shopifyBin = resolveGlobalShopifyBin();
  const proc = spawn(`"${shopifyBin}"`, ["app", "dev", ...devArgs], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    shell: true,
    env: devEnv,
  });

  let lastTunnelWarnAt = 0;
  const watchTunnel = async () => {
    const host = readDevPreviewTunnelHost(REPO_ROOT, {
      requireLivePid: true,
      clientId: tomlInfo.clientId,
    });
    if (!host || !host.endsWith(".trycloudflare.com")) return;
    const lookup = await lookupHostname(host);
    if (lookup.ok) return;
    const now = Date.now();
    if (now - lastTunnelWarnAt < 30000) return;
    lastTunnelWarnAt = now;
    console.error(
      `[APPROVEFY V2 DEV] Local Preview tunnel hostname does not resolve: ${host} (${lookup.reason}).`,
    );
    console.error(
      "  Keep this preview running. Quick Tunnel DNS can stay NXDOMAIN for several minutes after the hostname is issued.",
    );
  };

  const tunnelReady = (async () => {
    const started = Date.now();
    let host = "";
    while (!host && Date.now() - started < 120000) {
      host = readDevPreviewTunnelHost(REPO_ROOT, {
        requireLivePid: true,
        clientId: tomlInfo.clientId,
      });
      if (!host) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (!host) {
      console.error("[APPROVEFY V2 DEV] Shopify CLI did not publish a preview tunnel URL.");
      return;
    }
    console.log(`[APPROVEFY V2 DEV] Waiting for tunnel DNS: ${host}`);
    const ready = await waitForTunnelDns(host, { timeoutMs: 12 * 60 * 1000, intervalMs: 3000 });
    if (ready.ok) {
      console.log(`[APPROVEFY V2 DEV] Tunnel DNS published for ${host}`);
    } else {
      console.error(
        `[APPROVEFY V2 DEV] Tunnel DNS did not publish for ${host} (${ready.reason}). Keep this preview running and retry the hostname.`,
      );
    }
  })();
  tunnelReady.catch((error) => {
    console.error("[APPROVEFY V2 DEV] Tunnel DNS wait failed:", error?.message || error);
  });

  const tunnelWatch = setInterval(() => {
    watchTunnel().catch(() => {});
  }, 30000);
  if (typeof tunnelWatch.unref === "function") tunnelWatch.unref();

  proc.on("exit", (code) => {
    clearInterval(tunnelWatch);
    clearBridge();
    const unchanged = assertProtectedConfigsUnchanged();
    process.exit(unchanged ? (code ?? 0) : 1);
  });
}

main().catch((err) => {
  console.error("[APPROVEFY V2 DEV] Failed to start:", err?.message || err);
  process.exit(1);
});
