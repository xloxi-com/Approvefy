/**
 * Phase 3/4: verified billing writes skip only unchanged paid snapshots.
 * Cancellation, uninstall, and re-subscription must still persist immediately.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lifecycle = await loadTsModule("app/lib/billing-lifecycle.ts");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("billing verified write dedup lifecycle", () => {
  const nowMs = Date.parse("2026-12-21T12:00:00.000Z");

  test("skips unchanged paid writes inside the 15 minute window", () => {
    assert.equal(
      lifecycle.shouldSkipVerifiedBillingWrite({
        nextPlan: "standard",
        recentPlan: "standard",
        recentAtMs: nowMs - 60_000,
        nowMs,
      }),
      true,
    );
  });

  test("never skips null writes used by cancellation and uninstall", () => {
    assert.equal(
      lifecycle.shouldSkipVerifiedBillingWrite({
        nextPlan: null,
        recentPlan: "premium",
        recentAtMs: nowMs - 1_000,
        nowMs,
      }),
      false,
    );
    assert.equal(
      lifecycle.shouldSkipVerifiedBillingWrite({
        nextPlan: null,
        recentPlan: null,
        recentAtMs: nowMs - 1_000,
        nowMs,
      }),
      false,
    );
  });

  test("writes immediately when the paid plan changes, including re-subscribe", () => {
    assert.equal(
      lifecycle.shouldSkipVerifiedBillingWrite({
        nextPlan: "basic",
        recentPlan: null,
        recentAtMs: nowMs - 1_000,
        nowMs,
      }),
      false,
    );
    assert.equal(
      lifecycle.shouldSkipVerifiedBillingWrite({
        nextPlan: "premium",
        recentPlan: "standard",
        recentAtMs: nowMs - 1_000,
        nowMs,
      }),
      false,
    );
  });

  test("force writes and expired windows persist again", () => {
    assert.equal(
      lifecycle.shouldSkipVerifiedBillingWrite({
        nextPlan: "basic",
        recentPlan: "basic",
        recentAtMs: nowMs - 1_000,
        nowMs,
        force: true,
      }),
      false,
    );
    assert.equal(
      lifecycle.shouldSkipVerifiedBillingWrite({
        nextPlan: "basic",
        recentPlan: "basic",
        recentAtMs: nowMs - lifecycle.BILLING_VERIFIED_WRITE_REFRESH_MS,
        nowMs,
      }),
      false,
    );
  });

  test("webhooks invalidate the write cache and persist null on cancel and uninstall", () => {
    const update = read("app/routes/webhooks.app.subscriptions_update.tsx");
    const uninstall = read("app/routes/webhooks.app.uninstalled.tsx");
    const subscription = read("app/lib/app-subscription.server.ts");
    const helper = read("app/lib/billing-lifecycle.ts");
    assert.match(update, /invalidateAppSubscriptionCache\(shop\)/);
    assert.match(update, /persistVerifiedBillingState\(shop, null\)/);
    assert.match(uninstall, /persistVerifiedBillingState\(shop, null\)/);
    assert.match(subscription, /invalidateCache\(billingVerifiedWriteCacheKey\(key\)\)/);
    assert.match(helper, /if \(input\.nextPlan == null\) return false/);
  });
});
