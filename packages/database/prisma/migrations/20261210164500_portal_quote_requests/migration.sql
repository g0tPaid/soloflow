CREATE TABLE IF NOT EXISTS "portal_quote_requests" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "clientRequestId" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "links" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "quantity" INTEGER,
  "photos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'RECEIVED',
  "quoteId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "portal_quote_requests_customerId_clientRequestId_key" ON "portal_quote_requests"("customerId", "clientRequestId");

CREATE INDEX IF NOT EXISTS "portal_quote_requests_organizationId_createdAt_idx" ON "portal_quote_requests"("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "portal_quote_requests_customerId_createdAt_idx" ON "portal_quote_requests"("customerId", "createdAt");
