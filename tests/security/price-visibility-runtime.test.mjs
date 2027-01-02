/**
 * Price-visibility runtime: login href, mutation filtering, and BFCache observer restore.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = fs.readFileSync(path.join(root, "extensions-src/registration-form/price-visibility.js"), "utf8");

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
  get rel() {
    return this.attrs.rel || "";
  }
  set rel(value) {
    this.attrs.rel = String(value || "");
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
    this.queryCount = 0;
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
    this.queryCount += 1;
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

function boot(cfg) {
  const document = new MiniDocument();
  const card = document.createElement("product-card");
  const price = document.createElement("product-price");
  price.appendChild(document.createElement("span"));
  card.appendChild(price);
  document.body.appendChild(card);

  const windowListeners = {};
  let observerCallback = null;
  const observerState = { observe: 0, disconnect: 0, live: 0 };
  const window = {
    Shopify: {},
    __APPROVEFY_PRICE_VISIBILITY__: cfg,
    MutationObserver: class {
      constructor(cb) {
        observerCallback = cb;
      }
      observe() {
        observerState.observe += 1;
        observerState.live += 1;
      }
      disconnect() {
        observerState.disconnect += 1;
        observerState.live = Math.max(0, observerState.live - 1);
      }
    },
    addEventListener(type, fn) {
      (windowListeners[type] ||= []).push(fn);
    },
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
  return {
    document,
    card,
    observerState,
    windowListeners,
    fireMutations(records) {
      observerCallback(records);
    },
    fireWindow(type, event = {}) {
      for (const fn of windowListeners[type] || []) fn(event);
    },
  };
}

const guestCfg = {
  enabled: true,
  showPrice: false,
  cta: "login",
  loginText: "Log in to see price",
  loginUrl: "/customer_authentication/login?locale=en",
  accountLoginUrl: "/account/login",
  registerUrl: "/pages/customer-registration",
  returnPath: "/collections/all",
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("guest login CTA opens the registration page on the login tab", () => {
  const { card } = boot(guestCfg);
  const cta = card.querySelector(".approvefy-price-cta");
  assert.equal(
    cta.getAttribute("href"),
    "/pages/customer-registration?tab=login&return_to=%2Fcollections%2Fall",
  );
});

test("guest login CTA keeps a locale-prefixed registration path", () => {
  const { card } = boot({
    ...guestCfg,
    registerUrl: "/en/pages/customer-registration",
  });
  const cta = card.querySelector(".approvefy-price-cta");
  assert.equal(
    cta.getAttribute("href"),
    "/en/pages/customer-registration?tab=login&return_to=%2Fcollections%2Fall",
  );
});

test("guest login CTA prefixes the registration path from a localized return URL", () => {
  const { card } = boot({
    ...guestCfg,
    returnPath: "/en/collections/all",
  });
  const cta = card.querySelector(".approvefy-price-cta");
  assert.equal(
    cta.getAttribute("href"),
    "/en/pages/customer-registration?tab=login&return_to=%2Fen%2Fcollections%2Fall",
  );
});

test("unrelated DOM mutations skip a full price rescan", async () => {
  const runtime = boot(guestCfg);
  const before = runtime.document.queryCount;
  const noise = runtime.document.createElement("div");
  noise.className = "theme-icon";
  runtime.document.body.appendChild(noise);
  runtime.fireMutations([
    { type: "childList", addedNodes: [noise], removedNodes: [], target: runtime.document.body },
  ]);
  await wait(70);
  assert.equal(runtime.document.queryCount, before);
  assert.equal(runtime.card.querySelectorAll(".approvefy-price-cta").length, 1);
});

test("class and text updates on reused price hosts still decorate", async () => {
  const runtime = boot(guestCfg);
  const host = runtime.card.querySelector("product-price");
  host.className = "price";
  runtime.fireMutations([
    { type: "attributes", attributeName: "class", target: host, addedNodes: [], removedNodes: [] },
  ]);
  await wait(70);
  assert.equal(runtime.card.querySelectorAll(".approvefy-price-cta").length, 1);

  const text = host.childNodes[0];
  text.textContent = "$12.00";
  runtime.fireMutations([
    { type: "characterData", target: text, addedNodes: [], removedNodes: [] },
  ]);
  await wait(70);
  assert.equal(runtime.card.querySelectorAll(".approvefy-price-cta").length, 1);
});

test("dynamic product-card mutations still decorate new prices", async () => {
  const runtime = boot(guestCfg);
  const card = runtime.document.createElement("product-card");
  card.appendChild(runtime.document.createElement("product-price"));
  runtime.document.body.appendChild(card);
  runtime.fireMutations([
    { type: "childList", addedNodes: [card], removedNodes: [], target: runtime.document.body },
  ]);
  await wait(70);
  assert.equal(card.querySelectorAll(".approvefy-price-cta").length, 1);
});

test("BFCache restore reconnects a single observer without duplicate listeners", async () => {
  const runtime = boot(guestCfg);
  assert.equal(runtime.observerState.observe, 1);
  assert.equal((runtime.windowListeners.pagehide || []).length, 1);
  assert.equal((runtime.windowListeners.pageshow || []).length, 1);

  runtime.fireWindow("pagehide", { persisted: true });
  assert.equal(runtime.observerState.disconnect, 1);
  assert.equal(runtime.observerState.live, 0);

  runtime.fireWindow("pageshow", { persisted: true });
  assert.equal(runtime.observerState.observe, 2);
  assert.equal(runtime.observerState.live, 1);

  runtime.fireWindow("pageshow", { persisted: false });
  assert.equal(runtime.observerState.observe, 2);
  assert.equal((runtime.windowListeners.pageshow || []).length, 1);
  assert.equal(runtime.card.querySelectorAll(".approvefy-price-cta").length, 1);
});
