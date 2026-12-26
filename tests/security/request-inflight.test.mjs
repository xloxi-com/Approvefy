/**
 * Request-scoped I/O coalescing. Workers must not share in-flight Promises
 * across requests. Node keeps process-local coalescing.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const inflight = await loadTsModule("app/lib/request-inflight.server.ts", {
  keepServerModules: ["request-inflight.server"],
});

test("audited modules no longer keep module-level Promise maps", () => {
  for (const rel of [
    "app/lib/cached-settings.server.ts",
    "app/lib/app-subscription.server.ts",
    "app/lib/offline-admin.server.ts",
    "app/lib/app-install.server.ts",
    "app/lib/theme-setup-status.server.ts",
    "app/lib/storefront-form-snapshot.server.ts",
    "app/lib/shop-meta.server.ts",
    "app/lib/email-v2/branding.server.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /dedupeRequestInflight/);
    assert.doesNotMatch(src, /new Map<string, Promise</);
  }
  assert.match(read("workers/app.ts"), /pendingTasks/);
  assert.match(read("workers/app.ts"), /prisma\.\$disconnect/);
  assert.match(read("app/db.server.ts"), /max: 1/);
});

test("Node coalesces concurrent identical loads and recovers after failure", async () => {
  inflight.setWorkersInflightScopeForTests(false);
  inflight.resetNodeInflightForTests();

  let loads = 0;
  const load = async () => {
    const id = ++loads;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return id;
  };

  const [a, b] = await Promise.all([
    inflight.dedupeRequestInflight("test", "shop-a", load),
    inflight.dedupeRequestInflight("test", "shop-a", load),
  ]);
  assert.equal(a, 1);
  assert.equal(b, 1);
  assert.equal(loads, 1);

  await assert.rejects(() =>
    inflight.dedupeRequestInflight("test", "shop-fail", async () => {
      throw new Error("boom");
    }),
  );
  const recovered = await inflight.dedupeRequestInflight("test", "shop-fail", async () => "ok");
  assert.equal(recovered, "ok");
  inflight.setWorkersInflightScopeForTests(null);
});

test("Workers isolates concurrent requests and keeps coalescing inside one request", async () => {
  inflight.setWorkersInflightScopeForTests(true);
  inflight.resetNodeInflightForTests();

  let loads = 0;
  const load = async () => {
    const id = ++loads;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return id;
  };

  const first = inflight.runWithRequestInflightScopeForTests(() =>
    Promise.all([
      inflight.dedupeRequestInflight("test", "shop-a", load),
      inflight.dedupeRequestInflight("test", "shop-a", load),
    ]),
  );
  const second = inflight.runWithRequestInflightScopeForTests(() =>
    inflight.dedupeRequestInflight("test", "shop-a", load),
  );
  const [[a, b], c] = await Promise.all([first, second]);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(loads, 2);

  await inflight.runWithRequestInflightScopeForTests(async () => {
    inflight.clearRequestInflight("test", "shop-a");
    const next = await inflight.dedupeRequestInflight("test", "shop-a", load);
    assert.equal(next, 3);
  });
  inflight.setWorkersInflightScopeForTests(null);
});
