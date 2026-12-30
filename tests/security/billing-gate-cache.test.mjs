import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const simulatedPlanStub = `
export let simulatedChecks = 0;
export async function resolvePreviewSimulatedPlanForShop() { simulatedChecks++; return "standard"; }
`;

const noSimulatedPlanStub = `
export async function resolvePreviewSimulatedPlanForShop() { return null; }
`;

async function loadGate() {
  return loadTsModule("app/lib/app-subscription.server.ts", {
    keepServerModules: ["cache.server", "request-timing.server"],
    stubs: { "preview-test-billing.server": simulatedPlanStub },
  });
}

async function loadProductionGate() {
  return loadTsModule("app/lib/app-subscription.server.ts", {
    keepServerModules: ["cache.server", "request-timing.server"],
    stubs: { "preview-test-billing.server": noSimulatedPlanStub },
  });
}

function countingAdmin(body) {
  const admin = {
    calls: 0,
    async graphql() {
      admin.calls++;
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    },
  };
  return admin;
}

test("a Preview simulated plan does not repeat Shopify's billing query on every storefront request", async () => {
  const gate = await loadGate();
  const admin = countingAdmin({ data: { currentAppInstallation: { activeSubscriptions: [] } } });
  const shop = "billing-cache-sim.myshopify.com";
  for (let i = 0; i < 3; i++) assert.equal(await gate.shopHasActiveAppSubscription(admin, shop), true);
  assert.equal(admin.calls, 1);
});

test("a failed Shopify billing lookup is not cached as 'no subscription'", async () => {
  const gate = await loadGate();
  const admin = countingAdmin({ errors: [{ message: "Throttled" }] });
  const shop = "billing-cache-error.myshopify.com";
  await gate.shopHasActiveAppSubscription(admin, shop);
  await gate.shopHasActiveAppSubscription(admin, shop);
  assert.equal(admin.calls, 2);
});

test("a frozen-shop 402 lookup is unverified, not an inactive subscription", async () => {
  const gate = await loadProductionGate();
  const admin = {
    calls: 0,
    async graphql() {
      admin.calls++;
      return new Response(JSON.stringify({ errors: "Unavailable Shop" }), {
        status: 402,
        headers: { "content-type": "application/json" },
      });
    },
  };
  const shop = "billing-cache-frozen.myshopify.com";
  assert.equal(await gate.resolveStorefrontBillingAccess(admin, shop), "unverified");
  assert.equal(await gate.shopHasActiveAppSubscription(admin, shop), false);
  assert.equal(admin.calls, 2);
});
