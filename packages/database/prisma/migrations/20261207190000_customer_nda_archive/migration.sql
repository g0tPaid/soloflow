CREATE TABLE IF NOT EXISTS "customer_nda_documents" (
  "id" TEXT PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "filename" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "pdf" BYTEA NOT NULL,
  "uploadedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "customer_nda_documents_customerId_sha256_key" ON "customer_nda_documents"("customerId","sha256");
CREATE INDEX IF NOT EXISTS "customer_nda_documents_customerId_createdAt_idx" ON "customer_nda_documents"("customerId","createdAt");
