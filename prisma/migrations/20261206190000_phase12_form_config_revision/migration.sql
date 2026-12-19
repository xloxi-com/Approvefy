-- Phase 12: Additive FormConfig revision history + saveGeneration CAS token
-- Zero destructive DDL (no DROP, no RENAME, no type rewrite, no NOT NULL without safe default).

-- AlterTable: optimistic concurrency token (existing rows get 0)
ALTER TABLE "FormConfig" ADD COLUMN IF NOT EXISTS "saveGeneration" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex: composite unique for tenant-safe FormConfigRevision FK
CREATE UNIQUE INDEX IF NOT EXISTS "FormConfig_id_shop_key" ON "FormConfig"("id", "shop");

-- CreateTable
CREATE TABLE "FormConfigRevision" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "configHash" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changeSummary" TEXT,
    "changeSource" TEXT NOT NULL,
    "actorId" TEXT,
    "restoredFromId" TEXT,
    "restoredFromVersion" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormConfigRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FormConfigRevision_shop_formId_version_key"
  ON "FormConfigRevision"("shop", "formId", "version");

-- CreateIndex
CREATE INDEX "FormConfigRevision_shop_formId_createdAt_desc_idx"
  ON "FormConfigRevision"("shop", "formId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "FormConfigRevision_shop_createdAt_desc_idx"
  ON "FormConfigRevision"("shop", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "FormConfigRevision_shop_formId_configHash_idx"
  ON "FormConfigRevision"("shop", "formId", "configHash");

-- AddForeignKey (tenant-safe composite FK; CASCADE when FormConfig permanently deleted)
ALTER TABLE "FormConfigRevision"
  ADD CONSTRAINT "FormConfigRevision_formId_shop_fkey"
  FOREIGN KEY ("formId", "shop") REFERENCES "FormConfig"("id", "shop")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Deny-by-default Row-Level Security & privilege revocation (mirror Phase 03C)
ALTER TABLE "FormConfigRevision" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "FormConfigRevision" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "FormConfigRevision" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "FormConfigRevision" FROM authenticated;
  END IF;
END $$;
