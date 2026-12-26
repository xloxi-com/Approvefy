#!/usr/bin/env node
"use strict";

/**
 * Restores isolated local-preview settings in `shopify.app.staging-dev.toml`.
 *
 * This file is the owner-authorized store-specific preview config for the
 * existing production Approvefy client on test-kqnmlfaz.myshopify.com ONLY.
 *
 * Fails closed if:
 * - `client_id` is missing, a placeholder, or not the authorized Approvefy client
 * - any URL references a known production host (`approvefy.vercel.app`, etc.)
 *
 * Does not rewrite production TOML files, hosted Preview config, or databases.
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  inspectShopifyTomlFile,
  KNOWN_PROD_APP_HOSTS,
} = require("../dev-safety-guard.cjs");
const {
  AUTHORIZED_PREVIEW_APP_ID,
  AUTHORIZED_PREVIEW_STORE,
} = require("./isolated-preview-env.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CONFIG_FILE = path.join(REPO_ROOT, "shopify.app.staging-dev.toml");

function restoreBuildFlags(raw) {
  let next = raw.replace(
    /^\s*automatically_update_urls_on_dev\s*=\s*(true|false)\s*$/m,
    "automatically_update_urls_on_dev = true",
  );
  if (!/^\s*automatically_update_urls_on_dev\s*=\s*true\s*$/m.test(next)) {
    next = next.replace(
      /\[build\]\s*/m,
      "[build]\nautomatically_update_urls_on_dev = true\n",
    );
  }
  if (/^\s*dev_store_url\s*=\s*"[^"]*"\s*$/m.test(next)) {
    next = next.replace(
      /^\s*dev_store_url\s*=\s*"[^"]*"\s*$/m,
      `dev_store_url = "${AUTHORIZED_PREVIEW_STORE}"`,
    );
  } else {
    next = next.replace(
      /^\s*automatically_update_urls_on_dev\s*=\s*true\s*$/m,
      `automatically_update_urls_on_dev = true\ndev_store_url = "${AUTHORIZED_PREVIEW_STORE}"`,
    );
  }
  return next;
}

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
  if (info.clientId !== AUTHORIZED_PREVIEW_APP_ID) {
    console.error(
      "[RESTORE STAGING TOML] BLOCKED: staging-dev must keep the authorized Approvefy client_id.",
    );
    process.exit(1);
  }

  const raw = fs.readFileSync(CONFIG_FILE, "utf8");
  for (const h of KNOWN_PROD_APP_HOSTS) {
    if (raw.toLowerCase().includes(h)) {
      console.error(`[RESTORE STAGING TOML] BLOCKED: production host "${h}" found in staging-dev.toml.`);
      process.exit(1);
    }
  }

  const restored = restoreBuildFlags(raw);
  fs.writeFileSync(CONFIG_FILE, restored, "utf8");

  const verify = inspectShopifyTomlFile(CONFIG_FILE);
  if (verify.clientId !== AUTHORIZED_PREVIEW_APP_ID) {
    console.error("[RESTORE STAGING TOML] Verification failed: authorized client_id missing.");
    process.exit(1);
  }
  for (const h of verify.referencedHosts) {
    if (KNOWN_PROD_APP_HOSTS.has(h)) {
      console.error(`[RESTORE STAGING TOML] Verification failed: production host "${h}" detected.`);
      process.exit(1);
    }
  }
  const verifyRaw = fs.readFileSync(CONFIG_FILE, "utf8");
  if (!/^\s*automatically_update_urls_on_dev\s*=\s*true\s*$/m.test(verifyRaw)) {
    console.error("[RESTORE STAGING TOML] Verification failed: store-preview URL updates are not enabled.");
    process.exit(1);
  }
  if (!new RegExp(`^\\s*dev_store_url\\s*=\\s*"${AUTHORIZED_PREVIEW_STORE}"\\s*$`, "m").test(verifyRaw)) {
    console.error("[RESTORE STAGING TOML] Verification failed: authorized dev store is not pinned.");
    process.exit(1);
  }
  console.log(
    `[RESTORE STAGING TOML] Restored isolated store-preview settings for ${verify.clientId} on ${AUTHORIZED_PREVIEW_STORE}.`,
  );
}

main();
