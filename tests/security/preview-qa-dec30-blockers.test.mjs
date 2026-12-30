import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const tunnel = require("../../scripts/staging/lib/preview-tunnel-health.cjs");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const abuse = await loadTsModule("app/lib/registration-abuse.ts");
const thrown = await loadTsModule("app/lib/unknown-thrown.server.ts", {
  keepServerModules: ["unknown-thrown.server"],
});
const rejection = await loadTsModule("app/lib/app-proxy-rejection.ts");

test("offline token refresh Response 500 is logged as Response, not Unknown error", () => {
  assert.equal(
    thrown.formatUnknownThrown(new Response(undefined, { status: 500, statusText: "Internal Server Error" })),
    "Response 500 Internal Server Error",
  );
  const config = read("app/routes/api.config.tsx");
  const register = read("app/routes/api.register.tsx");
  assert.match(config, /formatUnknownThrown/);
  assert.match(register, /formatUnknownThrown/);
  assert.doesNotMatch(config, /Unknown error/);
  assert.doesNotMatch(register, /Unknown error/);
});

test("appProxyAuthFailure maps refresh 500 to JSON 409 and keeps signature 400", async () => {
  const headers = { "Content-Type": "application/json" };
  const unavailable = rejection.appProxyAuthFailure(
    new Response(undefined, { status: 500, statusText: "Internal Server Error" }),
    {
      unauthorized: { error: "Unauthorized" },
      unavailable: { error: "error_message" },
    },
    headers,
  );
  assert.equal(unavailable.status, 409);
  assert.deepEqual(await unavailable.json(), { error: "error_message" });

  const unauthorized = rejection.appProxyAuthFailure(
    new Response(undefined, { status: 400, statusText: "Bad Request" }),
    {
      unauthorized: { error: "Unauthorized" },
      unavailable: { error: "error_message" },
    },
    headers,
  );
  assert.equal(unauthorized.status, 400);
  assert.deepEqual(await unauthorized.json(), { error: "Unauthorized" });
});

test("urlencoded and multipart registration bodies parse; JSON is rejected as 415-class error", async () => {
  const urlencoded = new Request("http://local/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "email=buyer%40synthetic.test&firstName=Pat",
  });
  const parsed = await abuse.parseRegistrationFormData(urlencoded, 1024 * 1024);
  assert.equal(parsed.get("email"), "buyer@synthetic.test");

  const jsonReq = new Request("http://local/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "buyer@synthetic.test" }),
  });
  await assert.rejects(
    () => abuse.parseRegistrationFormData(jsonReq, 1024 * 1024),
    (error) => error instanceof abuse.RegistrationContentTypeError && error.status === 415,
  );
});

test("register route returns JSON for proxy auth and content-type failures", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /appProxyAuthFailure/);
  assert.match(src, /RegistrationContentTypeError/);
  assert.match(src, /status: 415/);
  assert.match(src, /application\/json/);
});

test("local preview runner waits for tunnel DNS and warns that hosted preview needs clean", () => {
  const runner = read("scripts/staging/run-shopify-dev-isolated.cjs");
  assert.match(runner, /waitForTunnelDns/);
  assert.match(runner, /requireLivePid: true/);
  assert.match(runner, /invalid_grant/);
  assert.match(runner, /shopify app dev clean --config=staging-dev/);
  assert.match(runner, /Tunnel hostname does not resolve|tunnel hostname does not resolve/);
  assert.match(runner, /Keep this preview running/);
  assert.doesNotMatch(runner, /Restart isolated preview\. Embedded admin/);
  assert.equal(
    tunnel.hostnameFromAppUrl("https://requests-antonio-accordingly-convicted.trycloudflare.com"),
    "requests-antonio-accordingly-convicted.trycloudflare.com",
  );
});

test("tunnel host reader ignores stale, dead-pid, and production-client session files", () => {
  const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "approvefy-tunnel-"));
  const dir = path.join(tmp, ".shopify", "dev");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "app-dev-shopify (1).app.staging-dev.toml-cbe4.json"),
    JSON.stringify({
      pid: 111,
      updatedAt: "2026-12-07T23:01:53Z",
      details: {
        clientId: "d915bdc3b1b08393f68636970989c5e8",
        appUrl: "https://leaves-stuart-regular-encourage.trycloudflare.com",
      },
    }),
  );
  fs.writeFileSync(
    path.join(dir, "app-dev-shopify.app.staging-dev.toml-cbe4.json"),
    JSON.stringify({
      pid: 222,
      updatedAt: "2026-12-30T10:10:34Z",
      details: {
        clientId: "d45d785991a477fcd9ce2bdca1d1d691",
        appUrl: "https://requests-antonio-accordingly-convicted.trycloudflare.com",
      },
    }),
  );
  try {
    assert.equal(
      tunnel.readDevPreviewTunnelHost(tmp, {
        requireLivePid: true,
        isPidAlive: (pid) => Number(pid) === 222,
      }),
      "requests-antonio-accordingly-convicted.trycloudflare.com",
    );
    assert.equal(
      tunnel.readDevPreviewTunnelHost(tmp, {
        requireLivePid: true,
        isPidAlive: () => false,
      }),
      "",
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("tunnel DNS helper reports NXDOMAIN without throwing", async () => {
  const result = await tunnel.lookupHostname("missing.trycloudflare.com", async () => {
    const error = new Error("getaddrinfo ENOTFOUND");
    error.code = "ENOTFOUND";
    throw error;
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "ENOTFOUND");
});

test("tunnel DNS helper includes DoH fallback for Quick Tunnel publication lag", () => {
  const src = read("scripts/staging/lib/preview-tunnel-health.cjs");
  assert.match(src, /cloudflare-dns.com\/dns-query/);
  assert.equal(typeof tunnel.lookupHostnameDoH, "function");
});
