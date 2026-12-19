#!/usr/bin/env node
"use strict";

/**
 * Executes a local verification command in a strictly isolated process environment:
 * 1. Scrubs ALL inherited database, PostgreSQL (`PG*`), Supabase, Shopify, SMTP,
 *    Resend, Vercel, cloud, and Approvefy production/override environment variables.
 * 2. Applies unreachable local database URLs, disabled Supabase credentials, and
 *    placeholder Shopify variables so `.env` or inherited shell vars cannot contact
 *    production services.
 *
 * Usage:
 *   node scripts/run-isolated.cjs -- npm run typecheck
 *   node scripts/run-isolated.cjs -- npm test
 */

const { spawnSync } = require("node:child_process");

const SCRUBBED_ENV_PREFIXES = [
  "PG",
  "POSTGRES_",
  "DATABASE_",
  "DIRECT_",
  "SUPABASE_",
  "SHOPIFY_",
  "RESEND_",
  "SMTP_",
  "VERCEL",
  "PRISMA_",
  "AWS_",
  "BACKUP_",
  "RECOVERY_",
  "SOURCE_PROD_",
  "PROD_",
  "APPROVEFY_ALLOW_",
  "APPROVEFY_MIGRATE_",
  "APPROVEFY_SAFE_DEV_",
  "APPROVEFY_SAFE_RECOVERY_",
  "APPROVEFY_BACKUP_",
  "APPROVEFY_RECOVERY_",
  "APPROVEFY_PROD_",
  "APPROVEFY_PRODUCTION_",
  "APPROVEFY_DEV_STORE",
];

const SCRUBBED_ENV_EXACT = new Set([
  "HOST",
  "SCOPES",
  "SHOP_CUSTOM_DOMAIN",
  "ENCRYPTION_KEY",
  "APPROVEFY_ENCRYPTION_KEY",
  "SKIP_APP_SUBSCRIPTION_REQUIREMENT",
  "MERCHANT_PLAN_OVERRIDE",
]);

const ISOLATED_ENV_OVERRIDES = Object.freeze({
  APPROVEFY_ISOLATED_TEST: "1",
  APPROVEFY_DEV_ENV: "local",
  DATABASE_URL: "postgresql://blocked:blocked@127.0.0.1:1/blocked",
  DIRECT_URL: "postgresql://blocked:blocked@127.0.0.1:1/blocked",
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_SECRET_KEY: "",
  SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_UPLOAD_BUCKET: "isolated-disabled-bucket",
  SHOPIFY_API_KEY: "placeholder-isolated-api-key",
  SHOPIFY_CLIENT_ID: "placeholder-isolated-client-id",
  SHOPIFY_API_SECRET: "placeholder-isolated-api-secret",
  SHOPIFY_APP_URL: "http://127.0.0.1:8099",
  HOST: "127.0.0.1",
  SCOPES: "read_customers",
  RESEND_API_KEY: "",
  RESEND_FROM_EMAIL: "",
  SHOPIFY_CLI_THEME_TOKEN: "",
  APPROVEFY_THEME_CLI_PUSH: "false",
  VERCEL: "",
  VERCEL_ENV: "",
  VERCEL_URL: "",
  VERCEL_PROJECT_PRODUCTION_URL: "",
});

function shouldScrubEnvKey(key) {
  const upper = key.toUpperCase();
  if (SCRUBBED_ENV_EXACT.has(upper)) return true;
  return SCRUBBED_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix));
}

function buildIsolatedEnv(baseEnv = process.env) {
  const clean = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (!shouldScrubEnvKey(k)) {
      clean[k] = v;
    }
  }
  return {
    ...clean,
    ...ISOLATED_ENV_OVERRIDES,
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const sep = args.indexOf("--");
  const cmdArgs = sep === -1 ? args : args.slice(sep + 1);
  if (cmdArgs.length === 0) {
    console.error("Usage: node scripts/run-isolated.cjs -- <command> [args...]");
    process.exit(1);
  }
  const [cmd, ...rest] = cmdArgs;
  const quoteArg = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  const result = spawnSync(quoteArg(cmd), rest.map(quoteArg), {
    stdio: "inherit",
    shell: true,
    env: buildIsolatedEnv(process.env),
  });
  process.exit(result.status === null ? 1 : result.status);
}

module.exports = {
  ISOLATED_ENV_OVERRIDES,
  SCRUBBED_ENV_PREFIXES,
  shouldScrubEnvKey,
  buildIsolatedEnv,
};
