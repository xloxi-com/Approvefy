// Imports an app TypeScript module for unit tests. `*.server` imports that are not listed in
// `keepServerModules` are replaced with empty stubs, so no database or Shopify client is loaded.
import * as esbuild from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ALWAYS_KEEP_SERVER_MODULES = [
  "runtime.server",
  "request-context.server",
  "request-inflight.server",
  "background-task.server",
  // Pure path helper with no I/O. Stubbing it makes normalizeAppProxyBase undefined.
  "app-proxy-path.server",
  // Pure thrown-value formatter with no I/O.
  "unknown-thrown.server",
];

/** Default idle stub: password workflow stays off unless a test keeps the real module. */
const DEFAULT_SERVER_STUBS = {
  "classic-account-activation.server": `
    export async function resolveClassicCustomerActivation() {
      return { activationUrl: null, state: null, inviteSent: false };
    }
    export async function inviteClassicCustomerIfNotEnabled() { return false; }
  `,
  "legacy-password-approval.server": `
    export async function activateNewClassicCustomerWithStoredPassword() {
      return { activated: false, usedPasswordWorkflow: false, activationUrl: null };
    }
    export async function assertStoredRegistrationPasswordUsable() {}
    export async function deleteStoredRegistrationPassword() {}
    export async function markCreatedCustomerForPasswordActivation() {}
    export async function registrationCreatedCustomerForPasswordActivation() {
      return false;
    }
  `,
};

/** `stubs` maps a `*.server` module basename to ESM source used instead of the empty stub. */
export async function loadTsModule(relativeEntry, { keepServerModules = [], stubs = {} } = {}) {
  const entry = path.join(repoRoot, relativeEntry);
  const keep = new Set([
    path.basename(entry, ".ts"),
    ...ALWAYS_KEEP_SERVER_MODULES,
    ...keepServerModules,
  ]);
  const mergedStubs = { ...DEFAULT_SERVER_STUBS, ...stubs };
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
    plugins: [
      {
        name: "stub-server-modules",
        setup(build) {
          build.onResolve({ filter: /\.server$/ }, (args) => {
            if (keep.has(path.basename(args.path))) return undefined;
            return { path: args.path, namespace: "server-stub" };
          });
          build.onLoad({ filter: /.*/, namespace: "server-stub" }, (args) => {
            const custom = mergedStubs[path.basename(args.path)];
            return custom ? { contents: custom, loader: "js" } : { contents: "module.exports = {};", loader: "js" };
          });
        },
      },
    ],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-ts-"));
  const file = path.join(dir, `${path.basename(entry, ".ts")}.mjs`);
  fs.writeFileSync(file, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Extracts top-level `function name(...) { ... }` declarations from a storefront source file. */
export function extractFunctions(relativeFile, names) {
  const src = fs.readFileSync(path.join(repoRoot, relativeFile), "utf8");
  return names
    .map((name) => {
      const start = src.indexOf(`function ${name}(`);
      if (start === -1) throw new Error(`${name} not found in ${relativeFile}`);
      let depth = 0;
      for (let i = src.indexOf("{", start); i < src.length; i++) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
      }
      throw new Error(`unbalanced braces in ${name}`);
    })
    .join("\n");
}
