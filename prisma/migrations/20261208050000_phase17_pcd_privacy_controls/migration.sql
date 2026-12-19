-- Phase 17: Additive PCD privacy controls (PersonalDataAccessLog, GdprDataRequestDelivery, AppSettings.privacySettings).
-- Zero destructive DDL. Deny-by-default RLS on new tables.

ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "privacySettings" JSONB;

CREATE TABLE IF NOT EXISTS "PersonalDataAccessLog" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT,
    "outcome" TEXT NOT NULL,
    "requestId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    CONSTRAINT "PersonalDataAccessLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PersonalDataAccessLog_shop_createdAt_desc_idx"
  ON "PersonalDataAccessLog"("shop", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "PersonalDataAccessLog_shop_resource_idx"
  ON "PersonalDataAccessLog"("shop", "resourceType", "resourceId");
CREATE INDEX IF NOT EXISTS "PersonalDataAccessLog_shop_action_createdAt_desc_idx"
  ON "PersonalDataAccessLog"("shop", "action", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "PersonalDataAccessLog_expiresAt_idx"
  ON "PersonalDataAccessLog"("expiresAt");

ALTER TABLE "PersonalDataAccessLog" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PersonalDataAccessLog" FROM PUBLIC;

CREATE TABLE IF NOT EXISTS "GdprDataRequestDelivery" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "shopifyDataRequestId" TEXT,
    "customerKeyHash" VARCHAR(64) NOT NULL,
    "packageCiphertext" TEXT NOT NULL,
    "downloadTokenHash" VARCHAR(64) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "matchedRegistrationCount" INTEGER NOT NULL DEFAULT 0,
    "notifyErrorCode" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "downloadedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GdprDataRequestDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GdprDataRequestDelivery_shop_downloadTokenHash_key"
  ON "GdprDataRequestDelivery"("shop", "downloadTokenHash");
CREATE INDEX IF NOT EXISTS "GdprDataRequestDelivery_shop_status_createdAt_desc_idx"
  ON "GdprDataRequestDelivery"("shop", "status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "GdprDataRequestDelivery_shop_customerKeyHash_idx"
  ON "GdprDataRequestDelivery"("shop", "customerKeyHash");
CREATE INDEX IF NOT EXISTS "GdprDataRequestDelivery_expiresAt_idx"
  ON "GdprDataRequestDelivery"("expiresAt");

ALTER TABLE "GdprDataRequestDelivery" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "GdprDataRequestDelivery" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "PersonalDataAccessLog" FROM anon;
    REVOKE ALL ON TABLE "GdprDataRequestDelivery" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "PersonalDataAccessLog" FROM authenticated;
    REVOKE ALL ON TABLE "GdprDataRequestDelivery" FROM authenticated;
  END IF;
END $$;
