import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Locates Shopify's official function-runner binary on Windows developer machines
 * and Linux CI runners. Prefers FUNCTION_RUNNER_BIN when that path exists.
 */
export function findFunctionRunnerBinary(repoRoot) {
  const explicit = String(process.env.FUNCTION_RUNNER_BIN || "").trim();
  if (explicit && fs.existsSync(explicit)) return explicit;

  const searchDirs = [
    path.join(process.env.APPDATA || "", "npm", "node_modules", "@shopify", "cli", "bin"),
    path.join(repoRoot, "node_modules", "@shopify", "cli", "bin"),
    path.join(process.env.LOCALAPPDATA || "", "shopify-cli-nodejs", "Cache", "function-runner"),
    path.join(process.env.HOME || "", ".cache", "shopify-cli-nodejs", "Cache", "function-runner"),
    "/usr/local/bin",
    "/usr/bin",
  ];
  for (const dir of searchDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    const found = fs.readdirSync(dir).find((f) => /^function-runner(?:-[\w.-]+)?(?:\.exe)?$/i.test(f));
    if (found) return path.join(dir, found);
  }

  const whichCmd = process.platform === "win32" ? "where" : "which";
  const which = spawnSync(whichCmd, ["function-runner"], { encoding: "utf8" });
  if (which.status === 0) {
    const first = which.stdout.trim().split(/\r?\n/)[0];
    if (first && fs.existsSync(first)) return first;
  }
  return null;
}
