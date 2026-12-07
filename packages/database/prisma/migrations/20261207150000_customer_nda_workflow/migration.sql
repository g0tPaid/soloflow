DO $ BEGIN
  CREATE TYPE "CustomerNdaStatus" AS ENUM ('DRAFT', 'PENDING', 'SIGNED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $;

CREATE TABLE IF NOT EXISTS "customer_ndas" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "status" "CustomerNdaStatus" NOT NULL DEFAULT 'DRAFT',
  "createdById" TEXT NOT NULL,
  "tokenHash" TEXT,
  "snapshot" JSONB NOT NULL,
  "customerSignature" TEXT,
  "consentText" TEXT,
  "consentAt" TIMESTAMP(3),
  "signerName" TEXT,
  "signerEmail" TEXT,
  "signerPhone" TEXT,
  "signedAt" TIMESTAMP(3),
  "signedIp" TEXT,
  "signedUserAgent" TEXT,
  "signedPdf" BYTEA,
  "signedPdfSha256" TEXT,
  "sentAt" TIMESTAMP(3),
  "lastSentAt" TIMESTAMP(3),
  "sentCount" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "customer_ndas_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_ndas_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "customer_ndas_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "customer_ndas_tokenHash_key" ON "customer_ndas"("tokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "customer_ndas_organizationId_number_key" ON "customer_ndas"("organizationId", "number");
CREATE INDEX IF NOT EXISTS "customer_ndas_organizationId_status_createdAt_idx" ON "customer_ndas"("organizationId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "customer_ndas_organizationId_customerId_createdAt_idx" ON "customer_ndas"("organizationId", "customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "customer_ndas_customerId_status_idx" ON "customer_ndas"("customerId", "status");

CREATE TABLE IF NOT EXISTS "customer_nda_events" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "ndaId" TEXT NOT NULL,
  "actorType" TEXT NOT NULL,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_nda_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_nda_events_ndaId_fkey" FOREIGN KEY ("ndaId") REFERENCES "customer_ndas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "customer_nda_events_organizationId_ndaId_createdAt_idx" ON "customer_nda_events"("organizationId", "ndaId", "createdAt");
