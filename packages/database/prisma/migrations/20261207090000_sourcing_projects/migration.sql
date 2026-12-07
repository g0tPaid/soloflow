CREATE TABLE IF NOT EXISTS "sourcing_projects" (
  "id" TEXT PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "currency" TEXT NOT NULL,
  "stage" TEXT NOT NULL DEFAULT 'Project created',
  "published" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "sourcing_projects_customerId_createdAt_idx" ON "sourcing_projects"("customerId","createdAt");
CREATE TABLE IF NOT EXISTS "sourcing_project_products" (
  "id" TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "sourcing_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "specifications" TEXT NOT NULL DEFAULT '',
  "designUrl" TEXT,
  "productImageUrl" TEXT,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "sellingPrice" DECIMAL(18,4) CHECK ("sellingPrice" >= 0),
  "purchasePrice" DECIMAL(18,4) CHECK ("purchasePrice" >= 0),
  "supplierNotes" TEXT,
  "decision" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("decision" IN ('PENDING','APPROVED','REJECTED','REVISION_REQUESTED')),
  "revision" INTEGER NOT NULL DEFAULT 1,
  "customerComment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "sourcing_project_products_projectId_createdAt_idx" ON "sourcing_project_products"("projectId","createdAt");
