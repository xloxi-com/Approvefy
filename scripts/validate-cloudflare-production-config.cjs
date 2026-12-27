#!/usr/bin/env node
"use strict";

/**
 * Fail-closed local check for the prepared approvefy-production Wrangler env.
 * Does not deploy, create Cloudflare resources, or select a production hostname.
 * CI may still compile the production Worker bundle while placeholders remain.
 */

const fs = require("node:fs");
const path = require("node:path");

const PREVIEW_HYPERDRIVE_ID = "1c8fe8a2a9034ada83d59e8bad200b45";
const PRODUCTION_HYPERDRIVE_PLACEHOLDER =
  "REPLACE_WITH_PRODUCTION_APPROVEFY_HYPERDRIVE_ID";
const PRODUCTION_HOSTNAME_PLACEHOLDER =
  "REPLACE_WITH_OWNER_SELECTED_PRODUCTION_HOSTNAME";
const PRODUCTION_WORKERS_DEV_HOSTNAME =
  "approvefy-production.nirojannirojan68.workers.dev";

function stripJsoncComments(source) {
  let out = "";
  let i = 0;
  let inString = false;
  let quote = "";
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (inString) {
      out += ch;
      if (ch === "\\") {
        out += next || "";
        i += 2;
        continue;
      }
      if (ch === quote) inString = false;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i + 1 < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function validateProductionWranglerConfig(wrangler) {
  if (!wrangler || typeof wrangler !== "string") {
    return "wrangler.jsonc is missing.";
  }

  const productionIndex = wrangler.indexOf('"name": "approvefy-production"');
  if (productionIndex < 0) {
    return "approvefy-production Worker config is missing.";
  }

  const productionBlock = wrangler.slice(productionIndex);
  const uncommented = stripJsoncComments(wrangler);
  if (!/"workers_dev"\s*:\s*true/.test(stripJsoncComments(productionBlock))) {
    return "approvefy-production workers_dev must be true.";
  }
  if (/"routes?"\s*:|custom_domain/.test(stripJsoncComments(productionBlock))) {
    return "approvefy-production must not declare routes or custom domains while it serves on workers.dev.";
  }
  if (/"preview_urls"\s*:\s*true/.test(productionBlock)) {
    return "approvefy-production preview_urls must remain false.";
  }
  if (/"crons"/.test(stripJsoncComments(productionBlock))) {
    return "approvefy-production cron triggers must stay unset.";
  }
  if (/APPROVEFY_PREVIEW_TEST_BILLING/.test(stripJsoncComments(productionBlock))) {
    return "approvefy-production cannot enable preview billing simulation.";
  }
  if (/APPROVEFY_PREVIEW_ALLOWED_SHOP/.test(stripJsoncComments(productionBlock))) {
    return "approvefy-production cannot inherit the preview shop allowlist.";
  }
  if (
    /SKIP_APP_SUBSCRIPTION_REQUIREMENT|MERCHANT_PLAN_OVERRIDE|SHOPIFY_APP_SUBSCRIPTION_TEST/.test(
      stripJsoncComments(productionBlock),
    )
  ) {
    return "approvefy-production cannot set billing or plan override flags.";
  }
  if (stripJsoncComments(productionBlock).includes(PREVIEW_HYPERDRIVE_ID)) {
    return "approvefy-production cannot reuse the preview Hyperdrive binding.";
  }
  if (/supabase\.co/.test(uncommented)) {
    return "wrangler.jsonc must not embed Supabase hostnames in configuration values.";
  }
  if (/"secrets"/.test(uncommented)) {
    return "wrangler.jsonc must not embed secrets.";
  }

  const hostnameMatch = stripJsoncComments(productionBlock).match(
    /"SHOPIFY_APP_URL"\s*:\s*"([^"]+)"/,
  );
  const hostname = hostnameMatch?.[1] || "";
  if (
    !hostname ||
    hostname.includes(PRODUCTION_HOSTNAME_PLACEHOLDER) ||
    /approvefy-preview/i.test(hostname) ||
    !/^https:\/\//i.test(hostname)
  ) {
    return "approvefy-production hostname is missing, unresolved, or invalid. Keep the owner-selected hostname placeholder until the owner chooses it.";
  }
  let appHost = "";
  try {
    appHost = new URL(hostname).hostname.toLowerCase();
  } catch {
    appHost = "";
  }
  if (!appHost || hostname !== `https://${appHost}`) {
    return "approvefy-production SHOPIFY_APP_URL must be a bare https origin without a path or trailing slash.";
  }
  if (appHost !== PRODUCTION_WORKERS_DEV_HOSTNAME) {
    return `approvefy-production SHOPIFY_APP_URL must be https://${PRODUCTION_WORKERS_DEV_HOSTNAME}.`;
  }

  const hyperdriveMatch = stripJsoncComments(productionBlock).match(
    /"id"\s*:\s*"([^"]+)"/,
  );
  const hyperdriveId = hyperdriveMatch?.[1] || "";
  if (
    !hyperdriveId ||
    hyperdriveId === PRODUCTION_HYPERDRIVE_PLACEHOLDER ||
    hyperdriveId === PREVIEW_HYPERDRIVE_ID ||
    !/^[0-9a-f]{32}$/i.test(hyperdriveId)
  ) {
    return "approvefy-production Hyperdrive binding is missing or invalid.";
  }

  if (!/caching-disabled/.test(productionBlock)) {
    return "approvefy-production Hyperdrive query caching must remain disabled.";
  }

  return null;
}

function runCli() {
  const wranglerPath = path.join(process.cwd(), "wrangler.jsonc");
  if (!fs.existsSync(wranglerPath)) {
    console.error("[validate-cloudflare-production-config] wrangler.jsonc is missing.");
    process.exit(1);
  }
  const wrangler = fs.readFileSync(wranglerPath, "utf8");
  const failure = validateProductionWranglerConfig(wrangler);
  if (failure) {
    console.error(`[validate-cloudflare-production-config] ${failure}`);
    process.exit(1);
  }
  console.log(
    "[validate-cloudflare-production-config] production Worker config passed fail-closed checks.",
  );
}

if (require.main === module) {
  runCli();
}

module.exports = {
  stripJsoncComments,
  validateProductionWranglerConfig,
};
