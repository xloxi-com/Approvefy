import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { Liquid } from "liquidjs";
import { loadTsModule } from "../lib/load-ts.mjs";

const { enabledSnippet } = await loadTsModule("app/lib/checkout-guard-theme.server.ts", {
  keepServerModules: ["checkout-guard-metafield.server", "theme-liquid-serialize.server"],
});

const engine = new Liquid({ strictFilters: true });
engine.registerFilter("base64_decode", (s) => Buffer.from(String(s), "base64").toString("utf8"));

const BASE = {
  redirectGuestsFromCheckout: true,
  blockLoggedInWithoutApprovedTag: true,
  guestCheckoutRedirectUrl: "/pages/customer-registration",
  loggedInCheckoutBlockedMessage: "Please complete the registration form after your order.",
  approvedTag: "status:approved",
  redirectSignInLinksToFormPage: true,
  showCheckoutApprovalPopup: true,
  checkoutApprovalPopupTitle: "Account approval required",
  checkoutApprovalPopupMessage:
    "Your account must be approved before you can check out. Register or sign in to continue.",
  checkoutApprovalPopupPendingMessage:
    "Your account is pending approval. You can check out once a merchant approves your registration.",
  checkoutApprovalPopupRegisterLabel: "Register now",
  checkoutApprovalPopupSignInLabel: "Sign in",
};

/** `metafieldValue` is what the snippet reads at runtime; the sync writes the same payload there. */
async function render(payload, customerTags, metafieldValue = payload) {
  const customer = customerTags ? { tags: customerTags } : null;
  const shop = { name: "LEAK", metafields: { approvefy: { checkout_guard: { value: metafieldValue } } } };
  return engine.parseAndRender(enabledSnippet(payload), { shop, customer });
}

/** Runs the inline config assignment the way a browser would, and returns the resulting object. */
function guardConfigFrom(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, "exactly one complete <script> element");
  const assignment = scripts[0][1]
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith("window.__APPROVEFY_CHECKOUT_GUARD__ ="));
  const context = vm.createContext({ window: {} });
  vm.runInContext(assignment, context);
  return structuredClone(context.window.__APPROVEFY_CHECKOUT_GUARD__);
}

test("default settings render the same guard as before for guests", async () => {
  const html = await render(BASE, null);
  assert.deepEqual(guardConfigFrom(html), BASE);
});

test("approved customers are not intercepted; others are", async () => {
  assert.doesNotMatch(await render(BASE, ["status:approved"]), /<script>/);
  assert.match(await render(BASE, ["status:pending"]), /<script>/);
});

test("guard is off when both switches are off", async () => {
  const off = { ...BASE, redirectGuestsFromCheckout: false, blockLoggedInWithoutApprovedTag: false };
  assert.doesNotMatch(await render(off, null), /<script>/);
});

test("hostile message and URL stay inert data", async () => {
  const hostile = {
    ...BASE,
    loggedInCheckoutBlockedMessage: "</script><script>window.pwned=1</script>{{ shop.name }}{% if true %}x{% endif %}\u2028😀",
    guestCheckoutRedirectUrl: "/pages/x?a=1&b=<b>",
  };
  const html = await render(hostile, null);
  assert.doesNotMatch(html, /pwned=1<|LEAK/);
  assert.deepEqual(guardConfigFrom(html), hostile);
});

test("approved tags with quotes, Liquid delimiters and Unicode still match exactly", async () => {
  const tags = ['vip"%}{{ shop.name }}', "it's \"approved\"", "Approved – Großhandel 批发", "a,b", "{% raw %}"];
  for (const approvedTag of tags) {
    const payload = { ...BASE, guestCheckoutRedirectUrl: "/pages/customer-registration", approvedTag };
    const firstPart = approvedTag.split(",")[0].trim();
    assert.doesNotMatch(await render(payload, [firstPart]), /<script>/, `approved: ${JSON.stringify(approvedTag)}`);
    const html = await render(payload, ["someone-else"]);
    assert.equal(guardConfigFrom(html).approvedTag, approvedTag);
    assert.doesNotMatch(html, /LEAK/);
  }
});

test("tag baked into the snippet is used when the metafield has none", async () => {
  const tags = ['vip"%}{{ shop.name }}', "it's \"approved\"", "Approved – Großhandel 批发", "%}"];
  for (const approvedTag of tags) {
    const payload = { ...BASE, approvedTag };
    const metafield = { ...BASE, approvedTag: "" };
    assert.doesNotMatch(await render(payload, [approvedTag], metafield), /<script>/, JSON.stringify(approvedTag));
    assert.match(await render(payload, ["status:approved"], metafield), /<script>/, JSON.stringify(approvedTag));
  }
});

test("missing metafield keeps the guard off, as before", async () => {
  assert.doesNotMatch(await render(BASE, null, null), /<script>/);
});

test("tag matching keeps case-insensitive, comma-separated behaviour", async () => {
  const payload = { ...BASE, approvedTag: "Wholesale, VIP" };
  assert.doesNotMatch(await render(payload, ["vip"]), /<script>/);
  assert.doesNotMatch(await render(payload, [" WHOLESALE "]), /<script>/);
  assert.match(await render(payload, ["retail"]), /<script>/);
});
