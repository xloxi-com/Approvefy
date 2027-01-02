/**
 * Storefront end-to-end regression + performance run for the `registration-form` theme app extension.
 *
 * Starts the local harness (real extension Liquid, mocked App Proxy — no store, app server or database),
 * drives a local headless Edge/Chrome over the DevTools protocol, checks checkout-guard / sign-in-redirect /
 * registration-form behaviour, and records request counts, bytes and timings.
 *
 * Usage: node tests/storefront/e2e.mjs [--ext <extensionDir>] [--runs 3] [--json out.json] [--no-throttle]
 * Exit code 1 when a behaviour assertion fails.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { connect, evaluate, sleep, startBrowser, waitFor } from "../lib/cdp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}
const extDir = path.resolve(arg("--ext", path.join(here, "../../extensions/registration-form")));
const runs = Number(arg("--runs", "3"));
const jsonOut = arg("--json", "");
const throttle = !process.argv.includes("--no-throttle");
const port = Number(arg("--port", String(4200 + Math.floor(Math.random() * 600))));
const origin = `http://127.0.0.1:${port}`;

async function startHarness() {
  const child = spawn(process.execPath, [path.join(here, "harness/server.mjs"), "--ext", extDir, "--port", String(port)], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let errOut = "";
  child.stderr.on("data", (d) => (errOut += d));
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${origin}/__reset`);
      if (r.ok) return child;
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  child.kill();
  throw new Error(`harness did not start: ${errOut}`);
}

async function setScenario(cdp, scenario) {
  const qs = new URLSearchParams({
    customer: scenario.customer || "guest",
    design: scenario.design ? "1" : "0",
    formOff: scenario.formOff ? "1" : "0",
    embedOff: scenario.embedOff ? "1" : "0",
    countryField: scenario.countryField ? "1" : "0",
    liquidSnap: scenario.liquidSnap ? "1" : "0",
    locale: scenario.locale || "en",
    registerBlock: scenario.registerBlock ? "1" : "0",
    configFail: scenario.configFail ? "1" : "0",
    keepNativeRegister: scenario.keepNativeRegister ? "1" : "0",
    authTabs: scenario.authTabs === false ? "0" : "1",
    submitRetry: scenario.submitRetry ? "1" : "0",
    guard: scenario.guard ? "1" : "0",
    guardDest: scenario.guardDest || "/pages/customer-registration",
  });
  await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await cdp.send("Network.clearBrowserCache");
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${origin}/__scenario?${qs}` });
  await loaded;
}

async function load(cdp, pagePath, settleMs) {
  await fetch(`${origin}/__reset`);
  const before = await cdp.send("Performance.getMetrics");
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: origin + pagePath });
  await loaded;
  await sleep(settleMs);
  const after = await cdp.send("Performance.getMetrics");
  const metric = (m, name) => m.metrics.find((x) => x.name === name)?.value || 0;
  const perf = await evaluate(
    cdp,
    `(() => {
      const nav = performance.getEntriesByType('navigation')[0] || {};
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const res = performance.getEntriesByType('resource').map(e => ({
        host: new URL(e.name).host, path: new URL(e.name).pathname, query: new URL(e.name).search, type: e.initiatorType,
        transfer: e.transferSize, encoded: e.encodedBodySize, decoded: e.decodedBodySize,
        start: Math.round(e.startTime), end: Math.round(e.responseEnd)
      }));
      const panel = document.querySelector('.approvefy-status-panel, [data-approvefy-status-mode="1"]');
      const heading = document.querySelector('.approvefy-status-panel__title');
      return { dcl: Math.round(nav.domContentLoadedEventEnd || 0), load: Math.round(nav.loadEventEnd || 0),
        fcp: fcp ? Math.round(fcp.startTime) : null, marks: (window.__harness && window.__harness.marks) || {}, res,
        cls: Number((window.__approvefyCls || 0).toFixed(4)),
        layoutShifts: window.__approvefyClsEntries || [],
        statusPaintMs: panel ? Math.round(panel.getBoundingClientRect().height > 0 ? (window.__approvefyStatusPaintMs || 0) : 0) : null,
        statusHeading: heading ? heading.textContent : null };
    })()`,
  );
  const log = await (await fetch(`${origin}/__log`)).json();
  perf.serverLog = log.filter((l) => l.path !== pagePath);
  perf.scriptMs = Math.round((metric(after, "ScriptDuration") - metric(before, "ScriptDuration")) * 1000);
  perf.taskMs = Math.round((metric(after, "TaskDuration") - metric(before, "TaskDuration")) * 1000);
  return perf;
}

/** Per-document lifecycle and request events, filled by listeners registered once in main(). */
const docEvents = [];

/**
 * Opens a native account page from a previous storefront page and reports, for that document only,
 * whether it painted and what it requested before the browser left it, plus the Back behaviour.
 */
