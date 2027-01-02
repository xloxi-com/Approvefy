-- Last Shopify-verified billing entitlement for fail-safe reads during API outages.
-- Does not grant a free plan: both columns stay null until an ACTIVE subscription is confirmed.
ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "billingVerifiedPlan" TEXT;
ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "billingVerifiedAt" TIMESTAMP(3);
