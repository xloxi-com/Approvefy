/**
 * Launcher: forces isolated staging env BEFORE app modules load, then runs the TS E2E.
 * Usage: node scripts/staging/phase16-e2e-approval-phone-grant.cjs
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const REPO = path.resolve(__dirname, "..", "..");
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";
const DEV_KEY =
  "D:\\Code Project\\shopify apps\\Approvefy\\Approvefy\\_approvefy-v2-staging\\_dev-keys\\dev-encryption.key";
const EXPECTED_CLIENT = "d915bdc3b1b08393f68636970989c5e8";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  console.error("Refusing non-staging database URL");
  process.exit(1);
}

function readSecretFromEnvFile() {
  const envPath = path.join(REPO, ".env");
  if (!fs.existsSync(envPath)) return "";
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*SHOPIFY_API_SECRET\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[1].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    return v;
  }
  return "";
}

const env = {
  ...process.env,
  DATABASE_URL: STAGING_URL,
  DIRECT_URL: STAGING_URL,
  APPROVEFY_STAGING_DATABASE_URL: STAGING_URL,
  APPROVEFY_DISABLE_OUTBOUND_EMAIL: "1",
  APPROVEFY_DEV_ENV: "local",
  SHOPIFY_APP_SUBSCRIPTION_TEST: "true",
  SHOPIFY_API_KEY: EXPECTED_CLIENT,
  SHOPIFY_CLIENT_ID: EXPECTED_CLIENT,
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  SUPABASE_SECRET_KEY: "",
  RESEND_API_KEY: "",
};

if (fs.existsSync(DEV_KEY)) {
  env.APPROVEFY_ENCRYPTION_KEY = fs.readFileSync(DEV_KEY, "utf8").trim();
}
if (!env.SHOPIFY_API_SECRET) {
  const secret = readSecretFromEnvFile();
  if (secret) env.SHOPIFY_API_SECRET = secret;
}

const scriptPath = path.join(__dirname, "phase16-e2e-approval-phone-grant.ts");
// Quote paths for Windows spaces; use shell so npx resolves.
const quotedScript = `"${scriptPath.replace(/"/g, '\\"')}"`;
const result = spawnSync(`npx --yes tsx ${quotedScript}`, {
  cwd: REPO,
  env,
  stdio: "inherit",
  shell: true,
  windowsHide: true,
});

process.exit(result.status == null ? 1 : result.status);