async function exerciseAccountEntry(cdp, sc) {
  const home = sc.path.startsWith("/fr/") ? "/fr/" : "/";
  let loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: origin + home });
  await loaded;
  await fetch(`${origin}/__reset`);
  docEvents.length = 0;
  await cdp.send("Page.navigate", { url: origin + sc.path });
  await sleep(2500);
  const entryDoc = docEvents.find(
    (e) => e.k === "req" && e.type === "Document" && new URL(e.url).pathname === sc.path,
  );
  const painted = docEvents.some(
    (e) => e.k === "life" && e.loaderId === entryDoc?.loaderId && /^first(Contentful)?Paint$/.test(e.name),
  );
  const log = await (await fetch(`${origin}/__log`)).json();
  const entryIdx = log.findIndex((l) => l.path.startsWith(sc.path));
  const nextDocIdx = log.findIndex((l, i) => i > entryIdx && /^\/(?:(?:fr|de)\/)?pages\//.test(l.path));
  const servedWhileOnEntry = log.slice(entryIdx + 1, nextDocIdx === -1 ? log.length : nextDocIdx);
  const finalPath = await evaluate(cdp, "location.pathname");
  const history = await cdp.send("Page.getNavigationHistory");
  const pathnames = history.entries.map((e) => new URL(e.url).pathname);
  const homeIdx = pathnames.lastIndexOf(home);
  const inHistory = pathnames.slice(homeIdx + 1).some((pathname) => pathname === sc.path);
  let backPath = null;
  if (history.currentIndex > 0) {
    loaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigateToHistoryEntry", { entryId: history.entries[history.currentIndex - 1].id });
    await Promise.race([loaded, sleep(3000)]);
    await sleep(800);
    backPath = await evaluate(cdp, "location.pathname");
  }
  return {
    painted,
    finalPath,
    inHistory,
    backPath,
    configServed: servedWhileOnEntry.filter((l) => /\/apps\/customer-approval(?:-preview)?\/config/.test(l.path)).length,
    cartServed: servedWhileOnEntry.filter((l) => l.path.startsWith("/cart.js")).length,
  };
}

async function clickSelector(cdp, selector) {
  const box = await evaluate(
    cdp,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
  );
  if (!box) return false;
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await cdp.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  }
  return true;
}

async function exerciseRegistrationRetry(cdp) {
  const fill = (number) => evaluate(cdp, `(() => {
    const form = document.querySelector('.custom-registration-form-el');
    if (!form) return false;
    for (const input of form.querySelectorAll('input:not([type=hidden])')) {
      const name = input.name;
      if (input.type === 'email' || name === 'email') input.value = 'qa@example.com';
      else if (input.type === 'tel' || name === 'phone') input.value = '${number}';
      else if (name === 'firstName' || name === 'first_name') input.value = 'Test';
      else if (name === 'lastName' || name === 'last_name') input.value = 'Customer';
      else continue;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  })()`);
  await fill('2025550141');
  await clickSelector(cdp, '[data-approvefy-submit], #custom-submit-btn');
  const conflict = !!(await waitFor(cdp, `(() => {
    const form = document.querySelector('.custom-registration-form-el');
    return !!form && !form.querySelector('[data-approvefy-submit], #custom-submit-btn')?.disabled &&
      /already registered/i.test(form.textContent);
  })()`, 8000));
  const conflictState = await evaluate(cdp, STATE_JS);
  await fill('2025550142');
  await clickSelector(cdp, '[data-approvefy-submit], #custom-submit-btn');
  const successful = !!(await waitFor(cdp, `!!document.querySelector('.approvefy-status-panel') && !document.querySelector('.custom-registration-form-el')`, 8000));
  // A real hidden -> visible cycle longer than the 2 s revalidation threshold.
  const setVisibility = (state) => evaluate(cdp, `Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${state}' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${state === "hidden"} });
    document.dispatchEvent(new Event('visibilitychange'))`);
  await setVisibility("hidden");
  await sleep(2300);
  await setVisibility("visible");
  await evaluate(cdp, "window.dispatchEvent(new Event('focus'))");
  await sleep(1500);
  const successState = await evaluate(cdp, STATE_JS);
  const requests = (await (await fetch(`${origin}/__log`)).json()).filter((entry) => entry.method === "POST" && /\/apps\/customer-approval(?:-preview)?\/register/.test(entry.path)).length;
  return { conflict, conflictState, successful, successState, requests };
}

