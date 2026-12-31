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
import fs from "node:fs";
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
  const prefix = /(?:^|&)customer=/.test(scenario) ? "" : "customer=guest&";
  const res = await fetch(`${baseUrl}${pathname}?${prefix}${scenario}`);
  assert.equal(res.status, 200, `${pathname} rendered with an error`);
  return res.text();
}

const priceVisScripts = (html) => count(html, /<script[^>]*\ssrc="\/ext-assets\/price-visibility\.js"/g);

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

test("price visibility stays off by default and does not inject hide CSS", async () => {
  const html = await renderedHtml("/products/widget");
  assert.equal(priceVisScripts(html), 0);
  assert.doesNotMatch(html, /approvefy-pv-restrict/);
});

test("price visibility hides guest prices in Liquid without waiting for JavaScript", async () => {
  const html = await renderedHtml("/products/widget", "priceVis=1&priceMode=logged_in&hideBuy=1");
  assert.match(html, /approvefy-price-visibility-css/);
  assert.match(html, /price-visibility\.css/);
  assert.match(html, /approvefy-pv-restrict/);
  assert.match(html, /approvefy-pv-cta-login/);
  assert.equal(priceVisScripts(html), 1);
  assert.match(html, /cta:\s*"login"/);
  assert.match(priceVisCss(html), /::after/);
  assert.match(priceVisCss(html), /Log in to see price/);
});

test("logged-in customers see prices in logged-in mode", async () => {
  const html = await renderedHtml("/products/widget", "priceVis=1&priceMode=logged_in&customer=approved");
  assert.equal(priceVisScripts(html), 0);
  assert.match(html, /showPrice:\s*true/);
});

test("Approvefy-approved mode requires verified price_access, not tags", async () => {
  const guest = await renderedHtml("/", "priceVis=1&priceMode=approvefy_approved");
  assert.match(guest, /cta:\s*"login"/);
  assert.match(guest, /loginText:\s*"Log in to see price"/);

  const taggedOnly = await renderedHtml(
    "/products/widget",
    "priceVis=1&priceMode=approvefy_approved&customer=unregistered",
  );
  assert.match(taggedOnly, /cta:\s*"register"/);
  assert.match(taggedOnly, /registerText:\s*"Register to see price"/);
  assert.match(taggedOnly, /registerUrl:\s*"\/pages\/customer-registration"/);
  assert.equal(priceVisScripts(taggedOnly), 1);

  const missing = await renderedHtml(
    "/products/widget",
    "priceVis=1&priceMode=approvefy_approved&customer=missing",
  );
  assert.match(missing, /cta:\s*"unavailable"/);
  assert.match(missing, /unavailableMessage:\s*"Price unavailable"/);

  const pending = await renderedHtml(
    "/products/widget",
    "priceVis=1&priceMode=approvefy_approved&customer=pending",
  );
  assert.match(pending, /cta:\s*"pending"/);
  assert.match(pending, /pendingMessage:\s*"Pending account approval"/);

  const processing = await renderedHtml(
    "/products/widget",
    "priceVis=1&priceMode=approvefy_approved&customer=processing",
  );
  assert.match(processing, /cta:\s*"pending"/);

  const rejected = await renderedHtml(
    "/products/widget",
    "priceVis=1&priceMode=approvefy_approved&customer=rejected",
  );
  assert.match(rejected, /cta:\s*"rejected"/);
  assert.match(rejected, /rejectedMessage:\s*"Account not approved"/);

  const revoked = await renderedHtml(
    "/products/widget",
    "priceVis=1&priceMode=approvefy_approved&customer=revoked",
  );
  assert.match(revoked, /cta:\s*"rejected"/);

  const approved = await renderedHtml(
    "/products/widget",
    "priceVis=1&priceMode=approvefy_approved&customer=approved",
  );
  assert.equal(priceVisScripts(approved), 0);
  assert.match(approved, /showPrice:\s*true/);
});

test("theme editor does not hide prices so merchants can still edit the theme", async () => {
  const html = await renderedHtml("/products/widget", "priceVis=1&design=1");
  assert.equal(priceVisScripts(html), 0);
  assert.doesNotMatch(html, /approvefy-price-visibility-css/);
});

function priceVisCss(html) {
  const match = html.match(/<style id="approvefy-price-visibility-css">([\s\S]*?)<\/style>/);
  const inline = match ? match[1] : "";
  const linked = html.includes("price-visibility.css")
    ? fs.readFileSync(
        path.join(root, "extensions/registration-form/assets/price-visibility.css"),
        "utf8",
      )
    : "";
  return `${linked}\n${inline}`;
}

test("Horizon cart unit prices and estimated totals hide without waiting for checkout settings", async () => {
  const html = await renderedHtml("/cart", "priceVis=1&priceMode=logged_in");
  const css = priceVisCss(html);
  assert.match(css, /cart-items__unit-price-wrapper/);
  assert.match(css, /cart-items__price/);
  assert.match(css, /cart-totals__total-value/);
  assert.match(html, /hidePurchaseButtons:\s*false/);
  assert.doesNotMatch(html, /approvefy-pv-hide-buy/);
  assert.match(css, /cart-items__price/);
  assert.doesNotMatch(html, /Liquid error/);
  assert.match(html, /__APPROVEFY_APP_EMBED_ENABLED/);
  const body = html.slice(html.search(/<body[^>]*>/i));
  assert.doesNotMatch(body.replace(/<!--[\s\S]*?-->/g, ""), /^\s*<body[^>]*>\s*-->/);
});

test("cart checkout stays visible unless Hide purchase buttons is on", async () => {
  const shown = await renderedHtml("/cart", "priceVis=1&priceMode=logged_in");
  assert.doesNotMatch(shown, /approvefy-pv-hide-buy/);
  assert.match(shown, /hidePurchaseButtons:\s*false/);

  const hidden = await renderedHtml("/cart", "priceVis=1&priceMode=logged_in&hideBuy=1");
  const css = priceVisCss(hidden);
  assert.match(hidden, /hidePurchaseButtons:\s*true/);
  assert.match(hidden, /approvefy-pv-hide-buy/);
  assert.match(css, /#checkout/);
  assert.match(css, /cart__checkout-button/);
  assert.match(css, /button\[name="checkout"\]/);
  assert.match(css, /display:\s*none\s*!important/);
});

test("approved customers keep native cart prices and checkout", async () => {
  const html = await renderedHtml("/cart", "priceVis=1&priceMode=logged_in&customer=approved");
  assert.equal(priceVisScripts(html), 0);
  assert.doesNotMatch(html, /approvefy-price-visibility-css/);
  assert.match(html, /showPrice:\s*true/);
});
