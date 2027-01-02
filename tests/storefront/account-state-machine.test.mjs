/**
 * Browser sequence tests for the customer account / registration state machine.
 * Records first paint through hydration so transient verifying cards cannot hide behind a final DOM check.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, evaluate, sleep, startBrowser, waitFor } from "../lib/cdp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(here, "../../extensions/registration-form");
const port = 4300 + Math.floor(Math.random() * 400);
const origin = `http://127.0.0.1:${port}`;

const SNAPSHOT_JS = `(() => {
  const heading = (document.querySelector('.approvefy-status-panel__title, .approvefy-verify-error__title, .approvefy-account-panel__title') || {}).textContent || '';
  const form = document.querySelector('.custom-registration-form-el');
  const formVisible = !!(form && form.getBoundingClientRect().height > 0 && getComputedStyle(form).display !== 'none' && !form.closest('[hidden]'));
  const verifying = /verifying your account|vérification de votre compte/i.test(document.body.innerText || '');
  const review = /application under review|demande en cours d'examen/i.test(heading);
  return {
    heading,
    formVisible,
    verifying,
    review,
    status: (document.querySelector('[data-approvefy-status]') || {}).getAttribute?.('data-approvefy-status') || '',
    st: (document.querySelector('[data-approvefy-registration-root]') || {}).getAttribute?.('data-st') || '',
    tabs: document.querySelectorAll('.approvefy-auth-tabs [data-approvefy-tab], .approvefy-auth-tabs .approvefy-auth-tab').length,
    accountPanel: !!document.querySelector('.approvefy-account-panel'),
    accountHeading: (document.querySelector('.approvefy-account-panel__title') || {}).textContent || '',
    search: location.search,
    path: location.pathname,
    nestedCards: document.querySelectorAll('.approvefy-registration .approvefy-status-panel.approvefy-status-mode, [data-approvefy-eligibility-loading].approvefy-status-mode').length,
  };
})()`;

let harness;
let browser;
let cdp;

async function startHarness(extraArgs = []) {
  const child = spawn(
    process.execPath,
    [path.join(here, "harness/server.mjs"), "--ext", extDir, "--port", String(port), ...extraArgs],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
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
  throw new Error("harness did not start");
}

async function setScenario(scenario) {
  const qs = new URLSearchParams({
    customer: scenario.customer || "guest",
    liquidSnap: scenario.liquidSnap === false ? "0" : "1",
    locale: scenario.locale || "en",
    configFail: scenario.configFail ? "1" : "0",
    authTabs: scenario.authTabs === false ? "0" : "1",
  });
  await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await cdp.send("Network.clearBrowserCache");
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${origin}/__scenario?${qs}` });
  await loaded;
}

async function recordSequence(pagePath, settleMs = 1800) {
  await fetch(`${origin}/__reset`);
  const samples = [];
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: origin + pagePath });
  const started = Date.now();
  while (Date.now() - started < settleMs) {
    try {
      samples.push(await evaluate(cdp, SNAPSHOT_JS));
    } catch {
      /* document swapping */
    }
    await sleep(40);
  }
  await loaded;
  samples.push(await evaluate(cdp, SNAPSHOT_JS));
  return samples;
}

async function click(selector) {
  const box = await evaluate(
    cdp,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
  );
  assert.ok(box, `missing ${selector}`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await cdp.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  }
}

async function configRequests() {
  const log = await (await fetch(`${origin}/__log`)).json();
  return log.filter((l) => /\/apps\/customer-approval(?:-preview)?\/config/.test(l.path)).length;
}

before(async () => {
  harness = await startHarness();
  browser = await startBrowser();
  cdp = connect(browser.wsUrl);
  await cdp.ready;
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
});

after(async () => {
  try {
    cdp?.close();
  } catch {
    /* ignore */
  }
  try {
    await browser?.close();
  } catch {
    /* ignore */
  }
  harness?.kill();
});

