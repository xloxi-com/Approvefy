-- Additive email delivery preference, send-event ledger, and Resend usage counters.
-- Zero destructive DDL. Existing SmtpSettings rows stay unchanged.
-- Rollback: remove EmailUsageCounter, EmailSendEvent, and EmailDeliverySettings.
-- After rollback, shops with SMTP continue on the previous SMTP-only send path.

CREATE TABLE "EmailDeliverySettings" (
    "shop" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailDeliverySettings_pkey" PRIMARY KEY ("shop")
);

CREATE TABLE "EmailSendEvent" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailSendEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailSendEvent_shop_eventKey_key"
  ON "EmailSendEvent"("shop", "eventKey");

CREATE INDEX "EmailSendEvent_shop_createdAt_desc_idx"
  ON "EmailSendEvent"("shop", "createdAt" DESC);

CREATE TABLE "EmailUsageCounter" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailUsageCounter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailUsageCounter_scope_shop_period_key"
  ON "EmailUsageCounter"("scope", "shop", "period");

CREATE INDEX "EmailUsageCounter_shop_period_idx"
  ON "EmailUsageCounter"("shop", "period");

ALTER TABLE "EmailDeliverySettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailSendEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailUsageCounter" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "EmailDeliverySettings" FROM PUBLIC;
REVOKE ALL ON TABLE "EmailSendEvent" FROM PUBLIC;
REVOKE ALL ON TABLE "EmailUsageCounter" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "EmailDeliverySettings" FROM anon;
    REVOKE ALL ON TABLE "EmailSendEvent" FROM anon;
    REVOKE ALL ON TABLE "EmailUsageCounter" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "EmailDeliverySettings" FROM authenticated;
    REVOKE ALL ON TABLE "EmailSendEvent" FROM authenticated;
    REVOKE ALL ON TABLE "EmailUsageCounter" FROM authenticated;
  END IF;
END $$;
