#!/usr/bin/env node
/** Same as `shopify app dev` but injects `--client-id` from SHOPIFY_CLIENT_ID / SHOPIFY_API_KEY when omitted. */
const { spawn } = require("child_process");
const { clientIdExtraArgs } = require("./shopify-cli-client-args.cjs");
const { assertSafeDevEnvironment } = require("./dev-safety-guard.cjs");

const userArgs = process.argv.slice(2);
const extraClientArgs = clientIdExtraArgs(userArgs);
const devArgs = [...extraClientArgs, ...userArgs];

// Fail closed before starting Shopify CLI against production config or credentials.
assertSafeDevEnvironment({ mode: "shopify-dev", argv: devArgs });

const args = ["app", "dev", ...devArgs];

const proc = spawn("shopify", args, {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

proc.on("exit", (code) => process.exit(code ?? 0));
