import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const preview = await loadTsModule("app/lib/preview-test-billing.shared.ts");
const planLimits = await loadTsModule("app/lib/plan-limits.ts");
const billingPlans = await loadTsModule("app/lib/billing-plans.ts");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const AUTHORIZED = {
  previewBuild: true,
  previewBuildTarget: "preview",
  previewTestBillingFlag: "1",
  runtime: "cloudflare",
  workerName: "approvefy-preview",
  appUrl: "https://approvefy-preview.nirojannirojan68.workers.dev",
  shopifyApiKey: "d45d785991a477fcd9ce2bdca1d1d691",
  supabaseUrl: "https://ipuvtyqtrlilycehinab.supabase.co",
  shop: "test-kqnmlfaz.myshopify.com",
};

describe("Preview test billing isolation", () => {
  test("authorizes isolated local preview billing only for the Preview client and staging DB", () => {
    assert.equal(
      preview.evaluateIsolatedLocalPreviewBillingEligibility({
        devEnv: "local",
        previewTestBillingFlag: "1",
        shopifyApiKey: "d45d785991a477fcd9ce2bdca1d1d691",
        shop: "test-kqnmlfaz.myshopify.com",
        databaseUrl: "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public",
      }).ok,
      true,
    );
    assert.equal(
      preview.evaluateIsolatedLocalPreviewBillingEligibility({
        devEnv: "local",
        previewTestBillingFlag: "1",
        shopifyApiKey: "d915bdc3b1b08393f68636970989c5e8",
        shop: "test-kqnmlfaz.myshopify.com",
        databaseUrl: "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public",
      }).ok,
      false,
    );
  });

  test("authorizes only the isolated Preview runtime identity", () => {
    assert.equal(preview.evaluatePreviewRuntimeEligibility(AUTHORIZED).ok, true);
    assert.equal(
      preview.evaluatePreviewMutationEligibility({
        ...AUTHORIZED,
        developerUserId: "1001",
        allowedDeveloperIds: ["1001"],
      }).ok,
      true,
    );
  });

  test("enforces Basic, Standard, and Premium through existing plan gates", () => {
    assert.equal(planLimits.planAllowsMultipleForms("basic"), false);
    assert.equal(planLimits.planHasUnlimitedRegistrations("basic"), false);
    assert.equal(planLimits.BASIC_MONTHLY_REGISTRATION_LIMIT, 30);
    assert.equal(planLimits.planAllowsMultipleForms("standard"), true);
    assert.equal(planLimits.planAllowsMultiStepForm("standard"), true);
    assert.equal(planLimits.planAllowsFileUpload("standard"), false);
    assert.equal(planLimits.planAllowsFileUpload("premium"), true);
    assert.equal(planLimits.planAllowsCustomManualLanguages("premium"), true);
    assert.equal(
      preview.simulatedPlanFromState({
        shop: AUTHORIZED.shop,
        plan: "basic",
        status: "active",
        trialEndsAt: new Date(Date.now() + 60_000).toISOString(),
        activatedBy: "1001",
        version: 1,
      }),
      "basic",
    );
    assert.equal(
      preview.simulatedPlanFromState({
        shop: AUTHORIZED.shop,
        plan: "standard",
        status: "active",
        trialEndsAt: new Date(Date.now() + 60_000).toISOString(),
        activatedBy: "1001",
        version: 2,
      }),
      "standard",
    );
    assert.equal(
      preview.simulatedPlanFromState({
        shop: AUTHORIZED.shop,
        plan: "premium",
        status: "active",
        trialEndsAt: new Date(Date.now() + 60_000).toISOString(),
        activatedBy: "1001",
        version: 2,
      }),
      "premium",
    );
  });

  test("supports switching plans and removes entitlement after expiry, cancel, or reset", () => {
    const switched = preview.simulatedPlanFromState({
      shop: AUTHORIZED.shop,
      plan: "standard",
      status: "active",
      trialEndsAt: new Date(Date.now() + 60_000).toISOString(),
      activatedBy: "1001",
      version: 3,
    });
    assert.equal(switched, "standard");
    assert.equal(
      preview.simulatedPlanFromState({
        shop: AUTHORIZED.shop,
        plan: "standard",
        status: "active",
        trialEndsAt: new Date(Date.now() - 1000).toISOString(),
        activatedBy: "1001",
        version: 4,
      }),
      null,
    );
    assert.equal(
      preview.simulatedPlanFromState({
        shop: AUTHORIZED.shop,
        plan: null,
        status: "cancelled",
        trialEndsAt: null,
        activatedBy: "1001",
        version: 5,
      }),
      null,
    );
    assert.equal(
      preview.simulatedPlanFromState({
        shop: AUTHORIZED.shop,
        plan: null,
        status: "expired",
        trialEndsAt: null,
        activatedBy: "1001",
        version: 6,
      }),
      null,
    );
    assert.equal(preview.simulatedPlanFromState(null), null);
  });

  test("rejects unauthorized developers, shops, and production runtimes", () => {
    assert.equal(
      preview.evaluatePreviewMutationEligibility({
        ...AUTHORIZED,
        developerUserId: "9999",
        allowedDeveloperIds: ["1001"],
      }).ok,
      false,
    );
    assert.equal(
      preview.evaluatePreviewMutationEligibility({
        ...AUTHORIZED,
        developerUserId: null,
        allowedDeveloperIds: ["1001"],
      }).ok,
      false,
    );
    assert.equal(
      preview.evaluatePreviewRuntimeEligibility({
        ...AUTHORIZED,
        shop: "other-shop.myshopify.com",
      }).ok,
      false,
    );
    assert.equal(
      preview.evaluatePreviewRuntimeEligibility({
        ...AUTHORIZED,
        previewBuild: false,
        runtime: "vercel",
        workerName: "",
        appUrl: "https://approvefy.vercel.app",
        shopifyApiKey: "d915bdc3b1b08393f68636970989c5e8",
        supabaseUrl: "https://yxdupqvjaubmqrolppkx.supabase.co",
      }).ok,
      false,
    );
    assert.equal(
      preview.evaluatePreviewRuntimeEligibility({
        ...AUTHORIZED,
        previewBuild: false,
        previewBuildTarget: "production",
        workerName: "approvefy",
        appUrl: "https://approvefy.example.workers.dev",
      }).ok,
      false,
    );
    assert.equal(
      preview.evaluatePreviewRuntimeEligibility({
        ...AUTHORIZED,
        previewBuild: false,
        previewTestBillingFlag: "1",
        appUrl: "https://approvefy.vercel.app",
        shopifyApiKey: "d915bdc3b1b08393f68636970989c5e8",
      }).ok,
      false,
    );
    assert.equal(
      preview.evaluatePreviewRuntimeEligibility({
        ...AUTHORIZED,
        supabaseUrl: "https://yxdupqvjaubmqrolppkx.supabase.co",
      }).ok,
      false,
    );
    assert.equal(
      preview.evaluatePreviewRuntimeEligibility({
        ...AUTHORIZED,
        shopifyApiKey: "d915bdc3b1b08393f68636970989c5e8",
      }).ok,
      false,
    );
  });

  test("keeps simulation shop-scoped and never calls Shopify billing mutations", () => {
    const server = read("app/lib/preview-test-billing.server.ts");
    const subscribe = read("app/lib/billing-subscribe.server.ts");
    const gate = read("app/lib/app-billing-gate.server.ts");
    const merchantPlan = read("app/lib/merchant-plan.server.ts");
    const shopHas = read("app/lib/app-subscription.server.ts");
    const pricing = read("app/routes/app.pricing.tsx");
    assert.match(server, /PreviewTestBillingState/);
    assert.match(server, /ON CONFLICT \("shop"\)/);
    assert.match(server, /preview_test_activate/);
    assert.match(server, /preview_test_reset/);
    assert.match(server, /preview_test_expire/);
    assert.match(server, /preview_test_cancel/);
    assert.match(server, /acquireBillingCreateLock/);
    assert.match(server, /sessionToken/);
    assert.doesNotMatch(server, /appSubscriptionCreate/);
    assert.doesNotMatch(server, /gid:\/\/shopify\/AppSubscription/);
    assert.doesNotMatch(server, /persistVerifiedBillingState/);
    assert.doesNotMatch(server, /searchParams\.get\("id_token"\)/);
    assert.match(subscribe, /appSubscriptionCreate/);
    assert.match(gate, /resolvePreviewSimulatedPlanForShop/);
    assert.match(merchantPlan, /resolvePreviewSimulatedPlanForShop/);
    assert.match(shopHas, /resolvePreviewSimulatedPlanForShop/);
    assert.match(shopHas, /persistVerifiedBillingState/);
    assert.doesNotMatch(pricing, /preview_test_activate/);
    assert.doesNotMatch(pricing, /Activate Test Plan/);
    assert.doesNotMatch(read("app/lib/pricing-ui-i18n.ts"), /Activate Test Plan/);
  });

  test("preserves paid merchant prices and excludes simulation from production builds", () => {
    assert.equal(billingPlans.SUBSCRIPTION_AMOUNT_USD.basic, "4.99");
    assert.equal(billingPlans.SUBSCRIPTION_AMOUNT_USD.standard, "14.99");
    assert.equal(billingPlans.SUBSCRIPTION_AMOUNT_USD.premium, "24.99");
    const vite = read("vite.config.ts");
    const stub = read("app/lib/preview-test-billing.stub.server.ts");
    const wrangler = read("wrangler.jsonc");
    const productionToml = read("shopify.app.toml");
    const cloudflareBuild = read("scripts/build-cloudflare.cjs");
    assert.match(vite, /preview-test-billing\.stub\.server/);
    assert.match(vite, /PreviewTestModePanel\.stub/);
    assert.match(vite, /APPROVEFY_PREVIEW_BUILD/);
    assert.match(vite, /isIsolatedLocalPreviewBilling/);
    assert.match(vite, /d45d785991a477fcd9ce2bdca1d1d691/);
    assert.doesNotMatch(vite, /d915bdc3b1b08393f68636970989c5e8/);
    assert.match(stub, /enabled: false/);
    assert.match(stub, /status: 404/);
    assert.match(wrangler, /APPROVEFY_PREVIEW_TEST_BILLING/);
    assert.match(wrangler, /"name": "approvefy-preview"/);
    assert.match(cloudflareBuild, /previewBuild \? "1" : "0"/);
    assert.doesNotMatch(productionToml, /APPROVEFY_PREVIEW_TEST_BILLING/);
    assert.doesNotMatch(read("app/lib/billing-plans.ts"), /preview_test_activate/);
    assert.match(read("package.json"), /build:cloudflare:preview/);
    assert.doesNotMatch(read("app/lib/preview-test-billing.stub.server.ts"), /preview_test_activate/);
    assert.doesNotMatch(read("app/components/PreviewTestModePanel.stub.tsx"), /preview_test_activate/);
  });
});