const STATE_JS = `(() => ({
  path: location.pathname,
  modal: !!document.getElementById('approvefy-checkout-block-modal'),
  accountHref: (document.getElementById('header-account-link') || {}).getAttribute ? document.getElementById('header-account-link').getAttribute('href') : null,
  formRendered: !!document.querySelector('#custom-registration-form, [id^="custom-registration-form-"]'),
  formPresent: !!document.querySelector('.custom-registration-form-el'),
  formVisible: (() => {
    const form = document.querySelector('.custom-registration-form-el');
    return !!(form && form.getBoundingClientRect().height > 0 && getComputedStyle(form).display !== 'none' && !form.closest('[hidden]'));
  })(),
  statusPanels: document.querySelectorAll('.approvefy-status-panel').length,
  statusName: (document.querySelector('[data-approvefy-status]') || {}).getAttribute ? document.querySelector('[data-approvefy-status]').getAttribute('data-approvefy-status') : null,
  statusHeading: (document.querySelector('.approvefy-status-panel__title') || {}).textContent || '',
  statusBadge: (document.querySelector('.approvefy-status-panel__badge') || {}).textContent || '',
  statusSteps: document.querySelectorAll('.approvefy-status-panel__steps li').length,
  refreshBtn: !!document.querySelector('[data-approvefy-status-refresh]'),
  logoutLink: (document.querySelector('[data-approvefy-status-logout]') || {}).getAttribute ? document.querySelector('[data-approvefy-status-logout]').getAttribute('href') : null,
  refreshLabel: (document.querySelector('[data-approvefy-status-refresh]') || {}).textContent || '',
  panelHeight: Math.round((document.querySelector('.approvefy-status-mode, .approvefy-status-panel') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height),
  eligibilityError: !!document.querySelector('[data-approvefy-eligibility-error], [data-approvefy-eligibility-fallback]:not([hidden])'),
  formInputs: document.querySelectorAll('#custom-registration-form input:not([type=hidden]), #custom-registration-form select, #custom-registration-form textarea, [id^="custom-registration-form-"] input:not([type=hidden]), [id^="custom-registration-form-"] select, [id^="custom-registration-form-"] textarea').length,
  unlabeledInputs: [...document.querySelectorAll('#custom-registration-form .custom-form-field input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), #custom-registration-form .custom-form-field textarea, [id^="custom-registration-form-"] .custom-form-field input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), [id^="custom-registration-form-"] .custom-form-field textarea')]
    .filter((el) => el.getBoundingClientRect().width > 0 && !el.closest('label') && !(el.labels && el.labels.length) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby'))
    .map((el) => el.name || el.type),
  container: !!document.querySelector('#custom-registration-container, [id^="custom-registration-container-"]'),
  visibleCustomForm: (() => {
    const page = document.querySelector('#custom-registration-container');
    const block = document.querySelector('[data-approvefy-registration-block]');
    const visible = (el) => !!(el && el.getBoundingClientRect().height > 40);
    return visible(page) || visible(block);
  })(),
  nativeRegisterVisible: (() => {
    const native = document.querySelector('#MainContent form[action*="/account"], main form[action*="/account"]');
    return !!(native && native.getBoundingClientRect().height > 0);
  })(),
  hiddenRegisterBlock: !!document.querySelector('[data-approvefy-hidden-on-register="1"]'),
  notice: (document.querySelector('.approvefy-embed-required-notice') || {}).textContent || '',
  pendingScreen: !!document.querySelector('.approvefy-pending-notice, .approvefy-success-screen, .approvefy-approved-screen'),
  regScriptRan: !!window.__approvefyRegistrationScriptLoaded,
  guardRan: !!window.__approvefyGuestCheckoutGuardLoaded,
  earlyGuard: !!window.__approvefyEarlyCheckoutGuard,
  signInRedirect: window.__approvefySignInRedirectEnabled,
  liquidRendered: !!document.querySelector('[data-approvefy-liquid-rendered="1"] form[data-approvefy-liquid-form]'),
  authTabs: document.querySelectorAll('.approvefy-auth-tabs').length,
  loginPanelShown: [...document.querySelectorAll('[id^="approvefy-panel-login"]')].some((el) => !el.hidden),
  registerPanelShown: [...document.querySelectorAll('[id^="approvefy-panel-register"]')].some((el) => !el.hidden && el.querySelector('form'))
}))()`;

/** Flags in the visible part of the open dropdown list, and how many of them have loaded. */
const OPEN_LIST_FLAGS_JS = `(() => {
  const list = document.querySelector('.custom-dropdown-panel.open');
  if (!list) return null;
  const lr = list.getBoundingClientRect();
  const imgs = [...list.querySelectorAll('img')].filter((i) => {
    const r = i.getBoundingClientRect();
    return r.width > 0 && r.bottom > lr.top && r.top < lr.bottom;
  });
  return { visible: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length };
})()`;

