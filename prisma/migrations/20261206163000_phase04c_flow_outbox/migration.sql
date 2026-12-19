-- Phase 04C: Additive Shopify Flow durable outbox + lifecycle sequence
-- Zero destructive DDL (no DROP, no RENAME, no type rewrite, no NOT NULL without safe default).

-- AlterTable
ALTER TABLE "Registration" ADD COLUMN "flowLifecycleSeq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "FlowOutbox" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "transitionKey" TEXT NOT NULL,
    "lifecycleSeq" INTEGER NOT NULL,
    "handle" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "claimGeneration" INTEGER NOT NULL DEFAULT 0,
    "dispatchStarted" BOOLEAN NOT NULL DEFAULT false,
    "lastErrorCode" TEXT,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "payloadScrubbed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlowOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FlowOutbox_shop_eventId_key" ON "FlowOutbox"("shop", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "FlowOutbox_shop_reg_seq_kind_key" ON "FlowOutbox"("shop", "registrationId", "lifecycleSeq", "kind");

-- CreateIndex
CREATE INDEX "FlowOutbox_shop_status_nextAttemptAt_idx" ON "FlowOutbox"("shop", "status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "FlowOutbox_shop_leaseExpiresAt_idx" ON "FlowOutbox"("shop", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "FlowOutbox_shop_registrationId_createdAt_desc_idx" ON "FlowOutbox"("shop", "registrationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "FlowOutbox_status_nextAttemptAt_idx" ON "FlowOutbox"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "FlowOutbox_shop_status_createdAt_idx" ON "FlowOutbox"("shop", "status", "createdAt");

-- AddForeignKey (tenant-safe composite FK; ON DELETE RESTRICT — explicit GDPR cleanup)
ALTER TABLE "FlowOutbox" ADD CONSTRAINT "FlowOutbox_registrationId_shop_fkey" FOREIGN KEY ("registrationId", "shop") REFERENCES "Registration"("id", "shop") ON DELETE RESTRICT ON UPDATE CASCADE;
