import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import {
  isPricingTierId,
  SUBSCRIPTION_AMOUNT_USD,
  SUBSCRIPTION_DISPLAY_NAMES,
} from "./billing-plans";
import { APP_EMBED_ENTRY_PATH, resolveEmbedHost } from "./shopify-embed-navigation";
import {
  getCachedOrFreshBillingSnapshot,
  invalidateAppSubscriptionCache,
} from "./app-subscription.server";
import {
  allowsTestBillingOverride,
  isIsolatedPreviewBillingHost,
  isProductionBillingHost,
  trialDaysForCreate,
} from "./billing-lifecycle";
import {
  acquireBillingCreateLock,
  releaseBillingCreateLock,
} from "./billing-create-lock.server";
import { invalidatePlanDerivedCaches } from "./merchant-plan.server";

function resolvePublicAppUrl(request: Request): string {
  const explicit = process.env.SHOPIFY_APP_URL?.trim() || process.env.HOST?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const u = new URL(request.url);
  return `${u.protocol}//${u.host}`;
}

async function readPartnerDevelopment(admin: {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}): Promise<boolean | null> {
  try {
    const res = await admin.graphql(
      `#graphql
      query BillingTestMode {
        shop {
          plan {
            partnerDevelopment
          }
        }
      }`,
    );
    const j = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: { shop?: { plan?: { partnerDevelopment?: boolean | null } } };
    };
    if (j.errors?.length || typeof j?.data?.shop?.plan?.partnerDevelopment !== "boolean") {
      return null;
    }
    return j.data.shop.plan.partnerDevelopment;
  } catch {
    return null;
  }
}

/**
 * Resolve Shopify test-charge mode.
 * Isolated preview must use test billing exclusively.
 * Production hosts, including a later Cloudflare hostname, ignore TEST overrides.
 */
async function resolveTestBilling(admin: {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}): Promise<{ ok: true; test: boolean } | { ok: false; error: string }> {
  const appUrl = process.env.SHOPIFY_APP_URL?.trim() || process.env.HOST?.trim() || "";
  const partnerDevelopment = await readPartnerDevelopment(admin);
  if (partnerDevelopment == null) {
    return {
      ok: false,
      error: "Shopify billing test mode is temporarily unavailable. Please try again shortly.",
    };
  }

  if (isIsolatedPreviewBillingHost(appUrl)) {
    if (!partnerDevelopment) {
      return {
        ok: false,
        error: "Preview billing is allowed only on a Shopify development store with test charges.",
      };
    }
    return { ok: true, test: true };
  }

  const force = process.env.SHOPIFY_APP_SUBSCRIPTION_TEST?.trim().toLowerCase();
  if (
    allowsTestBillingOverride(appUrl) &&
    !isProductionBillingHost(appUrl) &&
    (force === "1" || force === "true" || force === "yes")
  ) {
    return { ok: true, test: true };
  }
  if (
    allowsTestBillingOverride(appUrl) &&
    !isProductionBillingHost(appUrl) &&
    (force === "0" || force === "false" || force === "no")
  ) {
    return { ok: true, test: partnerDevelopment };
  }

  return { ok: true, test: partnerDevelopment };
}

async function readPendingAfterAmbiguousCreate(
  admin: { graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response> },
  shop: string,
): Promise<boolean> {
  const retryDelaysMs = [0, 750, 1500];
  for (const delay of retryDelaysMs) {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    invalidateAppSubscriptionCache(shop);
    const snapshot = await getCachedOrFreshBillingSnapshot(admin, shop, true, {
      includeHistory: true,
    });
    if (snapshot.state === "pending" || snapshot.pendingPlan || snapshot.plan) return true;
  }
  return false;
}

