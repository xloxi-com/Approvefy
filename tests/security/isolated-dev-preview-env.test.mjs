import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { describe, test } from "node:test";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const guard = require("../../scripts/dev-safety-guard.cjs");
const preview = require("../../scripts/staging/isolated-preview-env.cjs");

const PREVIEW_CLIENT = preview.AUTHORIZED_PREVIEW_APP_ID;
const PROD_CLIENT = "d915bdc3b1b08393f68636970989c5e8";
const AUTH_STORE = preview.AUTHORIZED_PREVIEW_STORE;
const STAGING_DB = preview.LOCAL_STAGING_DB;

function baseIsolatedEnv(overrides = {}) {
  return {
    NODE_ENV: "development",
    APPROVEFY_DEV_ENV: "local",
    APPROVEFY_ISOLATED_TEST: "0",
    APPROVEFY_EXPECTED_DEV_CLIENT_ID: PREVIEW_CLIENT,
    APPROVEFY_DEV_ALLOWED_SHOP: AUTH_STORE,
    APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP: PREVIEW_CLIENT,
    APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE: AUTH_STORE,
    DATABASE_URL: STAGING_DB,
    DIRECT_URL: STAGING_DB,
    APPROVEFY_LOCAL_STORAGE_DIR: preview.LOCAL_STORAGE_DIR,
    APPROVEFY_ENCRYPTION_KEY: "a".repeat(64),
    APPROVEFY_DEV_RECOVERY_TOKEN: "b".repeat(64),
    APPROVEFY_DISABLE_OUTBOUND_EMAIL: "1",
    SHOPIFY_APP_SUBSCRIPTION_TEST: "true",
    SHOPIFY_API_KEY: PREVIEW_CLIENT,
    SHOPIFY_CLIENT_ID: PREVIEW_CLIENT,
    ...overrides,
  };
}

