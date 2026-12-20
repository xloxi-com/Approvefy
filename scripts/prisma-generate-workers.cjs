#!/usr/bin/env node
"use strict";

/**
 * Generate a Workers-compatible Prisma Client without upgrading Prisma.
 * Vercel keeps the default native engine generate path.
 *
 * Prisma 6.16+ rust-free mode (`engineType = "client"`) is required on Workers
 * because the native query engine cannot run in workerd. The official docs
 * recommend the `prisma-client` generator; this project stays on
 * `prisma-client-js` to avoid a generator/output migration.
 */

const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const rootDir = process.cwd();
const sourceSchema = path.join(rootDir, "prisma", "schema.prisma");
const tempSchema = path.join(rootDir, "prisma", ".tmp-workers-schema.prisma");

function withClientEngine(schema) {
  if (/engineType\s*=/.test(schema)) {
    return schema.replace(/engineType\s*=\s*"[^"]+"/, 'engineType      = "client"');
  }
  return schema.replace(
    /generator client \{/,
    'generator client {\n  engineType      = "client"',
  );
}

if (require.main === module) {
  const original = fs.readFileSync(sourceSchema, "utf8");
  fs.writeFileSync(tempSchema, withClientEngine(original), "utf8");
  try {
    execSync(
      `node ./node_modules/prisma/build/index.js generate --schema "${tempSchema}"`,
      { stdio: "inherit", env: { ...process.env, PRISMA_CLIENT_ENGINE_TYPE: "client" } },
    );
  } finally {
    try {
      fs.unlinkSync(tempSchema);
    } catch {
      // ignore cleanup
    }
  }
}

module.exports = { withClientEngine };
