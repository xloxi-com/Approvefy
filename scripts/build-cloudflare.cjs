#!/usr/bin/env node
"use strict";

/**
 * Cloudflare Workers production build.
 * Does not deploy. Restores the default Prisma Client afterwards so Vercel/Node
 * tests keep the native engine.
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const previewBuild = process.argv.includes("--preview");
const productionBuild = process.argv.includes("--production");
if (previewBuild && productionBuild) {
  console.error("[build-cloudflare] Use either --preview or --production, not both.");
  process.exit(1);
}

function run(command, args, extraEnv = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: false,
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

run(process.execPath, ["scripts/generate-workers-bundled-assets.mjs"]);
run(process.execPath, ["scripts/prisma-generate-workers.cjs"]);

const workersWasm = fs.readFileSync(
  path.join(process.cwd(), "node_modules", ".prisma", "client", "wasm.js"),
  "utf8",
);
if (!/"engineType":\s*"client"/.test(workersWasm)) {
  console.error(
    "[build-cloudflare] Prisma Workers generate did not produce the rust-free wasm client.",
  );
  restoreNativePrisma();
  process.exit(1);
}

const build = spawnSync(
  process.execPath,
  ["node_modules/@react-router/dev/bin.js", "build"],
  {
    stdio: "inherit",
    shell: false,
    env: (() => {
      const nextEnv = {
        ...process.env,
        APPROVEFY_RUNTIME: "cloudflare",
        APPROVEFY_PREVIEW_BUILD: previewBuild ? "1" : "0",
        NODE_ENV: "production",
        // Never copy local `.env` secrets into the Worker build output.
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
      };
      // Vite + Cloudflare plugin flatten wrangler env at build time.
      if (productionBuild) nextEnv.CLOUDFLARE_ENV = "production";
      else delete nextEnv.CLOUDFLARE_ENV;
      return nextEnv;
    })(),
  },
);

function restoreNativePrisma() {
  const restore = spawnSync(
    process.execPath,
    ["scripts/prisma-generate-safe.cjs", "--force"],
    { stdio: "inherit", env: process.env },
  );
  const generatedIndex = fs.readFileSync(
    path.join(process.cwd(), "node_modules", ".prisma", "client", "index.js"),
    "utf8",
  );
  if (restore.status !== 0 || /"engineType":\s*"client"/.test(generatedIndex)) {
    console.error(
      "[build-cloudflare] Failed to restore the default Node Prisma Client after the Cloudflare build.",
    );
    process.exit(restore.status || 1);
  }
}

if (build.status !== 0) {
  restoreNativePrisma();
  process.exit(build.status || 1);
}

const leakedDevVars = path.join(process.cwd(), "build", "server", ".dev.vars");
if (fs.existsSync(leakedDevVars)) {
  fs.unlinkSync(leakedDevVars);
  restoreNativePrisma();
  console.error(
    "[build-cloudflare] Refusing to keep Worker build output that copied local secret files.",
  );
  process.exit(1);
}

function collectJsFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectJsFiles(full, acc);
    else if (/\.(js|mjs|cjs)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

restoreNativePrisma();

const workerJs = collectJsFiles(path.join(process.cwd(), "build", "server"));
const unresolvedPrisma = workerJs.filter((file) =>
  fs.readFileSync(file, "utf8").includes(".prisma/client/default"),
);
const bundledSharp = workerJs.filter((file) => {
  const source = fs.readFileSync(file, "utf8");
  return (
    source.includes('from "sharp"') ||
    source.includes("from 'sharp'") ||
    source.includes("@img/sharp-") ||
    source.includes("sharp.node")
  );
});
if (unresolvedPrisma.length > 0 || bundledSharp.length > 0) {
  console.error(
    "[build-cloudflare] Worker bundle still contains unresolved Prisma or native Sharp imports.",
  );
  process.exit(1);
}