const COUNTRY_LIST_JS = `(() => {
  const list = document.querySelector('.custom-country-select-list.open');
  if (!list) return { open: false };
  const scroller = [list, ...list.querySelectorAll('*')].find((el) => el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflowY !== 'visible');
  const r = (scroller || list).getBoundingClientRect();
  const items = [...list.querySelectorAll('.custom-country-select-item')].filter((i) => i.getAttribute('data-filter-hidden') !== 'true');
  const active = list.querySelector('.custom-country-select-item.active');
  const ar = active && active.getBoundingClientRect();
  return {
    open: true,
    items: items.length,
    scrollTop: scroller ? Math.round(scroller.scrollTop) : null,
    maxScrollTop: scroller ? Math.round(scroller.scrollHeight - scroller.clientHeight) : null,
    activeValue: active ? active.dataset.value : null,
    activeVisible: !!ar && ar.top >= r.top - 1 && ar.bottom <= r.bottom + 1,
    center: { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 120) },
    firstVisible: (items.find((i) => i.getBoundingClientRect().bottom > r.top + 2) || {}).dataset?.value || null,
    pageScrollY: Math.round(window.scrollY),
  };
})()`;

/** Opens the country select, scrolls inside the list, searches and picks a country (real mouse/keyboard input). */
async function exerciseCountryDropdown(cdp) {
  const flags = () => evaluate(cdp, OPEN_LIST_FLAGS_JS);
  const listState = () => evaluate(cdp, COUNTRY_LIST_JS);
  if (!(await clickSelector(cdp, ".custom-country-select-trigger"))) return { error: "no country trigger" };
  await sleep(1500);
  const opened = await listState();
  const openFlags = await flags();
  const scrolls = [];
  // The list opens at the selected country, so wheel towards whichever end has more room.
  const direction = opened.open && opened.scrollTop > opened.maxScrollTop / 2 ? -1 : 1;
  for (let i = 0; i < 2 && opened.open; i++) {
    const before = await listState();
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: before.center.x, y: before.center.y, deltaX: 0, deltaY: 1200 * direction });
    await sleep(1500);
    scrolls.push({ ...(await listState()), flags: await flags() });
  }
  const search = await evaluate(
    cdp,
    `(() => { const s = document.querySelector('.custom-country-select-list.open .custom-country-select-search'); if (!s) return false; s.focus(); return document.activeElement === s; })()`,
  );
  if (search) await cdp.send("Input.insertText", { text: "germ" });
  await sleep(800);
  const searched = await listState();
  const picked = await clickSelector(cdp, '.custom-country-select-list.open .custom-country-select-item[data-value="DE"]');
  await sleep(800);
  const selection = await evaluate(
    cdp,
    `(() => { const dd = document.querySelector('.custom-country-select-dropdown'); return {
      value: (dd.querySelector('input[type=hidden]') || {}).value,
      text: (dd.querySelector('.custom-country-select-trigger-text') || {}).textContent,
      open: !!document.querySelector('.custom-country-select-list.open') }; })()`,
  );
  return { opened, openFlags, direction, scrolls, searchFocused: search, searched, picked, selection };
}

