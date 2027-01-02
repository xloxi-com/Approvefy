import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lifecycle = await loadTsModule("app/lib/billing-lifecycle.ts");
const plans = await loadTsModule("app/lib/billing-plans.ts");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

function readPreviewToml(preferredRel) {
  const candidates = [
    preferredRel,
    "tmp/shopify-preview-config/shopify.app.toml",
    "tmp/shopify-preview-app/approvefy-preview/shopify.app.toml",
    "tests/fixtures/shopify-preview/shopify.app.toml",
  ];
  for (const rel of candidates) {
    const abs = path.join(repoRoot, rel);
    if (fs.existsSync(abs)) return fs.readFileSync(abs, "utf8");
  }
  throw new Error("Preview Shopify app config is missing from tmp and tests/fixtures.");
}

describe("Shopify subscription lifecycle", () => {
  test("keeps official monthly prices and a Shopify-managed 7-day trial", () => {
    assert.equal(plans.SUBSCRIPTION_AMOUNT_USD.basic, "4.99");
    assert.equal(plans.SUBSCRIPTION_AMOUNT_USD.standard, "14.99");
    assert.equal(plans.SUBSCRIPTION_AMOUNT_USD.premium, "24.99");
    assert.equal(plans.trialDaysFromCopy(), 7);
    assert.equal(lifecycle.SHOPIFY_TRIAL_DAYS, 7);
  });

  test("defaults first-install selection to Basic and keeps the current paid plan selected", () => {
    assert.equal(lifecycle.defaultSelectedPlan(null), "basic");
    assert.equal(lifecycle.defaultSelectedPlan("standard"), "standard");
    assert.equal(lifecycle.defaultSelectedPlan("premium"), "premium");
  });

  test("treats only approved history as trial-ineligible", () => {
    assert.equal(lifecycle.isTrialEligibleFromHistory([]), true);
    assert.equal(
      lifecycle.isTrialEligibleFromHistory([{ status: "PENDING" }, { status: "DECLINED" }, { status: "EXPIRED" }]),
      true,
    );
    assert.equal(lifecycle.isTrialEligibleFromHistory([{ status: "ACTIVE", trialDays: 7 }]), false);
    assert.equal(lifecycle.isTrialEligibleFromHistory([{ status: "CANCELLED" }]), false);
    assert.equal(lifecycle.isTrialEligibleFromHistory([{ status: "FROZEN" }]), false);
    assert.equal(lifecycle.trialDaysForCreate(true), 7);
    assert.equal(lifecycle.trialDaysForCreate(null), 0);
    assert.equal(lifecycle.trialDaysForCreate(false), 0);
    assert.equal(lifecycle.isTrialEligibleFromHistory([{ status: "ACCEPTED" }]), false);
  });

  test("maps ACTIVE Shopify subscriptions to Basic/Standard/Premium and ignores pending charges", () => {
    assert.equal(
      lifecycle.planFromSubscription({
        name: "Approvefy Basic",
        status: "ACTIVE",
      }),
      "basic",
    );
    assert.equal(
      lifecycle.pickActiveSubscription([
        { name: "Approvefy Standard", status: "PENDING" },
        { name: "Approvefy Premium", status: "ACTIVE" },
      ])?.name,
      "Approvefy Premium",
    );
    assert.equal(
      lifecycle.pickPendingSubscription([{ name: "Approvefy Basic", status: "PENDING" }])?.status,
      "PENDING",
    );
    assert.equal(lifecycle.pickActiveSubscription([{ status: "CANCELLED", name: "Approvefy Basic" }]), null);
    assert.equal(lifecycle.pickActiveSubscription([{ status: "FROZEN", name: "Approvefy Basic" }]), null);
    assert.equal(lifecycle.pickActiveSubscription([{ status: "DECLINED", name: "Approvefy Basic" }]), null);
    assert.equal(
      lifecycle.pickActiveSubscription([{ status: "ACCEPTED", name: "Approvefy Standard" }])?.name,
      "Approvefy Standard",
    );
    assert.equal(
      lifecycle.planFromSubscription({
        name: "Legacy plan",
        status: "ACTIVE",
        lineItems: [
          {
            plan: {
              pricingDetails: {
                __typename: "AppRecurringPricing",
                price: { amount: "14.99", currencyCode: "USD" },
              },
            },
          },
        ],
      }),
      "standard",
    );
  });

  test("shows a trial end date only when Shopify period length matches the trial", () => {
    const createdAt = "2026-12-20T00:00:00Z";
    const trialEnd = "2026-12-27T00:00:00Z";
    const paidEnd = "2027-01-19T00:00:00Z";
    const duringTrial = lifecycle.resolveTrialDisplay({
      status: "ACTIVE",
      trialDays: 7,
      createdAt,
      currentPeriodEnd: trialEnd,
      nowMs: Date.parse("2026-12-22T00:00:00Z"),
    });
    assert.equal(duringTrial.trialActive, true);
    assert.equal(duringTrial.trialEndsAt, trialEnd);

    const afterTrial = lifecycle.resolveTrialDisplay({
      status: "ACTIVE",
      trialDays: 7,
      createdAt,
      currentPeriodEnd: paidEnd,
      nowMs: Date.parse("2026-12-28T00:00:00Z"),
    });
    assert.equal(afterTrial.trialActive, false);
    assert.equal(afterTrial.trialEndsAt, null);
  });

  test("uses a recent verified plan during Shopify outages and expires stale fallbacks", () => {
    const nowMs = Date.parse("2026-12-20T12:00:00Z");
    assert.equal(
      lifecycle.canUseVerifiedBillingFallback({
        verifiedPlan: "premium",
        verifiedAt: "2026-12-20T11:00:00Z",
        nowMs,
      }),
      "premium",
    );
    assert.equal(
      lifecycle.canUseVerifiedBillingFallback({
        verifiedPlan: "standard",
        verifiedAt: "2026-12-18T11:00:00Z",
        nowMs,
      }),
      null,
    );
    assert.equal(
      lifecycle.canUseVerifiedBillingFallback({
        verifiedPlan: "standard",
        verifiedAt: null,
        nowMs,
      }),
      null,
    );
  });

  test("never treats the production host as eligible for a forced test-billing override", () => {
    assert.equal(lifecycle.isProductionBillingHost("https://approvefy.vercel.app"), true);
    assert.equal(lifecycle.isProductionBillingHost("https://approvefy.example-cf-production.workers.dev"), true);
    assert.equal(
      lifecycle.isProductionBillingHost("https://approvefy-preview.nirojannirojan68.workers.dev"),
      false,
    );
    assert.equal(lifecycle.isIsolatedPreviewBillingHost("https://approvefy-preview.nirojannirojan68.workers.dev"), true);
    assert.equal(lifecycle.allowsTestBillingOverride("https://approvefy.vercel.app"), false);
    assert.equal(
      lifecycle.allowsTestBillingOverride("https://approvefy.example-cf-production.workers.dev"),
      false,
    );
    assert.equal(
      lifecycle.allowsTestBillingOverride("https://approvefy-preview.nirojannirojan68.workers.dev"),
      true,
    );
  });

  test("fails closed on uninstall or revoked-token billing lookups", () => {
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ httpStatus: 401 }), true);
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ thrown: new Response("no", { status: 401 }) }), true);
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ installationMissing: true }), true);
    assert.equal(
      lifecycle.isFailClosedBillingLookupFailure({
        errors: [{ message: "Invalid API key or access token" }],
      }),
      true,
    );
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ httpStatus: 503 }), false);
    assert.equal(lifecycle.isFailClosedBillingLookupFailure({ thrown: new Error("fetch failed") }), false);
  });
});

