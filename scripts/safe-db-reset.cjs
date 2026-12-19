#!/usr/bin/env node
"use strict";

/**
 * Protected wrapper around `prisma migrate reset`.
 * Refuses to execute unless the environment is positively identified as a
 * disposable local database AND explicit reset confirmation is provided.
 */

const { spawnSync } = require("node:child_process");
const { assertSafeDevEnvironment } = require("./dev-safety-guard.cjs");

const userArgs = process.argv.slice(2);
assertSafeDevEnvironment({ mode: "db-reset", argv: userArgs });

const result = spawnSync("npx", ["prisma", "migrate", "reset", ...userArgs], {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

process.exit(result.status === null ? 1 : result.status);
