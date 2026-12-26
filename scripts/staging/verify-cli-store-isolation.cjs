#!/usr/bin/env node
"use strict";

/**
 * Fail-closed verification that the installed Shopify CLI can apply app URL
 * overrides only to the chosen Next-Gen Dev Platform store preview.
 *
 * This inspects the locally installed CLI package. It does not authenticate,
 * start `shopify app dev`, or transmit app configuration.
 */

const fs = require("node:fs");
const path = require("node:path");

const REQUIRED_CLI_MARKERS = [
  "/app_dev/unstable/graphql.json",
  "shopFqdn",
  "devSessionCreate",
  "devSessionUpdate",
  "devSessionDelete",
  "updateURLs is not implemented",
  "setDevApplicationURLs",
  "automatically_update_urls_on_dev",
  "patchAppConfiguration",
];

function resolveInstalledCliRoot() {
  const candidates = [];
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, "npm", "node_modules", "@shopify", "cli"));
  }
  candidates.push(path.join(path.dirname(process.execPath), "node_modules", "@shopify", "cli"));
  // On POSIX npm installs global packages under <prefix>/lib/node_modules,
  // while the Node executable is located at <prefix>/bin/node.
  if (process.platform !== "win32") {
    candidates.push(path.resolve(path.dirname(process.execPath), "..", "lib", "node_modules", "@shopify", "cli"));
  }
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
  }
  return null;
}

function collectCliSource(cliRoot) {
  const distDir = path.join(cliRoot, "dist");
  if (!fs.existsSync(distDir)) return "";
  const files = fs.readdirSync(distDir).filter((name) => name.endsWith(".js"));
  return files.map((name) => fs.readFileSync(path.join(distDir, name), "utf8")).join("\n");
}

function verifyInstalledShopifyCliStoreIsolation(options = {}) {
  const errors = [];
  const cliRoot = options.cliRoot || resolveInstalledCliRoot();
  if (!cliRoot) {
    errors.push("Installed Shopify CLI package was not found. Global @shopify/cli is required.");
    return { ok: false, version: null, errors };
  }

  let version = null;
  try {
    version = JSON.parse(fs.readFileSync(path.join(cliRoot, "package.json"), "utf8")).version || null;
  } catch {
    errors.push("Installed Shopify CLI package.json could not be read.");
    return { ok: false, version: null, errors };
  }

  const source = collectCliSource(cliRoot);
  if (!source) {
    errors.push("Installed Shopify CLI dist sources were not found.");
    return { ok: false, version, errors };
  }

  for (const marker of REQUIRED_CLI_MARKERS) {
    if (!source.includes(marker)) {
      errors.push(`Installed Shopify CLI ${version || "<unknown>"} is missing required store-preview marker: ${marker}`);
    }
  }

  // Next-Gen CLI 5.x stubs Partner Dashboard URL updates. The stub still returns
  // an empty `appUpdate` payload, so isolation is proven by the unimplemented
  // marker rather than by the absence of that identifier.
  const updateUrlsNoop = /async updateURLs\([^)]*\)\{return [^}]*updateURLs is not implemented/;
  if (!updateUrlsNoop.test(source)) {
    errors.push(
      `Installed Shopify CLI ${version || "<unknown>"} does not keep Partner Dashboard updateURLs unimplemented.`,
    );
  }

  return { ok: errors.length === 0, version, errors };
}

function main() {
  const result = verifyInstalledShopifyCliStoreIsolation();
  if (!result.ok) {
    console.error("[APPROVEFY V2 DEV] BLOCKED: Shopify CLI store-specific URL isolation could not be verified.");
    for (const error of result.errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log(
    `[APPROVEFY V2 DEV] Shopify CLI ${result.version} supports store-specific Next-Gen dev preview URL overrides.`,
  );
}

if (require.main === module) main();

module.exports = {
  REQUIRED_CLI_MARKERS,
  resolveInstalledCliRoot,
  verifyInstalledShopifyCliStoreIsolation,
};
