-- Phase 13B: Additive durable fixed-window rate-limit buckets.
-- Zero destructive DDL. No FK to Registration (ephemeral security telemetry).

CREATE TABLE "RateLimitBucket" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RateLimitBucket_shop_scope_keyHash_windowStart_key"
  ON "RateLimitBucket"("shop", "scope", "keyHash", "windowStart");

CREATE INDEX "RateLimitBucket_expiresAt_idx"
  ON "RateLimitBucket"("expiresAt");

CREATE INDEX "RateLimitBucket_shop_expiresAt_idx"
  ON "RateLimitBucket"("shop", "expiresAt");

-- Deny-by-default RLS (mirror Phase 03C / 12)
ALTER TABLE "RateLimitBucket" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "RateLimitBucket" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "RateLimitBucket" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "RateLimitBucket" FROM authenticated;
  END IF;
END $$;
