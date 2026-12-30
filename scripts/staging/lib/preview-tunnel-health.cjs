"use strict";

const dns = require("node:dns").promises;
const fs = require("node:fs");
const path = require("node:path");

const PREVIEW_CLIENT_ID = "d45d785991a477fcd9ce2bdca1d1d691";

function hostnameFromAppUrl(appUrl) {
  const raw = String(appUrl || "").trim();
  if (!raw) return "";
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === "EPERM");
  }
}

function readDevPreviewSession(repoRoot, options = {}) {
  const dir = path.join(repoRoot, ".shopify", "dev");
  if (!fs.existsSync(dir)) return null;
  const requireLivePid = options.requireLivePid !== false;
  const expectedClientId = String(options.clientId || PREVIEW_CLIENT_ID).trim();
  const isAlive = options.isPidAlive || isPidAlive;
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json") && name.includes("staging-dev"));

  let best = null;
  for (const name of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      const clientId = String(parsed?.details?.clientId || "").trim();
      if (expectedClientId && clientId && clientId !== expectedClientId) continue;
      if (requireLivePid && !isAlive(parsed?.pid)) continue;
      const host = hostnameFromAppUrl(parsed?.details?.appUrl || parsed?.details?.localUrl);
      if (!host) continue;
      const updatedAt = Date.parse(parsed?.updatedAt || parsed?.startedAt || "") || 0;
      if (!best || updatedAt >= best.updatedAt) {
        best = {
          host,
          pid: parsed.pid,
          clientId,
          updatedAt,
          file: name,
        };
      }
    } catch {
      /* ignore unreadable session files */
    }
  }
  return best;
}

function readDevPreviewTunnelHost(repoRoot, options = {}) {
  return readDevPreviewSession(repoRoot, options)?.host || "";
}

async function lookupHostname(hostname, lookup = dns.lookup) {
  const host = String(hostname || "").trim().toLowerCase();
  if (!host) return { ok: false, reason: "missing-host" };
  try {
    const result = await lookup(host);
    const address = result && typeof result === "object" ? result.address : "";
    return address ? { ok: true, address } : { ok: false, reason: "empty-address" };
  } catch (error) {
    return {
      ok: false,
      reason: error && error.code ? String(error.code) : "lookup-failed",
    };
  }
}

async function waitForTunnelDns(hostname, options = {}) {
  const timeoutMs = Number(options.timeoutMs || 12 * 60 * 1000);
  const intervalMs = Number(options.intervalMs || 3000);
  const lookup = options.lookup;
  const started = Date.now();
  let last = { ok: false, reason: "not-started" };
  while (Date.now() - started <= timeoutMs) {
    last = await lookupHostname(hostname, lookup);
    if (last.ok) return last;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return last;
}

module.exports = {
  PREVIEW_CLIENT_ID,
  hostnameFromAppUrl,
  isPidAlive,
  readDevPreviewSession,
  readDevPreviewTunnelHost,
  lookupHostname,
  waitForTunnelDns,
};
