/**
 * Admin error page: verifies the shared Polaris App Home web-component error UI
 * renders for the root 404 catch-all without a database.
 *
 * Usage: npm run build && node tests/admin/error-page-fallback.e2e.mjs [--app-dir <dir>] [--port <port>]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { connect, evaluate, sleep, startBrowser, waitFor } from "../lib/cdp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

const appDir = path.resolve(arg("--app-dir", path.join(here, "../..")));
const port = Number(arg("--port", String(3900 + Math.floor(Math.random() * 90))));
const origin = `http://localhost:${port}`;
const BLOCKED_DB = "postgresql://blocked:blocked@127.0.0.1:1/blocked";

const serverDir = path.join(appDir, "build/server");
const serverEntry = fs
  .readdirSync(serverDir, { withFileTypes: true })
  .map((d) => (d.isDirectory() ? path.join(serverDir, d.name, "index.js") : path.join(serverDir, d.name)))
  .find((p) => p.endsWith("index.js") && fs.existsSync(p));
if (!serverEntry) throw new Error(`No server build in ${serverDir}; run npm run build first.`);

async function startServer() {
  const child = spawn(
    process.execPath,
    [path.join(appDir, "node_modules/@react-router/serve/bin.js"), serverEntry],
    {
      cwd: appDir,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(port),
        DATABASE_URL: BLOCKED_DB,
        DIRECT_URL: BLOCKED_DB,
        SUPABASE_URL: "",
        SHOPIFY_API_KEY: "test-key",
        SHOPIFY_API_SECRET: "test-secret",
        SHOPIFY_APP_URL: origin,
        SCOPES: "read_customers",
      },
    },
  );
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${origin}/missing-page`)).status === 404) return child;
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  child.kill();
  throw new Error(`server did not start:\n${out}`);
}

const STATE_JS = `(() => {
  const text = document.body ? document.body.innerText : '';
  const empty = document.querySelector('s-empty-state');
  const headingAttr = empty ? empty.getAttribute('heading') || '' : '';
  const hasPage = !!document.querySelector('s-page');
  const hasEmpty = !!empty;
  const hasSupport = [...document.querySelectorAll('s-link, a')].some((el) =>
    /Contact support/i.test(el.textContent || ''),
  );
  const hasHome = [...document.querySelectorAll('s-button, button, a')].some((el) =>
    /Go to Home|Go back/i.test(el.textContent || ''),
  );
  return {
    hasPage,
    hasEmpty,
    hasSupport,
    hasHome,
    title:
      /Page not found/i.test(headingAttr) ||
      /Page not found/i.test(text) ||
      (/doesn't exist/i.test(text) && /\\b404\\b/.test(text)),
    blank: !text.trim(),
    text: text.trim().replace(/\\s+/g, ' ').slice(0, 120),
  };
})()`;

async function run() {
  const browser = await startBrowser();
  const cdp = connect(browser.wsUrl);
  await cdp.ready;
  await cdp.send("Page.enable");
  await cdp.send("Network.enable");
  await cdp.send("Runtime.enable");
  let failures = 0;
  const server = await startServer();
  try {
    const scenarios = [
      { name: "document 404", clientNav: false },
      { name: "client navigation 404", clientNav: true },
    ];
    for (const scenario of scenarios) {
      await cdp.send("Network.clearBrowserCache");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      let start = Date.now();
      const loaded = cdp.once("Page.loadEventFired");
      if (scenario.clientNav) {
        await cdp.send("Page.navigate", { url: `${origin}/` });
        await loaded;
        await waitFor(cdp, "!!window.__reactRouterDataRouter", 5000);
        start = Date.now();
        await evaluate(cdp, "window.__reactRouterDataRouter.navigate('/missing-page'), true");
      } else {
        await cdp.send("Page.navigate", { url: `${origin}/missing-page` });
        await loaded;
      }
      const settled = await waitFor(
        cdp,
        "!!document.querySelector('s-empty-state') && /404|doesn't exist|Page not found/i.test(document.body.innerText + (document.querySelector('s-empty-state')?.getAttribute('heading') || ''))",
        10000,
      );
      const elapsed = Date.now() - start;
      await sleep(400);
      const state = await evaluate(cdp, STATE_JS);
      const ok =
        !!settled &&
        !state.blank &&
        state.title &&
        state.hasHome &&
        (state.hasPage || state.hasEmpty || state.hasSupport);
      if (!ok) failures++;
      console.log(`${ok ? "PASS" : "FAIL"}  ${scenario.name.padEnd(28)} ${elapsed}ms ${JSON.stringify(state)}`);
    }
  } finally {
    server.kill();
    cdp.close();
    await browser.close();
  }
  if (failures) {
    console.error(`${failures} scenario(s) failed`);
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
