import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import {
  invalidateAppSubscriptionCache,
  persistVerifiedBillingState,
} from "../lib/app-subscription.server";
import { normalizeSubscriptionStatus } from "../lib/billing-lifecycle";
import { invalidatePlanDerivedCaches } from "../lib/merchant-plan.server";

const TERMINAL_OR_HOLD_STATUSES = new Set(["CANCELLED", "FROZEN", "DECLINED", "EXPIRED"]);

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);
  invalidateAppSubscriptionCache(shop);
  invalidatePlanDerivedCaches(shop);

  const subscription =
    payload && typeof payload === "object" && "app_subscription" in payload
      ? (payload as { app_subscription?: { name?: unknown; status?: unknown } }).app_subscription
      : null;
  const status = normalizeSubscriptionStatus(
    typeof subscription?.status === "string" ? subscription.status : "",
  );
  // Fail closed on terminal/hold events, including delayed or replayed deliveries.
  // Never restore the 24h fallback from a webhook payload; only a live Shopify read may persist a plan.
  if (TERMINAL_OR_HOLD_STATUSES.has(status) || !status) {
    await persistVerifiedBillingState(shop, null);
  }

  return new Response();
};
