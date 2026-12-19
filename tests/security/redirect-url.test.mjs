import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { extractFunctions, loadTsModule } from "../lib/load-ts.mjs";

const REDIRECT_FUNCTIONS = ["isAllowedStorefrontAccountRedirectPath", "registrationRedirectScheme", "isUnsafeRegistrationRedirectUrl"];

function storefrontCopy(file) {
  const context = vm.createContext({ URL });
  vm.runInContext(extractFunctions(file, REDIRECT_FUNCTIONS), context);
  return context.isUnsafeRegistrationRedirectUrl;
}

const server = await loadTsModule("app/lib/safe-registration-redirect.ts");
const implementations = {
  server: server.isUnsafeRegistrationRedirectUrl,
  "registration-form.js": storefrontCopy("extensions-src/registration-form/registration-form.js"),
  "guest-checkout-guard.js": storefrontCopy("extensions-src/registration-form/guest-checkout-guard.js"),
};

const EXECUTABLE = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  "  javascript:alert(1)",
  "java\tscript:alert(1)",
  "java\nscript:alert(1)",
  "jav\r\nascript:alert(1)",
  "\u0001javascript:alert(1)",
  "\u0000javascript:alert(1)",
  "javascript\t:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "DATA:text/html;base64,PHNjcmlwdD4=",
  "vbscript:msgbox(1)",
  "v\tbscript:msgbox(1)",
];

const BLOCKED_BY_EXISTING_RULES = [
  "",
  "   ",
  "https://shopify.com/login",
  "https://www.shopify.com/",
  "/account",
  "/account/addresses",
  "account/orders",
  "https://store.example/account",
  "//store.example/account/orders",
  "http://[not-a-host",
];

const PRESERVED = [
  "/pages/customer-registration",
  "pages/thank-you",
  "/pages/thank-you?ref=registration#top",
  "https://example.com/welcome",
  "http://example.com/welcome",
  "//cdn.example.com/welcome",
  "/account/login",
  "/account/register",
  "/fr/account/register",
  "/fr-ca/account/login?return_url=/collections",
  "https://store.myshopify.com/pages/wholesale",
  "https://store.example/pages/ünïcødé-页面",
  "/collections/all#javascript:not-a-scheme",
  "/search?q=javascript:alert(1)",
  "mailto:sales@example.com",
];

for (const [name, isUnsafe] of Object.entries(implementations)) {
  test(`${name}: executable schemes are rejected, including parser-normalised variants`, () => {
    for (const url of EXECUTABLE) assert.equal(isUnsafe(url), true, JSON.stringify(url));
  });

  test(`${name}: existing blocklist rules still apply`, () => {
    for (const url of BLOCKED_BY_EXISTING_RULES) assert.equal(isUnsafe(url), true, JSON.stringify(url));
  });

  test(`${name}: legitimate merchant redirects stay allowed`, () => {
    for (const url of PRESERVED) assert.equal(isUnsafe(url), false, JSON.stringify(url));
  });
}

test("server and storefront copies agree on every case", () => {
  for (const url of [...EXECUTABLE, ...BLOCKED_BY_EXISTING_RULES, ...PRESERVED]) {
    const results = Object.values(implementations).map((fn) => fn(url));
    assert.ok(results.every((r) => r === results[0]), JSON.stringify(url));
  }
});

test("the URL parser really turns the tab variant into javascript:", () => {
  assert.equal(new URL("java\tscript:alert(1)", "https://approvefy.invalid/").protocol, "javascript:");
});

test("sanitizeRegistrationRedirectForResponse falls back to the message for executable URLs", () => {
  assert.deepEqual(server.sanitizeRegistrationRedirectForResponse("redirect", "java\tscript:alert(1)"), {
    afterSubmit: "message",
    redirectUrl: "",
  });
  assert.deepEqual(server.sanitizeRegistrationRedirectForResponse("redirect", " https://example.com/welcome "), {
    afterSubmit: "redirect",
    redirectUrl: "https://example.com/welcome",
  });
  assert.deepEqual(server.sanitizeRegistrationRedirectForResponse("message", "https://example.com"), {
    afterSubmit: "message",
    redirectUrl: "",
  });
});

test("sanitizeRegistrationRedirectForResponse enforces same-store hosts when provided", () => {
  const hosts = ["test-kqnmlfaz.myshopify.com"];
  assert.deepEqual(
    server.sanitizeRegistrationRedirectForResponse(
      "redirect",
      "https://test-kqnmlfaz.myshopify.com/pages/thank-you",
      { allowedHosts: hosts },
    ),
    {
      afterSubmit: "redirect",
      redirectUrl: "https://test-kqnmlfaz.myshopify.com/pages/thank-you",
    },
  );
  assert.deepEqual(
    server.sanitizeRegistrationRedirectForResponse(
      "redirect",
      "https://attacker.example/pages/thank-you",
      { allowedHosts: hosts },
    ),
    { afterSubmit: "message", redirectUrl: "" },
  );
});