const SCENARIOS = [
  { name: "home / guest", customer: "guest", path: "/" },
  { name: "home / approved", customer: "approved", path: "/" },
  { name: "home / pending", customer: "pending", path: "/" },
  { name: "product buy-it-now / guest", customer: "guest", path: "/products/widget", click: "#buy-it-now" },
  { name: "product buy-it-now / pending", customer: "pending", path: "/products/widget", click: "#buy-it-now" },
  { name: "product add-to-cart / guest", customer: "guest", path: "/products/widget", click: "#add-to-cart" },
  { name: "cart checkout / guest", customer: "guest", path: "/cart", click: "#checkout-button" },
  { name: "cart checkout / pending", customer: "pending", path: "/cart", click: "#checkout-button" },
  { name: "cart checkout / approved", customer: "approved", path: "/cart", click: "#checkout-button" },
  { name: "registration page / guest", customer: "guest", path: "/pages/customer-registration" },
  { name: "registration page / pending", customer: "pending", path: "/pages/customer-registration" },
  { name: "liquid-first status / guest", customer: "guest", path: "/pages/customer-registration", liquidSnap: true },
  { name: "liquid-first status / unregistered", customer: "unregistered", path: "/pages/customer-registration", liquidSnap: true },
  { name: "liquid-first status / pending", customer: "pending", path: "/pages/customer-registration", liquidSnap: true },
  { name: "liquid-first status / processing", customer: "processing", path: "/pages/customer-registration", liquidSnap: true },
  { name: "liquid-first status / approved", customer: "approved", path: "/pages/customer-registration", liquidSnap: true },
  { name: "liquid-first status / rejected", customer: "rejected", path: "/pages/customer-registration", liquidSnap: true },
  { name: "liquid-first status / revoked", customer: "revoked", path: "/pages/customer-registration", liquidSnap: true },
  { name: "liquid-first status / verification error", customer: "unregistered", path: "/pages/customer-registration", liquidSnap: true, configFail: true },
  { name: "liquid-first status / pending FR", customer: "pending", path: "/fr/pages/customer-registration", liquidSnap: true, locale: "fr" },
  { name: "liquid-first status refresh / pending", customer: "pending", path: "/pages/customer-registration", liquidSnap: true, click: "[data-approvefy-status-refresh]" },
  { name: "registration page reload / guest", customer: "guest", path: "/pages/customer-registration", reload: true },
  {
    name: "registration page phone country select / guest",
    customer: "guest",
    path: "/pages/customer-registration",
    click: "select.custom-phone-country-select, select[data-approvefy-phone-country]",
    dropdown: true,
  },
  {
    name: "registration page country dropdown / guest",
    customer: "guest",
    path: "/pages/customer-registration?tab=register",
    countryField: true,
    country: true,
  },
  {
    name: "liquid-first registration tabs / guest",
    customer: "guest",
    path: "/pages/customer-registration",
    liquidSnap: true,
    click: '[data-approvefy-tab="register"]',
  },
  {
    name: "liquid-first registration ?tab=login / guest",
    customer: "guest",
    path: "/pages/customer-registration?tab=login",
    liquidSnap: true,
  },
  {
    name: "liquid-first registration tabs off / guest",
    customer: "guest",
    path: "/pages/customer-registration",
    liquidSnap: true,
    authTabs: false,
  },
  { name: "liquid-first registration retry / guest", customer: "guest", path: "/pages/customer-registration?tab=register", liquidSnap: true, submitRetry: true },
  { name: "block on custom page / guest", customer: "guest", path: "/pages/wholesale" },
  { name: "block on custom page / approved", customer: "approved", path: "/pages/wholesale" },
  { name: "block on custom page / form disabled", customer: "guest", path: "/pages/wholesale", formOff: true },
  { name: "block on custom page / theme editor", customer: "guest", path: "/pages/wholesale", design: true },
  { name: "account register / guest", customer: "guest", path: "/account/register", keepNativeRegister: true },
  { name: "account register with block / guest", customer: "guest", path: "/account/register", registerBlock: true, keepNativeRegister: true },
  { name: "account register with block liquid-first / guest", customer: "guest", path: "/account/register", registerBlock: true, liquidSnap: true, keepNativeRegister: true },
  { name: "account register native fallback / guest", customer: "guest", path: "/account/register", configFail: true },
  { name: "registration page / form disabled", customer: "guest", path: "/pages/customer-registration", formOff: true },
  // The block polls for the embed for ~2 s of timers, which 4x CPU throttling stretches past the settle time.
  {
    name: "registration page / embed disabled",
    customer: "guest",
    path: "/pages/customer-registration",
    embedOff: true,
    waitFor: "!!document.querySelector('.approvefy-embed-required-notice')",
  },
  { name: "home / theme editor", customer: "guest", path: "/", design: true },
  { name: "registration page / theme editor", customer: "guest", path: "/pages/customer-registration", design: true },
  // Native register page with the Admin-synced checkout_guard snapshot (entry: per-document checks).
  { name: "register redirect / guest, synced", entry: true, customer: "guest", guard: true, path: "/account/register" },
  { name: "register redirect / guest, locale", entry: true, customer: "guest", guard: true, path: "/fr/account/register" },
  {
    name: "register redirect / custom destination",
    entry: true,
    customer: "guest",
    guard: true,
    guardDest: "/pages/wholesale",
    path: "/account/register",
  },
  { name: "register redirect / guest, no snapshot", entry: true, customer: "guest", path: "/account/register" },
  { name: "register redirect / approved", entry: true, customer: "approved", guard: true, path: "/account/register" },
  { name: "register redirect / embed disabled", entry: true, customer: "guest", guard: true, embedOff: true, path: "/account/register" },
  { name: "register redirect / theme editor", entry: true, customer: "guest", guard: true, design: true, path: "/account/register" },
];

