ALTER TABLE "sourcing_projects"
  ADD COLUMN IF NOT EXISTS "milestoneDates" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "details" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "sampleQuoteId" TEXT,
  ADD COLUMN IF NOT EXISTS "sampleInvoiceId" TEXT,
  ADD COLUMN IF NOT EXISTS "samplePaymentId" TEXT;

CREATE INDEX IF NOT EXISTS "sourcing_projects_sampleQuoteId_idx" ON "sourcing_projects"("sampleQuoteId");
CREATE INDEX IF NOT EXISTS "sourcing_projects_sampleInvoiceId_idx" ON "sourcing_projects"("sampleInvoiceId");
CREATE INDEX IF NOT EXISTS "sourcing_projects_samplePaymentId_idx" ON "sourcing_projects"("samplePaymentId");
ALTER TABLE "sourcing_projects" ALTER COLUMN "stage" SET DEFAULT 'Contacted Sourcing Center';

ALTER TABLE "sourcing_project_images"
  ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'Other',
  ADD COLUMN IF NOT EXISTS "notes" TEXT NOT NULL DEFAULT '';
