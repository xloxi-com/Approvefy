#!/usr/bin/env node
"use strict";

/**
 * Restores and validates Approvefy V2 staging-specific settings in
 * `shopify.app.staging-dev.toml` after `shopify app config link` writes
 * the linked `Approvefy V2 Dev` app's `client_id` and `name`.
 *
 * Fails closed if:
 * - `client_id` is missing or still a placeholder (`REPLACE_WITH_...`)
 * - `client_id` matches the published production Approvefy app
 * - any URL references a known production host (`approvefy.vercel.app`, etc.)
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  inspectShopifyTomlFile,
  KNOWN_PROD_SHOPIFY_CLIENT_IDS,
  KNOWN_PROD_APP_HOSTS,
} = require("../dev-safety-guard.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CONFIG_FILE = path.join(REPO_ROOT, "shopify.app.staging-dev.toml");

function main() {
  const info = inspectShopifyTomlFile(CONFIG_FILE);
  if (!info.exists) {
    console.error("[RESTORE STAGING TOML] Missing shopify.app.staging-dev.toml");
    process.exit(1);
  }
  if (!info.clientId || info.clientId.startsWith("REPLACE_WITH_")) {
    console.error("[RESTORE STAGING TOML] BLOCKED: client_id is missing or still a placeholder.");
    process.exit(1);
  }
  if (KNOWN_PROD_SHOPIFY_CLIENT_IDS.has(info.clientId)) {
    console.error("[RESTORE STAGING TOML] BLOCKED: client_id matches published production Approvefy app!");
    process.exit(1);
  }

  const raw = fs.readFileSync(CONFIG_FILE, "utf8");
  const nameMatch = raw.match(/^\s*name\s*=\s*"([^"]+)"/m);
  const appName = nameMatch ? nameMatch[1].trim() : "Approvefy V2 Dev";

  const appUrlMatch = raw.match(/^\s*application_url\s*=\s*"([^"]+)"/m);
  let applicationUrl = appUrlMatch ? appUrlMatch[1].trim() : "https://dev-placeholder.example.invalid/app";
  for (const h of KNOWN_PROD_APP_HOSTS) {
    if (applicationUrl.toLowerCase().includes(h)) {
      applicationUrl = "https://dev-placeholder.example.invalid/app";
    }
  }
  const baseOrigin = (() => {
    try {
      const u = new URL(applicationUrl);
      return `${u.protocol}//${u.host}`;
    } catch {
      return "https://dev-placeholder.example.invalid";
    }
  })();

  const restored = `# Non-Production Development / Staging Config — Approvefy V2 Dev
# Linked exclusively to the separate development Shopify app (NEVER production Approvefy).
# Production TOML files (shopify.app.toml, shopify.app.approvefy.toml, shopify.app.customer-b2b.toml) remain UNCHANGED.

client_id = "${info.clientId}"
name = "${appName}"
application_url = "${baseOrigin}/app"
embedded = true

[build]
automatically_update_urls_on_dev = false

[webhooks]
api_version = "2026-10"

  [[webhooks.subscriptions]]
  topics = [ "app/uninstalled" ]
  uri = "/webhooks/app/uninstalled"

  [[webhooks.subscriptions]]
  topics = [ "app/scopes_update" ]
  uri = "/webhooks/app/scopes_update"

  [[webhooks.subscriptions]]
  topics = [ "customers/create" ]
  uri = "/webhooks/customers_create"

  [[webhooks.subscriptions]]
  compliance_topics = [
    "customers/data_request",
    "customers/redact",
    "shop/redact",
  ]
  uri = "/webhooks/compliance"

[access_scopes]
scopes = "read_companies,read_customers,read_locales,read_markets,read_online_store_pages,read_themes,read_validations,write_app_proxy,write_companies,write_customers,write_online_store_pages,write_products,write_themes,write_validations"

[auth]
redirect_urls = [
  "${baseOrigin}/auth/callback",
  "${baseOrigin}/api/auth",
]

[app_proxy]
url = "${baseOrigin}/api"
subpath = "customer-approval"
prefix = "apps"

[network_access]
allowed_sources = [
  "https://flagcdn.com",
  "https://fonts.googleapis.com",
  "https://fonts.gstatic.com",
  "https://nominatim.openstreetmap.org",
]
`;

  fs.writeFileSync(CONFIG_FILE, restored, "utf8");
  const verify = inspectShopifyTomlFile(CONFIG_FILE);
  if (KNOWN_PROD_SHOPIFY_CLIENT_IDS.has(verify.clientId)) {
    console.error("[RESTORE STAGING TOML] Verification failed: production client_id detected.");
    process.exit(1);
  }
  for (const h of verify.referencedHosts) {
    if (KNOWN_PROD_APP_HOSTS.has(h)) {
      console.error(`[RESTORE STAGING TOML] Verification failed: production host "${h}" detected.`);
      process.exit(1);
    }
  }
  console.log(`[RESTORE STAGING TOML] Restored and verified shopify.app.staging-dev.toml for "${appName}" (${verify.clientId}).`);
}

main();
