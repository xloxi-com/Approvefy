/**
 * Horizon product-card CTA rendering: one status CTA per card, idempotent updates.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = fs.readFileSync(
  path.join(root, "extensions-src/registration-form/price-visibility.js"),
  "utf8",
);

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
  replaceChild(next, prev) {
    const i = this.childNodes.indexOf(prev);
    if (i === -1) return prev;
    if (next.parentNode) next.parentNode.removeChild(next);
    this.childNodes[i] = next;
    next.parentNode = this;
    prev.parentNode = null;
    return prev;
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
  get textContent() {
    if (!this.childNodes.length) return this._text;
    return this.childNodes.map((n) => n.textContent).join("");
  }
  set textContent(value) {
    this.childNodes = [];
    this._text = String(value ?? "");
  }
  get href() {
    return this.attrs.href || "";
  }
  set href(value) {
    this.attrs.href = String(value || "");
  }
  get rel() {
    return this.attrs.rel || "";
  }
  set rel(value) {
    this.attrs.rel = String(value || "");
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
    this.body = new MiniElement(this, "body");
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }
  createElement(tag) {
    return new MiniElement(this, tag);
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  dispatchEvent(event) {
    for (const fn of this.listeners[event.type] || []) fn(event);
  }
  querySelectorAll(sel) {
    return this.documentElement.querySelectorAll(sel).concat(
      this.documentElement.matches(sel) ? [this.documentElement] : [],
    );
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
  if (sel.startsWith(".")) return el.classList.includes(sel.slice(1));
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

function horizonCard(doc, price) {
  return h(doc, "product-card", { class: "product-card" }, [
    h(doc, "product-price", { class: "text-block" }, [
      h(doc, "div", {}, [h(doc, "span", { class: "price" }, [price])]),
    ]),
  ]);
}

function boot(cfg, cards) {
  const document = new MiniDocument();
  for (const card of cards(document)) document.body.appendChild(card);
  const window = {
    Shopify: {},
    __APPROVEFY_PRICE_VISIBILITY__: cfg,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    addEventListener() {},
    setTimeout,
  };
  window.window = window;
  window.document = document;
  vm.runInNewContext(source, {
    window,
    document,
    setTimeout,
    MutationObserver: window.MutationObserver,
  });
  return { window, document };
}

function ctaCount(scope) {
  return scope.querySelectorAll(".approvefy-price-cta").length;
}

const guestCfg = {
  enabled: true,
  showPrice: false,
  cta: "login",
  loginText: "Log in to see price",
  loginUrl: "/account/login",
  accountLoginUrl: "/account/login",
  returnPath: "/collections/all",
};

test("Horizon nested price nodes receive exactly one CTA per product card", () => {
  const { document } = boot(guestCfg, (doc) => [
    horizonCard(doc, "$10.00"),
    horizonCard(doc, "$12.00"),
  ]);
  const cards = document.querySelectorAll("product-card");
  assert.equal(cards.length, 2);
  assert.equal(ctaCount(cards[0]), 1);
  assert.equal(ctaCount(cards[1]), 1);
  assert.equal(cards[0].querySelector(".approvefy-price-cta").textContent, "Log in to see price");
});

test("section reloads and repeated decoration stay idempotent", () => {
  const { document } = boot(guestCfg, (doc) => [horizonCard(doc, "$10.00")]);
  const card = document.querySelector("product-card");
  document.dispatchEvent({ type: "shopify:section:load", target: document.body });
  document.dispatchEvent({ type: "shopify:section:load", target: card });
  document.dispatchEvent({ type: "cart:updated" });
  assert.equal(ctaCount(card), 1);
});

test("Approvefy unregistered CTA links to the registration page", () => {
  const { document } = boot(
    {
      enabled: true,
      showPrice: false,
      cta: "register",
      registerText: "Register to see price",
      registerUrl: "/pages/customer-registration",
    },
    (doc) => [horizonCard(doc, "$10.00")],
  );
  const cta = document.querySelector(".approvefy-price-cta");
  assert.equal(cta.textContent, "Register to see price");
  assert.equal(cta.getAttribute("href"), "/pages/customer-registration?tab=register");
});

test("Dawn cards and Horizon cart rows still get exactly one CTA", () => {
  const dawn = boot(
    { ...guestCfg, adapter: "dawn", themeName: "dawn" },
    (doc) => [
      h(doc, "div", { class: "card-wrapper" }, [
        h(doc, "div", { class: "price" }, [
          h(doc, "span", { class: "price-item price-item--regular" }, ["$10.00"]),
        ]),
      ]),
    ],
  );
  assert.equal(ctaCount(dawn.document.querySelector(".card-wrapper")), 1);

  const cart = boot(
    { ...guestCfg, adapter: "generic", themeName: "" },
    (doc) => [
      h(doc, "cart-drawer-component", {}, [
        h(doc, "tr", { class: "cart-items__table-row" }, [
          h(doc, "td", { class: "cart-items__details" }, [
            h(doc, "div", { class: "cart-items__unit-price-wrapper" }, ["Prix $0.00"]),
          ]),
          h(doc, "td", { class: "cart-items__price cart-secondary-typography" }, ["$0.00"]),
        ]),
        h(doc, "text-component", { class: "cart-totals__total-value cart-secondary-typography" }, [
          "$0.00 USD",
        ]),
      ]),
    ],
  );
  assert.equal(ctaCount(cart.document.querySelector(".cart-items__table-row")), 1);
  assert.equal(ctaCount(cart.document.body), 2);
  const cartAgain = cart.document;
  cartAgain.dispatchEvent({ type: "cart:update" });
  assert.equal(ctaCount(cartAgain.querySelector(".cart-items__table-row")), 1);
  assert.equal(ctaCount(cartAgain.body), 2);

  const horizonSearch = boot(
    { ...guestCfg, adapter: "horizon", themeName: "horizon" },
    (doc) => [
      h(doc, "div", { class: "resource-card" }, [
        h(doc, "span", { class: "price" }, ["$9.00"]),
        h(doc, "span", { class: "compare-at-price" }, ["$12.00"]),
      ]),
    ],
  );
  assert.equal(ctaCount(horizonSearch.document.querySelector(".resource-card")), 1);
});

test("pending and rejected states render one status CTA without login or register tabs", () => {
  const pending = boot(
    {
      enabled: true,
      showPrice: false,
      cta: "pending",
      pendingMessage: "Pending account approval",
      registerUrl: "/pages/customer-registration",
    },
    (doc) => [horizonCard(doc, "$10.00")],
  );
  const pendingCta = pending.document.querySelector(".approvefy-price-cta");
  assert.equal(ctaCount(pending.document.querySelector("product-card")), 1);
  assert.equal(pendingCta.tagName, "A");
  assert.equal(pendingCta.textContent, "Pending account approval");
  assert.equal(pendingCta.getAttribute("href"), "/pages/customer-registration");

  const rejected = boot(
    {
      enabled: true,
      showPrice: false,
      cta: "rejected",
      rejectedMessage: "Account not approved",
      registerUrl: "/pages/customer-registration",
    },
    (doc) => [horizonCard(doc, "$10.00")],
  );
  const rejectedCta = rejected.document.querySelector(".approvefy-price-cta");
  assert.equal(ctaCount(rejected.document.querySelector("product-card")), 1);
  assert.equal(rejectedCta.tagName, "A");
  assert.equal(rejectedCta.textContent, "Account not approved");
  assert.equal(rejectedCta.getAttribute("href"), "/pages/customer-registration");
});
