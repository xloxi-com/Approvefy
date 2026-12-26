/**
 * Run the Node test suite as the Vercel/Node runtime.
 * Leftover Cloudflare preview flags disable the local Storage adapter and
 * make isolated upload tests talk to remote Supabase.
 */
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const env = { ...process.env };
delete env.APPROVEFY_RUNTIME;
delete env.APPROVEFY_PREVIEW_BUILD;
delete env.APPROVEFY_PREVIEW_BUILD_TARGET;
delete env.APPROVEFY_WORKER_NAME;

const result = spawnSync(
  process.execPath,
  ["--test", "tests/**/*.test.mjs", ...process.argv.slice(2)],
  {
    cwd: path.resolve(__dirname, ".."),
    env,
    stdio: "inherit",
  },
);

process.exit(result.status == null ? 1 : result.status);
