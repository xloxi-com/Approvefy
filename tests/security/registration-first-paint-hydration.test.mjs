/**
 * Registration first-paint / hydration contract.
 * Deterministic source and cascade checks — not measured browser CLS.
 * Run: node --test tests/security/registration-first-paint-hydration.test.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const CSS = "extensions-src/registration-form/styles/registration-form.css";
const JS = "extensions-src/registration-form/registration-form.js";
const LIQUID = "extensions/registration-form/snippets/approvefy-storefront-form.liquid";
const MOBILE_WIDTHS = [320, 360, 375, 390, 414, 440];

function specificity(selector) {
  const ids = (selector.match(/#[\w-]+/g) || []).length;
  const attrs = (selector.match(/\[[^\]]+\]/g) || []).length;
  const classes = (selector.match(/\.[\w-]+/g) || []).length;
  const pseudos = (selector.match(/:(?!:)[\w-]+(?:\([^)]*\))?/g) || []).length;
  const elements = (selector.match(/(^|[\s>+~])([a-z][\w-]*)/gi) || []).length;
  return [ids, attrs + classes + pseudos, elements];
}

function cmpSpec(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function parseDisplayRules(css) {
  const rules = [];
  const re = /([^{}]+)\{([^{}]+)\}/g;
  let match;
  let order = 0;
  while ((match = re.exec(css))) {
    const selectors = match[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const body = match[2];
    const display = /display:\s*([^;!]+)(!important)?/i.exec(body);
    if (!display) continue;
    for (const selector of selectors) {
      if (
        !/panel-register|panel-login|login-panel|data-afy-reg|auth-tab/.test(selector)
      ) {
        continue;
      }
      rules.push({
        selector,
        display: display[1].trim(),
        important: Boolean(display[2]),
        spec: specificity(selector),
        order: order++,
      });
    }
  }
  return rules;
}

function matches(selector, ctx) {
  const sel = selector.replace(/\s+/g, " ").trim();
  if (sel.includes("data-afy-reg") && !ctx.htmlRegisterIntent) {
    if (!sel.includes(":not([data-afy-reg])")) return false;
  }
  if (sel.includes(":not([data-afy-reg])") && ctx.htmlRegisterIntent) return false;
  if (sel.includes("[data-afy-reg]") && !sel.includes(":not") && !ctx.htmlRegisterIntent) {
    return false;
  }
  if (sel.includes("[hidden]") && !ctx.hidden) return false;
  if (sel.includes("panel-register") && ctx.panel !== "register") return false;
  if (
    (sel.includes("panel-login") || sel.includes("login-panel")) &&
    ctx.panel !== "login"
  ) {
    return false;
  }
  if (sel.includes("#approvefy-panel-register") && ctx.id !== "approvefy-panel-register") {
    return false;
  }
  if (sel.includes('[id^="approvefy-panel-register"]') && !String(ctx.id).startsWith("approvefy-panel-register")) {
    return false;
  }
  if (sel.includes('[id^="approvefy-panel-login"]') && !String(ctx.id).startsWith("approvefy-panel-login")) {
    return false;
  }
  if (sel.includes("approvefy-login-panel") && ctx.panel !== "login") return false;
  if (sel.includes("data-approvefy-registration-root") && !ctx.inRoot) return false;
  return /panel-register|panel-login|login-panel/.test(sel);
}

function computedDisplay(css, ctx) {
  const uaHidden = ctx.hidden ? { display: "none", important: false, spec: [0, 1, 0], order: -1 } : null;
  const candidates = [];
  if (uaHidden) candidates.push(uaHidden);
  for (const rule of parseDisplayRules(css)) {
    if (matches(rule.selector, ctx)) candidates.push(rule);
  }
  candidates.sort((a, b) => {
    if (a.important !== b.important) return a.important ? 1 : -1;
    const spec = cmpSpec(a.spec, b.spec);
    if (spec !== 0) return spec;
    return a.order - b.order;
  });
  return candidates.length ? candidates[candidates.length - 1].display : ctx.panel === "login" ? "flex" : "block";
}

function guestFixture(liquid) {
  const start = liquid.indexOf("data-afy-reg");
  const registerOpen = liquid.indexOf('id="approvefy-panel-register');
  const formMarker = liquid.indexOf("data-approvefy-liquid-form");
  return {
    hasIntentScript: start >= 0 && start < registerOpen,
    registerHidden: /id="approvefy-panel-register(?:\{\{ id_sfx \}\})?"[^>]*\bhidden\b/.test(liquid),
    formInsideRegister: registerOpen >= 0 && formMarker > registerOpen,
    loginBeforeRegister: liquid.indexOf('id="approvefy-panel-login') < registerOpen,
  };
}

test("direct tab=register first paint reveals the Liquid register panel and hides Log in", () => {
  const css = read(CSS);
  const liquid = read(LIQUID);
  const fixture = guestFixture(liquid);
  assert.equal(fixture.hasIntentScript, true);
  assert.equal(fixture.registerHidden, true);
  assert.equal(fixture.formInsideRegister, true);
  assert.equal(fixture.loginBeforeRegister, true);
  assert.match(liquid, /register\|signup\|sign-up/);

  assert.equal(
    computedDisplay(css, {
      htmlRegisterIntent: true,
      panel: "register",
      id: "approvefy-panel-register",
      hidden: true,
      inRoot: true,
    }),
    "block",
  );
  assert.equal(
    computedDisplay(css, {
      htmlRegisterIntent: true,
      panel: "login",
      id: "approvefy-panel-login",
      hidden: false,
      inRoot: true,
    }),
    "none",
  );
});

test("direct tab=login and hard refresh keep Log in selected before hydration", () => {
  const css = read(CSS);
  const liquid = read(LIQUID);
  assert.match(liquid, /data-approvefy-tab="login"[^>]*>/);
  assert.match(liquid, /approvefy-auth-tab\{% if guest_auth_tabs %\} approvefy-auth-tab--active\{% endif %\}" id="approvefy-tab-login/);
  assert.doesNotMatch(liquid, /role="tab(?:list|panel)?"/);
  assert.doesNotMatch(liquid, /data-afy-reg[\s\S]{0,80}tab=login/);

  assert.equal(
    computedDisplay(css, {
      htmlRegisterIntent: false,
      panel: "register",
      id: "approvefy-panel-register",
      hidden: true,
      inRoot: true,
    }),
    "none",
  );
  assert.notEqual(
    computedDisplay(css, {
      htmlRegisterIntent: false,
      panel: "login",
      id: "approvefy-panel-login",
      hidden: false,
      inRoot: true,
    }),
    "none",
  );
});

test("register intent CSS outranks the previous ID hidden rule that caused a tabs-only card", () => {
  const hide = specificity(
    '[data-approvefy-registration-root] #approvefy-panel-register[hidden]',
  );
  const oldShow = specificity(
    'html[data-afy-reg] [data-approvefy-registration-root] [id^="approvefy-panel-register"]',
  );
  assert.ok(cmpSpec(hide, oldShow) > 0, "legacy show rule lost to #id[hidden]");

  const css = read(CSS);
  assert.doesNotMatch(
    css,
    /\n\[data-approvefy-registration-root\] #approvefy-panel-register\[hidden\]/,
  );
  assert.match(
    css,
    /html:not\(\[data-afy-reg\]\) \[data-approvefy-registration-root\] #approvefy-panel-register\[hidden\]/,
  );
});

test("scoped block-suffixed register panels follow the same first-paint contract", () => {
  const css = read(CSS);
  assert.equal(
    computedDisplay(css, {
      htmlRegisterIntent: true,
      panel: "register",
      id: "approvefy-panel-register-block123",
      hidden: true,
      inRoot: true,
    }),
    "block",
  );
  assert.equal(
    computedDisplay(css, {
      htmlRegisterIntent: false,
      panel: "register",
      id: "approvefy-panel-register-block123",
      hidden: true,
      inRoot: true,
    }),
    "none",
  );
});

test("delayed JavaScript still has the Liquid register form in the document", () => {
  const liquid = read(LIQUID);
  const js = read(JS);
  const fixture = guestFixture(liquid);
  assert.equal(fixture.formInsideRegister, true);
  assert.match(liquid, /data-approvefy-liquid-rendered="1"/);
  assert.match(js, /Progressive enhancement: never replace Liquid-rendered form HTML/);
  assert.match(js, /liquidEnhanceOnly/);
});

test("Liquid-first guests reuse embedded snapshot config and do not block first paint on /config", () => {
  const js = read(JS);
  assert.match(js, /var liquidFirstMode/);
  assert.match(js, /config = configFromLiquidSnapshot\(liquidSnapshot\)/);
  assert.match(js, /liquidEnhanceOnly = true/);
  assert.match(
    js,
    /else if \(liquidFirstMode \|\| \(isRegisterPage && config && hasConfig && !cfg.customerLoggedIn\)\)/,
  );
  assert.match(js, /snapshotHasAuth/);
  assert.match(js, /approvefyConfigInflight/);
});

test("cached and uncached config paths keep Form ID isolation and a timeout", () => {
  const js = read(JS);
  assert.match(js, /function readCachedConfig/);
  assert.match(js, /function fetchConfigWithTimeout/);
  assert.match(js, /CONFIG_FETCH_TIMEOUT_MS = 12000/);
  assert.match(js, /approvefyConfigInflightKey/);
  assert.match(js, /if \(configPromiseFormId !== selectedFormId\)/);
  assert.match(js, /readEmbedFormId/);
  assert.match(js, /canReusePrefetchForSelectedForm/);
  assert.match(js, /approvefyConfigMatchesSelectedForm/);
  assert.match(js, /approvefyConfigUrlWithoutFormId/);
});

test("failed configuration paints a localized retry instead of an empty card", () => {
  const js = read(JS);
  const liquid = read(LIQUID);
  assert.match(js, /function paintRegistrationLoadError/);
  assert.match(js, /refreshConfigAndForm/);
  assert.match(js, /t\('uploadRetry'\)/);
  assert.match(liquid, /data-approvefy-eligibility-fallback/);
  assert.match(liquid, /fallback_error_text/);
});

test("hydration enhances Liquid tabs and does not recreate a valid form", () => {
  const js = read(JS);
  assert.match(js, /function mountLiquidAuthTabs/);
  assert.match(
    js,
    /if \(footer && rootEl\.querySelector\('\[id\^="approvefy-panel-login"\]'\)\)/,
  );
  assert.match(js, /existingRegister\.hidden = !!startOnLogin/);
  assert.match(js, /removeAttribute\('data-afy-reg'\)/);
  assert.match(js, /data-approvefy-auth-tabs-bound/);
  const enhanceIdx = js.indexOf("if (liquidEnhanceOnly && liquidContainer)");
  const replaceIdx = js.indexOf("mountPt.innerHTML = formHTML");
  assert.ok(enhanceIdx > 0 && replaceIdx > enhanceIdx);
});

test("authentication container width is independent of child content and hydration", () => {
  const css = read(CSS);
  assert.match(css, /:is\(\.shopify-app-block, \.shopify-block\):has\(\[data-approvefy-registration-block\]\)/);
  assert.match(css, /\[data-approvefy-registration-block\] \{[\s\S]*?width: 100%;[\s\S]*?align-self: stretch;/);
  assert.match(css, /\[data-approvefy-awaiting-config\]/);
  assert.match(css, /max-width: min\(100%, var\(--approvefy-form-max-width, 700px\)\)/);
  assert.match(css, /\.approvefy-auth-tabs \{[\s\S]*?width: 100%;/);
  assert.match(css, /\.approvefy-auth-tab \{[^}]*width: 100%;[^}]*display: flex;[^}]*flex-direction: column;[^}]*justify-content: center;[^}]*white-space: normal;/);
  assert.doesNotMatch(css, /ECO-OI/);
  const rootBlock = css.slice(
    css.indexOf("#custom-registration-container,"),
    css.indexOf("[data-approvefy-registration-root].approvefy-card-layout--borderless"),
  );
  assert.doesNotMatch(rootBlock, /fit-content|max-content|width:\s*auto/);
});

test("mobile 320-440 keeps full-width auth navigation and desktop keeps the configured card width", () => {
  const css = read(CSS);
  for (const width of MOBILE_WIDTHS) {
    assert.ok(width <= 749, `${width}px is inside the mobile auth contract`);
  }
  const mobile = css.slice(css.indexOf("@media (max-width: 749px)"));
  assert.match(mobile, /:is\(#custom-registration-container, \[data-approvefy-registration-root\], \[data-approvefy-awaiting-config\]\) \{[^}]*width: 100%;[^}]*max-width: 100% !important;/);
  assert.match(mobile, /\.approvefy-auth-tabs/);
  assert.doesNotMatch(mobile, /padding-inline: 16px/);
  assert.match(css, /max-width: min\(100%, var\(--approvefy-form-max-width, 700px\)\)/);
});

test("tablet and desktop layouts keep a stable card before and after hydration", () => {
  const css = read(CSS);
  const desktop = css.slice(0, css.indexOf("@media (max-width: 749px)"));
  assert.match(desktop, /width: 100%/);
  assert.match(desktop, /max-width: min\(100%, var\(--approvefy-form-max-width, 700px\)\)/);
  assert.match(desktop, /padding: var\(--approvefy-card-pad, var\(--approvefy-card-padding, 32px\)\)/);
});

test("loading, error, and retry shells keep the form width contract", () => {
  const css = read(CSS);
  assert.match(css, /\[data-approvefy-awaiting-config\]/);
  assert.match(css, /\[data-approvefy-eligibility-error\]/);
  assert.match(css, /\.approvefy-customer-state-retry:not\(\[hidden\]\)/);
});

test("multiple form instances keep one tab binding and scoped panel ids", () => {
  const js = read(JS);
  const liquid = read(LIQUID);
  assert.match(js, /if \(!rootEl \|\| rootEl\.getAttribute\('data-approvefy-auth-tabs-bound'\) === '1'\) return/);
  assert.match(liquid, /custom-registration-form-' \| append: block_id_safe/);
  assert.match(js, /function approvefyFindScopedId/);
});

test("existing merchant guest configuration still ships Liquid tabs, snapshot, and Form ID", () => {
  const liquid = read(LIQUID);
  assert.match(liquid, /guest_auth_tabs/);
  assert.match(liquid, /data-approvefy-storefront-snapshot/);
  assert.match(liquid, /selected_form_id/);
  assert.match(liquid, /auth_classic/);
  assert.match(liquid, /approvefy-otp-login-form/);
});
