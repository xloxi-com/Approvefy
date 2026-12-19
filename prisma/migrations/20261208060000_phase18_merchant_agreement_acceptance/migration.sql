-- Phase 18: Versioned merchant agreement acceptance (DPA). Additive only. RLS deny-by-default.

CREATE TABLE IF NOT EXISTS "MerchantAgreementAcceptance" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "agreementType" TEXT NOT NULL,
    "agreementVersion" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorType" TEXT NOT NULL DEFAULT 'merchant_admin',
    "metadata" JSONB,
    CONSTRAINT "MerchantAgreementAcceptance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MerchantAgreementAcceptance_shop_type_version_key"
  ON "MerchantAgreementAcceptance"("shop", "agreementType", "agreementVersion");
CREATE INDEX IF NOT EXISTS "MerchantAgreementAcceptance_shop_acceptedAt_desc_idx"
  ON "MerchantAgreementAcceptance"("shop", "acceptedAt" DESC);

ALTER TABLE "MerchantAgreementAcceptance" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "MerchantAgreementAcceptance" FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "MerchantAgreementAcceptance" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "MerchantAgreementAcceptance" FROM authenticated;
  END IF;
END $$;
