CREATE TABLE "invoice_qc_photos" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "dataUrl" TEXT NOT NULL,
  CONSTRAINT "invoice_qc_photos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "invoice_qc_photos_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "invoice_qc_photos_invoiceId_position_idx" ON "invoice_qc_photos"("invoiceId","position");
