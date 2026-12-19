#!/usr/bin/env node
// `npm run dev:shopify` — requires Shopify Partners CLI access.
// If `.env` SHOPIFY_API_KEY (or SHOPIFY_CLIENT_ID) is an app YOUR login owns, it overrides stale shopify.app*.toml client_id.
// For localhost without tunnel: `npm run dev`
// Wrapper shifts theme extension dev server to port 9295 when default clashes.
const { spawn, execSync } = require("child_process");
const { clientIdExtraArgs } = require("./shopify-cli-client-args.cjs");
const { assertSafeDevEnvironment } = require("./dev-safety-guard.cjs");

const userArgs = process.argv.slice(2);
const cliTail = clientIdExtraArgs(userArgs);
const combinedArgs = [...cliTail, ...userArgs];

// Fail closed before starting Shopify CLI against any unverified or production config.
assertSafeDevEnvironment({ mode: "shopify-dev", argv: combinedArgs });

// Run prisma generate first (before any process locks the file - fixes EPERM on Windows)
try {
  execSync("npx prisma generate", { stdio: "inherit" });
} catch (_) {
  // Continue - client might already exist
}

const devStore = (process.env.APPROVEFY_DEV_STORE || "test-kqnmlfaz.myshopify.com").trim();
const hasStoreArg = userArgs.some((a) => a === "--store" || a.startsWith("--store="));

const proc = spawn(
  "shopify",
  [
    "app",
    "dev",
    ...combinedArgs,
    ...(hasStoreArg ? [] : ["--store", devStore]),
    "--theme-app-extension-port",
    "9295",
  ],
  { stdio: "inherit", shell: true }
);

proc.on("exit", (code) => process.exit(code ?? 0));