/** Security-critical expectations that must hold for every build. */
const EXPECT = {
  "product buy-it-now / guest": (s) => s.after.modal && s.after.path === "/products/widget",
  "product buy-it-now / pending": (s) => s.after.modal && s.after.path === "/products/widget",
  "product add-to-cart / guest": (s) => !s.after.modal && s.after.path === "/cart",
  "cart checkout / guest": (s) => s.after.modal && s.after.path === "/cart",
  "cart checkout / pending": (s) => s.after.modal && s.after.path === "/cart",
  "cart checkout / approved": (s) => !s.after.modal && s.after.path === "/checkout",
  "home / guest": (s) =>
    (s.state.accountHref === "/pages/customer-registration" ||
      s.state.accountHref === "/pages/customer-registration?tab=login") &&
    s.state.guardRan,
  "home / approved": (s) => s.state.accountHref === "/account" && s.state.guardRan,
  "registration page / guest": (s, e) =>
    s.state.formRendered && s.state.formInputs > 0 && s.state.unlabeledInputs.length === 0 && e.flagRequests <= 2,
  "registration page / pending": (s) =>
    s.state.statusPanels === 1 && !s.state.formPresent,
  "liquid-first status / guest": (s) =>
    s.state.formPresent && s.state.statusPanels === 0 && !s.state.statusHeading,
  "liquid-first status / unregistered": (s) =>
    s.state.formVisible && !/verif/i.test(s.state.statusHeading) && s.state.statusName !== "pending" && s.state.statusName !== "approved" && s.state.statusName !== "rejected",
  "liquid-first status / pending": (s) =>
    s.state.statusPanels === 1 && !s.state.formPresent && s.state.statusName === "pending" &&
    /under review/i.test(s.state.statusBadge) && s.state.statusSteps === 3 && s.state.refreshBtn &&
    s.state.logoutLink === "/account/logout" && s.state.panelHeight > 80,
  "liquid-first status / processing": (s) =>
    s.state.statusPanels === 1 && !s.state.formPresent && s.state.statusName === "processing" && s.state.statusSteps === 3,
  "liquid-first status / approved": (s) =>
    s.state.statusPanels === 1 && !s.state.formPresent && s.state.statusName === "approved" && /approved/i.test(s.state.statusBadge),
  "liquid-first status / rejected": (s) =>
    s.state.statusPanels === 1 && !s.state.formPresent && s.state.statusName === "rejected" && /rejected/i.test(s.state.statusBadge),
  "liquid-first status / revoked": (s) =>
    s.state.statusPanels === 1 && !s.state.formPresent && s.state.statusName === "revoked" && /revoked/i.test(s.state.statusBadge),
  "liquid-first status / verification error": (s) =>
    !s.state.formVisible && s.state.eligibilityError && !/application under review/i.test(s.state.statusHeading) && s.state.statusPanels === 0,
  "liquid-first status / pending FR": (s) =>
    s.state.statusPanels === 1 && /examen/i.test(s.state.statusBadge) && /Actualiser|statut/i.test(s.state.refreshLabel),
  "liquid-first status refresh / pending": (s) =>
    s.state.statusPanels === 1 && s.after && s.after.statusPanels === 1 && s.after.statusName === "pending",
  // Flag images in closed dropdown lists are lazy; opening a list must still show bundled local flags.
  "registration page phone dropdown / guest": (s) =>
    !!s.dropdown && s.dropdown.visible > 0 && s.dropdown.loaded === s.dropdown.visible,
  // The list opens on the selected country; scrolling inside it keeps it open, moves the list (not the
  // page) and loads newly visible flags.
  "registration page country dropdown / guest": (s, e) => {
    const c = s.country;
    if (!c || !c.opened || !c.opened.open || c.opened.items < 100) return false;
    if (c.opened.activeValue && !c.opened.activeVisible) return false;
    if (c.openFlags.visible === 0 || c.openFlags.loaded !== c.openFlags.visible) return false;
    let top = c.opened.scrollTop;
    for (const step of c.scrolls) {
      if (!step.open || !((step.scrollTop - top) * c.direction > 0) || step.pageScrollY !== c.opened.pageScrollY) return false;
      if (step.flags.visible === 0 || step.flags.loaded !== step.flags.visible) return false;
      top = step.scrollTop;
    }
    return (
      c.scrolls.length === 2 &&
      c.searchFocused && c.searched.items >= 1 && c.searched.items <= 2 &&
      c.selection.value === "DE" && /Germany/.test(c.selection.text) && !c.selection.open &&
      e.flagRequests < c.opened.items / 2
    );
  },
  "registration page reload / guest": (s, e) => s.state.formRendered && e.configRequests <= 3,
  // Log in / Sign up setting must also apply when the form is painted from the Liquid snapshot.
  "liquid-first registration tabs / guest": (s) =>
    s.state.liquidRendered && s.state.authTabs === 1 && s.state.loginPanelShown && !s.state.registerPanelShown &&
    s.after.authTabs === 1 && s.after.registerPanelShown && !s.after.loginPanelShown,
  "liquid-first registration ?tab=login / guest": (s) =>
    s.state.liquidRendered && s.state.authTabs === 1 && s.state.loginPanelShown && !s.state.registerPanelShown,
  "liquid-first registration tabs off / guest": (s) =>
    s.state.liquidRendered && s.state.authTabs === 0 && !s.state.loginPanelShown,
  "liquid-first registration retry / guest": (s) =>
    s.retry.conflict && s.retry.conflictState.formPresent && !s.retry.conflictState.pendingScreen && s.retry.conflictState.statusPanels === 0 &&
    s.retry.successful && !s.retry.successState.formPresent && s.retry.successState.statusPanels === 1 && s.retry.successState.authTabs === 0 && s.retry.requests === 2,
  "block on custom page / guest": (s) => s.state.formRendered && s.state.formInputs > 0,
  "block on custom page / form disabled": (s) => !s.state.regScriptRan && !s.state.formRendered,
  "account register / guest": (s) => s.state.path === "/account/register" && s.state.container && s.state.visibleCustomForm && !s.state.nativeRegisterVisible,
  "account register with block / guest": (s) => s.state.path === "/account/register" && s.state.visibleCustomForm && s.state.container && !s.state.nativeRegisterVisible && !s.state.hiddenRegisterBlock,
  "account register with block liquid-first / guest": (s) => s.state.path === "/account/register" && s.state.visibleCustomForm && s.state.container && !s.state.nativeRegisterVisible && !s.state.hiddenRegisterBlock && s.state.liquidRendered,
  "account register native fallback / guest": (s) => s.state.path === "/account/register" && s.state.nativeRegisterVisible && !s.state.visibleCustomForm,
  // `enable_custom_registration | default: true` turns `false` into `true` in Liquid, so the block's
  // "turn on" notice never shows; the observable contract is only that the form runtime stays off.
  "registration page / form disabled": (s) => !s.state.regScriptRan && !s.state.formRendered,
  "registration page / embed disabled": (s) => /app embed/.test(s.state.notice) && !s.state.regScriptRan,
  // Synced snapshot: the register document never paints or fetches config, and Back skips it.
  "register redirect / guest, synced": ({ entry: e }) =>
    !e.painted && e.finalPath === "/pages/customer-registration" && !e.inHistory && e.backPath === "/" &&
    e.configServed === 0 && e.cartServed === 0,
  "register redirect / guest, locale": ({ entry: e }) =>
    !e.painted && e.finalPath === "/fr/pages/customer-registration" && !e.inHistory && e.backPath === "/fr/" &&
    e.configServed === 0,
  "register redirect / custom destination": ({ entry: e }) =>
    !e.painted && e.finalPath === "/pages/wholesale" && !e.inHistory && e.backPath === "/" && e.configServed === 0,
  // Without a snapshot the runtime guard still redirects (after paint), and no longer traps Back.
  "register redirect / guest, no snapshot": ({ entry: e }) =>
    e.finalPath === "/pages/customer-registration" && !e.inHistory && e.backPath === "/",
  "register redirect / approved": ({ entry: e }) => e.painted && e.finalPath === "/account/register",
  "register redirect / embed disabled": ({ entry: e }) => e.painted && e.finalPath === "/account/register",
  "register redirect / theme editor": ({ entry: e }) => e.painted && e.finalPath === "/account/register",
};

