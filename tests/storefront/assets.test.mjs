/**
 * Storefront extension regression tests (no browser, store, app server, or database).
 *
 *   node --test tests/
 *
 * Browser-level behaviour (checkout guard, sign-in redirect, form rendering, request counts)
 * is covered by tests/storefront/e2e.mjs.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { ASSETS, buildAsset } from "../../scripts/build-storefront-assets.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("generated storefront assets are up to date with extensions-src", async () => {
  for (const asset of ASSETS) {
    const current = await readFile(path.join(root, asset.out), "utf8");
    assert.equal(current, await buildAsset(asset), `${asset.out} is stale; run npm run build:storefront`);
  }
});

test("generated storefront assets are valid scripts", async () => {
  for (const asset of ASSETS) {
    const code = await readFile(path.join(root, asset.out), "utf8");
    assert.doesNotThrow(() => new vm.Script(code, { filename: asset.out }));
  }
});

let harness;
let baseUrl;

before(async () => {
  const port = 4300 + Math.floor(Math.random() * 500);
  const args = [path.join(root, "tests/storefront/harness/server.mjs"), "--port", String(port)];
  if (process.env.STOREFRONT_EXT_DIR) args.push("--ext", process.env.STOREFRONT_EXT_DIR);
  harness = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("storefront harness did not start")), 10000);
    harness.once("exit", (code) => reject(new Error(`storefront harness exited (${code})`)));
    harness.stdout.on("data", (chunk) => {
      if (String(chunk).includes("storefront harness:")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  baseUrl = `http://127.0.0.1:${port}`;
});

after(() => harness?.kill());

async function renderedHtml(pathname, scenario = "") {
  const res = await fetch(`${baseUrl}${pathname}?customer=guest&${scenario}`);
  assert.equal(res.status, 200, `${pathname} rendered with an error`);
  return res.text();
}

const count = (html, re) => (html.match(re) || []).length;
const formScripts = (html) => count(html, /<script[^>]*\ssrc="\/ext-assets\/registration-form\.js"/g);
const formStyles = (html) => count(html, /<link[^>]*href="\/ext-assets\/registration-form\.css"[^>]*rel="stylesheet"/g);
const guardScripts = (html) => count(html, /<script[^>]*\ssrc="\/ext-assets\/guest-checkout-guard\.js"/g);

const PLACEMENT = [
  // [description, path, scenario query, expected registration-form.js/.css tags]
  ["home", "/", "", 0],
  ["home, logged-in customer", "/", "customer=approved", 0],
  ["product page", "/products/widget", "", 0],
  ["cart page", "/cart", "", 0],
  ["login page", "/account/login", "", 0],
  ["/account/register", "/account/register", "", 1],
  ["registration page (form block, assets in <head>)", "/pages/customer-registration", "", 1],
  ["form block on a custom page (assets from the block)", "/pages/wholesale", "", 1],
  ["theme editor, home", "/", "design=1", 1],
  ["theme editor, form block on a custom page", "/pages/wholesale", "design=1", 1],
  ["registration page with the app embed off", "/pages/customer-registration", "embedOff=1", 0],
];

for (const [description, pathname, scenario, expected] of PLACEMENT) {
  test(`registration form assets load exactly ${expected}x: ${description}`, async () => {
    const html = await renderedHtml(pathname, scenario);
    assert.equal(formScripts(html), expected, "registration-form.js <script> tags");
    assert.equal(formStyles(html), expected, "registration-form.css stylesheet tags");
  });
}

test("form scripts are deferred so they never block parsing", async () => {
  for (const pathname of ["/account/register", "/pages/customer-registration", "/pages/wholesale"]) {
    const html = await renderedHtml(pathname);
    for (const tag of html.match(/<script[^>]*registration-form\.js[^>]*>/g) || []) {
      assert.match(tag, /\sdefer\b/, `${pathname}: ${tag}`);
    }
  }
});

test("checkout guard loads on every storefront page while the app embed is on", async () => {
  for (const pathname of ["/", "/products/widget", "/cart", "/account/login", "/account/register", "/pages/customer-registration", "/pages/wholesale"]) {
    for (const scenario of ["", "customer=approved", "customer=pending"]) {
      assert.equal(guardScripts(await renderedHtml(pathname, scenario)), 1, `${pathname} ${scenario}`);
    }
  }
});
