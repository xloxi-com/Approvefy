/**
 * Native /account/register → registration destination before the page renders
 * (snippets/account-entry-redirect.liquid, rendered first by the app embed).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ext = path.join(root, "extensions/registration-form");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const engine = new Liquid({
  root: [path.join(ext, "snippets")],
  extname: ".liquid",
  strictFilters: true,
  jsTruthy: false,
});
for (const tag of ["doc", "schema"]) {
  engine.registerTag(tag, {
    parse(_token, remain) {
      let t;
      while ((t = remain.shift())) if (t.name === `end${tag}`) return;
      throw new Error(`{% ${tag} %} not closed`);
    },
    render: () => "",
  });
}

const GUARD = {
  redirectGuestsFromCheckout: false,
  blockLoggedInWithoutApprovedTag: false,
  guestCheckoutRedirectUrl: "/pages/customer-registration",
  approvedTag: "status:approved",
  customerAccountExperience: "direct_registration",
  redirectSignInLinksToFormPage: true,
  registrationDestinationAvailable: true,
};

function globalsFor({ guard = GUARD, customer = null, design = false, pageType = "customers/register", rootUrl = "/", appOwned = false } = {}) {
  const metafield = guard ? { approvefy: { checkout_guard: { value: guard } } } : {};
  return {
    customer,
    request: { design_mode: design, page_type: pageType },
    routes: { root_url: rootUrl },
    pages: { "customer-registration": { url: "/pages/customer-registration" }, wholesale: { url: "/pages/wholesale" } },
    shop: { metafields: appOwned ? {} : metafield },
    app: appOwned ? { metafields: { "$app:approvefy": metafield.approvefy } } : null,
  };
}

const render = (opts) => engine.parseAndRender("{% render 'account-entry-redirect' %}", {}, { globals: globalsFor(opts) });

/** Executes the emitted inline script like the browser would and records the navigation. */
function runScript(html, { recentRedirectAt = null, storageThrows = false } = {}) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (scripts.length === 0) return null;
  assert.equal(scripts.length, 1);
  const store = new Map(recentRedirectAt == null ? [] : [["approvefy_entry_redirect", String(recentRedirectAt)]]);
  const out = { stopped: false, replaced: null, assigned: null };
  const sessionStorage = {
    getItem: (k) => {
      if (storageThrows) throw new Error("SecurityError");
      return store.has(k) ? store.get(k) : null;
    },
    setItem: (k, v) => store.set(k, v),
  };
  const location = {
    replace: (u) => (out.replaced = u),
    set href(u) {
      out.assigned = u;
    },
  };
  const window = { stop: () => (out.stopped = true) };
  vm.runInNewContext(scripts[0][1], { window, location, sessionStorage, Date });
  out.storedAt = store.get("approvefy_entry_redirect") ?? null;
  return out;
}

test("guest on the native register page is sent to the synced destination before anything renders", async () => {
  const nav = runScript(await render());
  assert.deepEqual({ stopped: nav.stopped, replaced: nav.replaced, assigned: nav.assigned }, {
    stopped: true,
    replaced: "/pages/customer-registration?tab=register",
    assigned: null,
  });
  assert.ok(Number(nav.storedAt) > 0, "records the redirect time for loop protection");
  // App-owned metafield (production path) behaves the same as the shop metafield fallback.
  assert.equal(runScript(await render({ appOwned: true })).replaced, "/pages/customer-registration?tab=register");
});

test("locale prefixes and custom destinations follow routes.root_url like the runtime guard", async () => {
  assert.equal(runScript(await render({ rootUrl: "/fr" })).replaced, "/fr/pages/customer-registration?tab=register");
  assert.equal(runScript(await render({ rootUrl: "/en-ca/" })).replaced, "/en-ca/pages/customer-registration?tab=register");
  const wholesale = { ...GUARD, guestCheckoutRedirectUrl: "/pages/wholesale?ref=register" };
  assert.equal(runScript(await render({ guard: wholesale })).replaced, "/pages/wholesale?ref=register&tab=register");
  const collection = { ...GUARD, guestCheckoutRedirectUrl: "/collections/trade" };
  assert.equal(runScript(await render({ guard: collection, rootUrl: "/de" })).replaced, "/de/collections/trade?tab=register");
});

