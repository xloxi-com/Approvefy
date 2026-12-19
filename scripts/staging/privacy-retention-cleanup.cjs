#!/usr/bin/env node
/**
 * Phase 17 — Staging privacy retention cleanup (dry-run by default).
 *
 * Usage:
 *   node scripts/staging/privacy-retention-cleanup.cjs --shop=test-kqnmlfaz.myshopify.com
 *   node scripts/staging/privacy-retention-cleanup.cjs --shop=... --execute
 *
 * Refuses non-staging DATABASE_URL unless APPROVEFY_ALLOW_PRIVACY_RETENTION_ON_ANY_DB=1.
 */
const path = require("path");
const { pathToFileURL } = require("url");

async function main() {
  const args = process.argv.slice(2);
  const shopArg = args.find((a) => a.startsWith("--shop="));
  const shop = shopArg ? shopArg.slice("--shop=".length).trim() : "";
  const execute = args.includes("--execute");
  if (!shop) {
    console.error("Missing --shop=<myshopify-domain>");
    process.exit(2);
  }

  const dbUrl = process.env.DATABASE_URL || "";
  const allowAny = process.env.APPROVEFY_ALLOW_PRIVACY_RETENTION_ON_ANY_DB === "1";
  const stagingLike =
    dbUrl.includes("approvefy_v2_staging") ||
    dbUrl.includes("127.0.0.1") ||
    dbUrl.includes("localhost");
  if (!stagingLike && !allowAny) {
    console.error("Refusing: DATABASE_URL does not look like isolated staging.");
    process.exit(3);
  }

  process.env.APPROVEFY_ISOLATED_TEST = process.env.APPROVEFY_ISOLATED_TEST || "1";

  // Load via tsx/register path used by other staging scripts when available.
  let runPrivacyRetentionCleanup;
  try {
    const { register } = require("node:module");
    const { pathToFileURL: p2u } = require("node:url");
    register("tsx/esm", p2u("./"));
    const mod = await import(
      pathToFileURL(path.join(__dirname, "../../app/lib/privacy-retention.server.ts")).href
    );
    runPrivacyRetentionCleanup = mod.runPrivacyRetentionCleanup;
  } catch {
    console.error("Failed to load privacy-retention.server.ts (tsx required).");
    process.exit(4);
  }

  const report = await runPrivacyRetentionCleanup({
    shop,
    dryRun: !execute,
  });
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
