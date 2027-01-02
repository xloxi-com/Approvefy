import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { invalidateAppInstallSetupCache } from "../lib/app-install.server";
import {
  invalidateAppSubscriptionCache,
  persistVerifiedBillingState,
} from "../lib/app-subscription.server";
import { invalidatePlanDerivedCaches } from "../lib/merchant-plan.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  invalidateAppSubscriptionCache(shop);
  invalidatePlanDerivedCaches(shop);
  invalidateAppInstallSetupCache(shop);
  await persistVerifiedBillingState(shop, null);

  // Tombstone offline refresh leases (bump generation) before Session delete so a
  // stale refresh worker cannot reclaim/persist under a recycled generation
  // (Phase 13J.7E / 13J.7E.1).
  try {
    const { revokeOfflineRefreshLeasesForShop } = await import(
      "../lib/offline-token-refresh-lease.server"
    );
    await revokeOfflineRefreshLeasesForShop(shop, db);
  } catch {
    // Schema may be absent when coordinator migration not applied.
  }

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // If this webhook already ran, the session may have been deleted previously.
  if (session) {
    await db.session.deleteMany({ where: { shop } });
  }

  return new Response();
};