describe("Isolated V2 Shopify preview env bridge", () => {
  test("1. Missing APPROVEFY_DEV_ENV → rejected by safety guard", () => {
    const res = guard.evaluateDevSafety({
      mode: "localhost",
      env: baseIsolatedEnv({ APPROVEFY_DEV_ENV: undefined }),
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("APPROVEFY_DEV_ENV")));
  });

  test("2. Missing DATABASE_URL → rejected by safety guard", () => {
    const res = guard.evaluateDevSafety({
      mode: "localhost",
      env: baseIsolatedEnv({ DATABASE_URL: "" }),
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("DATABASE_URL is not set")));
  });

  test("3. Production Shopify API key without authorized preview markers → rejected", () => {
    const res = guard.evaluateDevSafety({
      mode: "localhost",
      env: {
        APPROVEFY_DEV_ENV: "local",
        DATABASE_URL: STAGING_DB,
        DIRECT_URL: STAGING_DB,
        SHOPIFY_API_KEY: PROD_CLIENT,
        SHOPIFY_CLIENT_ID: PROD_CLIENT,
        // intentionally omit APPROVEFY_AUTHORIZED_DEV_PREVIEW_*
      },
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("production Approvefy Shopify App client_id")));
  });

  test("4. Remote database host → rejected", () => {
    const res = guard.evaluateDevSafety({
      mode: "localhost",
      env: baseIsolatedEnv({
        DATABASE_URL: "postgresql://u:p@db.remote.example.invalid:5432/approvefy_v2_staging",
        DIRECT_URL: "postgresql://u:p@db.remote.example.invalid:5432/approvefy_v2_staging",
      }),
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("remote host") || e.includes("not local")));
  });

  test("5. Wrong local database name → rejected by bridge validator", () => {
    const errors = preview.validateIsolatedPreviewEnv(
      baseIsolatedEnv({
        DATABASE_URL: "postgresql://postgres@127.0.0.1:55433/postgres?schema=public",
        DIRECT_URL: "postgresql://postgres@127.0.0.1:55433/postgres?schema=public",
      }),
    );
    assert.ok(errors.some((e) => e.includes("approvefy_v2_staging")));
  });

  test("6. Correct isolated staging DB + verified staging app → accepted", () => {
    const env = baseIsolatedEnv();
    const validationErrors = preview.validateIsolatedPreviewEnv(env);
    assert.deepEqual(validationErrors, []);

    const res = guard.evaluateDevSafety({ mode: "localhost", env });
    assert.equal(res.ok, true, res.errors.join("; "));

    const shopifyDev = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env,
      argv: [`--config=staging-dev`, `--store=${AUTH_STORE}`],
      cwd: path.resolve("."),
    });
    assert.equal(shopifyDev.ok, true, shopifyDev.errors.join("; "));
  });

  test("7. Wrong Shopify store → rejected by bridge validator and shopify-dev exception", () => {
    const wrongStore = "other-store.myshopify.com";
    const env = baseIsolatedEnv({
      APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE: wrongStore,
      APPROVEFY_DEV_ALLOWED_SHOP: wrongStore,
    });
    const bridgeErrors = preview.validateIsolatedPreviewEnv(env);
    assert.ok(bridgeErrors.some((e) => e.includes("AUTHORIZED_DEV_PREVIEW_STORE")));

    const guardRes = guard.evaluateDevSafety({
      mode: "shopify-dev",
      env: baseIsolatedEnv({
        APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE: AUTH_STORE,
        APPROVEFY_DEV_ALLOWED_SHOP: AUTH_STORE,
      }),
      argv: [`--config=staging-dev`, `--store=${wrongStore}`],
      cwd: path.resolve("."),
    });
    assert.equal(guardRes.ok, false);
  });

  test("8. Child-process environment propagation via bridge → verified", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-web-bridge-"));
    const bridgePath = path.join(tmpDir, ".isolated-web-env.json");
    try {
      const source = baseIsolatedEnv();
      preview.writeIsolatedWebEnvBridge(source, {
        APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: bridgePath,
      });
      assert.ok(fs.existsSync(bridgePath));

      const loaded = preview.loadIsolatedWebEnvBridge({
        APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: bridgePath,
      });
      assert.equal(loaded.ok, true, loaded.reason);
      assert.equal(loaded.env.APPROVEFY_DEV_ENV, "local");
      assert.equal(loaded.env.DATABASE_URL, STAGING_DB);
      assert.equal(loaded.env.SHOPIFY_API_KEY, PREVIEW_CLIENT);
      assert.equal(loaded.env.APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE, AUTH_STORE);

      // Simulate Shopify CLI stripping APPROVEFY_*/DATABASE_URL but injecting API key + secret.
      const cliStripped = {
        NODE_ENV: "development",
        PATH: process.env.PATH,
        SHOPIFY_API_KEY: PREVIEW_CLIENT,
        SHOPIFY_API_SECRET: "cli-injected-secret-not-a-real-secret",
        SHOPIFY_APP_URL: "https://tunnel.example.invalid",
        PORT: "8099",
      };
      const merged = preview.mergeIsolatedWebProcessEnv(cliStripped, loaded.env);
      assert.equal(merged.APPROVEFY_DEV_ENV, "local");
      assert.equal(merged.DATABASE_URL, STAGING_DB);
      assert.equal(merged.SHOPIFY_API_SECRET, "cli-injected-secret-not-a-real-secret");
      assert.equal(merged.SHOPIFY_APP_URL, "https://tunnel.example.invalid");

      const afterMerge = guard.evaluateDevSafety({ mode: "localhost", env: merged });
      assert.equal(afterMerge.ok, true, afterMerge.errors.join("; "));

      // Reject bridge pointing at remote DB
      fs.writeFileSync(
        bridgePath,
        JSON.stringify({
          version: 1,
          env: {
            ...loaded.env,
            DATABASE_URL: "postgresql://u:p@db.evil.example.invalid:5432/approvefy_v2_staging",
            DIRECT_URL: "postgresql://u:p@db.evil.example.invalid:5432/approvefy_v2_staging",
          },
        }),
        "utf8",
      );
      const rejected = preview.loadIsolatedWebEnvBridge({
        APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: bridgePath,
      });
      assert.equal(rejected.ok, false);
      assert.equal(rejected.reason, "bridge-rejected");

      preview.clearIsolatedWebEnvBridge({
        APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: bridgePath,
      });
      assert.equal(fs.existsSync(bridgePath), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("web-dev.cjs and runner wire the bridge; shopify.web.toml uses web-dev", () => {
    const repoRoot = path.resolve(".");
    const webToml = fs.readFileSync(path.join(repoRoot, "shopify.web.toml"), "utf8");
    assert.match(webToml, /dev\s*=\s*"node scripts\/staging\/web-dev\.cjs"/);
    assert.equal(/dev-safety-guard\.cjs --mode=localhost &&/.test(webToml), false);

    const runner = fs.readFileSync(
      path.join(repoRoot, "scripts/staging/run-shopify-dev-isolated.cjs"),
      "utf8",
    );
    assert.match(runner, /writeIsolatedWebEnvBridge/);
    assert.match(runner, /clearIsolatedWebEnvBridge/);
    assert.match(runner, /isolated-preview-env\.cjs/);
    assert.match(runner, /dev-registration-password\.key/);
    assert.match(runner, /APPROVEFY_REGISTRATION_PASSWORD_KEY/);
    assert.match(runner, /APPROVEFY_LEGACY_PASSWORD_WORKFLOW: "0"/);
    assert.ok(preview.BRIDGE_ENV_KEYS.includes("APPROVEFY_REGISTRATION_PASSWORD_KEY"));
    assert.ok(preview.BRIDGE_ENV_KEYS.includes("APPROVEFY_LEGACY_PASSWORD_WORKFLOW"));

    const webDev = fs.readFileSync(path.join(repoRoot, "scripts/staging/web-dev.cjs"), "utf8");
    assert.match(webDev, /loadIsolatedWebEnvBridge/);
    assert.match(webDev, /mergeIsolatedWebProcessEnv/);
    assert.match(webDev, /mode:\s*"localhost"/);
    assert.match(webDev, /"@react-router",\s*"dev",\s*"bin\.js"/);

    const stagingToml = fs.readFileSync(path.join(repoRoot, "shopify.app.staging-dev.toml"), "utf8");
    const prodToml = fs.readFileSync(path.join(repoRoot, "shopify.app.toml"), "utf8");
    const stagingId = stagingToml.match(/^\s*client_id\s*=\s*"([^"]+)"/m)?.[1];
    const prodId = prodToml.match(/^\s*client_id\s*=\s*"([^"]+)"/m)?.[1];
    assert.equal(stagingId, PREVIEW_CLIENT);
    assert.equal(prodId, PROD_CLIENT);
    assert.notEqual(stagingId, prodId);
  });

  test("9. Bridge whose writer runner is gone → rejected as stale", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-web-bridge-"));
    const bridgePath = path.join(tmpDir, ".isolated-web-env.json");
    const bridgeEnv = { APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: bridgePath };
    try {
      preview.writeIsolatedWebEnvBridge(baseIsolatedEnv(), bridgeEnv);

      const stale = preview.loadIsolatedWebEnvBridge(bridgeEnv, { isProcessAlive: () => false });
      assert.equal(stale.ok, false);
      assert.equal(stale.reason, "bridge-stale");

      const live = preview.loadIsolatedWebEnvBridge(bridgeEnv);
      assert.equal(live.ok, true, live.reason);

      const payload = JSON.parse(fs.readFileSync(bridgePath, "utf8"));
      delete payload.writerPid;
      fs.writeFileSync(bridgePath, JSON.stringify(payload), "utf8");
      assert.equal(preview.loadIsolatedWebEnvBridge(bridgeEnv).reason, "bridge-stale");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("10. web-dev removes a stale bridge and fails closed without starting React Router", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-web-bridge-"));
    const bridgePath = path.join(tmpDir, ".isolated-web-env.json");
    try {
      preview.writeIsolatedWebEnvBridge(baseIsolatedEnv(), {
        APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: bridgePath,
      });
      const deadPid = spawnSync(process.execPath, ["-e", ""]).pid;
      const payload = JSON.parse(fs.readFileSync(bridgePath, "utf8"));
      payload.writerPid = deadPid;
      fs.writeFileSync(bridgePath, JSON.stringify(payload), "utf8");

      const out = spawnSync(process.execPath, [path.resolve("scripts/staging/web-dev.cjs")], {
        encoding: "utf8",
        timeout: 15_000,
        env: {
          PATH: process.env.PATH,
          SYSTEMROOT: process.env.SYSTEMROOT,
          APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: bridgePath,
        },
      });
      assert.equal(out.status, 1);
      const combined = `${out.stdout}\n${out.stderr}`;
      assert.match(combined, /stale isolated env bridge/);
      assert.match(combined, /run-shopify-dev-isolated\.cjs/);
      assert.equal(fs.existsSync(bridgePath), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("11. probeTcpPort distinguishes listening and closed ports", async () => {
    const net = await import("node:net");
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    assert.equal(await preview.probeTcpPort("127.0.0.1", port), true);
    await new Promise((resolve) => server.close(resolve));
    assert.equal(await preview.probeTcpPort("127.0.0.1", port, 1000), false);
  });

  test("web-dev without bridge still fails closed when env is empty (CLI-stripped case)", () => {
    const script = path.resolve("scripts/staging/web-dev.cjs");
    const out = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        // No APPROVEFY_DEV_ENV / DATABASE_URL — and no bridge path override with a file
        APPROVEFY_ISOLATED_WEB_BRIDGE_PATH: path.join(
          os.tmpdir(),
          `approvefy-missing-bridge-${process.pid}.json`,
        ),
        SHOPIFY_API_KEY: PROD_CLIENT,
      },
    });
    assert.notEqual(out.status, 0);
    const combined = `${out.stdout}\n${out.stderr}`;
    assert.match(combined, /APPROVEFY SAFETY GUARD|APPROVEFY_DEV_ENV|DATABASE_URL/);
    assert.ok(!combined.includes(STAGING_DB.split("@")[0])); // no raw userinfo leak
  });
});
