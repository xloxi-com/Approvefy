/**
 * ECO-OI Horizon/Xloxi first-paint regression tests.
 * Liquid renders and Mini DOM hydration are executable.
 * They do not measure browser paint, computed CSS, or CLS.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const fixture = read("tests/fixtures/eco-oi-xloxi-product-price.html");
const liquidSrc = read("extensions/registration-form/snippets/price-visibility-early.liquid");
const css = read("extensions/registration-form/assets/price-visibility.css");
const js = read("extensions-src/registration-form/price-visibility.js");
const liveHtml = fs.existsSync(path.join(root, "tmp/eco-oi-product-citron.html"))
  ? read("tmp/eco-oi-product-citron.html")
  : fs.existsSync(path.join(root, "tmp/eco-oi-product.html"))
    ? read("tmp/eco-oi-product.html")
    : "";
const status = await loadTsModule("app/lib/customer-status.ts");
const policy = await loadTsModule("app/lib/price-visibility.ts");

const ECO_OI_CUSTOM =
  ".xfc-price, .xfc-unit-price, .xloxi-pricing-table, .price, .compare-at-price, .xcg-price, .cart-items__price, .xcp-unit-price, .cart-totals__total-value, .cart-totals__original-value, .cart-discounts__value, .xc-goal";

const engine = new Liquid({
  root: path.join(root, "extensions/registration-form/snippets"),
  extname: ".liquid",
  strictFilters: false,
});
engine.registerFilter("asset_url", (file) => `/ext-assets/${file}`);
engine.registerFilter("stylesheet_tag", (url) => `<link href="${url}" rel="stylesheet">`);
engine.registerFilter("json", (value) => JSON.stringify(value));
engine.registerFilter("strip_html", (value) => String(value ?? "").replace(/<[^>]*>/g, ""));
engine.registerTag("doc", {
  parse(_token, remainTokens) {
    let token;
    while ((token = remainTokens.shift())) {
      if (token.name === "enddoc") return;
    }
  },
  render() {
    return "";
  },
});

function access(st, ok = st === "approved") {
  return {
    metafields: {
      "$app:approvefy": {
        price_access: { value: { src: "approvefy", st, ok, v: 1, rev: 1 } },
      },
    },
  };
}

async function renderPrice(customer, extras = {}) {
  return engine.parseAndRender(liquidSrc, {
    customer,
    request: { design_mode: extras.design === true, path: "/en/products/widget", locale: { iso_code: extras.locale || "en" } },
    shop: {
      metafields: {
        approvefy: {
          price_visibility: {
            value: {
              enabled: extras.enabled !== false,
              mode: extras.mode || "approvefy_approved",
              hidePurchaseButtons: extras.hidePurchaseButtons === true,
              loginText: extras.loginText || "Log in to see price",
              registerText: extras.registerText || "Apply for wholesale access",
              pendingMessage: extras.pendingMessage || "Approval pending",
              rejectedMessage: "Account not approved",
              b2bMessage: "B2B access required",
              unavailableMessage: "Price unavailable",
              registrationUrl: "/pages/register",
              customPriceSelectors: extras.customPriceSelectors ?? ECO_OI_CUSTOM,
            },
          },
        },
      },
    },
    theme: { name: extras.themeName || "ECO-OI/main" },
    app: { metafields: {} },
  });
}

function inlineCss(html) {
  const match = html.match(/<style id="approvefy-price-visibility-css">([\s\S]*?)<\/style>/);
  return match ? match[1] : "";
}

class MiniNode {
  constructor(doc) {
    this.ownerDocument = doc;
    this.parentNode = null;
    this.childNodes = [];
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }
  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }
  get previousElementSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.children;
    const i = siblings.indexOf(this);
    return i > 0 ? siblings[i - 1] : null;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i >= 0 ? this.parentNode.childNodes[i + 1] || null : null;
  }
  appendChild(node) {
    return this.insertBefore(node, null);
  }
  insertBefore(node, ref) {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i === -1) this.childNodes.push(node);
    else this.childNodes.splice(i, 0, node);
    return node;
  }
  removeChild(node) {
    const i = this.childNodes.indexOf(node);
    if (i !== -1) this.childNodes.splice(i, 1);
    node.parentNode = null;
    return node;
  }
}

class MiniElement extends MiniNode {
  constructor(doc, tag) {
    super(doc);
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.attrs = {};
    this._text = "";
  }
  get className() {
    return this.attrs.class || "";
  }
  set className(value) {
    this.attrs.class = String(value || "");
  }
  get classList() {
    return this.className.split(/\s+/).filter(Boolean);
  }
  get href() {
    return this.attrs.href || "";
  }
  set href(value) {
    this.attrs.href = String(value || "");
  }
  get textContent() {
    if (!this.childNodes.length) return this._text;
    return this.childNodes.map((n) => n.textContent).join("");
  }
  set textContent(value) {
    this.childNodes = [];
    this._text = String(value ?? "");
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
    if (name === "class") this.attrs.class = String(value);
  }
  matches(sel) {
    return String(sel)
      .split(",")
      .some((part) => matchSelector(this, part.trim()));
  }
  closest(sel) {
    let el = this;
    while (el && el.nodeType === 1) {
      if (el.matches(sel)) return el;
      el = el.parentElement;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    walk(this, (node) => {
      if (node !== this && node.nodeType === 1 && node.matches(sel)) out.push(node);
    });
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

class MiniDocument extends MiniNode {
  constructor() {
    super(null);
    this.ownerDocument = this;
    this.nodeType = 9;
    this.readyState = "complete";
    this.listeners = {};
    this.documentElement = new MiniElement(this, "html");
    this.head = new MiniElement(this, "head");
    this.body = new MiniElement(this, "body");
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }
  createElement(tag) {
    return new MiniElement(this, tag);
  }
  getElementById(id) {
    return this.querySelectorAll("[id]").find((el) => el.getAttribute("id") === id) || null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  dispatchEvent(event) {
    for (const fn of this.listeners[event.type] || []) fn(event);
  }
  querySelectorAll(sel) {
    return this.documentElement.querySelectorAll(sel);
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

function walk(node, visit) {
  visit(node);
  for (const child of node.childNodes) walk(child, visit);
}

function matchSelector(el, sel) {
  if (!sel) return false;
  if (sel.startsWith(".")) return el.classList.includes(sel.slice(1).split(/[:\[]/)[0]);
  const attr = sel.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
  if (attr) {
    const value = el.getAttribute(attr[1]);
    return attr[2] == null ? value != null : value === attr[2];
  }
  return el.tagName.toLowerCase() === sel.toLowerCase();
}

function h(doc, tag, attrs = {}, children = []) {
  const el = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  for (const child of children) {
    if (typeof child === "string") {
      const text = doc.createElement("span");
      text.textContent = child;
      el.appendChild(text);
    } else {
      el.appendChild(child);
    }
  }
  return el;
}

function ecoOiTree(doc) {
  return h(doc, "div", { id: "Xmp-main", class: "xm" }, [
    h(doc, "h1", {}, ["7UP Cherry"]),
    h(doc, "div", { class: "xm-price-row" }, [
      h(doc, "div", {}, [h(doc, "div", { class: "xfc-price" }, ["€1,00"])]),
    ]),
    h(doc, "div", { class: "xm-unit-selector" }, [
      h(doc, "button", { type: "button", class: "xm-unit-choice" }, ["Pack"]),
      h(doc, "button", { type: "button", class: "xm-unit-choice" }, ["Pallet"]),
    ]),
    h(doc, "form", { action: "/en/cart/add" }, [
      h(doc, "input", { name: "quantity", value: "1" }),
      h(doc, "button", { type: "submit", name: "add" }, ["Add to cart"]),
      h(doc, "shopify-accelerated-checkout", {}, [
        h(doc, "div", { class: "shopify-payment-button__button", disabled: "true" }, ["Buy it now"]),
      ]),
    ]),
    h(doc, "article", { class: "xfc-card" }, [
      h(doc, "div", { class: "xfc-info" }, [
        h(doc, "a", { class: "xfc-title-link", href: "/related" }, ["Related"]),
        h(doc, "div", { class: "xfc-price" }, ["€2,00"]),
      ]),
    ]),
  ]);
}

function boot(cfg) {
  const document = new MiniDocument();
  document.body.appendChild(ecoOiTree(document));
  const window = {
    Shopify: { theme: { name: "ECO-OI/main", schema_name: "Horizon" } },
    __APPROVEFY_PRICE_VISIBILITY__: cfg,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    addEventListener() {},
    queueMicrotask(fn) {
      fn();
    },
  };
  window.window = window;
  window.document = document;
  try {
    vm.runInNewContext(js, { window, document, MutationObserver: window.MutationObserver });
  } catch (error) {
    console.error("price helper boot failed", error);
    throw error;
  }
  return { window, document };
}

const registerCfg = {
  enabled: true,
  showPrice: false,
  hidePurchaseButtons: false,
  cta: "register",
  loginText: "Log in to see price",
  registerText: "Apply for wholesale access",
  pendingMessage: "Approval pending",
  rejectedMessage: "Account not approved",
  unavailableMessage: "Price unavailable",
  registerUrl: "/pages/register",
  returnPath: "/en/products/7up-cherry-pack-de-24-x-33cl-x-100-fr",
  themeName: "",
  adapter: "generic",
  customPriceSelectors: ECO_OI_CUSTOM,
  customCardSelectors: "product-card, .product-card, .predictive-search-results__card--product",
};

test("live ECO-OI markup uses Xloxi price hosts and approvefy-174 hid those hosts", () => {
  assert.match(fixture, /class="xm-price-row"/);
  assert.match(fixture, /class="xfc-price"/);
  assert.match(fixture, /xm-unit-selector/);
  assert.match(fixture, /shopify-accelerated-checkout/);
  if (liveHtml) {
    assert.match(liveHtml, /Shopify\.theme = \{"name":"ECO-OI\\\/main"/);
    assert.match(liveHtml, /"schema_name":"Horizon"/);
    assert.match(liveHtml, /<div class="xfc-price">/);
    assert.match(liveHtml, /<div class="xm-price-row"/);
    assert.match(liveHtml, /approvefy-pv-cta-login/);
    assert.match(liveHtml, /--approvefy-pv-copy:"Log in to see price"/);
    assert.match(liveHtml, /Shopify\.theme/);
    assert.match(liveHtml, /#Xmp-template--32216939364616__main_product_xloxi_LEDffG a\{color:inherit;text-decoration:none\}/);
    assert.match(liveHtml, /\.xm-price-row\{padding:14px 0;border-block:1px solid #edf0f4/);
    assert.match(liveHtml, /\.xfc-price\{display:flex;align-items:baseline;gap:10px;font-size:32px;font-weight:700/);
    assert.doesNotMatch(liveHtml, /html\.approvefy-pv-restrict \.xfc-price\{display:none !important;\}/);
  }
});

test("guest first paint emits login replacement on visible custom hosts before hydration JS", async () => {
  const html = await renderPrice(null, { mode: "approvefy_approved" });
  const style = inlineCss(html);
  assert.match(html, /approvefy-pv-restrict/);
  assert.match(html, /approvefy-pv-cta-login/);
  assert.match(html, /cta:"login"/);
  assert.match(style, /::after/);
  assert.match(style, /Log in to see price/);
  assert.match(style, /\.xfc-price/);
  assert.doesNotMatch(style, /\.xfc-price\{display:none/);
  assert.doesNotMatch(style, /\.xm-price-row/);
  assert.ok(html.indexOf("approvefy-price-visibility-css") < html.indexOf("price-visibility.css"));
  assert.match(html, /price-visibility\.js/);
  assert.doesNotMatch(html, /price-visibility\.js" defer/);
  assert.doesNotMatch(html, /€1,00/);
});

test("authenticated unregistered first paint uses register copy and register tab", async () => {
  const html = await renderPrice(
    { metafields: { "$app:approvefy": { price_access: { value: { src: "approvefy", st: "unregistered", ok: false, v: 1, rev: 1 } } } } },
    { mode: "approvefy_approved" },
  );
  const style = inlineCss(html);
  assert.match(html, /cta:"register"/);
  assert.match(html, /approvefy-pv-cta-register/);
  assert.match(style, /Apply for wholesale access/);
  assert.match(style, /--approvefy-pv-copy:.*"Apply for wholesale access" !important/);
  assert.doesNotMatch(html, /cta:"login"/);
});

test("pending, rejected, approved, and unknown states stay distinct", async () => {
  const pending = await renderPrice(access("pending", false));
  const processing = await renderPrice(access("processing", false));
  const rejected = await renderPrice(access("rejected", false));
  const revoked = await renderPrice(access("revoked", false));
  const approved = await renderPrice(access("approved", true));
  const missing = await renderPrice({ metafields: {} });
  assert.match(pending, /cta:"pending"/);
  assert.match(inlineCss(pending), /#A66B08/);
  assert.match(processing, /cta:"pending"/);
  assert.match(rejected, /cta:"rejected"/);
  assert.match(inlineCss(rejected), /#B42318/);
  assert.match(revoked, /cta:"rejected"/);
  assert.match(approved, /showPrice:true/);
  assert.doesNotMatch(approved, /approvefy-pv-restrict/);
  assert.match(missing, /cta:"unavailable"/);
  assert.doesNotMatch(missing, /cta:"register"/);
  assert.doesNotMatch(missing, /cta:"login"/);
  assert.match(inlineCss(missing), /approvefy-pv-cta-unavailable/);
  assert.match(inlineCss(missing), /#4b5563/);
  assert.match(inlineCss(missing), /text-decoration:none!important/);
});

test("custom selector combinations keep replacement hosts visible", async () => {
  const html = await renderPrice(null, { customPriceSelectors: ECO_OI_CUSTOM });
  const style = inlineCss(html);
  for (const sel of [".xfc-price", ".xcg-price", ".price", ".cart-totals__total-value", ".xc-goal"]) {
    assert.match(style, new RegExp(sel.replace(".", "\\.")));
  }
  assert.doesNotMatch(style, /\{display:none !important;\}/);
  assert.match(style, /:not\(:has\(button,input,select,textarea\)\)/);
});

test("hidden ancestor would conceal a pseudo-element, so price-row wrappers stay visible", async () => {
  const html = await renderPrice(null);
  const style = inlineCss(html);
  assert.doesNotMatch(style, /xm-price-row[^{]*\{[^}]*display:\s*none/);
  assert.doesNotMatch(css, /xm-price-row/);
  assert.match(fixture, /xm-price-row[\s\S]*xfc-price/);
});

test("CTA colour, weight, and underline beat theme anchor resets", () => {
  assert.match(css, /a\.approvefy-price-cta--login/);
  assert.match(css, /--approvefy-pv-weight: 600/);
  assert.match(css, /#2b3791/);
  assert.match(css, /text-decoration: underline !important/);
  assert.match(css, /focus-visible/);
  assert.match(js, /#2B3791/);
  assert.match(js, /text-decoration:underline!important/);
});

test("first-paint and hydrated CTA layout contracts use identical metrics", async () => {
  const html = await renderPrice(null);
  const style = inlineCss(html);
  for (const token of [
    "display:inline-flex",
    "margin:0",
    "padding:0",
    "border:0",
    "font:inherit",
    "--approvefy-pv-size:.875rem",
    "--approvefy-pv-weight:600",
    "--approvefy-pv-lh:1.4",
    "min-height:1.225rem",
    ">:not(.approvefy-price-cta)",
    ".approvefy-price-cta",
  ]) {
    assert.match(style, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(css, /display: inline-flex/);
  assert.match(css, /align-items: center/);
  assert.match(css, /margin: 0;/);
  assert.match(css, /padding: 0;/);
  assert.match(css, /border: 0;/);
  assert.match(css, /font-family: inherit/);
  assert.match(css, /--approvefy-pv-size: 0.875rem/);
  assert.match(css, /--approvefy-pv-weight: 600/);
  assert.match(css, /--approvefy-pv-lh: 1.4/);
  assert.match(css, /min-height: 1.225rem/);
  assert.match(css, /> \*:not\(\.approvefy-price-cta\)/);
  assert.doesNotMatch(css, /margin: 0\.15em 0/);
  assert.doesNotMatch(js, /visibleInsertPoint/);
  assert.match(js, /anchor\.appendChild/);
  assert.match(liquidSrc, /pv_lock_copy/);
});

test("hydration inserts one register CTA and keeps purchase controls", () => {
  const { document } = boot(registerCfg);
  const row = document.querySelector(".xm-price-row");
  const ctas = document.querySelectorAll(".approvefy-price-cta");
  assert.equal(document.querySelectorAll(".xfc-price").length, 2);
  assert.equal(ctas.length >= 1, true, `cta count ${ctas.length}`);
  assert.equal(row.querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(ctas[0].textContent, "Apply for wholesale access");
  assert.match(ctas[0].getAttribute("href"), /tab=register/);
  assert.equal(ctas[0].parentNode, document.querySelector(".xfc-price"));
  assert.equal(document.querySelector(".xfc-price").className.includes("approvefy-pv-off"), false);
  assert.equal(document.querySelector(".xm-unit-choice").textContent, "Pack");
  assert.equal(document.querySelector("[name='add']").textContent, "Add to cart");
  assert.equal(document.querySelector("[name='quantity']").getAttribute("value"), "1");
  assert.ok(document.querySelector("shopify-accelerated-checkout"));
  assert.equal(document.querySelector(".xfc-card").querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(
    document.querySelector(".xfc-card").querySelector(".xfc-price").querySelector(".approvefy-price-cta").parentNode.className.includes("xfc-price"),
    true,
  );
  assert.equal(document.querySelector(".xfc-price").className.includes("approvefy-pv-replaced"), true);
});

test("guest hydration uses login tab and does not duplicate CTAs after section replacement", () => {
  const { document } = boot({ ...registerCfg, cta: "login" });
  const firstRow = document.querySelector(".xm-price-row");
  const first = firstRow.querySelector(".approvefy-price-cta");
  assert.ok(first);
  assert.match(String(first.getAttribute("href") || ""), /tab=login/);
  const replacement = ecoOiTree(document);
  document.body.appendChild(replacement);
  document.dispatchEvent({ type: "shopify:section:load", target: replacement });
  const rows = document.querySelectorAll(".xm-price-row");
  assert.equal(rows[0].querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(rows[1].querySelectorAll(".approvefy-price-cta").length, 1);
});

test("delayed or failed JavaScript still leaves Liquid first-paint CSS in place", async () => {
  const html = await renderPrice(
    { metafields: { "$app:approvefy": { price_access: { value: { src: "approvefy", st: "unregistered", ok: false, v: 1, rev: 1 } } } } },
  );
  assert.match(inlineCss(html), /Apply for wholesale access/);
  assert.match(html, /<script src="[^"]*price-visibility\.js"><\/script>/);
  assert.doesNotMatch(html, /price-visibility\.js" defer/);
  assert.doesNotMatch(js, /DOMContentLoaded|setTimeout|setInterval/);
});

test("all three authorization modes and feature-off stay independent of purchase hiding", () => {
  for (const mode of ["logged_in", "shopify_b2b", "approvefy_approved"]) {
    const guest = policy.evaluatePriceVisibility({
      settings: policy.readPriceVisibilitySettings({
        priceRestrictionEnabled: true,
        priceVisibilityMode: mode,
        hidePurchaseButtons: false,
      }),
      loggedIn: false,
      shopifyB2b: false,
      access: null,
    });
    assert.equal(guest.showPrice, false, mode);
    assert.equal(guest.hidePurchaseButtons, false, mode);
  }
  const disabled = policy.evaluatePriceVisibility({
    settings: policy.readPriceVisibilitySettings({ priceRestrictionEnabled: false }),
    loggedIn: false,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(disabled.showPrice, true);
});

test("feature disabled and theme editor do not emit restriction CSS", async () => {
  const off = await renderPrice(null, { enabled: false });
  const editor = await renderPrice(null, { design: true });
  assert.doesNotMatch(off, /approvefy-pv-restrict/);
  assert.doesNotMatch(editor, /approvefy-price-visibility-css/);
});

test("checkout modal never offers Sign in to authenticated customers", () => {
  const unregistered = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({
      loggedIn: true,
      accessRaw: { src: "approvefy", st: "unregistered", ok: false, v: 1, rev: 1 },
    }),
  });
  assert.equal(unregistered.kind, "unregistered");
  const guest = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({ loggedIn: false }),
  });
  assert.equal(guest.kind, "guest");
});

test("eight-language price copy remains available after hydration", () => {
  for (const text of [
    "Connectez-vous pour voir le prix",
    "Anmelden, um den Preis zu sehen",
    "Inicie sesión para ver el precio",
    "Accedi per vedere il prezzo",
    "Log in om de prijs te zien",
    "Zaloguj się, aby zobaczyć cenę",
    "Inicie sessão para ver o preço",
  ]) {
    assert.match(js, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(css, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

test("Liquid registration URLs reject protocol-relative paths", () => {
  assert.match(liquidSrc, /pv_register_second/);
  assert.match(liquidSrc, /pv_register_second == '\/'/);
});

test("preview packaging stays isolated from production proxy paths", () => {
  assert.match(read("tests/fixtures/shopify-preview/approvefy-proxy-base.liquid"), /customer-approval-preview/);
  assert.doesNotMatch(read("extensions/registration-form/snippets/approvefy-proxy-base.liquid"), /customer-approval-preview/);
});

test("builtin Liquid hosts hide Xloxi prices even without merchant custom selectors", async () => {
  const html = await renderPrice(null, { customPriceSelectors: "" });
  const style = inlineCss(html);
  assert.match(style, /\.xfc-price/);
  assert.match(style, /var\(--approvefy-pv-login\)/);
  assert.doesNotMatch(style, /--approvefy-pv-copy:"Log in to see price" !important/);
});
