import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  getAppErrorDetails,
  sanitizeMerchantErrorMessage,
  shouldUseShopifyBoundary,
} = await loadTsModule("app/lib/route-error.ts");

test("error status map covers required merchant statuses", () => {
  const cases = [
    [400, "Bad request"],
    [401, "Authentication required"],
    [403, "Access denied"],
    [404, "Page not found"],
    [429, "Too many requests"],
    [500, "Something went wrong"],
    [503, "Service temporarily unavailable"],
  ];
  for (const [status, title] of cases) {
    const details = getAppErrorDetails(
      Object.assign(new Response(null, { status }), {
        // Route-error helper accepts Response directly.
      }),
    );
    assert.equal(details.status, status);
    assert.equal(details.title, title);
    assert.equal(typeof details.message, "string");
    assert.ok(details.message.length > 0);
    assert.ok(details.icon);
  }
});

test("network errors do not expose internal fetch diagnostics", () => {
  const details = getAppErrorDetails(new TypeError("Failed to fetch"));
  assert.equal(details.kind, "network");
  assert.equal(details.status, 0);
  assert.match(details.message, /internet connection/i);
  assert.equal(details.showRetry, true);
});

test("merchant messages never include stacks, SQL, secrets, or routeIds", () => {
  assert.equal(
    sanitizeMerchantErrorMessage(
      "Error: No result found for routeId \"routes/app.settings\"",
      "safe",
    ),
    "safe",
  );
  assert.equal(
    sanitizeMerchantErrorMessage("prisma.query failed SELECT * FROM users", "safe"),
    "safe",
  );
  assert.equal(
    sanitizeMerchantErrorMessage("password=secret token=abc", "safe"),
    "safe",
  );
  assert.equal(
    sanitizeMerchantErrorMessage("You don't have permission to view this page.", "safe"),
    "You don't have permission to view this page.",
  );

  const leaked = getAppErrorDetails(
    new Error("No result found for routeId routes/app.settings\n    at unwrap"),
  );
  assert.doesNotMatch(leaked.message, /routeId|unwrap|stack/i);
});

test("429 respects Retry-After timing metadata", () => {
  const res = new Response(null, {
    status: 429,
    headers: { "Retry-After": "12" },
  });
  const details = getAppErrorDetails(res);
  assert.equal(details.kind, "rate-limit");
  assert.equal(details.retryAfterSeconds, 12);
  assert.match(details.message, /12 second/);
  assert.equal(details.showRetry, true);
});

test("401 uses Shopify boundary (not merchant error page)", () => {
  const err = {
    status: 401,
    statusText: "Unauthorized",
    data: "",
    internal: true,
  };
  // Mimic RouteErrorResponse shape via Response for shouldUseShopifyBoundary
  assert.equal(shouldUseShopifyBoundary(new Response(null, { status: 401 })), true);
  assert.equal(shouldUseShopifyBoundary(new Response(null, { status: 404 })), false);
  assert.equal(shouldUseShopifyBoundary(new Response(null, { status: 500 })), false);
  void err;
});

test("shared AppErrorPage uses Polaris web components only", () => {
  const page = read("app/components/AppErrorPage.tsx");
  assert.match(page, /<s-page/);
  assert.match(page, /<s-empty-state/);
  assert.match(page, /<s-icon/);
  assert.match(page, /<s-button/);
  assert.match(page, /SUPPORT_CONTACT_URL|Contact support/);
  assert.match(page, /revalidator\.revalidate/);
  assert.doesNotMatch(page, /@shopify\/polaris["']/);
  assert.doesNotMatch(page, /PolarisAppProvider|BlockStack|InlineStack/);
  assert.doesNotMatch(page, /boxShadow|minHeight:\s*"100vh"|#f1f1f1/);
  assert.equal(fs.existsSync(path.join(root, "app/components/PolarisAppErrorPage.tsx")), false);
});

test("all route ErrorBoundaries use shared AppErrorPage or Shopify boundary", () => {
  const files = [
    "app/root.tsx",
    "app/routes/app.tsx",
    "app/routes/app.$.tsx",
    "app/routes/$.tsx",
    "app/routes/app.settings.email.$kind.tsx",
    "app/routes/app.customers.$id.tsx",
  ];
  for (const rel of files) {
    const src = read(rel);
    assert.match(src, /ErrorBoundary/, rel);
    if (rel === "app/routes/app.tsx" || rel.includes("settings.email") || rel.includes("customers.$id")) {
      assert.match(src, /shouldUseShopifyBoundary/, rel);
    }
    assert.match(src, /AppErrorPage|boundary\.error/, rel);
  }

  const customersBoundary = read("app/routes/app.customers.$id.tsx").match(
    /export function ErrorBoundary\([\s\S]*?\n\}/,
  );
  assert.ok(customersBoundary);
  assert.doesNotMatch(
    customersBoundary[0],
    /error\.message/,
    "Customer ErrorBoundary must not render raw Error.message",
  );
});
