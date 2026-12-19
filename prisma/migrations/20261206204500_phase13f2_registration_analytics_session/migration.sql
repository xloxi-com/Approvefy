-- Phase 13F.2: Additive privacy-preserving registration analytics sessions.
-- Compact one-row-per-session model (not raw event + aggregate tables).
-- Zero destructive DDL. No FK to Registration/FormConfig (retention- and lifecycle-safe).

CREATE TABLE "RegistrationAnalyticsSession" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "sessionKeyHash" VARCHAR(64) NOT NULL,
    "viewedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "registrationId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistrationAnalyticsSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RegistrationAnalyticsSession_shop_formId_sessionKeyHash_key"
  ON "RegistrationAnalyticsSession"("shop", "formId", "sessionKeyHash");

CREATE INDEX "RegistrationAnalyticsSession_shop_viewedAt_idx"
  ON "RegistrationAnalyticsSession"("shop", "viewedAt");

CREATE INDEX "RegistrationAnalyticsSession_shop_startedAt_idx"
  ON "RegistrationAnalyticsSession"("shop", "startedAt");

CREATE INDEX "RegistrationAnalyticsSession_shop_submittedAt_idx"
  ON "RegistrationAnalyticsSession"("shop", "submittedAt");

CREATE INDEX "RegistrationAnalyticsSession_shop_formId_viewedAt_idx"
  ON "RegistrationAnalyticsSession"("shop", "formId", "viewedAt");

CREATE INDEX "RegistrationAnalyticsSession_expiresAt_idx"
  ON "RegistrationAnalyticsSession"("expiresAt");

CREATE INDEX "RegistrationAnalyticsSession_shop_expiresAt_idx"
  ON "RegistrationAnalyticsSession"("shop", "expiresAt");

-- Deny-by-default RLS (mirror Phase 03C / 12 / 13B)
ALTER TABLE "RegistrationAnalyticsSession" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "RegistrationAnalyticsSession" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "RegistrationAnalyticsSession" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "RegistrationAnalyticsSession" FROM authenticated;
  END IF;
END $$;