test("no early redirect outside the confirmed guest register case", async () => {
  const cases = {
    "logged-in customer": { customer: { id: 1, tags: ["status:approved"] } },
    "pending customer": { customer: { id: 2, tags: ["status:pending"] } },
    "theme editor": { design: true },
    "login page": { pageType: "customers/login" },
    "account page": { pageType: "customers/account" },
    "registration page itself": { pageType: "page" },
    "no synced snapshot": { guard: null },
    "shopify default accounts": { guard: { ...GUARD, customerAccountExperience: "shopify_default" } },
    "account menu mode": { guard: { ...GUARD, customerAccountExperience: "approvefy_account_menu" } },
    "legacy snapshot without mode": { guard: { ...GUARD, customerAccountExperience: undefined } },
    "destination unavailable": { guard: { ...GUARD, registrationDestinationAvailable: false } },
    "sign-in redirect off": { guard: { ...GUARD, redirectSignInLinksToFormPage: false } },
    "unpublished destination page": { guard: { ...GUARD, guestCheckoutRedirectUrl: "/pages/missing" } },
    "blank destination": { guard: { ...GUARD, guestCheckoutRedirectUrl: "  " } },
  };
  for (const [label, opts] of Object.entries(cases)) {
    assert.doesNotMatch(await render(opts), /<script/, label);
  }
});

test("unsafe or looping destinations never navigate", async () => {
  const hostile = [
    "https://evil.example/pages/x",
    "//evil.example/pages/x",
    "javascript:alert(1)",
    "pages/customer-registration",
    "/account/login",
    "/ACCOUNT/register",
    "/fr/account",
    "/collections/a</script><script>alert(1)</script>",
  ];
  for (const url of hostile) {
    const html = await render({ guard: { ...GUARD, guestCheckoutRedirectUrl: url } });
    assert.doesNotMatch(html, /<script/, url);
  }
  // Liquid cannot hold a backslash literal portably; the inline check rejects these before navigating.
  for (const url of ["/\\evil.example", "/\t/evil.example", "/collections/a\\b"]) {
    const nav = runScript(await render({ guard: { ...GUARD, guestCheckoutRedirectUrl: url } }));
    assert.ok(nav, `${JSON.stringify(url)} reaches the inline check`);
    assert.deepEqual([nav.stopped, nav.replaced, nav.assigned], [false, null, null], JSON.stringify(url));
  }
});

test("a redirect that bounces straight back renders the page instead of looping", async () => {
  const html = await render();
  const bounced = runScript(html, { recentRedirectAt: Date.now() - 500 });
  assert.deepEqual([bounced.stopped, bounced.replaced], [false, null]);
  const later = runScript(html, { recentRedirectAt: Date.now() - 60_000 });
  assert.equal(later.replaced, "/pages/customer-registration?tab=register");
  // Storage blocked (privacy modes): still redirects; the runtime guard remains the fallback.
  assert.equal(runScript(html, { storageThrows: true }).replaced, "/pages/customer-registration?tab=register");
});

test("app embed renders the redirect first and drops only the config preload hint when it fires", () => {
  const embed = read("extensions/registration-form/blocks/app-embed.liquid");
  const redirectAt = embed.indexOf("{% render 'account-entry-redirect' %}");
  assert.ok(redirectAt > embed.indexOf("{% endschema %}"));
  assert.ok(redirectAt < embed.indexOf("__APPROVEFY_APP_EMBED_ENABLED"), "runs before any other embed script");
  assert.match(embed, /render 'registration-form-embed',[^%]*entry_redirect: approvefy_entry_redirect/);
  const formEmbed = read("extensions/registration-form/snippets/registration-form-embed.liquid");
  assert.match(formEmbed, /\{% unless request\.design_mode or customer or entry_redirect != blank %\}\s*\{%- liquid\nassign approvefy_preload_locale/);
  // The inline config fetch and guard script stay unconditional, so a skipped redirect still boots normally.
  assert.match(formEmbed, /storefront-boot\.js/);
  assert.match(read("extensions-src/registration-form/storefront-boot.js"), /window\.__approvefyConfigPromise/);
  assert.match(formEmbed, /<script src="\{\{ 'guest-checkout-guard\.js' \| asset_url \}\}" defer><\/script>/);
});

test("runtime fallback replaces the account entry instead of pushing it", () => {
  const src = read("extensions-src/registration-form/guest-checkout-guard.js");
  const fn = src.slice(src.indexOf("function maybeRedirectGuestFromAccountEntry"), src.indexOf("function runGuardIdle"));
  assert.match(fn, /go\(destNav, true\)/);
  assert.match(src, /if \(replaceEntry\) \{\s*window\.location\.replace\(url\);/);
});
