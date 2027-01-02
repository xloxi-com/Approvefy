/**
 * Multiple Registration Form blocks on one page.
 *
 * Each block runs its own runtime instance whose `document` is scoped to the block, ids that
 * would collide across blocks are renamed, /config requests are shared only by exact URL, and
 * Theme Editor section unload disposes the instance (listeners, observers, pending work).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";
import { extractFunctions } from "../lib/load-ts.mjs";
import { registerLiquidDocSkip } from "../lib/liquid-doc.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const RUNTIME = "extensions-src/registration-form/registration-form.js";
const runtimeSrc = read(RUNTIME);

/* ---------- minimal DOM: compound selectors of tag / #id / .class / [attr] / [attr="v"] ---------- */

function parseCompound(sel) {
  const parts = { tag: null, checks: [] };
  const re = /^([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="((?:[^"\\]|\\.)*)")?\]/g;
  let m;
  let consumed = 0;
  while ((m = re.exec(sel))) {
    if (m.index !== consumed) break;
    consumed = re.lastIndex;
    const [, tag, id, cls, name, rawValue] = m;
    if (tag) parts.tag = tag.toLowerCase();
    else if (id) parts.checks.push((el) => el.id === id);
    else if (cls) parts.checks.push((el) => el.classList.contains(cls));
    else {
      const value = rawValue === undefined ? undefined : rawValue.replace(/\\(.)/g, "$1");
      parts.checks.push((el) => (value === undefined ? el.hasAttribute(name) : el.getAttribute(name) === value));
    }
  }
  if (consumed !== sel.length) throw new SyntaxError(`fake DOM cannot parse selector: ${sel}`);
  return parts;
}

function matchesSelector(el, selector) {
  return selector.split(",").some((raw) => {
    const { tag, checks } = parseCompound(raw.trim());
    if (tag && el.tagName.toLowerCase() !== tag) return false;
    return checks.every((check) => check(el));
  });
}

class FakeEventTarget {
  constructor() {
    this.listeners = [];
  }
  addEventListener(type, fn) {
    this.listeners.push({ type, fn });
  }
  removeEventListener(type, fn) {
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn));
  }
  count(type) {
    return this.listeners.filter((l) => l.type === type).length;
  }
}