function summarizeRequests(perf) {
  const ext = perf.res.filter((r) => r.path.startsWith("/ext-assets/"));
  const js = ext.filter((r) => r.path.endsWith(".js"));
  const css = ext.filter((r) => r.path.endsWith(".css"));
  const config = perf.serverLog.filter((l) => /\/apps\/customer-approval(?:-preview)?\/config/.test(l.path));
  const cart = perf.serverLog.filter((l) => l.path.startsWith("/cart.js"));
  return {
    requests: perf.res.length,
    extJs: js.map((r) => r.path.replace("/ext-assets/", "")),
    extJsTransfer: js.reduce((a, r) => a + r.transfer, 0),
    extJsDecoded: js.reduce((a, r) => a + r.decoded, 0),
    extCssTransfer: css.reduce((a, r) => a + r.transfer, 0),
    totalTransfer: perf.res.reduce((a, r) => a + r.transfer, 0),
    configRequests: config.length,
    configUrls: config.map((c) => c.path.replace(/^\/apps\/customer-approval\/config\?shop=[^&]+/, "")),
    cartRequests: cart.length,
    flagRequests: perf.res.filter((r) => /approvefy-flag-[a-z]{2}\.svg/.test(r.path || "")).length,
    serverLog: perf.serverLog,
    dcl: perf.dcl,
    load: perf.load,
    fcp: perf.fcp,
    cls: perf.cls ?? 0,
    layoutShifts: perf.layoutShifts || [],
    statusPaintMs: perf.statusPaintMs ?? null,
    formRendered: perf.marks.formRendered ?? null,
    scriptMs: perf.scriptMs,
    taskMs: perf.taskMs,
  };
}

const median = (xs) => {
  const v = xs.filter((x) => typeof x === "number").sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
};

