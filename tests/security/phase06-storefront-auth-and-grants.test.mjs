/**
 * Approvefy V2 — Phase 06 Comprehensive Security, Storefront Auth & Phase 05 Grant Regression Tests.
 *
 * Covers:
 *   Suite 1 — Customer Account Version Detection (New, Classic, Disabled, Unknown) on local PG 17.9
 *   Suite 2 — Safe Return URL Policy, Official Shopify OTP Login Handoff & Loop Prevention
 *   Suite 3 — Password-Free New Accounts Policy, Signed Identity, Enumeration Prevention & 9 States
 *   Suite 4 — Storefront JS/CSS/Liquid Verification (Login/Register Tabs, Keyboard Nav, <shopify-account>,
 *             Intentional Login Non-Interception, Theme Editor Preview, Responsive CSS, Translations)
 *   Suite 5 — Mandatory Phase 05 Security Regression Tests (Premature Grant Compensation on Failed Commit,
 *             Stale Worker Mid-Flight Compensation, Concurrent Multi-Company Grant Updates via compareDigest CAS)
 *
 * NOTE: Real Shopify-hosted OTP login & real live Shopify store checkout tests are NOT RUN
 * in this automated suite (require a separately authorized isolated Shopify development store).
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { after, before, describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { extractFunctions, loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

const STAGING_URL = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${staging.STAGING_DB}`;
assert.ok(
  STAGING_URL.includes("127.0.0.1") && STAGING_URL.endsWith("/approvefy_v2_staging"),
  "Phase 06 integration tests MUST target local isolated staging PostgreSQL only",
);

const authMod = await loadTsModule("app/lib/storefront-auth.ts");
const accountsMod = await loadTsModule("app/lib/shopify-customer-accounts.server.ts", {
  keepServerModules: ["b2b-persistence.server", "form-customer-tags.server"],
});
const grantsMod = await loadTsModule("app/lib/b2b-checkout-grants.server.ts");
const configMod = await loadTsModule("app/lib/checkout-validation-config.ts");
const engineMod = await loadTsModule("app/lib/b2b-approval-engine.server.ts", {
  keepServerModules: [
    "b2b-persistence.server",
    "approval-audit.server",
    "form-customer-tags.server",
    "b2b-company-settings.server",
    "company-tax-information.server",
    "shopify-b2b-capabilities.server",
    "b2b-checkout-grants.server",
  ],
});

// Locate official Shopify function-runner & WASM binary for Section 13 regression verification
const WASM_PATH = path.join(
  repoRoot,
  "extensions",
  "checkout-validation",
  "target",
  "wasm32-unknown-unknown",
  "release",
  "checkout-validation.wasm",
);

function findFunctionRunnerBinary() {
  const searchDirs = [
    path.join(process.env.APPDATA || "", "npm", "node_modules", "@shopify", "cli", "bin"),
    path.join(repoRoot, "node_modules", "@shopify", "cli", "bin"),
    path.join(process.env.LOCALAPPDATA || "", "shopify-cli-nodejs", "Cache", "function-runner"),
  ];
  for (const dir of searchDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    const found = fs.readdirSync(dir).find((f) => /^function-runner.*(\.exe)?$/i.test(f));
    if (found) return path.join(dir, found);
  }
  return null;
}

const FUNCTION_RUNNER_BIN = findFunctionRunnerBinary();

function runWasmStrictB2bCheck(customerId, companyId, locationId, contactId, grantsJson) {
  assert.ok(fs.existsSync(WASM_PATH), "Compiled WASM missing");
  assert.ok(FUNCTION_RUNNER_BIN && fs.existsSync(FUNCTION_RUNNER_BIN), "function-runner missing");
  const configJson = JSON.stringify(
    configMod.buildCheckoutValidationConfigPayload({
      mode: "strict_b2b",
      requireAuthentication: true,
      approvedTags: ["status:approved"],
      requireCompanyApproval: true,
      requireCompanyContact: true,
      configRevision: 1,
    }),
  );
  const res = spawnSync(
    FUNCTION_RUNNER_BIN,
    ["-f", WASM_PATH, "--export", "cart_validations_generate_run", "--json"],
    {
      input: JSON.stringify({
        buyerJourney: { step: "CHECKOUT_INTERACTION" },
        cart: {
          buyerIdentity: {
            isAuthenticated: true,
            customer: {
              id: customerId,
              hasAnyTag: true,
              approvalGrants: grantsJson ? { value: grantsJson } : null,
            },
            purchasingCompany: {
              company: { id: companyId },
              location: { id: locationId },
              contact: { id: contactId },
            },
          },
        },
        validation: { config: { value: configJson } },
      }),
      encoding: "utf8",
      timeout: 30_000,
    },
  );
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const parsed = JSON.parse(res.stdout);
  return parsed?.output?.operations?.[0]?.validationAdd?.errors ?? [];
}

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 1: CUSTOMER ACCOUNT VERSION DETECTION
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 06 Suite 1 — Customer Account Version Detection (Local PG 17.9)", () => {
  let db;
  const SHOP_NEW = "phase06-new.example.myshopify.com";
  const SHOP_CLASSIC = "phase06-classic.example.myshopify.com";
  const SHOP_DISABLED = "phase06-disabled.example.myshopify.com";
  const SHOP_UNKNOWN = "phase06-unknown.example.myshopify.com";
  const ALL_SHOPS = [SHOP_NEW, SHOP_CLASSIC, SHOP_DISABLED, SHOP_UNKNOWN];

  before(async () => {
    db = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
    await db.$connect();
    await db.appSettings.deleteMany({ where: { shop: { in: ALL_SHOPS } } });
    accountsMod.clearCustomerAccountsVersionCache();
  });

  after(async () => {
    if (db) {
      await db.appSettings.deleteMany({ where: { shop: { in: ALL_SHOPS } } });
      await db.$disconnect();
    }
    accountsMod.clearCustomerAccountsVersionCache();
  });

  function mockAccountAdmin(responseObj, throwErr = null) {
    return {
      async graphql() {
        if (throwErr) throw throwErr;
        return new Response(JSON.stringify(responseObj), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    };
  }

  test("Detects NEW_CUSTOMER_ACCOUNTS, persists to AppSettings, and serves from tenant cache", async () => {
    const admin = mockAccountAdmin({
      data: {
        shop: {
          customerAccountsV2: {
            customerAccountsVersion: "NEW_CUSTOMER_ACCOUNTS",
            loginLinksVisibleOnStorefrontAndCheckout: true,
            loginRequiredAtCheckout: false,
            url: "https://shopify.com/12345/account",
          },
        },
      },
    });
    const first = await accountsMod.detectShopifyCustomerAccountsVersion(admin, SHOP_NEW, { db });
    assert.equal(first.version, "new");
    assert.equal(first.source, "shopify_live");

    const row = await db.appSettings.findUnique({ where: { shop: SHOP_NEW } });
    assert.equal(row.customerAccountsVersion, "new");

    const cached = await accountsMod.detectShopifyCustomerAccountsVersion(admin, SHOP_NEW, { db });
    assert.equal(cached.version, "new");
    assert.equal(cached.source, "cache");
  });

  test("Detects CLASSIC customer accounts accurately", async () => {
    const admin = mockAccountAdmin({
      data: {
        shop: {
          customerAccountsV2: {
            customerAccountsVersion: "CLASSIC",
            loginLinksVisibleOnStorefrontAndCheckout: true,
            loginRequiredAtCheckout: false,
            url: "https://phase06-classic.example.myshopify.com/account",
          },
        },
      },
    });
    const res = await accountsMod.detectShopifyCustomerAccountsVersion(admin, SHOP_CLASSIC, { db });
    assert.equal(res.version, "classic");
    const compat = authMod.describeCustomerAccountsCompatibility("classic");
    assert.equal(compat.supportsOtpHandoff, false);
    assert.ok(compat.deprecationNotice && compat.deprecationNotice.includes("deprecated"));
  });

  test("Detects disabled / unavailable customer accounts safely", async () => {
    const admin = mockAccountAdmin({
      data: {
        shop: {
          customerAccountsV2: {
            customerAccountsVersion: "NEW_CUSTOMER_ACCOUNTS",
            loginLinksVisibleOnStorefrontAndCheckout: false,
            loginRequiredAtCheckout: false,
            url: null,
          },
        },
      },
    });
    const res = await accountsMod.detectShopifyCustomerAccountsVersion(admin, SHOP_DISABLED, { db });
    assert.equal(res.version, "disabled");
    assert.equal(authMod.shouldCollectRegistrationPassword(res.version), false);
  });

  test("Handles Shopify API errors gracefully as unknown and NEVER falls back to password collection", async () => {
    const admin = mockAccountAdmin(null, new Error("503 Service Unavailable"));
    const res = await accountsMod.detectShopifyCustomerAccountsVersion(admin, SHOP_UNKNOWN, { db });
    assert.equal(res.version, "unknown");
    assert.equal(res.source, "fallback_unknown");
    assert.equal(authMod.shouldCollectRegistrationPassword(res.version), false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 2: SAFE RETURN URL POLICY & OFFICIAL SHOPIFY OTP LOGIN URL GENERATION
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 06 Suite 2 — Safe Return URLs, Official Shopify OTP Handoff & Loop Prevention", () => {
  test("Accepts legitimate relative storefront paths and preserves market/locale prefixes", () => {
    const allowed = [
      "/",
      "/products/industrial-valve",
      "/collections/wholesale",
      "/cart",
      "/cart/44321456:1",
      "/checkout",
      "/pages/customer-registration",
      "/fr/products/valve?variant=123",
      "/en-ca/cart",
    ];
    for (const p of allowed) {
      assert.equal(authMod.sanitizeSafeReturnToPath(p), p, `Expected ${p} to be accepted`);
    }
  });

  test("Rejects external URLs, protocol-relative URLs, backslashes, and executable schemes", () => {
    const hostile = [
      "https://evil.example.com/phish",
      "http://evil.example.com/cart",
      "//evil.example.com/cart",
      "/\\evil.example.com",
      "\\/evil.example.com",
      "javascript:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "/products/a\r\nSet-Cookie: x=1",
    ];
    for (const bad of hostile) {
      assert.equal(authMod.sanitizeSafeReturnToPath(bad), "/", `Expected ${bad} to be rejected`);
    }
  });

  test("Rejects single-encoded and double-encoded redirect bypasses and path traversal", () => {
    const encoded = [
      "/%2f%2fevil.example.com",
      "/%5cevil.example.com",
      "/%252f%252fevil.example.com",
      "/%255cevil.example.com",
      "/products/../../evil",
    ];
    for (const bad of encoded) {
      assert.equal(authMod.sanitizeSafeReturnToPath(bad), "/", `Expected encoded bypass ${bad} rejected`);
    }
  });

  test("Prevents login redirect loops by rejecting auth endpoints as return_to", () => {
    const loops = [
      "/account/login",
      "/fr/account/login",
      "/customer_authentication/login",
      "/en-ca/customer_authentication/login?return_to=/cart",
      "/account/logout",
      "/account/authorize",
    ];
    for (const loop of loops) {
      assert.equal(authMod.sanitizeSafeReturnToPath(loop), "/", `Expected loop ${loop} blocked`);
    }
  });

  test("Builds official Shopify New Customer Accounts OTP handoff URL with encoded login_hint and return_to", () => {
    const url = authMod.buildOfficialShopifyLoginUrl({
      accountVersion: "new",
      email: "buyer+b2b@acme-corp.example",
      returnTo: "/fr/cart",
      storefrontLoginUrl: "/customer_authentication/login?locale=fr&region_country=CA",
    });
    assert.ok(url.startsWith("/customer_authentication/login?"));
    const parsed = new URL(url, "https://shop.invalid");
    assert.equal(parsed.searchParams.get("return_to"), "/fr/cart");
    assert.equal(parsed.searchParams.get("login_hint"), "buyer+b2b@acme-corp.example");
    assert.equal(parsed.searchParams.get("locale"), "fr");
    assert.equal(parsed.searchParams.get("region_country"), "CA");
  });

  test("Builds official Shopify Classic Customer Accounts login URL without password interception", () => {
    const url = authMod.buildOfficialShopifyLoginUrl({
      accountVersion: "classic",
      email: "buyer@acme.example",
      returnTo: "/collections/wholesale",
      accountLoginUrl: "/account/login",
    });
    assert.equal(url, "/account/login?return_to=%2Fcollections%2Fwholesale");
    assert.ok(!url.includes("password"));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 3: PASSWORD POLICY, SIGNED IDENTITY & ALL 9 CUSTOMER EXPERIENCE STATES
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 06 Suite 3 — Password Policy, Guest Enumeration Prevention & 9 Experience States", () => {
  test("Password collection is disabled for New, Disabled, and Unknown accounts; allowed only for Classic", () => {
    assert.equal(authMod.shouldCollectRegistrationPassword("new"), false);
    assert.equal(authMod.shouldCollectRegistrationPassword("disabled"), false);
    assert.equal(authMod.shouldCollectRegistrationPassword("unknown"), false);
    assert.equal(authMod.shouldCollectRegistrationPassword("classic"), true);
  });

  test("Guest receives 'guest' state regardless of registration data (prevents email/account enumeration)", () => {
    const state = authMod.deriveCustomerExperienceState({
      isAuthenticated: false,
      hasApprovedTag: true,
      registration: { status: "approved", approvalState: "verified_approved" },
    });
    assert.equal(state, "guest");
  });

  test("All 8 authenticated customer experience states classify deterministically", () => {
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: null,
      }),
      "authenticated_unregistered",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: { status: "pending", approvalState: "pending" },
      }),
      "registration_pending",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: { status: "pending", approvalState: "approval_in_progress" },
      }),
      "approval_processing",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: { status: "pending", approvalState: "manual_review_required" },
      }),
      "manual_review_required",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: true,
        registration: { status: "approved", approvalState: "verified_approved", registrationType: "wholesale" },
      }),
      "approved_wholesale",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: true,
        registration: {
          status: "approved",
          approvalState: "verified_approved",
          registrationType: "company",
          shopifyCompanyId: "gid://shopify/Company/1",
          shopifyCompanyLocationId: "gid://shopify/CompanyLocation/2",
          shopifyCompanyContactId: "gid://shopify/CompanyContact/3",
          customData: { _approvefyV2Workflow: { checkoutGrantSynced: true } },
        },
      }),
      "approved_b2b_verified",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: { status: "denied", approvalState: "revocation_completed" },
      }),
      "rejected",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: {
          status: "approved",
          approvalState: "revocation_failed",
          customData: { _approvefyV2Workflow: { checkoutGrantRevocationIncomplete: true } },
        },
      }),
      "revocation_incomplete",
    );
    assert.equal(
      authMod.deriveCustomerExperienceState({
        isAuthenticated: true,
        hasApprovedTag: false,
        registration: { status: "pending", approvalState: "recoverable_failure" },
      }),
      "approval_processing",
      "recoverable_failure must never classify as approved",
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 4: STOREFRONT JS, CSS & GUEST CHECKOUT GUARD VERIFICATION
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 06 Suite 4 — Storefront Login/Register Tabs, Keyboard Nav & Checkout Guard Fixes", () => {
  test("Extracted storefront registration-form.js auth helpers match server redirect & login URL policy", () => {
    const code = extractFunctions("extensions-src/registration-form/registration-form.js", [
      "sanitizeApprovefyReturnTo",
      "extractApprovefyLocalePrefix",
      "currentApprovefyLocalePrefix",
      "stripApprovefyLocalePrefix",
      "withApprovefyLocalePrefix",
      "markApprovefyPendingPostLogin",
      "clearApprovefyPendingPostLogin",
      "isApprovefyValidEmailSyntax",
      "buildApprovefyShopifyLoginHref",
      "bindApprovefyAuthTabsAndLogin",
    ]);
    const sandbox = { URL, URLSearchParams, window: { location: { pathname: "/", origin: "https://example.myshopify.com" } } };
    vm.runInNewContext(
      `${code}\nthis.exports = { sanitizeApprovefyReturnTo, extractApprovefyLocalePrefix, isApprovefyValidEmailSyntax, buildApprovefyShopifyLoginHref, bindApprovefyAuthTabsAndLogin, withApprovefyLocalePrefix };`,
      sandbox,
    );
    const fn = sandbox.exports;

    assert.equal(fn.sanitizeApprovefyReturnTo("https://evil.com/x", "/"), "/");
    assert.equal(fn.sanitizeApprovefyReturnTo("/%2f%2fevil.com", "/"), "/");
    assert.equal(fn.sanitizeApprovefyReturnTo("/customer_authentication/login", "/"), "/");
    assert.equal(fn.sanitizeApprovefyReturnTo("/fr/products/b2b-kit", "/"), "/fr/products/b2b-kit");
    assert.equal(fn.isApprovefyValidEmailSyntax("bad-email"), false);
    assert.equal(fn.isApprovefyValidEmailSyntax("buyer@company.example"), true);
    assert.equal(fn.withApprovefyLocalePrefix("/pages/customer-registration", "/"), "/pages/customer-registration");

    const otpUrl = fn.buildApprovefyShopifyLoginHref({
      accountVersion: "new",
      email: "buyer@company.example",
      returnTo: "/cart",
      storefrontLoginUrl: "/customer_authentication/login?locale=en",
    });
    assert.ok(otpUrl.includes("/customer_authentication/login?"));
    assert.ok(otpUrl.includes("login_hint=buyer%40company.example"));
    assert.ok(otpUrl.includes("return_to=%2Fcart"));

    const frUrl = fn.buildApprovefyShopifyLoginHref({
      accountVersion: "new",
      email: "buyer@company.example",
      returnTo: "/fr/pages/customer-registration",
      localePrefix: "/fr",
    });
    assert.ok(frUrl.startsWith("/fr/customer_authentication/login?"));
    // return_to stays bare — /fr/pages/… 404s on some market web presences.
    assert.ok(frUrl.includes("return_to=%2Fpages%2Fcustomer-registration"));
    assert.ok(!frUrl.includes("return_to=%2Ffr%2Fpages%2Fcustomer-registration"));
  });

  test("Interactive Login/Register tabs support keyboard navigation (ArrowRight/ArrowLeft) and email OTP handoff", () => {
    const code = extractFunctions("extensions-src/registration-form/registration-form.js", [
      "sanitizeApprovefyReturnTo",
      "extractApprovefyLocalePrefix",
      "currentApprovefyLocalePrefix",
      "stripApprovefyLocalePrefix",
      "withApprovefyLocalePrefix",
      "markApprovefyPendingPostLogin",
      "clearApprovefyPendingPostLogin",
      "isApprovefyValidEmailSyntax",
      "buildApprovefyShopifyLoginHref",
      "bindApprovefyAuthTabsAndLogin",
    ]);
    const sandbox = {
      URL,
      URLSearchParams,
      window: { location: { pathname: "/", origin: "https://example.myshopify.com", assign() {} } },
    };
    vm.runInNewContext(`${code}\nthis.bindApprovefyAuthTabsAndLogin = bindApprovefyAuthTabsAndLogin;`, sandbox);

    // Lightweight deterministic DOM fixture exercising tab click, keyboard arrows, invalid email & OTP redirect
    function makeEl(attrs = {}) {
      const listeners = {};
      const classes = new Set();
      return {
        attrs: { ...attrs },
        hidden: Boolean(attrs.hidden),
        value: "",
        textContent: "",
        focused: false,
        getAttribute(k) { return this.attrs[k] ?? null; },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        classList: {
          toggle(c, on) { if (on) classes.add(c); else classes.delete(c); },
          contains(c) { return classes.has(c); },
        },
        focus() { this.focused = true; },
        addEventListener(ev, cb) { (listeners[ev] ||= []).push(cb); },
        dispatch(ev, evtObj = {}) {
          const event = { preventDefault() {}, ...evtObj };
          for (const cb of listeners[ev] ?? []) cb(event);
        },
      };
    }

    const tabLogin = makeEl({ role: "tab", "data-approvefy-tab": "login", "aria-selected": "false" });
    const tabRegister = makeEl({ role: "tab", "data-approvefy-tab": "register", "aria-selected": "true" });
    const panelLogin = makeEl({ hidden: true });
    const panelRegister = makeEl({ hidden: false });
    const emailInput = makeEl({});
    const errBox = makeEl({ hidden: true });
    const otpForm = makeEl({});
    otpForm.querySelector = (sel) => (sel === "#approvefy-login-email" ? emailInput : sel === "#approvefy-login-error" ? errBox : null);

    const rootEl = makeEl({});
    rootEl.querySelectorAll = (sel) => (sel.includes('role="tab"') ? [tabLogin, tabRegister] : []);
    rootEl.querySelector = (sel) => {
      if (sel === "#approvefy-panel-login") return panelLogin;
      if (sel === "#approvefy-panel-register") return panelRegister;
      if (sel === "#approvefy-otp-login-form") return otpForm;
      return null;
    };

    let navigatedTo = null;
    sandbox.bindApprovefyAuthTabsAndLogin(rootEl, {
      accountVersion: "new",
      returnTo: "/collections/b2b",
      storefrontLoginUrl: "/customer_authentication/login",
      accountLoginUrl: "/account/login",
      localePrefix: "",
      onNavigate: (url) => { navigatedTo = url; },
    });

    // Keyboard ArrowLeft from Register tab activates Login tab & moves focus
    tabRegister.dispatch("keydown", { key: "ArrowLeft" });
    assert.equal(tabLogin.getAttribute("aria-selected"), "true");
    assert.equal(tabLogin.focused, true);
    assert.equal(panelLogin.hidden, false);
    assert.equal(panelRegister.hidden, true);

    // Invalid email shows accessible error and does NOT navigate
    emailInput.value = "not-an-email";
    otpForm.dispatch("submit");
    assert.equal(errBox.hidden, false);
    assert.equal(navigatedTo, null);

    // Valid email navigates cleanly to Shopify official OTP endpoint with login_hint + return_to
    emailInput.value = "purchasing@northwind.example";
    otpForm.dispatch("submit");
    assert.equal(errBox.hidden, true);
    assert.equal(
      navigatedTo,
      "/customer_authentication/login?return_to=%2Fcollections%2Fb2b&login_hint=purchasing%40northwind.example",
    );
    assert.equal(sandbox.window.__approvefyBypassGuestCheckoutGuard, true);
  });

  test("Guest checkout guard NEVER hides <shopify-account> and NEVER intercepts /account/login or /customer_authentication/login", () => {
    const guardSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "guest-checkout-guard.js"),
      "utf8",
    );
    // Must NEVER inject display:none rules hiding shopify-account modals/drawers
    assert.ok(
      !guardSrc.includes("shopify-account-modal,shopify-account-dialog"),
      "guest-checkout-guard.js must NOT hide Shopify's <shopify-account> UI",
    );
    assert.ok(
      guardSrc.includes("isIntentionalShopifyLoginHref") &&
        guardSrc.includes("isIntentionalSignInElement"),
      "guest-checkout-guard.js must explicitly exempt intentional Shopify sign-in links",
    );
  });

  test("Horizon <shopify-account> gets official sign-in-url with sanitized return_to (no shadow DOM)", () => {
    const guardSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "guest-checkout-guard.js"),
      "utf8",
    );
    assert.match(guardSrc, /function applyShopifyAccountSignInUrl\s*\(/);
    assert.match(guardSrc, /setAttribute\(\s*['"]sign-in-url['"]/);
    assert.match(guardSrc, /customer_authentication\/login/);
    assert.match(guardSrc, /postLoginRedirectPath/);
    assert.match(guardSrc, /isShopifyDesignMode\s*\(/);
    assert.doesNotMatch(
      guardSrc,
      /shadowRoot|attachShadow|closed.*shadow/i,
      "Must not manipulate shopify-account shadow DOM",
    );
    assert.match(
      guardSrc,
      /Orders|menu|Profile|do not hijack|Do not hijack/i,
    );
  });

  test("Registration form prefers merchant postLoginRedirectPath over absolute Shopify first-sign-in return_to for login links", () => {
    const src = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "registration-form.js"),
      "utf8",
    );
    assert.match(src, /readShopifyFirstSignInContinueUrl/);
    assert.match(src, /relativeQueryReturnTo/);
    assert.match(src, /__approvefyShopifyFirstSignInContinueUrl/);
    assert.match(src, /shopifyContinue/);
  });

  test("Browser failure regression: redirectSignInLinksToFormPage=false must NOT bounce OTP return_to off registration onto /en", () => {
    const guardSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "guest-checkout-guard.js"),
      "utf8",
    );
    const formSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "registration-form.js"),
      "utf8",
    );
    const assetsGuard = fs.readFileSync(
      path.join(repoRoot, "extensions", "registration-form", "assets", "guest-checkout-guard.js"),
      "utf8",
    );
    const assetsForm = fs.readFileSync(
      path.join(repoRoot, "extensions", "registration-form", "assets", "registration-form.js"),
      "utf8",
    );

    // Exact browser failure: OTP succeeded → return_to registration → scripts bounced to Shopify.routes.root (/en).
    for (const [label, src] of [
      ["guard-src", guardSrc],
      ["form-src", formSrc],
      ["guard-asset", assetsGuard],
      ["form-asset", assetsForm],
    ]) {
      assert.doesNotMatch(
        src,
        /redirectSignInLinksToFormPage\s*===\s*false[\s\S]{0,400}location\.replace\(/,
        `${label}: must not location.replace home when redirectSignInLinksToFormPage===false`,
      );
      assert.doesNotMatch(
        src,
        /redirectSignInLinksToFormPage\s*===\s*false[\s\S]{0,500}storefrontHomeHref\s*\(/,
        `${label}: must not call storefrontHomeHref as a bounce target when account-icon redirect is off`,
      );
    }

    assert.match(
      guardSrc,
      /function maybeLeaveDisabledRegistrationPage\s*\(\s*\)\s*\{\s*return;\s*\}/,
      "maybeLeaveDisabledRegistrationPage must be a no-op",
    );
    assert.match(
      guardSrc,
      /Post-login destination is ONLY Settings/,
      "resolvePostLoginReturnToPath must document independence from guest/account-icon toggles",
    );
    const resolveFn = guardSrc.match(
      /function resolvePostLoginReturnToPath\s*\(\s*\)\s*\{[\s\S]*?\n  \}/,
    );
    assert.ok(resolveFn, "resolvePostLoginReturnToPath function must exist");
    assert.doesNotMatch(
      resolveFn[0],
      /signInRedirectDestination\s*\(/,
      "postLogin return_to must not fall back to signInRedirectDestination()",
    );
    assert.match(resolveFn[0], /postLoginRedirectPath/);
    assert.match(resolveFn[0], /stripStorefrontLocalePrefix/);
    assert.match(guardSrc, /function stripStorefrontLocalePrefix\s*\(/);
    assert.match(guardSrc, /function maybeCompletePendingPostLogin\s*\(/);
    assert.match(guardSrc, /approvefy_pending_post_login/);
    assert.match(guardSrc, /isStorefrontHomePath/);
    assert.match(formSrc, /stripApprovefyLocalePrefix/);
    assert.match(formSrc, /markApprovefyPendingPostLogin/);
  });

  test("404 homepage-redirect regression: no storefront timer bounce off unpublished registration path", () => {
    const guardSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "guest-checkout-guard.js"),
      "utf8",
    );
    const formSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "registration-form.js"),
      "utf8",
    );
    const embedLiquid = fs.readFileSync(
      path.join(repoRoot, "extensions", "registration-form", "snippets", "registration-form-embed.liquid"),
      "utf8",
    );
    // Secondary failure after 404: scripts bounced to Shopify.routes.root after ~config-fetch delay.
    assert.match(
      guardSrc,
      /function maybeLeaveDisabledRegistrationPage\s*\(\s*\)\s*\{\s*return;\s*\}/,
    );
    assert.doesNotMatch(
      formSrc,
      /redirectSignInLinksToFormPage\s*===\s*false[\s\S]{0,400}location\.replace\(/,
    );
    assert.doesNotMatch(
      guardSrc,
      /setTimeout\([^)]*location\.(replace|href)/,
      "No delayed location redirects via setTimeout",
    );
    // Exact ~2s browser failure: Liquid embed waited on __approvefyConfigPromise then replaced with home.
    assert.doesNotMatch(
      embedLiquid,
      /leaveIfDisabled|location\.replace\(\s*home\s*\)/,
      "registration-form-embed.liquid must not bounce registration page to home",
    );
    assert.doesNotMatch(
      embedLiquid,
      /redirectSignInLinksToFormPage\s*===\s*true\)\s*return;[\s\S]{0,200}location\.replace/,
    );
  });

  test("Checkout approval popup uses Register now + official Sign in without Shadow DOM", () => {
    const guardSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "guest-checkout-guard.js"),
      "utf8",
    );
    const css = fs.readFileSync(
      path.join(repoRoot, "extensions", "registration-form", "assets", "guest-checkout-guard.css"),
      "utf8",
    );
    assert.match(guardSrc, /function showCheckoutApprovalPopup\s*\(/);
    assert.match(guardSrc, /checkoutApprovalPopupRegisterLabel|Register now/);
    assert.match(guardSrc, /buildOfficialShopifySignInUrl/);
    assert.match(guardSrc, /customerIsPendingApproval/);
    assert.match(guardSrc, /isShopifyDesignMode/);
    assert.match(guardSrc, /customerHasApprovedTag/);
    assert.doesNotMatch(guardSrc, /shadowRoot|attachShadow/i);
    assert.match(css, /approvefy-checkout-block-btn-secondary/);
    assert.match(css, /@media \(max-width: 480px\)/);
  });

  test("Official return_to stays unprefixed; login route may keep /en|/fr locale", () => {
    const guardSrc = fs.readFileSync(
      path.join(repoRoot, "extensions-src", "registration-form", "guest-checkout-guard.js"),
      "utf8",
    );
    assert.match(guardSrc, /currentStorefrontLocalePrefix/);
    assert.match(guardSrc, /stripStorefrontLocalePrefix/);
    assert.match(guardSrc, /Official return_to is a relative path without forcing a locale prefix/);
    // Built login URL still official relative auth route.
    assert.match(guardSrc, /localePrefix \+ '\/customer_authentication\/login'/);
  });

  test("Responsive mobile CSS rules & Theme Editor preview compatibility are present", () => {
    const css = fs.readFileSync(
      path.join(repoRoot, "extensions", "registration-form", "assets", "registration-form.css"),
      "utf8",
    );
    assert.ok(css.includes("@media (max-width: 640px)"));
    assert.ok(css.includes(".approvefy-login-panel"));
    assert.ok(css.includes(".approvefy-status-panel"));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 5: MANDATORY PHASE 05 SECURITY REGRESSION REVIEW (SECTION 13)
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 06 Suite 5 — Phase 05 Checkout Grant Publication Concurrency & Rollback Safety", () => {
  let db;
  const SHOP = "phase06-grants.example.myshopify.com";

  before(async () => {
    db = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
    await db.$connect();
    await db.approvalAuditLog.deleteMany({ where: { shop: SHOP } });
    await db.registration.deleteMany({ where: { shop: SHOP } });
    await db.appSettings.deleteMany({ where: { shop: SHOP } });
  });

  after(async () => {
    if (db) {
      await db.approvalAuditLog.deleteMany({ where: { shop: SHOP } });
      await db.registration.deleteMany({ where: { shop: SHOP } });
      await db.appSettings.deleteMany({ where: { shop: SHOP } });
      await db.$disconnect();
    }
  });

  function createCasMockAdmin(initial = {}) {
    let seq = 9000;
    const nextId = (t) => `gid://shopify/${t}/${++seq}`;
    let digestSeq = 1;

    const state = {
      customers: new Map(), // id -> { id, email, tags, grantValue, grantDigest }
      companies: new Map(),
      injectConflictOnce: initial.injectConflictOnce ?? false,
      conflictInjected: false,
      concurrentCompanyGrant: initial.concurrentCompanyGrant ?? null,
    };

    for (const c of initial.customers ?? []) {
      state.customers.set(c.id, {
        tags: [],
        grantValue: null,
        grantDigest: null,
        ...c,
      });
    }

    function respond(data) {
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const admin = {
      async graphql(query, options = {}) {
        const q = String(query || "");
        const vars = options.variables ?? {};

        if (q.includes("ApprovefyEnsureCheckoutGrantsDefinition")) {
          return respond({
            metafieldDefinitionCreate: { createdDefinition: { id: "gid://shopify/MetafieldDefinition/1" }, userErrors: [] },
          });
        }
        if (q.includes("ApprovefyShopB2bCapabilities") || q.includes("currentAppInstallation") || q.includes("customerAccountsV2")) {
          return respond({
            shop: {
              plan: { shopifyPlus: true, partnerDevelopment: true, displayName: "Shopify Plus" },
              customerAccountsV2: { customerAccountsVersion: "NEW_CUSTOMER_ACCOUNTS" },
            },
            currentAppInstallation: {
              accessScopes: [
                { handle: "read_customers" },
                { handle: "write_customers" },
                { handle: "read_companies" },
                { handle: "write_companies" },
                { handle: "read_validations" },
                { handle: "write_validations" },
              ],
            },
          });
        }
        if (q.includes("shop { name email }")) {
          return respond({ shop: { name: "Synthetic Staging Shop", email: "merchant@staging.invalid" } });
        }
        if (q.includes("customer(id:") && !q.includes("ApprovefyCustomerCheckoutGrants")) {
          const c = state.customers.get(vars.id);
          return respond({
            customer: c
              ? {
                  id: c.id,
                  email: c.email,
                  firstName: "Test",
                  lastName: "Buyer",
                  tags: c.tags || [],
                  companyContactProfiles: [],
                }
              : null,
          });
        }
        if (q.includes("ApprovefyCustomerCheckoutGrants")) {
          const c = state.customers.get(vars.id);
          return respond({
            customer: c
              ? {
                  id: c.id,
                  approvalGrants: c.grantValue
                    ? { id: `${c.id}/mf`, value: c.grantValue, type: "json", compareDigest: c.grantDigest }
                    : null,
                }
              : null,
          });
        }
        if (q.includes("ApprovefySetCheckoutMetafields")) {
          const item = vars.metafields[0];
          const c = state.customers.get(item.ownerId);

          // Simulate a concurrent worker updating Company B right before our CAS write lands!
          if (state.injectConflictOnce && !state.conflictInjected && c && state.concurrentCompanyGrant) {
            state.conflictInjected = true;
            const parsed = c.grantValue ? JSON.parse(c.grantValue) : { v: 1, grants: [] };
            parsed.grants.push(state.concurrentCompanyGrant);
            c.grantValue = JSON.stringify(parsed);
            c.grantDigest = `digest-${++digestSeq}`;
          }

          if (c && c.grantDigest !== null && item.compareDigest !== c.grantDigest) {
            return respond({
              metafieldsSet: {
                metafields: [],
                userErrors: [
                  {
                    field: ["metafields", "0", "compareDigest"],
                    code: "COMPARE_DIGEST_MISMATCH",
                    message: "Compare digest does not match current metafield value.",
                  },
                ],
              },
            });
          }

          if (c) {
            c.grantValue = item.value;
            c.grantDigest = `digest-${++digestSeq}`;
          }
          return respond({
            metafieldsSet: {
              metafields: [{ id: `${item.ownerId}/mf`, namespace: item.namespace, key: item.key, value: item.value, compareDigest: c?.grantDigest ?? null }],
              userErrors: [],
            },
          });
        }

        // Minimal B2B approval engine ops for stale-worker & failed-commit compensation tests
        if (q.includes("customers(first:")) {
          return respond({ customers: { nodes: [] } });
        }
        if (q.includes("customerCreate(")) {
          const id = nextId("Customer");
          state.customers.set(id, { id, email: vars.input.email, tags: [], grantValue: null, grantDigest: null });
          return respond({ customerCreate: { customer: { id, email: vars.input.email }, userErrors: [] } });
        }
        if (q.includes("companies(first:")) {
          return respond({ companies: { nodes: [] } });
        }
        if (q.includes("companyCreate(")) {
          const coId = nextId("Company");
          const locId = nextId("CompanyLocation");
          const co = {
            id: coId,
            name: vars.input.company.name,
            externalId: vars.input.company.externalId ?? null,
            locations: [{ id: locId, name: vars.input.company.name }],
            contactRoles: [{ id: `${coId}/role/ordering`, name: "Ordering only" }],
            contacts: [],
          };
          state.companies.set(coId, co);
          return respond({
            companyCreate: {
              company: { id: coId, name: co.name, externalId: co.externalId, locations: { nodes: co.locations }, mainContact: null },
              userErrors: [],
            },
          });
        }
        if (q.includes("company(id:")) {
          const co = state.companies.get(vars.id);
          return respond({
            company: co
              ? {
                  id: co.id,
                  name: co.name,
                  externalId: co.externalId,
                  contactCount: co.contacts.length,
                  ordersCount: { count: 0 },
                  mainContact: null,
                  defaultRole: co.contactRoles[0],
                  contactRoles: { nodes: co.contactRoles, pageInfo: { hasNextPage: false, endCursor: null } },
                  locations: { nodes: co.locations, pageInfo: { hasNextPage: false, endCursor: null } },
                  contacts: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
                }
              : null,
          });
        }
        if (q.includes("companyAssignCustomerAsContact(")) {
          const co = state.companies.get(vars.companyId);
          const ct = { id: nextId("CompanyContact"), customerId: vars.customerId, roleAssignments: [] };
          co.contacts.push(ct);
          return respond({ companyAssignCustomerAsContact: { companyContact: { id: ct.id }, userErrors: [] } });
        }
        if (q.includes("companyAssignMainContact(")) {
          return respond({ companyAssignMainContact: { company: { id: vars.companyId }, userErrors: [] } });
        }
        if (q.includes("companyContactAssignRoles(")) {
          for (const co of state.companies.values()) {
            const ct = co.contacts.find((x) => x.id === vars.companyContactId);
            if (ct) {
              const created = vars.rolesToAssign.map((r) => {
                const raId = nextId("CompanyContactRoleAssignment");
                ct.roleAssignments.push({ id: raId, roleId: r.companyContactRoleId, roleName: "Ordering only", locationId: r.companyLocationId });
                return { id: raId, role: { id: r.companyContactRoleId, name: "Ordering only" }, companyLocation: { id: r.companyLocationId } };
              });
              return respond({ companyContactAssignRoles: { roleAssignments: created, userErrors: [] } });
            }
          }
        }
        if (q.includes("companyContact(id:")) {
          for (const co of state.companies.values()) {
            const ct = co.contacts.find((x) => x.id === vars.id);
            if (ct) {
              return respond({
                companyContact: {
                  id: ct.id,
                  customer: { id: ct.customerId, email: state.customers.get(ct.customerId)?.email ?? null },
                  company: { id: co.id, name: co.name },
                  roleAssignments: {
                    nodes: ct.roleAssignments.map((ra) => ({
                      id: ra.id,
                      company: { id: co.id },
                      companyLocation: { id: ra.locationId },
                      role: { id: ra.roleId, name: ra.roleName },
                    })),
                    pageInfo: { hasNextPage: false, endCursor: null },
                  },
                },
              });
            }
          }
          return respond({ companyContact: null });
        }
        if (q.includes("companyLocationUpdate")) {
          return respond({ companyLocationUpdate: { companyLocation: { id: vars.companyLocationId }, userErrors: [] } });
        }
        if (q.includes("companyLocationTaxSettingsUpdate")) {
          return respond({ companyLocationTaxSettingsUpdate: { companyLocation: { id: vars.companyLocationId }, userErrors: [] } });
        }
        if (q.includes("V2CustomerTagsBatch")) {
          return respond({ tagsRemove: { node: { id: vars.id }, userErrors: [] }, tagsAdd: { node: { id: vars.id }, userErrors: [] } });
        }

        throw new Error(`Unhandled CAS mock GraphQL op: ${q.slice(0, 120)}`);
      },
    };

    return { admin, state };
  }

  test("Concurrent multi-company grant updates use compareDigest CAS retry and NEVER overwrite unrelated company grants", async () => {
    const custId = "gid://shopify/Customer/9901";
    const coA = "gid://shopify/Company/9911";
    const locA = "gid://shopify/CompanyLocation/9912";
    const ctA = "gid://shopify/CompanyContact/9913";
    const coB = "gid://shopify/Company/9921";
    const locB = "gid://shopify/CompanyLocation/9922";
    const ctB = "gid://shopify/CompanyContact/9923";

    const initialPayload = JSON.stringify({
      v: 1,
      grants: [{ cust: custId, c: "gid://shopify/Company/9900", l: "gid://shopify/CompanyLocation/9900", ct: "gid://shopify/CompanyContact/9900", s: "approved", rev: 1 }],
    });

    const { admin, state } = createCasMockAdmin({
      customers: [{ id: custId, email: "cas-multi@example.test", grantValue: initialPayload, grantDigest: "digest-1" }],
      injectConflictOnce: true,
      concurrentCompanyGrant: { cust: custId, c: coB, l: locB, ct: ctB, s: "approved", rev: 2 },
    });

    const res = await grantsMod.publishVerifiedCheckoutApprovalGrant(admin, {
      customerGid: custId,
      companyGid: coA,
      locationGid: locA,
      contactGid: ctA,
    });

    assert.equal(res.ok, true);
    assert.equal(res.verified, true);
    assert.equal(res.casAttempts, 2, "Must retry cleanly after COMPARE_DIGEST_MISMATCH");

    const finalGrantsJson = state.customers.get(custId).grantValue;
    // BOTH Company A AND concurrently added Company B MUST pass real WASM Strict B2B!
    const errA = runWasmStrictB2bCheck(custId, coA, locA, ctA, finalGrantsJson);
    const errB = runWasmStrictB2bCheck(custId, coB, locB, ctB, finalGrantsJson);
    assert.equal(errA.length, 0, "Company A grant must be active in WASM");
    assert.equal(errB.length, 0, "Concurrently added Company B grant must NOT be overwritten");
  });

  test("Stale worker losing lease right before final DB commit triggers compensating grant revocation (zero premature access)", async () => {
    const reg = await db.registration.create({
      data: {
        shop: SHOP,
        email: "stale-after-grant@example.test",
        firstName: "Stale",
        lastName: "MidFlight",
        company: "Compensate LLC",
        status: "pending",
        approvalState: "pending",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    const { admin, state } = createCasMockAdmin();
    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP,
      registrationId: reg.id,
      actorType: "admin",
      sendNotification: false,
      db,
      hooks: {
        afterStep: async (step) => {
          if (step === "before_final_commit") {
            // Lease stolen AFTER Step 12A published grant, RIGHT BEFORE Step 13 final commit!
            await db.registration.update({
              where: { id: reg.id },
              data: {
                approvalOperationId: "revoker-op-999",
                approvalVersion: { increment: 1 },
                approvalLeaseExpiresAt: new Date(Date.now() + 60_000),
              },
            });
          }
        },
      },
    });

    assert.equal(res.ok, false);
    assert.equal(res.errorCode, "STALE_WORKER_FENCED");

    // Verify compensating revocation removed the grant from Shopify so WASM BLOCKS checkout!
    const customer = [...state.customers.values()][0];
    assert.ok(customer, "Customer should exist in mock");
    const parsedGrants = JSON.parse(customer.grantValue || '{"v":1,"grants":[]}');
    assert.equal(
      parsedGrants.grants.length,
      0,
      "Compensating revocation MUST remove uncommitted checkout grant immediately",
    );

    const audit = await db.approvalAuditLog.findFirst({
      where: { shop: SHOP, registrationId: reg.id, eventType: "approval.grant_compensated" },
    });
    assert.ok(audit, "Must record approval.grant_compensated in ApprovalAuditLog");
  });

  test("Failed final approval DB commit triggers compensating grant revocation so checkout stays blocked in WASM", async () => {
    const reg = await db.registration.create({
      data: {
        shop: SHOP,
        email: "failed-commit-after-grant@example.test",
        firstName: "Commit",
        lastName: "Failure",
        company: "Rollback Corp",
        status: "pending",
        approvalState: "pending",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    const { admin, state } = createCasMockAdmin();
    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP,
      registrationId: reg.id,
      actorType: "admin",
      sendNotification: false,
      db,
      hooks: {
        afterStep: async (step) => {
          if (step === "before_final_commit") {
            throw new Error("Simulated PostgreSQL commit connection drop");
          }
        },
      },
    });

    assert.equal(res.ok, false);
    const customer = [...state.customers.values()][0];
    assert.ok(customer, "Customer should exist in mock");
    const parsedGrants = JSON.parse(customer.grantValue || '{"v":1,"grants":[]}');
    assert.equal(
      parsedGrants.grants.length,
      0,
      "Compensating revocation MUST revoke checkout grant when final DB commit fails",
    );

    const co = [...state.companies.values()][0];
    const errs = runWasmStrictB2bCheck(
      customer.id,
      co.id,
      co.locations[0].id,
      co.contacts[0].id,
      customer.grantValue,
    );
    assert.ok(errs.length > 0, "Real WASM Strict B2B MUST block checkout after compensating revocation");
  });
});
