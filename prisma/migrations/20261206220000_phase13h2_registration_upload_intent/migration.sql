-- Phase 13H.2: Additive RegistrationUploadIntent for secure direct document upload.
-- Temporary authorization + verification metadata. No FK to Registration (cleanup-safe).
-- Zero destructive DDL. Deny-by-default RLS (mirror Phase 03C / 12 / 13B / 13F.2).

CREATE TABLE "RegistrationUploadIntent" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "attemptKeyHash" VARCHAR(64) NOT NULL,
    "bucket" TEXT NOT NULL,
    "objectPath" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "declaredMimeType" TEXT NOT NULL,
    "declaredByteSize" INTEGER NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'authorized',
    "authorizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "tokenValidUntil" TIMESTAMP(3) NOT NULL,
    "cleanupEligibleAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "verifiedMimeType" TEXT,
    "verifiedByteSize" INTEGER,
    "sha256" TEXT,
    "rejectReason" TEXT,
    "claimRegistrationId" TEXT,
    "claimedAt" TIMESTAMP(3),
    "cleanedAt" TIMESTAMP(3),
    "cleanupAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistrationUploadIntent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RegistrationUploadIntent_bucket_objectPath_key"
  ON "RegistrationUploadIntent"("bucket", "objectPath");

CREATE INDEX "RegistrationUploadIntent_shop_attempt_state_idx"
  ON "RegistrationUploadIntent"("shop", "attemptId", "state");

CREATE INDEX "RegistrationUploadIntent_shop_state_expires_idx"
  ON "RegistrationUploadIntent"("shop", "state", "expiresAt");

CREATE INDEX "RegistrationUploadIntent_shop_form_field_state_idx"
  ON "RegistrationUploadIntent"("shop", "formId", "fieldKey", "state");

CREATE INDEX "RegistrationUploadIntent_shop_cleanup_idx"
  ON "RegistrationUploadIntent"("shop", "state", "cleanupEligibleAt");

CREATE INDEX "RegistrationUploadIntent_claim_shop_idx"
  ON "RegistrationUploadIntent"("claimRegistrationId", "shop");

CREATE INDEX "RegistrationUploadIntent_tokenValidUntil_idx"
  ON "RegistrationUploadIntent"("tokenValidUntil");

-- Deny-by-default RLS — never expose via public Supabase Data API
ALTER TABLE "RegistrationUploadIntent" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "RegistrationUploadIntent" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "RegistrationUploadIntent" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "RegistrationUploadIntent" FROM authenticated;
  END IF;
END $$;
