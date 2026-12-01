BEGIN;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "qcApprovalState" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalRevision" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalReason" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalDecidedAt" TIMESTAMP(3);
CREATE OR REPLACE FUNCTION enforce_invoice_qc_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."qcApprovalState" IS NOT NULL AND NEW."qcApprovalState" IS NULL THEN
    RAISE EXCEPTION 'QC approval requirement cannot be cleared';
  END IF;
  IF NEW."qcApprovalState" IN ('PENDING','ISSUE') AND NEW."fulfillmentStatus"::text IN ('SHIPPED_TO_CHINA_CENTER','SHIPPED_INTERNATIONAL','CUSTOMER_RECEIVED','ORDER_COMPLETED') THEN
    RAISE EXCEPTION 'Customer QC approval required before shipment';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS invoice_qc_approval_guard ON "invoices";
CREATE TRIGGER invoice_qc_approval_guard BEFORE UPDATE ON "invoices" FOR EACH ROW EXECUTE FUNCTION enforce_invoice_qc_approval();
COMMIT;
