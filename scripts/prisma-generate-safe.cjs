#!/usr/bin/env node
"use strict";

/**
 * Local Prisma Client generator wrapper.
 * - Never executes database connections or migrations.
 * - Records schema SHA-256 and @prisma/client version metadata on every successful generate.
 * - On Windows DLL EPERM locks, refuses to reuse stale artifacts unless `--strict` is NOT set
 *   AND the existing generated client's recorded schema SHA-256 and Prisma version match exactly.
 */

const { execSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const META_FILENAME = ".approvefy-generate-meta.json";

function computeWorkspacePrismaIdentity(rootDir = process.cwd()) {
  const schemaPath = path.join(rootDir, "prisma", "schema.prisma");
  const clientPkgPath = path.join(rootDir, "node_modules", "@prisma", "client", "package.json");
  const schemaSha256 = fs.existsSync(schemaPath)
    ? crypto.createHash("sha256").update(fs.readFileSync(schemaPath)).digest("hex")
    : null;
  let prismaClientVersion = null;
  if (fs.existsSync(clientPkgPath)) {
    try {
      prismaClientVersion = JSON.parse(fs.readFileSync(clientPkgPath, "utf8")).version || null;
    } catch {
      prismaClientVersion = null;
    }
  }
  return { schemaSha256, prismaClientVersion };
}

function canReuseGeneratedClient(rootDir = process.cwd()) {
  const clientDir = path.join(rootDir, "node_modules", ".prisma", "client");
  const indexPath = path.join(clientDir, "index.js");
  const metaPath = path.join(clientDir, META_FILENAME);
  if (!fs.existsSync(indexPath) || !fs.existsSync(metaPath)) {
    return { reusable: false, reason: "Missing generated client index.js or freshness metadata." };
  }
  const current = computeWorkspacePrismaIdentity(rootDir);
  if (!current.schemaSha256 || !current.prismaClientVersion) {
    return { reusable: false, reason: "Could not verify current schema.prisma or @prisma/client version." };
  }
  try {
    const saved = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    if (saved.schemaSha256 !== current.schemaSha256) {
      return { reusable: false, reason: "Existing Prisma Client was generated from a different prisma/schema.prisma." };
    }
    if (saved.prismaClientVersion !== current.prismaClientVersion) {
      return {
        reusable: false,
        reason: `Existing Prisma Client version (${saved.prismaClientVersion}) differs from installed @prisma/client (${current.prismaClientVersion}).`,
      };
    }
    const generatedIndexPath = path.join(clientDir, "index.js");
    const generatedIndex = fs.existsSync(generatedIndexPath)
      ? fs.readFileSync(generatedIndexPath, "utf8")
      : "";
    if (/"engineType":\s*"client"/.test(generatedIndex)) {
      return {
        reusable: false,
        reason: "Existing Prisma Client was generated for the Workers rust-free engine.",
      };
    }
    return { reusable: true, reason: "Verified matching schema SHA-256 and @prisma/client version." };
  } catch {
    return { reusable: false, reason: "Could not parse freshness metadata JSON." };
  }
}

function writeGenerateMeta(rootDir = process.cwd()) {
  const clientDir = path.join(rootDir, "node_modules", ".prisma", "client");
  if (!fs.existsSync(clientDir)) return;
  const current = computeWorkspacePrismaIdentity(rootDir);
  const payload = {
    schemaSha256: current.schemaSha256,
    prismaClientVersion: current.prismaClientVersion,
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(clientDir, META_FILENAME), JSON.stringify(payload, null, 2) + "\n", "utf8");
}

if (require.main === module) {
  const forceRun = process.argv.includes("--force");
  const strictMode = process.argv.includes("--strict");

  // Vercel runs prisma generate once in vercel-build (after npm ci --ignore-scripts).
  if (!forceRun && !strictMode && process.env.VERCEL === "1") {
    process.exit(0);
  }

  try {
    const stdio = ["ignore", "pipe", "pipe"];
    execSync("node ./node_modules/prisma/build/index.js generate", { stdio });
    writeGenerateMeta(process.cwd());
  } catch (error) {
    const stdout = error && error.stdout ? String(error.stdout) : "";
    const stderr = error && error.stderr ? String(error.stderr) : "";
    const message = error instanceof Error ? error.message : "";
    const combined = `${stdout}\n${stderr}\n${message}`;

    if (!strictMode && combined.includes("EPERM")) {
      const check = canReuseGeneratedClient(process.cwd());
      if (check.reusable) {
        console.warn(
          "[prisma-generate-safe] Windows EPERM on engine rename; reusing verified matching Prisma Client."
        );
        process.exit(0);
      }
      console.error(
        `[prisma-generate-safe] Refusing to reuse Prisma Client after EPERM: ${check.reason} Stop any locking Node process and re-run prisma generate.`
      );
    }
    process.stderr.write(combined);
    process.exit(1);
  }
}

module.exports = {
  META_FILENAME,
  computeWorkspacePrismaIdentity,
  canReuseGeneratedClient,
  writeGenerateMeta,
};
