/**
 * Phase 3: entitlement reads stay on activeSubscriptions; history is opt-in.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("billing entitlement performance", () => {
  test("active checks do not always page subscription history", () => {
    const subscription = read("app/lib/app-subscription.server.ts");
    const sync = read("app/lib/sync-merchant-plan-from-billing.server.ts");
    const gate = read("app/lib/app-billing-gate.server.ts");

    assert.match(subscription, /query AppBillingSnapshot/);
    assert.match(subscription, /activeSubscriptions/);
    assert.match(subscription, /includeHistory = options\?\.includeHistory === true/);
    assert.match(subscription, /if \(!includeHistory\) \{\s*return snapshotFromRecords\(active\.records, \[\], false\);/s);
    assert.match(subscription, /const history = await loadSubscriptionHistory/);
    assert.doesNotMatch(
      subscription,
      /const history = await fetchSubscriptionHistory\(admin\);\s*return snapshotFromRecords\(\s*json\.data\.currentAppInstallation\.activeSubscriptions/s,
    );
    assert.match(sync, /getCachedOrFreshBillingSnapshot\(\s*admin,\s*shopKeyNorm,\s*Boolean\(options\?\.force\),\s*\)/s);
    assert.doesNotMatch(sync, /includeHistory: true/);
    assert.match(gate, /syncMerchantPlanFromActiveSubscription/);
    assert.match(gate, /appLoadId/);
    assert.match(gate, /force: true/);
  });

  test("pricing, trial eligibility, and subscription create still require complete history", () => {
    const pricing = read("app/routes/app.pricing.tsx");
    const subscribe = read("app/lib/billing-subscribe.server.ts");
    assert.match(pricing, /includeHistory: true/);
    assert.match(pricing, /trialEligible/);
    assert.match(subscribe, /includeHistory: true/);
    assert.match(subscribe, /if \(!snapshot\.ok \|\| !snapshot\.historyComplete\)/);
    assert.match(subscribe, /trialDaysForCreate\(snapshot\.trialEligible\)/);
  });

  test("dedupes plan resolution and skips redundant paid verified writes", () => {
    const merchantPlan = read("app/lib/merchant-plan.server.ts");
    const sync = read("app/lib/sync-merchant-plan-from-billing.server.ts");
    const subscription = read("app/lib/app-subscription.server.ts");
    const layout = read("app/routes/app.tsx");

    assert.match(merchantPlan, /dedupeRequestInflight\("merchant-plan"/);
    assert.match(merchantPlan, /dedupeRequestInflight\("merchant-plan-admin"/);
    assert.match(sync, /dedupeRequestInflight\(\s*"plan-sync"/s);
    assert.match(subscription, /shouldSkipVerifiedBillingWrite/);
    assert.match(subscription, /Null writes stay immediate/);
    assert.match(layout, /Skip layout authenticate \+ billing sync on normal in-app navigations/);
    assert.match(layout, /return false/);
  });

  test("keeps fail-closed webhooks, preview isolation, and dual-runtime request memo", () => {
    const update = read("app/routes/webhooks.app.subscriptions_update.tsx");
    const uninstall = read("app/routes/webhooks.app.uninstalled.tsx");
    const subscription = read("app/lib/app-subscription.server.ts");
    const wrangler = read("wrangler.jsonc");

    assert.match(update, /persistVerifiedBillingState\(shop, null\)/);
    assert.match(uninstall, /persistVerifiedBillingState\(shop, null\)/);
    assert.match(subscription, /getRequestTimingStore/);
    assert.match(subscription, /billingActiveMemo/);
    assert.match(wrangler, /"name": "approvefy-preview"/);
    assert.match(wrangler, /APPROVEFY_PREVIEW_TEST_BILLING/);
    assert.doesNotMatch(wrangler, /SKIP_APP_SUBSCRIPTION_REQUIREMENT/);
  });
});
