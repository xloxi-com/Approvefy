-- Phase 03C: Strictly Additive B2B Persistence, Approval Audit Log & Private Registration File Metadata
-- Zero destructive DDL (no DROP, no RENAME, no type rewrite, no NOT NULL without safe default).

-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN     "b2bAccessSettings" JSONB,
ADD COLUMN     "customerAccountsVersion" TEXT;

-- AlterTable
ALTER TABLE "Registration" ADD COLUMN     "approvalError" TEXT,
ADD COLUMN     "approvalLeaseExpiresAt" TIMESTAMP(3),
ADD COLUMN     "approvalOperationId" TEXT,
ADD COLUMN     "approvalState" TEXT,
ADD COLUMN     "approvalVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "approvalVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "registrationType" TEXT,
ADD COLUMN     "shopifyCompanyContactId" TEXT,
ADD COLUMN     "shopifyCompanyId" TEXT,
ADD COLUMN     "shopifyCompanyLocationId" TEXT;

-- CreateTable
CREATE TABLE "ApprovalAuditLog" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "registrationId" TEXT,
    "operationId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "previousState" TEXT,
    "newState" TEXT,
    "outcome" TEXT NOT NULL,
    "errorCode" TEXT,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationFile" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "storageProvider" TEXT NOT NULL DEFAULT 'supabase_private',
    "bucket" TEXT NOT NULL,
    "objectPath" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "sha256" TEXT,
    "migrationStatus" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "RegistrationFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApprovalAuditLog_shop_createdAt_desc_idx" ON "ApprovalAuditLog"("shop", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ApprovalAuditLog_shop_registrationId_createdAt_desc_idx" ON "ApprovalAuditLog"("shop", "registrationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ApprovalAuditLog_shop_operationId_idx" ON "ApprovalAuditLog"("shop", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalAuditLog_shop_operationId_eventType_key" ON "ApprovalAuditLog"("shop", "operationId", "eventType");

-- CreateIndex
CREATE INDEX "RegistrationFile_shop_registrationId_idx" ON "RegistrationFile"("shop", "registrationId");

-- CreateIndex
CREATE INDEX "RegistrationFile_shop_createdAt_desc_idx" ON "RegistrationFile"("shop", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "RegistrationFile_shop_migrationStatus_idx" ON "RegistrationFile"("shop", "migrationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationFile_bucket_objectPath_key" ON "RegistrationFile"("bucket", "objectPath");

-- CreateIndex
CREATE INDEX "Registration_shop_shopifyCompanyId_idx" ON "Registration"("shop", "shopifyCompanyId");

-- CreateIndex
CREATE INDEX "Registration_shop_approvalState_idx" ON "Registration"("shop", "approvalState");

-- CreateIndex
CREATE INDEX "Registration_shop_registrationType_idx" ON "Registration"("shop", "registrationType");

-- CreateIndex
CREATE UNIQUE INDEX "Registration_id_shop_key" ON "Registration"("id", "shop");

-- AddForeignKey (DB-enforced tenant ownership + safe ON DELETE RESTRICT)
ALTER TABLE "RegistrationFile" ADD CONSTRAINT "RegistrationFile_registrationId_shop_fkey" FOREIGN KEY ("registrationId", "shop") REFERENCES "Registration"("id", "shop") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Deny-by-default Row-Level Security & privilege revocation on new V2 tables
-- (Blocks unauthorized direct Data API access while preserving trusted Prisma server-side owner access.)
ALTER TABLE "ApprovalAuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RegistrationFile" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "ApprovalAuditLog" FROM PUBLIC;
REVOKE ALL ON TABLE "RegistrationFile" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ApprovalAuditLog" FROM anon;
    REVOKE ALL ON TABLE "RegistrationFile" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ApprovalAuditLog" FROM authenticated;
    REVOKE ALL ON TABLE "RegistrationFile" FROM authenticated;
  END IF;
END $$;