/** Starts Shopify-managed recurring billing; browser must navigate to returned `confirmationUrl`. */
export async function billingSubscribeAction({ request }: ActionFunctionArgs) {
  if (request.method.toUpperCase() !== "POST") {
    return Response.json(
      { ok: false as const, error: "Method not allowed" },
      { status: 405 },
    );
  }

  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const planRaw = formData.get("plan");

  if (!isPricingTierId(planRaw)) {
    return Response.json(
      { ok: false as const, error: "Invalid plan selected." },
      { status: 400 },
    );
  }

  const appUrl = resolvePublicAppUrl(request);
  const shop = session.shop?.trim();
  if (!shop) {
    return Response.json(
      { ok: false as const, error: "Missing shop session." },
      { status: 400 },
    );
  }

  const hostRaw = formData.get("host");
  const host = resolveEmbedHost({
    fromUrl: typeof hostRaw === "string" ? hostRaw : "",
    shop,
  });
  if (!host) {
    return Response.json(
      {
        ok: false as const,
        error:
          "Missing shop session for billing. Reopen Approvefy from Shopify admin → Apps → Approvefy, then subscribe again from Pricing.",
      },
      { status: 400 },
    );
  }

  const lock = await acquireBillingCreateLock(shop);
  if (!lock.ok) {
    return Response.json({ ok: false as const, error: lock.error }, { status: 429 });
  }

  try {
    invalidateAppSubscriptionCache(shop);
    invalidatePlanDerivedCaches(shop);
    const snapshot = await getCachedOrFreshBillingSnapshot(admin, shop, true, {
      includeHistory: true,
    });
    if (!snapshot.ok || !snapshot.historyComplete) {
      await releaseBillingCreateLock(shop);
      return Response.json(
        {
          ok: false as const,
          error: "Shopify billing status is temporarily unavailable. Please try again shortly.",
        },
        { status: 503 },
      );
    }
    if (snapshot.plan === planRaw) {
      await releaseBillingCreateLock(shop);
      return Response.json(
        { ok: false as const, error: "This plan is already active for the store." },
        { status: 409 },
      );
    }
    if (snapshot.state === "pending" || snapshot.pendingPlan) {
      await releaseBillingCreateLock(shop);
      return Response.json(
        {
          ok: false as const,
          error:
            "A subscription approval is already pending. Complete or wait for that Shopify confirmation before starting another.",
        },
        { status: 409 },
      );
    }

    const returnParams = new URLSearchParams({
      billing: "callback",
      shop,
      host,
    });
    const returnUrl = `${appUrl}${APP_EMBED_ENTRY_PATH}?${returnParams.toString()}`;

    const testMode = await resolveTestBilling(admin);
    if (!testMode.ok) {
      await releaseBillingCreateLock(shop);
      return Response.json({ ok: false as const, error: testMode.error }, { status: 503 });
    }
    const test = testMode.test;
    if (isIsolatedPreviewBillingHost(appUrl) && test !== true) {
      await releaseBillingCreateLock(shop);
      return Response.json(
        {
          ok: false as const,
          error: "Preview billing is allowed only as a Shopify test charge.",
        },
        { status: 503 },
      );
    }
    const trialDays = trialDaysForCreate(snapshot.trialEligible);
    const amount = Number(SUBSCRIPTION_AMOUNT_USD[planRaw]);

    if (!Number.isFinite(amount) || amount <= 0) {
      await releaseBillingCreateLock(shop);
      return Response.json(
        { ok: false as const, error: "Billing amount configuration error." },
        { status: 500 },
      );
    }

    const lineItems = [
      {
        plan: {
          appRecurringPricingDetails: {
            price: {
              amount,
              currencyCode: "USD" as const,
            },
            interval: "EVERY_30_DAYS" as const,
          },
        },
      },
    ];

    const response = await admin.graphql(
      `#graphql
      mutation CreateAppSubscription(
        $name: String!
        $returnUrl: URL!
        $trialDays: Int!
        $lineItems: [AppSubscriptionLineItemInput!]!
        $replacementBehavior: AppSubscriptionReplacementBehavior!
        $test: Boolean!
      ) {
        appSubscriptionCreate(
          name: $name
          returnUrl: $returnUrl
          trialDays: $trialDays
          lineItems: $lineItems
          replacementBehavior: $replacementBehavior
          test: $test
        ) {
          confirmationUrl
          userErrors {
            field
            message
          }
        }
      }`,
      {
        variables: {
          name: SUBSCRIPTION_DISPLAY_NAMES[planRaw],
          returnUrl,
          trialDays,
          lineItems,
          replacementBehavior: "APPLY_IMMEDIATELY",
          test,
        },
      },
    );

    const json = (await response.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        appSubscriptionCreate?: {
          confirmationUrl?: string | null;
          userErrors?: Array<{ message?: string }>;
        };
      };
    };

    const topErrors = json?.errors;
    if (topErrors?.length) {
      await releaseBillingCreateLock(shop);
      return Response.json(
        {
          ok: false as const,
          error: topErrors[0]?.message || "Billing request failed.",
        },
        { status: 400 },
      );
    }

    const payload = json?.data?.appSubscriptionCreate;
    const userErrors = payload?.userErrors ?? [];
    if (userErrors.length > 0) {
      await releaseBillingCreateLock(shop);
      return Response.json(
        {
          ok: false as const,
          error: userErrors.map((e) => e.message).filter(Boolean).join(" ") || "Billing error.",
        },
        { status: 400 },
      );
    }

    const confirmationUrl = payload?.confirmationUrl;
    if (!confirmationUrl) {
      const pendingOrActive = await readPendingAfterAmbiguousCreate(admin, shop);
      return Response.json(
        {
          ok: false as const,
          error: pendingOrActive
            ? "Shopify created a subscription, but the confirmation URL was missing. Reopen Pricing to continue the existing approval."
            : "No confirmation URL returned from Shopify.",
        },
        { status: 502 },
      );
    }

    return Response.json({
      ok: true as const,
      confirmationUrl,
    });
  } catch {
    const pendingOrActive = await readPendingAfterAmbiguousCreate(admin, shop);
    return Response.json(
      {
        ok: false as const,
        error: pendingOrActive
          ? "The billing request timed out after Shopify may have created a subscription. Reopen Pricing to continue the existing approval."
          : "Billing request failed. Please try again.",
      },
      { status: 502 },
    );
  }
}