class FakeElement extends FakeEventTarget {
  constructor(tagName, attrs = {}, children = []) {
    super();
    this.tagName = tagName.toUpperCase();
    this.attrs = new Map();
    this.children = [];
    this.parentNode = null;
    const classes = new Set();
    this.classList = {
      contains: (c) => classes.has(c),
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
    };
    for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
    for (const child of children) this.appendChild(child);
  }
  get id() {
    return this.getAttribute("id") || "";
  }
  set id(v) {
    this.setAttribute("id", v);
  }
  setAttribute(n, v) {
    this.attrs.set(n, String(v));
    if (n === "class") String(v).split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c));
  }
  getAttribute(n) {
    return this.attrs.has(n) ? this.attrs.get(n) : null;
  }
  hasAttribute(n) {
    return this.attrs.has(n);
  }
  removeAttribute(n) {
    this.attrs.delete(n);
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child), 1);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node instanceof FakeDocumentRoot;
  }
  contains(other) {
    for (let node = other; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  descendants() {
    const out = [];
    const walk = (node) => node.children.forEach((c) => (out.push(c), walk(c)));
    walk(this);
    return out;
  }
  matches(sel) {
    return matchesSelector(this, sel);
  }
  querySelectorAll(sel) {
    return this.descendants().filter((el) => matchesSelector(el, sel));
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

class FakeDocumentRoot extends FakeElement {}

function el(tag, attrs, children) {
  return new FakeElement(tag, attrs, children);
}

function makePage(blocks) {
  const html = new FakeDocumentRoot("html");
  const head = el("head");
  const body = el("body");
  const main = el("main", { id: "MainContent" });
  html.appendChild(head);
  html.appendChild(body);
  body.appendChild(main);
  blocks.forEach((b) => main.appendChild(b));
  const doc = new FakeEventTarget();
  Object.assign(doc, {
    documentElement: html,
    body,
    head,
    querySelector: (sel) => html.querySelector(sel),
    querySelectorAll: (sel) => html.querySelectorAll(sel),
    getElementById: (id) => html.querySelector(`[id="${id}"]`),
    createElement: (tag) => el(tag),
  });
  return { doc, html, head, body, main };
}

/** One rendered block with the ids the Liquid snippet / JS renderer emit without a block suffix. */
function registrationBlock(blockId, formId) {
  return el("div", { "data-approvefy-registration-block": "", "data-approvefy-form-id-setting": formId }, [
    el("div", { id: `custom-registration-container-${blockId}`, "data-approvefy-registration-root": "" }, [
      el("form", { id: `custom-registration-form-${blockId}`, "data-approvefy-liquid-form": "" }, [
        el("label", { for: `approvefy-field-${blockId}-0` }),
        el("input", { id: `approvefy-field-${blockId}-0` }),
        el("div", { id: "file-zone-0", class: "file-upload-zone" }),
        el("div", { id: "file-zone-0-error" }),
        el("label", { for: "afy_hp_extra" }),
        el("input", { id: "afy_hp_extra" }),
        el("div", { id: "phone-field-error", "aria-live": "polite" }),
        el("button", { id: `custom-submit-btn-${blockId}`, "data-approvefy-submit": "" }, [
          el("span", { id: "btn-text" }),
          el("span", { id: "btn-loading", class: "custom-btn-loading" }),
        ]),
      ]),
    ]),
  ]);
}

function loadRuntimeHelpers(names, doc, extraWindow = {}) {
  const win = { ...extraWindow };
  const fn = new Function(
    "document",
    "window",
    "Proxy",
    "Reflect",
    `${extractFunctions(RUNTIME, names)}
     var APPROVEFY_ID_REF_ATTRS = ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls'];
     var APPROVEFY_PAGE_LEVEL_IDS = { MainContent: true, 'customer-approval-theme-style': true, 'customer-approval-google-font': true };
     var APPROVEFY_PAGE_LEVEL_SELECTOR = ${runtimeSrc.match(/var APPROVEFY_PAGE_LEVEL_SELECTOR =\s*(\/.+\/);/)[1]};
     return { ${names.join(", ")} };`,
  );
  win.document = doc;
  return fn(doc, win, Proxy, Reflect);
}

function allIds(root) {
  return root.descendants().map((n) => n.id).filter(Boolean);
}

describe("Liquid output for two blocks with the same Form ID", () => {
  async function renderBlock(blockId) {
    const engine = new Liquid({
      root: path.join(repoRoot, "extensions/registration-form/snippets"),
      extname: ".liquid",
    });
    registerLiquidDocSkip(engine);
    engine.registerFilter("asset_url", (v) => v);
    return engine.renderFile("approvefy-storefront-form", {
      block_id: blockId,
      selected_form_id: "form_default",
      shop: {
        metafields: {
          approvefy: {
            storefront_form: {
              value: {
                schemaVersion: 1,
                formId: "form_default",
                formType: "wholesale",
                revision: "r1",
                appearanceCss: "[data-approvefy-registration-root]{--x:1}",
                fields: [
                  { type: "email", label: "Email", name: "email", required: true },
                  { type: "phone", label: "Phone", name: "phone" },
                  { type: "file", label: "Certificate", name: "certificate" },
                ],
                translations: { en: {} },
              },
            },
          },
        },
      },
      request: { locale: { iso_code: "en" }, path: "/pages/customer-registration" },
    });
  }

  const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

  test("ids are unique across blocks before any JavaScript runs", async () => {
    const htmlA = await renderBlock("b1");
    const htmlB = await renderBlock("b2");
    const a = ids(htmlA);
    const b = ids(htmlB);
    assert.equal(new Set(a).size, a.length, "no duplicate ids inside one block");
    // The appearance <style> repeats by design; its inline script keeps one while the page parses.
    assert.deepEqual(a.filter((id) => b.includes(id)), ["customer-approval-theme-style"]);
    assert.match(htmlA, /styles\[i\][\s\S]{0,200}other\.remove\(\)/);
    for (const id of ["btn-text--b1", "btn-loading--b1", "phone-field--b1-error", "file-zone-2--b1", "file-zone-2--b1-error", "approvefy-tab-login--b1", "approvefy-tab-register--b1", "approvefy-panel-login--b1", "approvefy-panel-register--b1"]) {
      assert.ok(a.includes(id), `missing ${id}`);
    }
  });

  test("suffixed Liquid ids keep their runtime lookup keys and label pairing", async () => {
    const html = await renderBlock("b1");
    assert.match(html, /id="btn-text--b1" data-approvefy-scoped-id="btn-text"/);
    assert.match(html, /id="btn-loading--b1" data-approvefy-scoped-id="btn-loading"/);
    assert.match(html, /id="phone-field--b1-error" data-approvefy-scoped-id="phone-field-error"/);
    if (html.includes("approvefy-panel-login--b1")) {
      assert.match(html, /id="approvefy-panel-login--b1" data-approvefy-scoped-id="approvefy-panel-login"/);
      assert.match(html, /id="approvefy-panel-register--b1" data-approvefy-scoped-id="approvefy-panel-register"/);
    }
    for (const [, target] of html.matchAll(/\sfor="([^"]+)"/g)) {
      assert.ok(ids(html).includes(target), `label for="${target}" has no matching id`);
    }
  });

  test("page-level form without a block id keeps the legacy ids", async () => {
    const html = await renderBlock("");
    assert.match(html, /id="btn-text" data-approvefy-scoped-id="btn-text"/);
    assert.match(html, /id="phone-field-error"/);
    assert.match(html, /id="file-zone-2"/);
  });
});

describe("Per-block id scoping", () => {
  test("colliding ids are renamed with references and -error pairing preserved", () => {
    const b1 = registrationBlock("b1", "form_a");
    const b2 = registrationBlock("b2", "form_a");
    const { doc, html } = makePage([b1, b2]);
    const h = loadRuntimeHelpers(["approvefyCssAttrValue", "approvefyFindScopedId", "approvefyDedupeInstanceIds"], doc);

    assert.equal(h.approvefyDedupeInstanceIds(b1, "afy1"), 6, "b1 renames every id it shares with b2");
    assert.equal(h.approvefyDedupeInstanceIds(b2, "afy2"), 0, "b2 is already unique");
    const ids = allIds(html);
    assert.equal(new Set(ids).size, ids.length, "no duplicate DOM ids remain");

    const zone = b1.querySelector(".file-upload-zone");
    assert.equal(zone.id, "file-zone-0--afy1");
    assert.equal(h.approvefyFindScopedId(b1, zone.id + "-error").id, "file-zone-0--afy1-error");
    assert.equal(h.approvefyFindScopedId(b1, "phone-field-error").getAttribute("data-approvefy-scoped-id"), "phone-field-error");
    assert.equal(h.approvefyFindScopedId(b2, "phone-field-error").id, "phone-field-error");
    assert.notEqual(h.approvefyFindScopedId(b1, "btn-text"), h.approvefyFindScopedId(b2, "btn-text"));
    assert.equal(b1.querySelector('label[for="afy_hp_extra--afy1"]') !== null, true, "label for= follows rename");
  });

  test("a single block keeps every id untouched", () => {
    const b1 = registrationBlock("b1", "");
    const { doc } = makePage([b1]);
    const h = loadRuntimeHelpers(["approvefyCssAttrValue", "approvefyFindScopedId", "approvefyDedupeInstanceIds"], doc);
    const before = allIds(b1);
    assert.equal(h.approvefyDedupeInstanceIds(b1, "afy1"), 0);
    assert.deepEqual(allIds(b1), before);
    assert.equal(b1.querySelectorAll("[data-approvefy-scoped-id]").length, 0);
  });

  test("three blocks with repeated Form IDs end with globally unique ids", () => {
    const blocks = [registrationBlock("b1", "form_a"), registrationBlock("b2", "form_a"), registrationBlock("b3", "form_b")];
    const { doc, html } = makePage(blocks);
    const h = loadRuntimeHelpers(["approvefyCssAttrValue", "approvefyFindScopedId", "approvefyDedupeInstanceIds"], doc);
    blocks.forEach((b, i) => h.approvefyDedupeInstanceIds(b, `afy${i + 1}`));
    const ids = allIds(html);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("Block-scoped document facade", () => {
  function setup() {
    const b1 = registrationBlock("b1", "form_a");
    const b2 = registrationBlock("b2", "form_b");
    const page = makePage([b1, b2]);
    const fakeWindow = new FakeEventTarget();
    // approvefyCreateInstanceContext reads window.document and listens on window.
    const make = (root) =>
      new Function(
        "window",
        "Proxy",
        "Reflect",
        `${extractFunctions(RUNTIME, ["approvefyCssAttrValue", "approvefyFindScopedId", "approvefyCreateInstanceContext"])}
         var APPROVEFY_PAGE_LEVEL_IDS = { MainContent: true, 'customer-approval-theme-style': true, 'customer-approval-google-font': true };
         var APPROVEFY_PAGE_LEVEL_SELECTOR = ${runtimeSrc.match(/var APPROVEFY_PAGE_LEVEL_SELECTOR =\s*(\/.+\/);/)[1]};
         return approvefyCreateInstanceContext;`,
      )(Object.assign(fakeWindow, { document: page.doc }), Proxy, Reflect)(root);
    return { ...page, b1, b2, fakeWindow, make };
  }

  test("each instance only sees its own block", () => {
    const { b1, b2, make } = setup();
    const ctx2 = make(b2);
    const d = ctx2.document;
    assert.equal(d.querySelector("[data-approvefy-registration-block]"), b2);
    assert.equal(d.querySelector("[data-approvefy-registration-block]").getAttribute("data-approvefy-form-id-setting"), "form_b");
    assert.equal(d.getElementById("btn-text"), b2.querySelector('[id="btn-text"]'));
    assert.notEqual(d.getElementById("btn-text"), b1.querySelector('[id="btn-text"]'));
    assert.deepEqual(d.querySelectorAll("[data-approvefy-submit]"), b2.querySelectorAll("[data-approvefy-submit]"));
    assert.equal(d.querySelector("[data-approvefy-liquid-form]"), b2.querySelector("form"));
  });

  test("page landmarks and shared resources still resolve page-wide", () => {
    const { main, body, make, b2 } = setup();
    const d = make(b2).document;
    assert.equal(d.getElementById("MainContent"), main);
    assert.equal(d.querySelector("main"), main);
    assert.equal(d.body, body, "non-overridden properties pass through");
    assert.equal(d.createElement("div").tagName, "DIV", "methods are bound to the real document");
  });

  test("dispose cleanups remove document and window listeners", () => {
    const { doc, fakeWindow, make, b1 } = setup();
    const ctx = make(b1);
    const onVis = () => {};
    const onShow = () => {};
    ctx.document.addEventListener("visibilitychange", onVis);
    ctx.listenWindow("pageshow", onShow);
    assert.equal(doc.count("visibilitychange"), 1);
    assert.equal(fakeWindow.count("pageshow"), 1);
    ctx.cleanups.splice(0).forEach((fn) => fn());
    assert.equal(doc.count("visibilitychange"), 0);
    assert.equal(fakeWindow.count("pageshow"), 0);
  });

  test("resetRenderListeners prevents document/window listener accumulation across re-renders", () => {
    const { doc, fakeWindow, make, b1 } = setup();
    const ctx = make(b1);
    ctx.document.addEventListener("visibilitychange", () => {});
    let customCleaned = 0;

    for (let render = 0; render < 4; render++) {
      ctx.resetRenderListeners();
      ctx.listenRenderDocument("click", () => {});
      ctx.listenRenderDocument("keydown", () => {});
      ctx.listenRenderWindow("resize", () => {});
      ctx.addRenderCleanup(() => {
        customCleaned += 1;
      });
      assert.equal(doc.count("click"), 1, "per-render document click listener must not accumulate");
      assert.equal(doc.count("keydown"), 1, "per-render document keydown listener must not accumulate");
      assert.equal(fakeWindow.count("resize"), 1, "per-render window resize listener must not accumulate");
      assert.equal(doc.count("visibilitychange"), 1, "instance-level listener stays active across re-renders");
    }
    assert.equal(customCleaned, 3);

    ctx.resetRenderListeners();
    assert.equal(doc.count("click"), 0);
    assert.equal(doc.count("keydown"), 0);
    assert.equal(fakeWindow.count("resize"), 0);
    assert.equal(customCleaned, 4);
  });

  test("the page-level instance (no block root) keeps the real document", () => {
    const { doc, make } = setup();
    assert.equal(make(null).document, doc);
  });
});

describe("Shared /config requests", () => {
  function loadFetcher() {
    const calls = [];
    const pending = [];
    const network = (url) => {
      calls.push(url);
      return new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
    };
    const fetchConfig = new Function(
      "fetchConfigNetworkWithTimeout",
      `var approvefyConfigInflight = {};
       ${extractFunctions(RUNTIME, ["approvefyConfigInflightKey", "approvefyCloneConfig", "fetchConfigWithTimeout"])}
       return fetchConfigWithTimeout;`,
    )(network);
    return { calls, pending, fetchConfig };
  }
  const base = "/apps/customer-approval/config?shop=a.myshopify.com&locale=en&formId=form_a";

  test("identical URLs share one request but never one mutable object", async () => {
    const { calls, pending, fetchConfig } = loadFetcher();
    const p1 = fetchConfig(base, { cache: "no-store", credentials: "same-origin" });
    const p2 = fetchConfig(base + "&_t=123", { cache: "no-store", credentials: "same-origin" });
    assert.equal(calls.length, 1);
    pending[0].resolve({ fields: [{ name: "email" }], id: "form_a" });
    const [c1, c2] = await Promise.all([p1, p2]);
    assert.deepEqual(c1, c2);
    assert.notEqual(c1, c2);
    c1.fields.push({ name: "mutated" });
    assert.equal(c2.fields.length, 1);
  });

  test("different form, customer or shop never share a response", () => {
    const { calls, fetchConfig } = loadFetcher();
    fetchConfig(base);
    fetchConfig(base.replace("form_a", "form_b"));
    fetchConfig(base + "&customerShopifyId=1");
    fetchConfig(base + "&customerShopifyId=2");
    fetchConfig(base.replace("a.myshopify.com", "b.myshopify.com"));
    assert.equal(calls.length, 5);
  });

  test("a settled request is not reused; the next call hits the network", async () => {
    const { calls, pending, fetchConfig } = loadFetcher();
    const p1 = fetchConfig(base);
    pending[0].resolve({ ok: 1 });
    await p1;
    fetchConfig(base);
    assert.equal(calls.length, 2);
  });

  test("failed shared request rejects every waiter and is released", async () => {
    const { calls, pending, fetchConfig } = loadFetcher();
    const p1 = fetchConfig(base);
    const p2 = fetchConfig(base);
    pending[0].reject(new Error("HTTP 500"));
    await assert.rejects(p1, /HTTP 500/);
    await assert.rejects(p2, /HTTP 500/);
    fetchConfig(base);
    assert.equal(calls.length, 2);
  });

  test("aborting one block's wait does not cancel another block's request", async () => {
    const { calls, pending, fetchConfig } = loadFetcher();
    const controller = new AbortController();
    const aborted = fetchConfig(base, { signal: controller.signal });
    const other = fetchConfig(base);
    controller.abort();
    await assert.rejects(aborted, (err) => err.name === "AbortError");
    pending[0].resolve({ id: "form_a" });
    assert.deepEqual(await other, { id: "form_a" });
    assert.equal(calls.length, 1);
  });
});

describe("Instance registry lifecycle", () => {
  function loadRegistry({ pathname = "/pages/wholesale", failFor = null } = {}) {
    const blocks = [];
    const page = makePage(blocks);
    const booted = [];
    const fakeWindow = { location: { pathname } };
    const factory = new Function(
      "document",
      "window",
      "bootApprovefyRegistrationRuntime",
      `var approvefyInstances = [];
       var approvefyInstanceSeq = 0;
       ${extractFunctions(RUNTIME, [
         "disposeApprovefyInstance",
         "pruneApprovefyInstances",
         "showApprovefyBlockFallback",
         "bootApprovefyInstance",
         "mountApprovefyRegistrationInstances",
       ])}
       return {
         mount: mountApprovefyRegistrationInstances,
         prune: pruneApprovefyInstances,
         list: function () { return approvefyInstances; },
       };`,
    );
    const registry = factory(page.doc, fakeWindow, (root, suffix, primary) => {
      if (failFor && root === failFor()) throw new Error("boom");
      const inst = { root, suffix, primary, disposed: 0, dispose() { this.disposed++; }, reinit() {} };
      booted.push(inst);
      return inst;
    });
    const addBlock = (formId) => {
      const block = registrationBlock(`b${page.main.children.length + 1}`, formId);
      block.appendChild(el("div", { "data-approvefy-eligibility-fallback": "", hidden: "hidden" }));
      page.main.appendChild(block);
      return block;
    };
    return { ...page, registry, booted, addBlock };
  }

  test("every block gets exactly one instance; only the first is primary", () => {
    const { registry, booted, addBlock } = loadRegistry();
    addBlock("form_a");
    addBlock("form_a");
    addBlock("");
    registry.mount();
    registry.mount();
    assert.equal(booted.length, 3, "re-running mount never double-initializes a block");
    assert.deepEqual(booted.map((i) => i.primary), [true, false, false]);
    assert.equal(new Set(booted.map((i) => i.suffix)).size, 3);
  });

  test("section unload disposes only the blocks inside that section", () => {
    const { registry, booted, addBlock } = loadRegistry();
    const b1 = addBlock("form_a");
    addBlock("form_b");
    registry.mount();
    registry.prune((inst) => !!(inst.root && b1.contains(inst.root)));
    assert.equal(booted[0].disposed, 1);
    assert.equal(booted[1].disposed, 0);
    assert.equal(registry.list().length, 1);
  });

  test("re-rendered (replaced) block disposes the old instance and boots the new one", () => {
    const { registry, booted, addBlock, main } = loadRegistry();
    const b1 = addBlock("form_a");
    registry.mount();
    main.children.splice(main.children.indexOf(b1), 1);
    b1.parentNode = null;
    addBlock("form_a");
    registry.mount();
    assert.equal(booted[0].disposed, 1);
    assert.equal(booted.length, 2);
    assert.equal(registry.list().length, 1);
    assert.equal(registry.list()[0].primary, true, "a new primary is elected once the old one is gone");
  });

  test("/account/register enhances Registration Form blocks in place", () => {
    const { registry, booted, addBlock } = loadRegistry({ pathname: "/en/account/register" });
    const b1 = addBlock("form_a");
    const b2 = addBlock("form_b");
    registry.mount();
    registry.mount();
    assert.equal(booted.length, 2);
    assert.deepEqual(booted.map((i) => i.root), [b1, b2]);
  });

  test("/account/register without a block keeps a single page-level instance", () => {
    const { registry, booted } = loadRegistry({ pathname: "/en/account/register" });
    registry.mount();
    registry.mount();
    assert.equal(booted.length, 1);
    assert.equal(booted[0].root, null);
  });

  test("one failing block shows its own fallback and does not stop the others", () => {
    let bad = null;
    const ctx = loadRegistry({ failFor: () => bad });
    const b1 = ctx.addBlock("form_a");
    bad = ctx.addBlock("form_missing");
    const b3 = ctx.addBlock("form_b");
    const result = ctx.registry.mount();
    assert.deepEqual(result, { booted: 2, failed: 1 });
    assert.deepEqual(ctx.booted.map((i) => i.root), [b1, b3]);
    assert.equal(bad.querySelector("[data-approvefy-eligibility-fallback]").hasAttribute("hidden"), false);
  });
});

describe("Runtime contracts", () => {
  test("per-block runtime closure shadows document and keeps per-form state local", () => {
    assert.match(runtimeSrc, /function bootApprovefyRegistrationRuntime\(instanceRoot, instanceSuffix, isPrimaryInstance\)/);
    assert.match(runtimeSrc, /var document = approvefyInstance\.document;/);
    for (const name of [
      "__approvefyRegistrationFormMounted",
      "__approvefyPreserveResolvedUi",
      "__approvefyFormPlanLockedMessage",
      "__registrationFormSteps",
      "__registrationFormType",
      "__approvefyPendingLocaleFieldRestore",
    ]) {
      assert.doesNotMatch(runtimeSrc, new RegExp(`window\\.${name}\\b`), `${name} must not be page-global`);
    }
    assert.doesNotMatch(runtimeSrc, /window\.addEventListener\(/, "window listeners are tracked per instance");
  });

  test("only the primary instance publishes the page-level config prefetch", () => {
    assert.match(runtimeSrc, /function publishPageConfigPromise\(url, promise\) \{\s*if \(!isPrimaryInstance\) return;/);
    const writes = runtimeSrc.match(/window\.__approvefyConfigPromise\s*=(?!=)/g) || [];
    assert.equal(writes.length, 1, "the publish helper is the only writer");
    assert.match(runtimeSrc, /window\.__approvefyConfigPromise\.then\(approvefyCloneConfig\)/);
  });

  test("shop appearance CSS is one <style> in <head>, rewritten only when it changes", () => {
    const b1 = registrationBlock("b1", "form_a");
    const liquidStyle = el("style", { id: "customer-approval-theme-style", "data-approvefy-liquid-css": "" });
    let css = ".snap{}";
    let writes = 0;
    Object.defineProperty(liquidStyle, "textContent", {
      get: () => css,
      set: (v) => {
        css = v;
        writes++;
      },
    });
    b1.appendChild(liquidStyle);
    const page = makePage([b1]);
    const upsert = new Function("document", `${extractFunctions(RUNTIME, ["upsertPageThemeCss"])}; return upsertPageThemeCss;`)(
      page.doc,
    );
    upsert(".snap{}");
    assert.equal(writes, 0, "identical CSS (second block, same shop) is not rewritten");
    assert.equal(liquidStyle.parentNode, page.head, "moved out of the block so unloading that block keeps the CSS");
    assert.equal(liquidStyle.getAttribute("data-approvefy-appearance-source"), "network");
    upsert(".fresh{}");
    assert.equal(writes, 1);
    assert.equal(page.html.querySelectorAll('[id="customer-approval-theme-style"]').length, 1);
  });

  test("checkout guard only consumes shop/customer-level data from whichever block published the prefetch", () => {
    const guard = read("extensions-src/registration-form/guest-checkout-guard.js");
    const apply = guard.slice(guard.indexOf("function applyGuardConfig"), guard.indexOf("function applyGuardConfig") + 1200);
    assert.doesNotMatch(apply, /data\.(fields|id|formType|formNotFound|storefrontHeading)\b/);
    assert.match(guard, /if \(canUsePrefetch && resolveLoggedInShopifyCustomerId\(\) && prefetchUrl && !prefetchHadCustomerId\)/);
    assert.match(guard, /'&guardOnly=1'/);
    const api = read("app/routes/api.config.tsx");
    const payload = api.slice(api.indexOf("const payload = guardOnly"));
    assert.equal((payload.match(/customerApprovalSettings,/g) || []).length >= 2, true, "guardOnly and full payloads");
    assert.equal((payload.match(/customerAuth: \{/g) || []).length >= 2, true);
  });

  test("Google Font stylesheet is kept when every block asks for the same font", () => {
    const fn = runtimeSrc.slice(runtimeSrc.indexOf("function injectGoogleFontDeferred"));
    assert.match(fn, /if \(existingFontLink && existingFontLink\.getAttribute\('href'\) === href\) return;/);
  });

  test("Liquid ids are unique at render, so boot no longer rescans; JS-rendered markup still dedupes", () => {
    const boot = runtimeSrc.slice(runtimeSrc.indexOf("function bootApprovefyRegistrationRuntime"), runtimeSrc.indexOf("/** Same rules as app/lib/safe-registration-redirect.ts */"));
    assert.doesNotMatch(boot, /approvefyDedupeInstanceIds/);
    assert.equal(runtimeSrc.match(/if \(instanceRoot\) approvefyDedupeInstanceIds\(instanceRoot, instanceSuffix\);/g).length, 1);
  });

  test("dispose removes dropdown panels this block ported to <body>", () => {
    const dispose = runtimeSrc.slice(runtimeSrc.indexOf("dispose: function () {"), runtimeSrc.indexOf("/** Live runtime instances"));
    assert.match(dispose, /querySelectorAll\('\.approvefy-dropdown-ported'\)[\s\S]{0,200}instanceRoot\.contains\(home\.parent\)/);
  });

  test("dispose invalidates pending init and config responses for that block", () => {
    const dispose = runtimeSrc.slice(runtimeSrc.indexOf("dispose: function () {"), runtimeSrc.indexOf("/** Live runtime instances"));
    assert.match(dispose, /approvefyInitSeq\+\+/);
    assert.match(dispose, /localeConfigRequestId\+\+/);
    assert.match(dispose, /approvefyConfigAbort\.abort\(\)/);
    assert.match(dispose, /clearTimeout\(approvefyRevalidateTimer\)/);
    assert.match(dispose, /approvefyInstance\.cleanups\.splice\(0\)/);
    assert.match(runtimeSrc, /htmlLangObserver\.disconnect\(\)/);
  });

  test("section load/unload drive the instance registry; history is wrapped once per page", () => {
    assert.match(runtimeSrc, /'shopify:section:unload', function \(ev\)[\s\S]{0,300}section\.contains\(inst\.root\)/);
    assert.match(runtimeSrc, /'shopify:section:load', function \(ev\)[\s\S]{0,500}mountApprovefyRegistrationInstances\(\)/);
    assert.equal(runtimeSrc.match(/wrapHistory\('pushState'\)/g).length, 1);
    assert.match(runtimeSrc, /approvefyOnHistoryChange\(syncStorefrontLocaleFromEnvironment\)/);
  });

  test("submit, upload and analytics keep the per-instance form id", () => {
    assert.match(runtimeSrc, /var submitFormId =\s*\(config && config\.id && String\(config\.id\)\.trim\(\)\) \|\|\s*\(typeof readEmbedFormId\(\)/);
    assert.match(runtimeSrc, /formConfig\.id && String\(formConfig\.id\)\.trim\(\)/);
    assert.match(runtimeSrc, /approvefyDirectUploadImpl = window\.__approvefyDirectUploadFactory\(approvefyDirectUploadDeps\(\)\)/);
    const upload = read("extensions-src/registration-form/registration-form-upload.js");
    assert.match(upload, /\(config && config\.id && String\(config\.id\)\.trim\(\)\) \|\|\s*\(typeof readEmbedFormId === 'function'/);
    assert.match(runtimeSrc, /block = document\.querySelector\('\[data-approvefy-registration-block\]'\);\s*if \(block && block\.hasAttribute\('data-approvefy-form-id-setting'\)\)/);
  });

  test("compiled storefront asset ships the multi-instance runtime", () => {
    const asset = read("extensions/registration-form/assets/registration-form.js");
    assert.match(runtimeSrc, /__approvefyRuntimeInstance/);
    assert.match(asset, /data-approvefy-scoped-id/);
    assert.match(asset, /shopify:section:unload/);
    const css = read("extensions/registration-form/assets/registration-form.css");
    assert.match(css, /\[data-approvefy-scoped-id="?btn-loading"?\]/);
  });
});
