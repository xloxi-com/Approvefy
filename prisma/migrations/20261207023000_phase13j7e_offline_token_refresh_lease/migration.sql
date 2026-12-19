-- Phase 13J.7E: Additive OfflineTokenRefreshLease for distributed offline token refresh.
-- Stores NO accessToken / refreshToken / secrets. Zero destructive Session DDL.
-- Deny-by-default RLS (mirror Phase 03C / 13B / 13H.2).

CREATE TABLE "OfflineTokenRefreshLease" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "claimGeneration" INTEGER NOT NULL DEFAULT 0,
    "refreshStarted" BOOLEAN NOT NULL DEFAULT false,
    "lastStatus" TEXT NOT NULL DEFAULT 'idle',
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfflineTokenRefreshLease_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OfflineTokenRefreshLease_shop_sessionId_key"
  ON "OfflineTokenRefreshLease"("shop", "sessionId");

CREATE INDEX "OfflineTokenRefreshLease_shop_leaseExpiresAt_idx"
  ON "OfflineTokenRefreshLease"("shop", "leaseExpiresAt");

CREATE INDEX "OfflineTokenRefreshLease_leaseExpiresAt_idx"
  ON "OfflineTokenRefreshLease"("leaseExpiresAt");

ALTER TABLE "OfflineTokenRefreshLease" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "OfflineTokenRefreshLease" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "OfflineTokenRefreshLease" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "OfflineTokenRefreshLease" FROM authenticated;
  END IF;
END $$;
