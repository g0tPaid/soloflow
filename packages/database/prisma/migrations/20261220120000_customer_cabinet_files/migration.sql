CREATE TABLE "customer_cabinet_files" (
  "id" TEXT PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "projectId" TEXT,
  "productId" TEXT,
  "name" TEXT NOT NULL,
  "folder" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "sizeBytes" BIGINT NOT NULL,
  "storageKey" TEXT NOT NULL UNIQUE,
  "shared" BOOLEAN NOT NULL DEFAULT false,
  "source" TEXT NOT NULL DEFAULT 'STAFF',
  "staffSeenAt" TIMESTAMP(3),
  "customerSeenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "customer_cabinet_files_customerId_createdAt_idx" ON "customer_cabinet_files"("customerId","createdAt");
