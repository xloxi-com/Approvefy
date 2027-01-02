/**
 * Storefront Log in / Sign up panel: shared field design system, busy/error states, translations.
 * Run: node --test tests/security/storefront-auth-ui.test.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extractFunctions } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const RUNTIME = "extensions-src/registration-form/registration-form.js";

function makeEl(attrs = {}) {
  const listeners = {};
  const classes = new Set();
  const el = {
    attrs: { ...attrs },
    hidden: Boolean(attrs.hidden),
    disabled: false,
    value: "",
    textContent: "",
    children: [],
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    classList: {
      toggle(c, on) { if (on) classes.add(c); else classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
    focus() {},
    addEventListener(ev, cb) { (listeners[ev] ||= []).push(cb); },
    dispatch(ev, extra = {}) { for (const cb of listeners[ev] ?? []) cb({ preventDefault() {}, ...extra }); },
    listenerCount(ev) { return (listeners[ev] ?? []).length; },
  };
  return el;
}

function mountLoginFixture() {
  const code = extractFunctions(RUNTIME, [
    "sanitizeApprovefyReturnTo",
    "extractApprovefyLocalePrefix",
    "currentApprovefyLocalePrefix",
    "stripApprovefyLocalePrefix",
    "markApprovefyPendingPostLogin",
    "clearApprovefyPendingPostLogin",
    "isApprovefyValidEmailSyntax",
    "buildApprovefyShopifyLoginHref",
    "approvefyCssAttrValue",
    "approvefyFindScopedId",
    "bindApprovefyAuthTabsAndLogin",
  ]);
  const windowListeners = [];
  const sandbox = {
    URL,
    URLSearchParams,
    window: { location: { pathname: "/", origin: "https://example.myshopify.com", assign() {}, search: "" } },
    history: { replaceState() {}, state: null },
  };
  vm.runInNewContext(`${code}\nthis.bind = bindApprovefyAuthTabsAndLogin;`, sandbox);

  const field = makeEl();
  const emailInput = makeEl();
  emailInput.closest = (sel) => (sel === ".custom-form-field" ? field : null);
  const errBox = makeEl({ hidden: true });
  const submitBtn = makeEl({ type: "submit" });
  let spinner = null;
  submitBtn.querySelector = (sel) => (sel === ".custom-btn-spinner" ? spinner : null);
  submitBtn.insertAdjacentHTML = (pos, html) => {
    assert.equal(pos, "afterbegin");
    assert.match(html, /class="custom-btn-spinner" aria-hidden="true"/);
    spinner = { remove() { spinner = null; } };
  };
  const otpForm = makeEl();
  otpForm.querySelector = (sel) =>
    sel === "#approvefy-login-email" ? emailInput
      : sel === "#approvefy-login-error" ? errBox
        : sel === 'button[type="submit"]' ? submitBtn
          : null;
  const rootEl = makeEl();
  rootEl.querySelectorAll = () => [];
  rootEl.querySelector = (sel) => (sel === "#approvefy-otp-login-form" ? otpForm : null);

  const navigations = [];
  const opts = {
    accountVersion: "new",
    returnTo: "/collections/b2b",
    storefrontLoginUrl: "/customer_authentication/login",
    accountLoginUrl: "/account/login",
    localePrefix: "",
    getInvalidEmailMessage: () => "Merchant invalid email copy",
    onNavigate: (url) => navigations.push(url),
    listenWindow: (ev, cb, listenOpts) => windowListeners.push({ ev, cb, opts: listenOpts }),
  };
  sandbox.bind(rootEl, opts);
  return { sandbox, rootEl, opts, field, emailInput, errBox, submitBtn, otpForm, navigations, windowListeners, getSpinner: () => spinner };
}

describe("Storefront auth panel UI", () => {
  test("login email uses the shared .custom-form-field system (root cause of the unstyled input)", () => {
    const src = read(RUNTIME);
    const start = src.indexOf("var loginHead =");
    assert.ok(start > 0, "login panel markup block present");
    const block = src.slice(start, src.indexOf("const formHTML", start));
    assert.match(block, /<div class="custom-form-field">/);
    assert.match(block, /<label for="approvefy-login-email">/);
    const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
    assert.match(liquid, /<label for="approvefy-login-email\{\{ id_sfx \}\}">/);
    assert.match(block, /aria-describedby="approvefy-login-error"/);
    assert.match(block, /id="approvefy-login-error" class="custom-field-error" role="alert" hidden/);
    assert.ok(!/form-input|form-label|form-group/.test(block), "theme-styled generic classes must not return");
    assert.match(block, /t\('logInHeading'\)/);
    assert.match(block, /tLocalized\('emailAddress', 'email'\)/);
    assert.match(block, /placeholder="' \+ escapeHtml\(tOr\('email', 'Email'\)\)/);
    assert.match(block, /autocomplete="email"/);
    assert.match(block, /type="email"/);
    assert.doesNotMatch(block, /you@company\.com/);
    assert.doesNotMatch(block, /approvefy-login-panel__note/);

    const css = read("extensions-src/registration-form/styles/registration-form.css");
    assert.ok(!css.includes(".approvefy-login-error"), "bespoke login error box replaced by shared field error");
    assert.match(css, /\n\.custom-form-field :is\(input:not\(\[type="radio"\]\)/, "shared input styles are not scoped to the registration form only");
    assert.match(css, /\n\.custom-form-field > label \{\s*display: block;/);
    assert.match(css, /\.approvefy-auth-tab \{[^}]*-webkit-tap-highlight-color: transparent;/);
    assert.match(css, /\.approvefy-auth-tab:focus-visible \{ outline: 2px solid var\(--approvefy-accent-color/);
  });

  test("invalid email shows field-level error below the input and clears on typing", () => {
    const fx = mountLoginFixture();
    fx.emailInput.value = "not-an-email";
    fx.otpForm.dispatch("submit");
    assert.equal(fx.errBox.hidden, false);
    assert.equal(fx.errBox.textContent, "Merchant invalid email copy");
    assert.equal(fx.emailInput.getAttribute("aria-invalid"), "true");
    assert.equal(fx.field.classList.contains("has-field-error"), true);
    assert.equal(fx.submitBtn.disabled, false);
    assert.equal(fx.navigations.length, 0);

    fx.emailInput.value = "buyer@";
    fx.emailInput.dispatch("input");
    assert.equal(fx.errBox.hidden, true);
    assert.equal(fx.emailInput.getAttribute("aria-invalid"), null);
    assert.equal(fx.field.classList.contains("has-field-error"), false);
  });

  test("valid submit enters a busy state, blocks duplicate navigation, and recovers on bfcache pageshow", () => {
    const fx = mountLoginFixture();
    fx.emailInput.value = "purchasing@northwind.example";
    fx.otpForm.dispatch("submit");
    assert.equal(fx.navigations.length, 1);
    assert.equal(fx.submitBtn.disabled, true);
    assert.equal(fx.submitBtn.getAttribute("aria-busy"), "true");
    assert.ok(fx.getSpinner(), "spinner inserted");

    fx.otpForm.dispatch("submit");
    assert.equal(fx.navigations.length, 1, "double submit must not issue a second auth navigation");

    assert.equal(fx.windowListeners.length, 1);
    assert.equal(fx.windowListeners[0].ev, "pageshow");
    assert.deepEqual({ ...fx.windowListeners[0].opts }, { once: true });
    fx.windowListeners[0].cb();
    assert.equal(fx.submitBtn.disabled, false);
    assert.equal(fx.submitBtn.getAttribute("aria-busy"), null);
    assert.equal(fx.getSpinner(), null);

    fx.otpForm.dispatch("submit");
    assert.equal(fx.navigations.length, 2, "retry works after recovery");
  });

  test("re-binding the same root is a no-op (no duplicate listeners)", () => {
    const fx = mountLoginFixture();
    fx.sandbox.bind(fx.rootEl, fx.opts);
    assert.equal(fx.otpForm.listenerCount("submit"), 1);
    assert.equal(fx.emailInput.listenerCount("input"), 1);
  });

  test("new copy keys never fall back to English in other locales", () => {
    const code = extractFunctions(RUNTIME, ["t", "tLocalized"]);
    const run = (locale, backendTranslations) => {
      const sandbox = {
        locale,
        backendTranslations,
        LOADING_FALLBACK_BY_LOCALE: {},
        UI_KEY_TO_BACKEND: { emailAddress: "email_address", loginSecureNote: "login_secure_note", email: "email" },
        TRANSLATIONS: {
          en: { emailAddress: "Email address", loginSecureNote: "Secure sign-in powered by Shopify", email: "Email" },
          de: { email: "E-Mail" },
        },
      };
      vm.runInNewContext(`${code}\nthis.tLocalized = tLocalized;`, sandbox);
      return sandbox.tLocalized;
    };
    assert.equal(run("en", null)("emailAddress", "email"), "Email address");
    assert.equal(run("de", null)("emailAddress", "email"), "E-Mail");
    assert.equal(run("de", null)("loginSecureNote"), "");
    assert.equal(run("de", { email_address: "E-Mail-Adresse" })("emailAddress", "email"), "E-Mail-Adresse");
  });

  test("guest auth tabs default to Log in and honor explicit Sign up links", () => {
    const src = read(RUNTIME);
    assert.match(src, /function resolveApprovefyInitialAuthTab\s*\(/);
    assert.match(src, /var initialTab = !cfg\.customerLoggedIn \? resolveApprovefyInitialAuthTab\(\) : resolveLoggedInAccountTab\(\)/);
    assert.doesNotMatch(src, /var initialTab = 'register'/);
    const loggedInCode = extractFunctions(RUNTIME, ["resolveLoggedInAccountTab"]);
    const runLoggedIn = (search) => {
      const sandbox = { URLSearchParams, location: { search }, window: { location: { search } } };
      vm.runInNewContext(`${loggedInCode}\nthis.resolve = resolveLoggedInAccountTab;`, sandbox);
      return sandbox.resolve();
    };
    assert.equal(runLoggedIn(""), "register");
    assert.equal(runLoggedIn("?tab=register"), "register");
    assert.equal(runLoggedIn("?tab=account"), "login");
    assert.equal(runLoggedIn("?tab=login"), "login");

    const code = extractFunctions(RUNTIME, ["resolveApprovefyInitialAuthTab"]);
    const run = (search) => {
      const sandbox = { URLSearchParams, location: { search }, window: { location: { search } } };
      vm.runInNewContext(`${code}\nthis.resolve = resolveApprovefyInitialAuthTab;`, sandbox);
      return sandbox.resolve();
    };
    assert.equal(run(""), "login");
    assert.equal(run("?tab=login"), "login");
    assert.equal(run("?tab=signin"), "login");
    assert.equal(run("?tab=register"), "register");
    assert.equal(run("?tab=signup"), "register");

    const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
    const headerLiquid = read("extensions/registration-form/blocks/header-register.liquid");
    assert.match(guardSrc, /withAuthTabQuery\(localeAwareStorefrontPath\(dest \|\| DEFAULT_REGISTRATION_PAGE_PATH\), 'register'\)/);
    assert.match(headerLiquid, /tab=register/);
  });

  test("every server language pack ships the new login keys", async () => {
    const src = read("app/lib/translations.server.ts");
    const packs = src.split(/export const DEFAULT_TRANSLATIONS_[A-Z]{2}\b/).slice(1);
    assert.equal(packs.length, 8);
    for (const pack of packs) {
      assert.match(pack, /\n\s+email: "/);
      assert.match(pack, /\n\s+email_address: "/);
      assert.match(pack, /\n\s+log_in_heading: "/);
    }
  });
});
