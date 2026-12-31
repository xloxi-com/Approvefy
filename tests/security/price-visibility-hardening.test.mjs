/**
 * Price visibility first-paint, layout, selector, locale, and authorization contracts.
 * These are deterministic source/runtime checks, not measured browser behavior.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const source = read("extensions-src/registration-form/price-visibility.js");
const liquid = read("extensions/registration-form/snippets/price-visibility-early.liquid");
const selectorLiquid = read("extensions/registration-form/snippets/price-visibility-css-selector.liquid");
const policy = await loadTsModule("app/lib/price-visibility.ts");
const translations = await loadTsModule("app/lib/translations.server.ts");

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
  get id() {
    return this.attrs.id || "";
  }
  set id(value) {
    this.attrs.id = String(value || "");
  }
  get lang() {
    return this.attrs.lang || "";
  }
  set lang(value) {
    this.attrs.lang = String(value || "");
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

function boot(cfg, build, lang = "en") {
  const document = new MiniDocument();
  document.documentElement.lang = lang;
  for (const node of build(document)) document.body.appendChild(node);
  const window = {
    Shopify: {},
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
  vm.runInNewContext(source, {
    window,
    document,
    MutationObserver: window.MutationObserver,
  });
  return { window, document };
}

const guestCfg = {
  enabled: true,
  showPrice: false,
  cta: "login",
  loginText: "Log in to see price",
  loginUrl: "/account/login",
  accountLoginUrl: "/account/login",
  registerUrl: "/pages/customer-registration",
  returnPath: "/cart",
};

test("Liquid first paint hides restricted prices before the parser-time helper", () => {
  const css = read("extensions/registration-form/assets/price-visibility.css");
  assert.match(liquid, /approvefy-pv-restrict/);
  assert.ok(liquid.indexOf("approvefy-pv-restrict") < liquid.indexOf("price-visibility.css"));
  assert.match(css, /display: none !important/);
  assert.match(css, /::after/);
  assert.doesNotMatch(liquid, /visibility:hidden/);
  assert.match(liquid, /price-visibility\.js/);
  assert.doesNotMatch(liquid, /price-visibility\.js' \| asset_url \}\} defer/);
  assert.match(liquid, /assign pv_show = false/);
  assert.doesNotMatch(liquid, /localStorage|sessionStorage|URLSearchParams/);
  assert.doesNotMatch(source, /DOMContentLoaded/);
});

test("custom selector sanitizer keeps valid selectors and drops injection", () => {
  assert.match(selectorLiquid, /url\(/);
  assert.doesNotMatch(selectorLiquid, /contains '\('/);
  assert.equal(
    policy.sanitizePriceVisibilitySelectorList(".merchant-price, .merchant-price"),
    ".merchant-price",
  );
  assert.equal(
    policy.sanitizePriceVisibilitySelectorList('div{background:red}'),
    "",
  );
  assert.equal(
    policy.sanitizePriceVisibilitySelectorList("javascript:alert(1)"),
    "",
  );
  assert.match(source, /hostHasControls/);
  assert.match(liquid, /customPriceSelectors/);
});

test("all three modes keep guests restricted and approved customers visible", () => {
  for (const mode of ["logged_in", "shopify_b2b", "approvefy_approved"]) {
    const settings = policy.readPriceVisibilitySettings({
      priceRestrictionEnabled: true,
      priceVisibilityMode: mode,
    });
    const guest = policy.evaluatePriceVisibility({
      settings,
      loggedIn: false,
      shopifyB2b: false,
      access: null,
    });
    assert.equal(guest.showPrice, false, mode);
  }
  assert.equal(
    policy.evaluatePriceVisibility({
      settings: policy.readPriceVisibilitySettings({
        priceRestrictionEnabled: true,
        priceVisibilityMode: "logged_in",
      }),
      loggedIn: true,
      shopifyB2b: false,
      access: null,
    }).showPrice,
    true,
  );
  assert.equal(
    policy.evaluatePriceVisibility({
      settings: policy.readPriceVisibilitySettings({
        priceRestrictionEnabled: true,
        priceVisibilityMode: "shopify_b2b",
      }),
      loggedIn: true,
      shopifyB2b: true,
      access: null,
    }).showPrice,
    true,
  );
  assert.equal(
    policy.evaluatePriceVisibility({
      settings: policy.readPriceVisibilitySettings({
        priceRestrictionEnabled: true,
        priceVisibilityMode: "approvefy_approved",
      }),
      loggedIn: true,
      shopifyB2b: false,
      access: { src: "approvefy", st: "approved", ok: true, v: 1, rev: 1 },
    }).showPrice,
    true,
  );
});

test("approved-only mode restricts pending, rejected, and unregistered customers", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "approvefy_approved",
  });
  for (const st of ["pending", "processing", "rejected", "revoked", "unregistered"]) {
    const decision = policy.evaluatePriceVisibility({
      settings,
      loggedIn: true,
      shopifyB2b: false,
      access: { src: "approvefy", st, ok: st === "approved", v: 1, rev: 1 },
    });
    assert.equal(decision.showPrice, false, st);
  }
  const disabled = policy.evaluatePriceVisibility({
    settings: policy.readPriceVisibilitySettings({ priceRestrictionEnabled: false }),
    loggedIn: false,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(disabled.showPrice, true);
});

test("purchase button hiding stays independent of price restriction", () => {
  const shown = policy.evaluatePriceVisibility({
    settings: policy.readPriceVisibilitySettings({
      priceRestrictionEnabled: true,
      hidePurchaseButtons: false,
    }),
    loggedIn: false,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(shown.hidePurchaseButtons, false);
  const hidden = policy.evaluatePriceVisibility({
    settings: policy.readPriceVisibilitySettings({
      priceRestrictionEnabled: true,
      hidePurchaseButtons: true,
    }),
    loggedIn: false,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(hidden.hidePurchaseButtons, true);
  assert.match(liquid, /\{% if pv_hide_buy %\}/);
});

test("failed or missing approval state fails closed", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "approvefy_approved",
  });
  const missing = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(missing.showPrice, false);
  const forged = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: { src: "browser", st: "approved", ok: true, v: 1, rev: 1 },
  });
  assert.equal(forged.showPrice, false);
});

test("product cards collapse hidden prices and keep one full login CTA", () => {
  const { document } = boot(guestCfg, (doc) => [
    h(doc, "product-card", { class: "product-card" }, [
      h(doc, "product-price", { class: "text-block" }, [
        h(doc, "div", {}, [h(doc, "span", { class: "price" }, ["$10.00"])]),
      ]),
    ]),
  ]);
  const host = document.querySelector("product-price");
  const cta = document.querySelector(".approvefy-price-cta");
  assert.equal(document.querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(cta.textContent, "Log in to see price");
  assert.equal(
    cta.getAttribute("href"),
    "/pages/customer-registration?tab=login&return_to=%2Fcart",
  );
  assert.equal(ctaAncestorHidden(cta), false);
  assert.equal(cta.parentNode, host);
  assert.doesNotMatch(host.className, /approvefy-pv-off/);
  assert.match(host.className, /approvefy-pv-replaced/);
});

test("overlapping custom selectors do not create duplicate CTAs", () => {
  const { document } = boot(
    { ...guestCfg, customPriceSelectors: ".price, .price-item, .merchant-price" },
    (doc) => [
      h(doc, "div", { class: "card-wrapper" }, [
        h(doc, "div", { class: "price merchant-price" }, [
          h(doc, "span", { class: "price-item" }, ["$10.00"]),
        ]),
      ]),
    ],
  );
  assert.equal(document.querySelectorAll(".approvefy-price-cta").length, 1);
});

test("invalid custom selectors do not disable built-in protection", () => {
  const { document } = boot(
    { ...guestCfg, customPriceSelectors: ":::bad, .merchant-price" },
    (doc) => [
      h(doc, "div", { class: "card-wrapper" }, [
        h(doc, "div", { class: "price" }, ["$10.00"]),
        h(doc, "div", { class: "merchant-price" }, ["$10.00"]),
      ]),
    ],
  );
  assert.equal(document.querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(document.querySelector(".price").querySelector(".approvefy-price-cta").textContent, "Log in to see price");
  assert.doesNotMatch(document.querySelector(".price").className, /approvefy-pv-off/);
});

test("broad wrappers with quantity controls are not treated as price hosts", () => {
  const { document } = boot(
    { ...guestCfg, customPriceSelectors: ".cart-item" },
    (doc) => [
      h(doc, "div", { class: "cart-item" }, [
        h(doc, "div", { class: "price" }, ["$10.00"]),
        h(doc, "input", { name: "quantity", value: "2" }),
      ]),
    ],
  );
  const item = document.querySelector(".cart-item");
  assert.doesNotMatch(item.className, /approvefy-pv-off/);
  assert.equal(item.querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(item.querySelector("input").getAttribute("value"), "2");
});

test("cart drawer unit prices and summary totals get compact replacements", () => {
  const { document } = boot(
    { ...guestCfg, adapter: "horizon", themeName: "horizon" },
    (doc) => [
      h(doc, "cart-drawer-component", {}, [
        h(doc, "tr", { class: "cart-items__table-row" }, [
          h(doc, "td", { class: "cart-items__details" }, [
            h(doc, "div", { class: "cart-items__unit-price-wrapper" }, ["$10.00"]),
            h(doc, "input", { name: "quantity", value: "1" }),
          ]),
          h(doc, "td", { class: "cart-items__price" }, ["$10.00"]),
        ]),
        h(doc, "div", { class: "cart-totals" }, [
          h(doc, "span", { class: "cart-totals__label" }, ["Estimated total"]),
          h(doc, "span", { class: "cart-totals__total-value" }, ["$20.00"]),
        ]),
      ]),
    ],
  );
  const row = document.querySelector(".cart-items__table-row");
  const summary = document.querySelector(".cart-totals__total-value");
  const summaryCta = summary.querySelector(".approvefy-price-cta");
  assert.equal(row.querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(row.querySelector(".approvefy-price-cta").textContent, "Log in to see price");
  assert.equal(summaryCta.textContent, "View price");
  assert.equal(
    summaryCta.getAttribute("href"),
    "/pages/customer-registration?tab=login&return_to=%2Fcart",
  );
  assert.doesNotMatch(summary.className, /approvefy-pv-off/);
  assert.match(summary.className, /approvefy-pv-replaced/);
  assert.match(document.querySelector(".cart-totals").className, /approvefy-pv-summary-row/);
  document.dispatchEvent({ type: "cart:update" });
  document.dispatchEvent({ type: "cart:update" });
  assert.equal(document.querySelectorAll(".approvefy-price-cta--summary").length, 1);
});

test("French cart summary uses the short localized CTA", () => {
  const { document } = boot(
    { ...guestCfg, adapter: "dawn", themeName: "dawn" },
    (doc) => [
      h(doc, "div", { class: "totals" }, [
        h(doc, "h2", { class: "totals__total" }, ["Total estimé"]),
        h(doc, "p", { class: "totals__total-value" }, ["$20.00"]),
      ]),
    ],
    "fr",
  );
  const value = document.querySelector(".totals__total-value");
  assert.equal(value.querySelector(".approvefy-price-cta").textContent, "Voir le prix");
  assert.equal(document.querySelector(".totals__total").textContent, "Total estimé");
});

test("all eight locale packs include the short cart summary message", () => {
  const expected = {
    en: "View price",
    fr: "Voir le prix",
    de: "Preis ansehen",
    es: "Ver precio",
    it: "Vedi prezzo",
    nl: "Prijs bekijken",
    pl: "Zobacz cenę",
    pt: "Ver preço",
  };
  const packs = {
    en: translations.DEFAULT_TRANSLATIONS_EN,
    fr: translations.DEFAULT_TRANSLATIONS_FR,
    de: translations.DEFAULT_TRANSLATIONS_DE,
    es: translations.DEFAULT_TRANSLATIONS_ES,
    it: translations.DEFAULT_TRANSLATIONS_IT,
    nl: translations.DEFAULT_TRANSLATIONS_NL,
    pl: translations.DEFAULT_TRANSLATIONS_PL,
    pt: translations.DEFAULT_TRANSLATIONS_PT,
  };
  const i18n = policy.buildPriceVisibilityI18n(packs);
  for (const [lang, text] of Object.entries(expected)) {
    assert.equal(packs[lang].price_view_price, text);
    assert.equal(i18n[lang].view, text);
    assert.notEqual(packs[lang].price_login_to_see, text);
  }
});

test("AJAX cart updates and repeated drawer opens stay idempotent", () => {
  const { document } = boot(guestCfg, (doc) => [
    h(doc, "div", { class: "cart-item" }, [
      h(doc, "div", { class: "cart-item__price" }, ["$10.00"]),
      h(doc, "input", { name: "quantity", value: "1" }),
    ]),
  ]);
  const item = document.querySelector(".cart-item");
  document.dispatchEvent({ type: "cart:updated" });
  document.dispatchEvent({ type: "shopify:section:load", target: item });
  document.dispatchEvent({ type: "cart:refresh" });
  assert.equal(item.querySelectorAll(".approvefy-price-cta").length, 1);
  assert.equal(item.querySelector("input").getAttribute("name"), "quantity");
});

test("variant-like price replacement keeps a single CTA", () => {
  const { document } = boot(guestCfg, (doc) => [
    h(doc, "div", { class: "card-wrapper" }, [h(doc, "div", { class: "price" }, ["$10.00"])]),
  ]);
  const card = document.querySelector(".card-wrapper");
  const next = h(document, "div", { class: "price" }, ["$12.00"]);
  card.appendChild(next);
  document.dispatchEvent({ type: "shopify:section:load", target: card });
  assert.equal(card.querySelectorAll(".approvefy-price-cta").length, 1);
});

test("preview packaging stays isolated from the production proxy path", () => {
  const previewEmbed = read("tests/fixtures/shopify-preview/app-embed.liquid");
  assert.match(previewEmbed, /customer-approval-preview/);
  assert.doesNotMatch(read("extensions/registration-form/blocks/app-embed.liquid"), /customer-approval-preview/);
});

test("helper never polls, fetches prices, or trusts browser storage", () => {
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|setInterval|setTimeout|localStorage|sessionStorage/);
  assert.match(source, /tab: 'login'|tab=login/);
  assert.match(source, /View price/);
  assert.match(source, /Voir le prix/);
});

function ctaAncestorHidden(cta) {
  let node = cta;
  while (node && node.nodeType === 1) {
    if (String(node.className || "").includes("approvefy-pv-off")) return true;
    node = node.parentElement;
  }
  return false;
}

test("product page CTA stays visible inside the original price host", () => {
  const { document } = boot(guestCfg, (doc) => [
    h(doc, "div", { class: "product__info-container" }, [
      h(doc, "div", { class: "price-block" }, [
        h(doc, "div", { class: "price" }, [
          h(doc, "div", { class: "price__container" }, [h(doc, "span", { class: "price-item" }, ["$10.00"])]),
        ]),
      ]),
      h(doc, "input", { name: "quantity", value: "1" }),
    ]),
  ]);
  const cta = document.querySelector(".approvefy-price-cta");
  const host = document.querySelector(".price");
  assert.ok(cta);
  assert.equal(cta.textContent, "Log in to see price");
  assert.equal(cta.parentNode, host);
  assert.equal(ctaAncestorHidden(cta), false);
  assert.doesNotMatch(host.className, /approvefy-pv-off/);
  assert.doesNotMatch(document.querySelector(".price-block").className, /approvefy-pv-off/);
  assert.equal(document.querySelector(".product__info-container").querySelector("input").getAttribute("name"), "quantity");
});

test("logged-in unregistered, pending, rejected, and unresolved states use the correct replacement", () => {
  const register = boot(
    { ...guestCfg, cta: "register", registerText: "Register to see price" },
    (doc) => [h(doc, "div", { class: "price" }, ["$10.00"])],
  );
  assert.equal(register.document.querySelector(".approvefy-price-cta").textContent, "Register to see price");
  assert.match(register.document.querySelector(".approvefy-price-cta").getAttribute("href"), /tab=register/);

  const pending = boot(
    { ...guestCfg, cta: "pending", pendingMessage: "Pending account approval" },
    (doc) => [h(doc, "div", { class: "price" }, ["$10.00"])],
  );
  assert.equal(pending.document.querySelector(".approvefy-price-cta").textContent, "Pending account approval");
  assert.doesNotMatch(pending.document.querySelector(".approvefy-price-cta").getAttribute("href") || "", /tab=login|tab=register/);

  const rejected = boot(
    { ...guestCfg, cta: "rejected", rejectedMessage: "Account not approved" },
    (doc) => [h(doc, "div", { class: "price" }, ["$10.00"])],
  );
  assert.equal(rejected.document.querySelector(".approvefy-price-cta").textContent, "Account not approved");

  const unavailable = boot(
    { ...guestCfg, cta: "unavailable", unavailableMessage: "Price unavailable" },
    (doc) => [h(doc, "div", { class: "price" }, ["$10.00"])],
  );
  const status = unavailable.document.querySelector(".approvefy-price-cta");
  assert.equal(status.tagName, "SPAN");
  assert.equal(status.textContent, "Price unavailable");
});

test("missing metafield is unresolved rather than unregistered", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "approvefy_approved",
  });
  const missing = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(missing.showPrice, false);
  assert.equal(missing.cta, "unavailable");
  const unregistered = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: { src: "approvefy", st: "unregistered", ok: false, v: 1, rev: 1 },
  });
  assert.equal(unregistered.cta, "register");
});

test("Shopify B2B mode shows a B2B access message for ineligible logged-in customers", () => {
  const decision = policy.evaluatePriceVisibility({
    settings: policy.readPriceVisibilitySettings({
      priceRestrictionEnabled: true,
      priceVisibilityMode: "shopify_b2b",
    }),
    loggedIn: true,
    shopifyB2b: false,
    access: { src: "approvefy", st: "pending", ok: false, v: 1, rev: 1 },
  });
  assert.equal(decision.showPrice, false);
  assert.equal(decision.cta, "b2b");
});

test("custom merchant messages persist and empty values fall back", () => {
  const custom = policy.readPriceVisibilitySettings({
    priceLoginButtonText: "Members only pricing",
    priceRejectedAccountMessage: "Please contact wholesale",
  });
  assert.equal(custom.priceLoginButtonText, "Members only pricing");
  assert.equal(custom.priceRejectedAccountMessage, "Please contact wholesale");
  const empty = policy.readPriceVisibilitySettings({
    priceLoginButtonText: "",
    priceRegisterButtonText: "",
  });
  assert.equal(empty.priceLoginButtonText, "Log in to see price");
  assert.equal(empty.priceRegisterButtonText, "Register to see price");
  const payload = policy.priceVisibilityPayloadFromSettings({
    priceRestrictionEnabled: true,
    priceLoginButtonText: "Members only pricing",
  });
  assert.equal(payload.loginBuiltin, false);
  assert.equal(payload.loginText, "Members only pricing");
});

test("French defaults cover the full and compact status messages", () => {
  const packs = { fr: translations.DEFAULT_TRANSLATIONS_FR };
  const i18n = policy.buildPriceVisibilityI18n(packs);
  assert.equal(i18n.fr.login, "Connectez-vous pour voir le prix");
  assert.equal(i18n.fr.register, "Inscrivez-vous pour voir le prix");
  assert.equal(i18n.fr.pending, "En attente d’approbation");
  assert.equal(i18n.fr.rejected, "Compte non approuvé");
  assert.equal(i18n.fr.b2b, "Accès B2B requis");
  assert.equal(i18n.fr.unavailable, "Prix indisponible");
  assert.equal(i18n.fr.view, "Voir le prix");
  assert.equal(i18n.fr.viewRegister, "S’inscrire");
});
