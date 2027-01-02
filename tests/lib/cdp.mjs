/** Minimal headless Chromium/Edge driver over the DevTools protocol (Node 22 global WebSocket). */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

export async function startBrowser() {
  const exe = findBrowser();
  if (!exe) throw new Error("No Chromium-based browser found (set CHROME_PATH).");
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-e2e-"));
  const child = spawn(
    exe,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--window-size=1280,900",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const portFile = path.join(userDir, "DevToolsActivePort");
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  const devtoolsPort = fs.readFileSync(portFile, "utf8").split("\n")[0].trim();
  // Edge can open extra pages (e.g. a sync prompt) next to ours; attach to the about:blank tab.
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
    page = targets.find((t) => t.type === "page" && t.url === "about:blank");
    if (!page) await sleep(100);
  }
  if (!page) throw new Error("Browser started without an about:blank page");
  return {
    child,
    userDir,
    wsUrl: page.webSocketDebuggerUrl,
    async close() {
      child.kill();
      await sleep(300);
      try {
        fs.rmSync(userDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        /* Windows may keep Edge profile files locked after headless exit. */
      }
    },
  };
}

export function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of listeners.get(msg.method) || []) fn(msg.params);
    }
  });
  const ready = new Promise((r) => ws.addEventListener("open", r));
  return {
    ready,
    send(method, params = {}) {
      const msgId = ++id;
      ws.send(JSON.stringify({ id: msgId, method, params }));
      return new Promise((resolve, reject) => pending.set(msgId, { resolve, reject }));
    },
    once(method) {
      return new Promise((resolve) => {
        const arr = listeners.get(method) || [];
        const fn = (p) => {
          listeners.set(method, (listeners.get(method) || []).filter((f) => f !== fn));
          resolve(p);
        };
        arr.push(fn);
        listeners.set(method, arr);
      });
    },
    on(method, fn) {
      listeners.set(method, [...(listeners.get(method) || []), fn]);
    },
    close: () => ws.close(),
  };
}

export async function evaluate(cdp, expression) {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "evaluate failed");
      return r.result.value;
    } catch (err) {
      if (!/context|destroyed|navigat|Cannot find/i.test(String(err.message))) throw err;
      await sleep(100);
    }
  }
  throw new Error(`evaluate kept failing: ${expression.slice(0, 80)}`);
}

/** Polls `expression` until it returns a truthy value; returns it, or `null` after `timeoutMs`. */
export async function waitFor(cdp, expression, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = await evaluate(cdp, expression);
    if (value) return value;
    await sleep(50);
  }
  return null;
}
