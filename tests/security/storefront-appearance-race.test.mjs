import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const embed =
  read("extensions/registration-form/snippets/registration-form-embed.liquid") +
  read("extensions-src/registration-form/storefront-boot.js");
const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
const api = read("app/routes/api.config.tsx");
const start = embed.indexOf("function applyThemeCss(");
const end = embed.indexOf("function fetchAndCacheConfig(", start);
const applySource = embed.slice(start, end);
const liquidScript = liquid.match(/data-approvefy-liquid-css>\{\{ snap\.appearanceCss \}\}<\/style><script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(start >= 0 && end > start && liquidScript);

function createStyleDocument() {
  const styles = [];
  const document = {
    querySelectorAll: () => [...styles],
    head: { appendChild: (el) => styles.push(el) },
    createElement() {
      const attributes = new Map();
      return {
        textContent: "",
        hasAttribute: (key) => attributes.has(key),
        getAttribute: (key) => attributes.get(key) ?? null,
        setAttribute: (key, value) => attributes.set(key, value),
        remove() { const i = styles.indexOf(this); if (i !== -1) styles.splice(i, 1); },
      };
    },
    currentScript: null,
  };
  const apply = new Function("document", "scopeThemeCssToForm", applySource + ";return applyThemeCss;")(
    document, (css) => css,
  );
  function renderLiquid(css) {
    const style = document.createElement("style");
    style.setAttribute("data-approvefy-liquid-css", "");
    style.textContent = css;
    styles.push(style);
    document.currentScript = { previousElementSibling: style };
    new Function("document", liquidScript)(document);
    document.currentScript = null;
    return style;
  }
  return { styles, apply, renderLiquid };
}

test("cached head CSS cannot override Liquid appearance or leave duplicate style IDs", () => {
  const dom = createStyleDocument();
  dom.apply("old card CSS", "cache");
  const style = dom.renderLiquid("saved borderless CSS");
  assert.deepEqual(dom.styles, [style]);
  assert.equal(style.textContent, "saved borderless CSS");
  dom.apply("old card CSS", "cache");
  assert.equal(style.textContent, "saved borderless CSS");
});

test("fresh API appearance wins exactly once regardless of response timing", () => {
  for (const networkFirst of [true, false]) {
    const dom = createStyleDocument();
    dom.apply("old card CSS", "cache");
    if (networkFirst) dom.apply("fresh merchant CSS", "network");
    const style = dom.renderLiquid("snapshot CSS");
    if (!networkFirst) dom.apply("fresh merchant CSS", "network");
    assert.deepEqual(dom.styles, [style]);
    assert.equal(style.textContent, "fresh merchant CSS");
    dom.apply("late cached CSS", "cache");
    assert.equal(style.textContent, "fresh merchant CSS");
    const replacement = dom.renderLiquid("section CSS");
    assert.deepEqual(dom.styles, [replacement]);
    assert.equal(replacement.textContent, "fresh merchant CSS");
  }
});

test("API and snapshot share appearance resolution and absent settings do not overwrite layout", () => {
  const snapshot = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(api, /let cardLayout: "card" \| "borderless" \| undefined;/);
  assert.match(api, /let customCss: string \| undefined;/);
  assert.match(api, /resolveStorefrontAppearanceCss\(/);
  assert.match(snapshot, /resolveStorefrontAppearanceCss\(/);
  assert.match(api, /customCss = resolvedCss;\s*cardLayout = themeSettingsNorm\.cardLayout/);
});

const fetchStart = embed.indexOf("function fetchAndCacheConfig(");
const fetchEnd = embed.indexOf("function startNetworkConfig(", fetchStart);
const fetchSource = embed.slice(fetchStart, fetchEnd);

function mockHeadConfig(replies, loggedIn = true, now = () => 1000) {
  const calls = [], styles = [], cache = [];
  const run = new Function("cfg", "fetch", "applyThemeCss", "storeConfigCache", "resolveLoggedInShopifyCustomerId", "Date",
    fetchSource + ";return fetchAndCacheConfig;");
  const fetchConfig = run({ customerLoggedIn: loggedIn }, async (url) => {
    calls.push(url);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.data), { status: next.status || 200 });
  }, (...args) => styles.push(args), (...args) => cache.push(args), () => loggedIn ? "42" : "", { now });
  return { fetchConfig, calls, styles, cache };
}
const eligible = { customerAuth: { experienceState: "authenticated_unregistered" }, customCss: "saved CSS" };

test("signed-in cold load recovers from a transient config error without head CSS writes", async () => {
  for (const first of [{ status: 503 }, new Error("network"), { data: { error: "Failed to load config" } }, { data: { customerAuth: { experienceState: "" } } }, { data: { customerAuth: { experienceState: "guest" } } }]) {
    const mock = mockHeadConfig([first, { data: eligible }]);
    assert.deepEqual(await mock.fetchConfig("/apps/customer-approval/config", {}), eligible);
    assert.equal(mock.calls.length, 2);
    assert.deepEqual(mock.styles, []);
    assert.equal(mock.cache.length, 1);
  }
});

test("signed-in hard refresh does not retry permanent HTTP or subscription failures", async () => {
  for (const status of [400, 401, 403, 404, 429]) {
    const mock = mockHeadConfig([{ status }]);
    await assert.rejects(mock.fetchConfig("/config", {}), new RegExp("HTTP " + status));
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.cache.length, 0);
  }
  const mock = mockHeadConfig([{ data: { subscriptionRequired: true, error: "Choose a plan" } }]);
  assert.equal((await mock.fetchConfig("/config", {})).subscriptionRequired, true);
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.cache.length, 0);
});

test("retry is bounded and unresolved signed state is never cached by the head", async () => {
  const mock = mockHeadConfig([{ data: { customerAuth: { experienceState: "" } } }, { data: { customerAuth: { experienceState: "" } } }]);
  assert.equal((await mock.fetchConfig("/config", {})).customerAuth.experienceState, "");
  assert.equal(mock.calls.length, 2);
  assert.deepEqual(mock.cache, []);
  let timeCalls = 0;
  const slow = mockHeadConfig([{ status: 503 }], true, () => timeCalls++ ? 6000 : 1000);
  await assert.rejects(slow.fetchConfig("/config", {}), /503/);
  assert.equal(slow.calls.length, 1);
});

test("approved and pending signed states use one request, with no head styling", async () => {
  for (const experienceState of ["approved_wholesale", "registration_pending", "rejected"]) {
    const payload = { customerAuth: { experienceState }, customCss: "saved CSS" };
    const mock = mockHeadConfig([{ data: payload }]);
    assert.deepEqual(await mock.fetchConfig("/config", {}), payload);
    assert.equal(mock.calls.length, 1);
    assert.deepEqual(mock.styles, []);
  }
  assert.match(embed, /if\(!knownLoggedIn&&cachedConfig&&typeof cachedConfig.customCss==='string'\)/);
});

test("guest head retains normal fresh appearance behavior", async () => {
  const payload = { customerAuth: { experienceState: "guest" }, customCss: "merchant CSS" };
  const mock = mockHeadConfig([{ data: payload }], false);
  assert.deepEqual(await mock.fetchConfig("/config", {}), payload);
  assert.deepEqual(mock.styles, [["merchant CSS", "network"]]);
  assert.equal(mock.calls.length, 1);
});