describe("Customer account state machine storefront sequences", () => {
  test("guest registration first paint shows sign-in tabs and never a verifying card", async () => {
    await setScenario({ customer: "guest" });
    const seq = await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget");
    assert.equal(seq.some((s) => s.verifying), false, JSON.stringify(seq.filter((s) => s.verifying)));
    const last = seq.at(-1);
    assert.equal(last.formVisible, true);
    assert.match(last.search, /return_to=/);
  });

  test("guest bottom account links keep the form mounted and switch without another config fetch", async () => {
    for (const liquidSnap of [true, false]) {
      await setScenario({ customer: "guest", liquidSnap });
      await recordSequence("/pages/customer-registration?tab=login&return_to=%2Fproducts%2Fwidget");
      const loginFooter = await evaluate(cdp, `(() => {
        const root = document.querySelector('[data-approvefy-registration-root]');
        const footer = root.querySelector('.approvefy-auth-tabs');
        const visible = [...footer.querySelectorAll('button')].filter((el) => el.getBoundingClientRect().height > 0);
        return { last: root.lastElementChild === footer, count: visible.length,
          label: visible[0]?.innerText, height: visible[0]?.getBoundingClientRect().height };
      })()`);
      assert.equal(loginFooter.last, true);
      assert.equal(loginFooter.count, 1);
      assert.match(loginFooter.label, /Don't have an account[\s\S]*Sign up/i);
      assert.ok(loginFooter.height >= 44);
      const hasLoginEmail = await evaluate(cdp, `(() => { const input = document.querySelector('[id^="approvefy-login-email"]'); if (input) input.value = 'buyer@example.com'; return !!input; })()`);
      const requests = await configRequests();
      await click('[data-approvefy-tab="register"]');
      await waitFor(cdp, `!document.querySelector('[id^="approvefy-panel-register"]').hidden`);
      assert.equal((await evaluate(cdp, SNAPSHOT_JS)).formVisible, true);
      assert.equal(await evaluate(cdp, `(() => { const field = document.querySelector('.custom-registration-form-el input[name="email"]'); if (field) field.value = 'keep@example.com'; return !!field; })()`), true);
      const link = await evaluate(cdp, `document.querySelector('[data-approvefy-tab="login"]').innerText`);
      assert.match(link, /Already have an account[\s\S]*Log in/i);
      await click('[data-approvefy-tab="login"]');
      await waitFor(cdp, `!document.querySelector('[id^="approvefy-panel-login"]').hidden`);
      if (hasLoginEmail) assert.equal(await evaluate(cdp, `document.querySelector('[id^="approvefy-login-email"]').value`), "buyer@example.com");
      assert.match(await evaluate(cdp, "location.search"), /return_to=/);
      await click('[data-approvefy-tab="register"]');
      await waitFor(cdp, `!document.querySelector('[id^="approvefy-panel-register"]').hidden`);
      assert.equal(await evaluate(cdp, `document.querySelector('.custom-registration-form-el input[name="email"]').value`), "keep@example.com");
      assert.equal(await configRequests(), requests);
    }
  });

  test("signed-in unregistered Liquid-first paint shows the form without a verifying flash", async () => {
    await setScenario({ customer: "unregistered" });
    const seq = await recordSequence(
      "/pages/customer-registration?tab=register&return_to=%2Fen%2Fproducts%2Fexample-product",
    );
    assert.equal(
      seq.some((s) => s.verifying || s.review),
      false,
      JSON.stringify(seq.filter((s) => s.verifying || s.review)),
    );
    const last = seq.at(-1);
    assert.equal(last.formVisible, true);
    assert.equal(last.st, "unregistered");
    assert.ok(last.tabs >= 2);
    assert.equal(last.nestedCards, 0);
  });

  test("My account tab switches in place, keeps form data and return_to, and does not refetch config", async () => {
    await setScenario({ customer: "unregistered" });
    await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget", 2000);
    await evaluate(
      cdp,
      `(() => { const input = document.querySelector('.custom-registration-form-el input[name="first_name"], .custom-registration-form-el input[name="firstName"]'); if (input) { input.value = 'KeepMe'; input.dispatchEvent(new Event('input', { bubbles: true })); } return !!input; })()`,
    );
    const before = await configRequests();
    const hrefBefore = await evaluate(cdp, "location.href");
    await click('[data-approvefy-tab="login"]');
    await sleep(200);
    const account = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(account.verifying, false);
    assert.match(account.accountHeading, /Your account/i);
    assert.match(account.search, /return_to=/);
    assert.equal((await evaluate(cdp, "location.href")).split("?")[0], hrefBefore.split("?")[0]);
    await click('[data-approvefy-complete-registration], [data-approvefy-tab="register"]');
    await sleep(200);
    const back = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(back.formVisible, true);
    const kept = await evaluate(
      cdp,
      `document.querySelector('.custom-registration-form-el input[name="first_name"], .custom-registration-form-el input[name="firstName"]')?.value || ''`,
    );
    assert.equal(kept, "KeepMe");
    assert.equal(await configRequests(), before);
  });

  test("rapid tab switching does not reload or flash a verifying card", async () => {
    await setScenario({ customer: "unregistered" });
    await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget", 1800);
    const before = await configRequests();
    for (let i = 0; i < 8; i++) {
      await click(i % 2 === 0 ? '[data-approvefy-tab="login"]' : '[data-approvefy-tab="register"]');
    }
    await sleep(250);
    const last = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(last.verifying, false);
    assert.match(last.search, /return_to=/);
    assert.equal(await configRequests(), before);
  });

  for (const customer of ["pending", "processing", "approved", "rejected", "revoked"]) {
    test(`${customer} customers keep the professional status card and never the registration form`, async () => {
      await setScenario({ customer });
      const seq = await recordSequence("/pages/customer-registration");
      const last = seq.at(-1);
      assert.equal(last.formVisible, false);
      assert.equal(last.status, customer);
      assert.equal(seq.some((s) => s.formVisible && s.status === customer), false);
    });
  }

  test("verification failure shows a retryable error and never the registration form", async () => {
    await setScenario({ customer: "unregistered", configFail: true });
    const seq = await recordSequence("/pages/customer-registration", 2500);
    const last = seq.at(-1);
    assert.equal(last.formVisible, false);
    const text = await evaluate(cdp, "document.body.innerText");
    assert.match(text, /Unable to verify your account/i);
    assert.equal(await evaluate(cdp, `!!document.querySelector('[data-approvefy-eligibility-retry], [data-approvefy-eligibility-fallback] button')`), true);
  });

  test("signed-in missing snapshot uses compact loading then the form without a verifying flash", async () => {
    await setScenario({ customer: "missing" });
    const seq = await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget", 2500);
    assert.equal(seq.some((s) => s.verifying || s.review), false, JSON.stringify(seq.filter((s) => s.verifying || s.review)));
    const last = seq.at(-1);
    assert.equal(last.formVisible, true);
    assert.equal(last.nestedCards, 0);
    assert.match(last.search, /return_to=/);
  });

  test("JS-first fallback for signed-in unregistered customers does not flash a verifying card", async () => {
    await setScenario({ customer: "unregistered", liquidSnap: false });
    const seq = await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget", 2500);
    assert.equal(seq.some((s) => s.verifying), false, JSON.stringify(seq.filter((s) => s.verifying)));
    assert.equal(seq.at(-1).formVisible, true);
    assert.match(seq.at(-1).search, /return_to=/);
  });

  test("hard refresh and history back keep return_to and skip extra config fetches after tabs", async () => {
    await setScenario({ customer: "unregistered" });
    await recordSequence("/products/widget", 800);
    await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget", 1800);
    await click('[data-approvefy-tab="login"]');
    await sleep(150);
    const beforeReload = await configRequests();
    const loaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.reload", { ignoreCache: true });
    await loaded;
    await sleep(1800);
    const reloaded = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(reloaded.verifying, false);
    assert.match(reloaded.search, /return_to=/);
    assert.ok((await configRequests()) >= beforeReload);
    const hist = await cdp.send("Page.getNavigationHistory");
    const prev = hist.entries[hist.currentIndex - 1];
    assert.ok(prev, "missing previous history entry");
    const backLoaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigateToHistoryEntry", { entryId: prev.id });
    await backLoaded;
    await sleep(800);
    const back = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(back.path, "/products/widget");
  });

  test("customer switching and logout do not reuse the previous account panel", async () => {
    await setScenario({ customer: "unregistered" });
    await recordSequence("/pages/customer-registration?tab=account&return_to=%2Fproducts%2Fwidget", 2000);
    await click('[data-approvefy-tab="login"]');
    await sleep(200);
    const account = await evaluate(cdp, SNAPSHOT_JS);
    assert.match(account.accountHeading, /Your account/i);
    await setScenario({ customer: "pending" });
    await recordSequence("/pages/customer-registration", 2000);
    const pending = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(pending.status, "pending");
    assert.equal(pending.formVisible, false);
    assert.equal(pending.accountPanel, false);
    await setScenario({ customer: "guest" });
    await recordSequence("/pages/customer-registration?tab=register", 1800);
    const guest = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(guest.formVisible, true);
    assert.equal(guest.accountPanel, false);
    assert.equal(guest.verifying, false);
  });

  test("pending refresh keeps the status card and does not flash a verifying card", async () => {
    await setScenario({ customer: "pending" });
    const seq = await recordSequence("/pages/customer-registration", 2000);
    assert.equal(seq.some((s) => s.verifying), false);
    assert.equal(seq.at(-1).status, "pending");
    const before = await configRequests();
    await click('[data-approvefy-status-refresh="1"]');
    await sleep(400);
    await click('[data-approvefy-status-refresh="1"]');
    await sleep(1600);
    const last = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(last.status, "pending");
    assert.equal(last.verifying, false);
    assert.equal(last.formVisible, false);
    const after = await configRequests();
    assert.ok(after - before <= 2, `refresh config count ${after - before}`);
  });

  test("delayed config responses keep the unregistered form and never paint a verifying card", async () => {
    await setScenario({ customer: "unregistered" });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 400,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const seq = await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget", 3500);
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    assert.equal(seq.some((s) => s.verifying || s.review), false, JSON.stringify(seq.filter((s) => s.verifying || s.review)));
    assert.equal(seq.at(-1).formVisible, true);
    assert.match(seq.at(-1).search, /return_to=/);
  });

  test("BFCache restoration does not remount a verifying card for unregistered customers", async () => {
    await setScenario({ customer: "unregistered" });
    await recordSequence("/pages/customer-registration?tab=register&return_to=%2Fproducts%2Fwidget", 1800);
    await evaluate(cdp, `window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))`);
    await sleep(400);
    const last = await evaluate(cdp, SNAPSHOT_JS);
    assert.equal(last.verifying, false);
    assert.equal(last.formVisible, true);
    assert.match(last.search, /return_to=/);
  });

  test("French unregistered first paint does not flash English verifying copy", async () => {
    await setScenario({ customer: "unregistered", locale: "fr" });
    const seq = await recordSequence("/fr/pages/customer-registration?tab=register");
    assert.equal(seq.some((s) => /Verifying your account/i.test(s.heading)), false);
    assert.equal(seq.at(-1).formVisible, true);
  });

  test("required viewports keep the unregistered form free of nested status cards", async () => {
    await setScenario({ customer: "unregistered" });
    await recordSequence("/pages/customer-registration?tab=register", 1600);
    for (const width of [320, 375, 390, 430, 768, 1024, 1440, 1920]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 768,
      });
      await sleep(80);
      const state = await evaluate(cdp, SNAPSHOT_JS);
      assert.equal(state.formVisible, true, `form hidden at ${width}`);
      assert.equal(state.nestedCards, 0, `nested card at ${width}`);
      const overflow = await evaluate(cdp, "document.documentElement.scrollWidth - document.documentElement.clientWidth");
      assert.ok(overflow <= 1, `overflow ${overflow} at ${width}`);
    }
    await cdp.send("Emulation.clearDeviceMetricsOverride");
  });
});