describe("billing source contracts", () => {
  test("does not create a local free plan, skip the gate in preview, or auto-approve charges", () => {
    const subscribe = read("app/lib/billing-subscribe.server.ts");
    const gate = read("app/lib/app-billing-gate.server.ts");
    const wrangler = read("wrangler.jsonc");
    const previewToml = readPreviewToml("tmp/shopify-preview-config/shopify.app.toml");
    const productionToml = read("shopify.app.toml");

    assert.match(subscribe, /appSubscriptionCreate/);
    assert.match(subscribe, /trialDaysForCreate/);
    assert.match(subscribe, /acquireBillingCreateLock/);
    assert.match(subscribe, /already active/);
    assert.match(subscribe, /pending/);
    assert.match(subscribe, /isProductionBillingHost/);
    assert.match(subscribe, /isIsolatedPreviewBillingHost/);
    assert.match(subscribe, /historyComplete/);
    assert.match(subscribe, /if \(!snapshot\.ok \|\| !snapshot\.historyComplete\)/);
    assert.match(subscribe, /Preview billing is allowed only/);
    assert.match(subscribe, /readPendingAfterAmbiguousCreate/);
    assert.match(subscribe, /await releaseBillingCreateLock\(shop\)/);
    const subscribeCatch = subscribe.slice(subscribe.lastIndexOf("} catch {"));
    assert.match(subscribeCatch, /readPendingAfterAmbiguousCreate/);
    assert.doesNotMatch(subscribeCatch, /releaseBillingCreateLock/);
    assert.match(subscribe, /APPLY_IMMEDIATELY/);
    assert.match(subscribe, /confirmationUrl/);
    assert.doesNotMatch(subscribe, /searchParams\.get\("success"\)/);
    assert.match(gate, /syncMerchantPlanAfterBillingApproval/);
    assert.match(gate, /billing"\) === "callback"/);
    assert.doesNotMatch(gate, /success/);
    assert.doesNotMatch(wrangler, /SKIP_APP_SUBSCRIPTION_REQUIREMENT/);
    assert.doesNotMatch(wrangler, /SHOPIFY_APP_SUBSCRIPTION_TEST/);
    assert.match(previewToml, /app_subscriptions\/update/);
    assert.match(productionToml, /https:\/\/approvefy\.vercel\.app\/app/);
    assert.doesNotMatch(productionToml, /approvefy-preview/);
  });

  test("pricing page defaults Basic, supports Standard/Premium, and uses trial or subscribe CTAs", () => {
    const pricing = read("app/routes/app.pricing.tsx");
    assert.match(pricing, /defaultSelectedPlan/);
    assert.match(pricing, /startTrialCta/);
    assert.match(pricing, /subscribeCta/);
    assert.match(pricing, /selectedBadge/);
    assert.match(pricing, /trialEligible/);
    assert.match(pricing, /pendingApproval/);
    assert.match(pricing, /fetcher\.state !== "idle"/);
    assert.match(pricing, /tier\.features\.slice\(0, 6\)/);
    assert.match(pricing, /minBlockSize="60px"/);
    assert.match(pricing, /variant=\{isCurrentPlan \? "secondary" : "primary"\}/);
    assert.doesNotMatch(pricing, /monthlyAfterTrial/);
    assert.doesNotMatch(pricing, /isSelected \|\| tier\.highlight \? "primary" : "secondary"/);
    const tiers = read("app/lib/pricing-tiers.ts");
    assert.match(tiers, /"1 registration form"/);
    assert.match(tiers, /"30 customers\/month"/);
    assert.match(tiers, /"Unlimited forms"/);
    assert.match(tiers, /"File upload fields"/);
    assert.match(tiers, /badge: "Most popular"/);
  });

  test("storefront and admin gates still require a verified subscription", () => {
    for (const rel of [
      "app/routes/api.register.tsx",
      "app/routes/api.config.tsx",
      "app/routes/api.check-phone.tsx",
      "app/lib/upload-proxy-api.server.ts",
      "app/routes/app.tsx",
      "app/routes/app.download-file.ts",
      "app/routes/app.customer-file.$id.tsx",
    ]) {
      if (rel.startsWith("app/routes/app.")) {
        assert.match(read("app/routes/app.tsx"), /enforceAppBillingGate/);
        continue;
      }
      const source = read(rel);
      assert.match(source, /shopHasActiveAppSubscription|resolveStorefrontBillingAccess|resolveHasActiveAppSubscription|enforceAppBillingGate/);
    }
  });

  test("invalidates isolate caches and durable verified snapshots on uninstall or subscription updates", () => {
    const update = read("app/routes/webhooks.app.subscriptions_update.tsx");
    const uninstall = read("app/routes/webhooks.app.uninstalled.tsx");
    const afterAuth = read("app/shopify.server.ts");
    const lock = read("app/lib/billing-create-lock.server.ts");
    const subscription = read("app/lib/app-subscription.server.ts");
    const migration = read("prisma/migrations/20261220120000_billing_verified_snapshot/migration.sql");

    assert.match(update, /invalidateAppSubscriptionCache/);
    assert.match(update, /persistVerifiedBillingState\(shop, null\)/);
    assert.doesNotMatch(update, /persistVerifiedBillingState\(shop, plan\)/);
    assert.match(update, /Never restore the 24h fallback from a webhook payload/);
    assert.match(uninstall, /persistVerifiedBillingState\(shop, null\)/);
    assert.match(afterAuth, /invalidateAppSubscriptionCache/);
    assert.doesNotMatch(afterAuth, /appSubscriptionCreate/);
    assert.match(lock, /billing_create_shop/);
    assert.match(lock, /BILLING_CREATE_WINDOW_SECONDS = 90/);
    assert.match(lock, /BILLING_CREATE_LEASE_START/);
    assert.match(lock, /updatedAt/);
    assert.doesNotMatch(lock, /incrementDurableRateLimits/);
    assert.match(subscription, /allSubscriptions\(first: \$\{HISTORY_PAGE_SIZE\}, after: \$after\)/);
    assert.match(subscription, /hasNextPage/);
    assert.match(subscription, /historyComplete/);
    assert.match(subscription, /readVerifiedFallback/);
    assert.match(subscription, /isFailClosedBillingLookupFailure/);
    assert.match(subscription, /includeHistory/);
    assert.match(subscription, /if \(!includeHistory\)/);
    assert.match(read("app/routes/app.pricing.tsx"), /includeHistory: true/);
    assert.match(read("app/lib/billing-subscribe.server.ts"), /includeHistory: true/);
    assert.match(subscription, /BILLING_VERIFIED_WRITE_REFRESH_MS/);
    assert.equal(lifecycle.BILLING_VERIFIED_WRITE_REFRESH_MS, 15 * 60 * 1000);
    assert.ok(lifecycle.BILLING_VERIFIED_WRITE_REFRESH_MS < lifecycle.BILLING_VERIFIED_FALLBACK_MS);
    assert.match(migration, /billingVerifiedPlan/);
    assert.match(read("app/lib/rate-limit-durable.server.ts"), /billing_create_shop/);
  });

  test("keeps production Shopify billing URLs and preview identities isolated", () => {
    const productionToml = read("shopify.app.toml");
    const previewToml = readPreviewToml("tmp/shopify-preview-app/approvefy-preview/shopify.app.toml");
    const wrangler = read("wrangler.jsonc");
    assert.match(productionToml, /d915bdc3b1b08393f68636970989c5e8/);
    assert.doesNotMatch(productionToml, /d45d785991a477fcd9ce2bdca1d1d691/);
    assert.match(previewToml, /d45d785991a477fcd9ce2bdca1d1d691/);
    assert.match(previewToml, /app_subscriptions\/update/);
    assert.match(previewToml, /https:\/\/approvefy-preview\.nirojannirojan68\.workers\.dev\/app/);
    assert.doesNotMatch(previewToml, /FAQ/);
    assert.equal(
      fs.existsSync(path.join(repoRoot, "tmp/shopify-preview-app/approvefy-preview/extensions/app-home")),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, "tmp/shopify-preview-app/approvefy-preview/extensions/app-tools")),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, "extensions/app-home")),
      false,
    );
    assert.match(wrangler, /"name": "approvefy-preview"/);
    assert.match(wrangler, /1c8fe8a2a9034ada83d59e8bad200b45/);
    assert.match(wrangler, /test-kqnmlfaz\.myshopify\.com/);
    assert.doesNotMatch(wrangler, /yxdupqvjaubmqrolppkx/);
  });
});
