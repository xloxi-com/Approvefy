/**
 * Shared Price Visibility rendering contract across representative theme fixtures.
 * Mini DOM and source checks do not measure browser paint or CLS.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const liquid = read("extensions/registration-form/snippets/price-visibility-early.liquid");
const css = read("extensions/registration-form/assets/price-visibility.css");
const js = read("extensions-src/registration-form/price-visibility.js");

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
  get href() {
    return this.attrs.href || "";
  }
  set href(value) {
    this.attrs.href = String(value || "");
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
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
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
  getElementById() {
    return null;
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

const guestCfg = {
  enabled: true,
  showPrice: false,
  cta: "login",
  loginText: "Log in to see price",
  registerUrl: "/pages/customer-registration",
  returnPath: "/products/widget",
};

function boot(tree) {
  const document = new MiniDocument();
  document.body.appendChild(tree(document));
  const window = {
    Shopify: {},
    __APPROVEFY_PRICE_VISIBILITY__: guestCfg,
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
  vm.runInNewContext(js, { window, document, MutationObserver: window.MutationObserver });
  return document;
}

function visibleSlot(cta) {
  let node = cta;
  while (node && node.nodeType === 1) {
    if (String(node.className || "").includes("approvefy-pv-off")) return false;
    node = node.parentElement;
  }
  return true;
}

test("shared first-paint and hydrated slot metrics stay on one CSS contract", () => {
  for (const token of [
    "--approvefy-pv-size: 0.875rem",
    "--approvefy-pv-weight: 600",
    "--approvefy-pv-lh: 1.4",
    "box-sizing: border-box",
    "align-self: center",
    "font-family: inherit",
  ]) {
    assert.match(css, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(liquid, /--approvefy-pv-size:\.875rem/);
  assert.match(liquid, /align-self:center/);
  assert.match(liquid, /align-items:center!important/);
  assert.match(liquid, /font:inherit/);
  assert.match(liquid, /\.approvefy-price-cta/);
  assert.match(liquid, /\.xfc-price/);
  assert.match(liquid, /\.ProductMeta__Price/);
  assert.match(liquid, /\.grid-product__price/);
  assert.match(liquid, /\.product-item__price/);
  assert.match(liquid, /var\(--approvefy-pv-/);
  assert.doesNotMatch(liquid, /price-visibility\.js' \| asset_url \}\} defer/);
  assert.doesNotMatch(css, /xm-price-row/);
  assert.doesNotMatch(js, /ADAPTERS/);
  assert.match(js, /HOST_SELS/);
  assert.match(js, /var observer = null;[\s\S]*startObserver\(\);\s*run\(\);/);
  assert.match(css, /align-items: center !important/);
});

test("Dawn, Horizon, Prestige, Impulse, Warehouse, and Xloxi fixtures keep one in-host CTA", () => {
  const cases = [
    {
      name: "dawn",
      fixture: "tests/fixtures/dawn-product-price.html",
      host: ".price",
      tree: (doc) =>
        h(doc, "div", { class: "product__info-container" }, [
          h(doc, "div", { class: "price" }, [
            h(doc, "div", { class: "price__container" }, [h(doc, "span", { class: "price-item" }, ["$10.00"])]),
          ]),
          h(doc, "input", { name: "quantity", value: "1" }),
        ]),
    },
    {
      name: "horizon",
      fixture: "tests/fixtures/horizon-product-price.html",
      host: "product-price",
      tree: (doc) =>
        h(doc, "product-card", { class: "product-card" }, [
          h(doc, "product-price", {}, [h(doc, "span", { class: "price" }, ["$10.00"])]),
        ]),
    },
    {
      name: "prestige",
      fixture: "tests/fixtures/prestige-product-price.html",
      host: ".ProductMeta__Price",
      tree: (doc) => h(doc, "div", { class: "ProductMeta__Price" }, ["$24.00"]),
    },
    {
      name: "impulse",
      fixture: "tests/fixtures/impulse-product-price.html",
      host: ".grid-product__price",
      tree: (doc) =>
        h(doc, "div", { class: "grid-product" }, [h(doc, "div", { class: "grid-product__price" }, ["$18.00"])]),
    },
    {
      name: "warehouse",
      fixture: "tests/fixtures/warehouse-product-price.html",
      host: ".product-item__price",
      tree: (doc) =>
        h(doc, "div", { class: "product-item" }, [h(doc, "div", { class: "product-item__price" }, ["$12.00"])]),
    },
    {
      name: "xloxi",
      fixture: "tests/fixtures/eco-oi-xloxi-product-price.html",
      host: ".xfc-price",
      tree: (doc) =>
        h(doc, "div", { class: "xm-price-row" }, [
          h(doc, "div", {}, [h(doc, "div", { class: "xfc-price" }, ["€1,00"])]),
        ]),
    },
  ];

  for (const entry of cases) {
    const html = read(entry.fixture);
    assert.ok(html.includes(entry.host.replace(".", "")) || html.includes(entry.host), entry.name);
    const document = boot(entry.tree);
    const host = document.querySelector(entry.host);
    const ctas = document.querySelectorAll(".approvefy-price-cta");
    assert.equal(ctas.length, 1, entry.name);
    assert.equal(ctas[0].parentNode, host, entry.name);
    assert.equal(ctas[0].tagName, "A", entry.name);
    assert.equal(visibleSlot(ctas[0]), true, entry.name);
    assert.equal(String(host.className).includes("approvefy-pv-off"), false, entry.name);
    assert.equal(String(host.className).includes("approvefy-pv-replaced"), true, entry.name);
  }
});

test("theme anchor resets cannot move the CTA out of the original host", () => {
  const document = boot((doc) =>
    h(doc, "div", { class: "card-wrapper" }, [
      h(doc, "div", { class: "price" }, [h(doc, "span", { class: "price-item" }, ["$10.00"])]),
    ]),
  );
  const host = document.querySelector(".price");
  const cta = document.querySelector(".approvefy-price-cta");
  assert.equal(cta.parentNode, host);
  assert.equal(document.querySelector(".card-wrapper").querySelectorAll(".approvefy-price-cta").length, 1);
  assert.match(css, /text-decoration: underline !important/);
});

test("builtin first-paint hosts cover Xloxi and locale packs without merchant selectors", () => {
  assert.match(liquid, /\.xfc-price/);
  assert.match(liquid, /var\(--approvefy-pv-\{\{ pv_copy_token \}\}\)/);
  assert.doesNotMatch(liquid, /--approvefy-pv-copy:"Log in to see price"/);
  assert.match(css, /:lang\(fr\)/);
  assert.match(css, /Connectez-vous pour voir le prix/);
  assert.match(liquid, /View price/);
});

test("pending and rejected hydrated CTAs stay status text inside the original host", () => {
  for (const kind of ["pending", "rejected"]) {
    const document = new MiniDocument();
    document.body.appendChild(
      h(document, "div", { class: "price" }, [h(document, "span", { class: "price-item" }, ["$10.00"])]),
    );
    const window = {
      Shopify: {},
      __APPROVEFY_PRICE_VISIBILITY__: { ...guestCfg, cta: kind },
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
    vm.runInNewContext(js, { window, document, MutationObserver: window.MutationObserver });
    const host = document.querySelector(".price");
    const cta = document.querySelector(".approvefy-price-cta");
    assert.equal(document.querySelectorAll(".approvefy-price-cta").length, 1, kind);
    assert.equal(cta.parentNode, host, kind);
    assert.equal(cta.tagName, "A", kind);
    assert.equal(cta.getAttribute("href").includes("tab=login"), false, kind);
    assert.equal(cta.getAttribute("href").includes("tab=register"), false, kind);
    assert.equal(visibleSlot(cta), true, kind);
  }
});
