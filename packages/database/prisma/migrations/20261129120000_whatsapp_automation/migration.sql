CREATE TABLE IF NOT EXISTS "whatsapp_settings" (
  "organizationId" TEXT PRIMARY KEY REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "config" JSONB NOT NULL DEFAULT '{}',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "whatsapp_outbox" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "customerId" TEXT NOT NULL,
  "trigger" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "templateName" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "params" JSONB NOT NULL,
  "context" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_CONFIRMATION',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3),
  "lockedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "providerMessageId" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_outbox_organizationId_dedupeKey_key" ON "whatsapp_outbox"("organizationId", "dedupeKey");
CREATE INDEX IF NOT EXISTS "whatsapp_outbox_status_nextAttemptAt_idx" ON "whatsapp_outbox"("status", "nextAttemptAt");
CREATE INDEX IF NOT EXISTS "whatsapp_outbox_organizationId_createdAt_idx" ON "whatsapp_outbox"("organizationId", "createdAt");