async function main() {
  const harness = await startHarness();
  const browser = await startBrowser();
  const cdp = connect(browser.wsUrl);
  await cdp.ready;
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      window.__approvefyCls = 0;
      window.__approvefyClsEntries = [];
      window.__approvefyStatusPaintMs = null;
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.hadRecentInput) continue;
            window.__approvefyCls += entry.value;
            window.__approvefyClsEntries.push({ value: Number(entry.value.toFixed(4)), start: Math.round(entry.startTime) });
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {}
      const mark = () => {
        if (window.__approvefyStatusPaintMs != null) return;
        const panel = document.querySelector('.approvefy-status-panel__steps, .approvefy-status-panel__title');
        if (panel) window.__approvefyStatusPaintMs = Math.round(performance.now());
      };
      document.addEventListener('DOMContentLoaded', mark);
      new MutationObserver(mark).observe(document.documentElement, { childList: true, subtree: true });
    })();`,
  });
  await cdp.send("Page.setLifecycleEventsEnabled", { enabled: true });
  cdp.on("Page.lifecycleEvent", (p) => docEvents.push({ k: "life", name: p.name, loaderId: p.loaderId }));
  cdp.on("Network.requestWillBeSent", (p) =>
    docEvents.push({ k: "req", url: p.request.url, type: p.type, loaderId: p.loaderId }),
  );

  const results = [];
  let failures = 0;
  try {
    const only = arg("--only", "");
    for (const sc of SCENARIOS.filter((s) => !only || s.name.includes(only))) {
      if (sc.entry) {
        await setScenario(cdp, sc);
        const behaviour = { entry: await exerciseAccountEntry(cdp, sc) };
        const pass = !!EXPECT[sc.name](behaviour);
        if (!pass) failures++;
        results.push({ name: sc.name, behaviour, pass });
        const e = behaviour.entry;
        console.log(
          `${pass ? "PASS" : "FAIL"}  ${sc.name.padEnd(40)} painted=${e.painted} final=${e.finalPath} ` +
            `inHistory=${e.inHistory} back=${e.backPath} config=${e.configServed} cart=${e.cartServed}`,
        );
        continue;
      }
      const samples = [];
      let behaviour = null;
      for (let i = 0; i < runs; i++) {
        await setScenario(cdp, sc);
        if (throttle) {
          await cdp.send("Network.emulateNetworkConditions", {
            offline: false,
            latency: 150,
            downloadThroughput: (1.6 * 1024 * 1024) / 8,
            uploadThroughput: (750 * 1024) / 8,
          });
          await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        }
        if (sc.reload) await load(cdp, sc.path, 1500);
        const perf = await load(cdp, sc.path, 5000);
        if (throttle) {
          await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
          await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        }
        samples.push(summarizeRequests(perf));
        if (i === 0) {
          if (sc.waitFor) await waitFor(cdp, sc.waitFor, 15000);
          const state = await evaluate(cdp, STATE_JS);
          let after = null;
          let dropdown = null;
          if (sc.click) {
            await clickSelector(cdp, sc.click);
            await sleep(2000);
            after = await evaluate(cdp, STATE_JS);
            if (sc.dropdown) dropdown = await evaluate(cdp, OPEN_LIST_FLAGS_JS);
          }
          const country = sc.country ? await exerciseCountryDropdown(cdp) : null;
          const retry = sc.submitRetry ? await exerciseRegistrationRetry(cdp) : null;
          behaviour = { state, after, dropdown, country, retry };
        }
      }
      const s0 = samples[0];
      const entry = {
        name: sc.name,
        behaviour,
        extJs: s0.extJs,
        configUrls: s0.configUrls,
        serverLog: s0.serverLog,
        requests: median(samples.map((s) => s.requests)),
        configRequests: median(samples.map((s) => s.configRequests)),
        cartRequests: median(samples.map((s) => s.cartRequests)),
        flagRequests: median(samples.map((s) => s.flagRequests)),
        extJsTransfer: median(samples.map((s) => s.extJsTransfer)),
        extJsDecoded: median(samples.map((s) => s.extJsDecoded)),
        extCssTransfer: median(samples.map((s) => s.extCssTransfer)),
        totalTransfer: median(samples.map((s) => s.totalTransfer)),
        fcp: median(samples.map((s) => s.fcp)),
        dcl: median(samples.map((s) => s.dcl)),
        load: median(samples.map((s) => s.load)),
        cls: median(samples.map((s) => s.cls)),
        statusPaintMs: median(samples.map((s) => s.statusPaintMs)),
        formRendered: median(samples.map((s) => s.formRendered)),
        scriptMs: median(samples.map((s) => s.scriptMs)),
      };
      const check = EXPECT[sc.name];
      entry.pass = check ? !!check(behaviour, entry) : null;
      if (entry.pass === false) failures++;
      results.push(entry);
      console.log(
        `${entry.pass === false ? "FAIL" : entry.pass ? "PASS" : "    "}  ${sc.name.padEnd(40)} ` +
          `req=${entry.requests} config=${entry.configRequests} cart=${entry.cartRequests} flags=${entry.flagRequests} ` +
          `extJS=${entry.extJsTransfer}B fcp=${entry.fcp} dcl=${entry.dcl} load=${entry.load} cls=${entry.cls}` +
          (entry.formRendered != null ? ` form=${entry.formRendered}` : "") +
          ` script=${entry.scriptMs}ms`,
      );
    }
  } finally {
    try { cdp.close(); } catch { /* Windows can keep the temp profile locked during teardown. */ }
    try { await browser.close(); } catch { /* ignore cleanup races after assertions complete */ }
    try { harness.kill(); } catch { /* ignore */ }
  }
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ extDir, runs, throttle, results }, null, 2));
  console.log(failures ? `\n${failures} behaviour assertion(s) failed` : "\nAll behaviour assertions passed");
  process.exitCode = failures ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
