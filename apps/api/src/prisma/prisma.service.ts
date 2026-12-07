import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@flowbooks/database';

/**
 * Idempotent ALTERs matching packages/database/prisma/migrations.
 * Covers production DBs where migrate history was marked applied (or skipped)
 * but columns/enums were never added — the failure mode behind login 500s and
 * invoice create 500s.
 */
export const REQUIRED_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "customer_wallets" (
    "customerId" TEXT NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "customer_wallets_pkey" PRIMARY KEY ("customerId"),
    CONSTRAINT "customer_wallets_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "customers"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "customer_wallets_balance_nonnegative_check" CHECK ("balance" >= 0),
    CONSTRAINT "customer_wallets_currency_code_check" CHECK ("currency" ~ '^[A-Z]{3}$')
  )`,
  `CREATE TABLE IF NOT EXISTS "customer_wallet_transactions" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL REFERENCES "customer_wallets"("customerId") ON DELETE CASCADE ON UPDATE CASCADE,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_wallet_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_wallet_transactions_currency_code_check" CHECK ("currency" ~ '^[A-Z]{3}$')
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "customer_wallet_transactions_customerId_idempotencyKey_key"
    ON "customer_wallet_transactions"("customerId", "idempotencyKey")`,
  `CREATE INDEX IF NOT EXISTS "customer_wallet_transactions_customerId_createdAt_idx"
    ON "customer_wallet_transactions"("customerId", "createdAt")`,
  `CREATE OR REPLACE FUNCTION create_customer_welcome_wallet()
    RETURNS TRIGGER AS $$
    DECLARE wallet_rows INTEGER;
    BEGIN
      INSERT INTO "customer_wallets" ("customerId", "balance", "currency", "createdAt", "updatedAt")
      VALUES (NEW."id", 5.00, 'USD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("customerId") DO NOTHING;
      GET DIAGNOSTICS wallet_rows = ROW_COUNT;
      IF wallet_rows = 1 THEN
        INSERT INTO "customer_wallet_transactions"
          ("id", "customerId", "type", "amount", "currency", "description", "idempotencyKey", "createdAt")
        VALUES
          ('welcome-' || NEW."id", NEW."id", 'WELCOME_GIFT', 5.00, 'USD',
           'Sourcing Center welcome gift', 'WELCOME_GIFT_V1', CURRENT_TIMESTAMP)
        ON CONFLICT ("customerId", "idempotencyKey") DO NOTHING;
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql`,
  `DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'customers_welcome_wallet_after_insert'
          AND tgrelid = 'customers'::regclass
          AND NOT tgisinternal
      ) THEN
        CREATE TRIGGER customers_welcome_wallet_after_insert
          AFTER INSERT ON "customers"
          FOR EACH ROW EXECUTE FUNCTION create_customer_welcome_wallet();
      END IF;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    $`,
  `CREATE TABLE IF NOT EXISTS "export_accounting_workspaces" (
  "organizationId" TEXT PRIMARY KEY REFERENCES "organizations"("id") ON DELETE CASCADE,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "data" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE TABLE IF NOT EXISTS "export_accounting_history" (
  "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "revision" INTEGER NOT NULL,
  "actorId" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("organizationId", "revision")
)`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentContact" JSONB`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "staffSyncedAt" TIMESTAMP(3)`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "isDropshipper" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "dropshipperNumber" TEXT`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "dropshipperPrefix" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "partnerOrderNumber" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "endRecipientName" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "endRecipientAddress" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentCarrier" TEXT`,
  `CREATE TABLE IF NOT EXISTS "dropship_portals" (
    "customerId" TEXT PRIMARY KEY REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE "dropship_portals" ADD COLUMN IF NOT EXISTS "linkNonce" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentWeightKg" DECIMAL(10,3)`,
  `CREATE TABLE IF NOT EXISTS "dropship_stock" (
    "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "allocated" DECIMAL(12,4) NOT NULL,
    PRIMARY KEY ("customerId","productId"),
    CHECK ("allocated" >= 0)
  )`,
  `ALTER TABLE "dropship_stock" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT`,
  `CREATE TABLE IF NOT EXISTS "dropship_imported_shipments" (
  "customerId" TEXT PRIMARY KEY REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "rows" JSONB NOT NULL
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dropship_portals_tokenHash_key" ON "dropship_portals"("tokenHash")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "customers_organizationId_dropshipperNumber_key" ON "customers"("organizationId", "dropshipperNumber")`,
  `WITH missing AS (
    SELECT "id", "organizationId", ROW_NUMBER() OVER (PARTITION BY "organizationId" ORDER BY "createdAt", "id") AS row
    FROM "customers" WHERE "isDropshipper" AND "dropshipperNumber" IS NULL
  ), available AS (
    SELECT org.id, LPAD(n::TEXT, 4, '0') AS number, ROW_NUMBER() OVER (PARTITION BY org.id ORDER BY CASE WHEN n = 0 THEN 10000 ELSE n END) AS row
    FROM (SELECT DISTINCT "organizationId" AS id FROM missing) org
    CROSS JOIN GENERATE_SERIES(0, 9999) n
    WHERE NOT EXISTS (SELECT 1 FROM "customers" c WHERE c."organizationId" = org.id AND c."dropshipperNumber" = LPAD(n::TEXT, 4, '0'))
  )
  UPDATE "customers" c SET "dropshipperNumber" = a.number
  FROM missing m JOIN available a ON a.id = m."organizationId" AND a.row = m.row
  WHERE c.id = m.id AND c."dropshipperNumber" IS NULL`,
  `DO $$ BEGIN
    ALTER TABLE "customers" ADD CONSTRAINT "customers_dropshipper_number_format_check"
      CHECK ("dropshipperNumber" IS NULL OR "dropshipperNumber" ~ '^[0-9]{4}$');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "customers" ADD CONSTRAINT "customers_dropshipper_number_required_check"
      CHECK (NOT "isDropshipper" OR "dropshipperNumber" IS NOT NULL);
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3)`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3)`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "fxRates" JSON NOT NULL DEFAULT '{"USD":1,"CNY":7.25,"EUR":0.92,"GBP":0.79}'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "costCurrency" TEXT NOT NULL DEFAULT 'CNY'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "dashboardCurrency" TEXT NOT NULL DEFAULT 'USD'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "fxEnabled" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "quotePrefix" TEXT NOT NULL DEFAULT 'QUO'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "quoteNextNum" INTEGER NOT NULL DEFAULT 1`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shippingCostCny" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "inputTaxRate" DECIMAL(5,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "inputTaxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "vendorId" TEXT`,
  `ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "unitCostCny" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `DO $$ BEGIN ALTER TYPE "ShippingMethod" ADD VALUE 'LOCAL'; EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN ALTER TYPE "ShippingTerms" ADD VALUE 'LOCAL'; EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'CONVERTED');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "vendors" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "address" JSONB NOT NULL DEFAULT '{}',
    "taxId" TEXT,
    "notes" TEXT,
    "customFields" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "vendors_organizationId_idx" ON "vendors"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "vendors_organizationId_email_idx" ON "vendors"("organizationId", "email")`,
  `DO $$ BEGIN
    ALTER TABLE "vendors" ADD CONSTRAINT "vendors_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "invoices" ALTER COLUMN "customerId" DROP NOT NULL;
  EXCEPTION WHEN others THEN NULL; END $$`,
  `CREATE INDEX IF NOT EXISTS "invoices_organizationId_vendorId_idx" ON "invoices"("organizationId", "vendorId")`,
  `DO $$ BEGIN
    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_vendorId_fkey"
      FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "quotes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "shipping" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "shippingMethod" "ShippingMethod",
    "shippingTerms" "ShippingTerms",
    "shippingFromCountry" TEXT,
    "shippingToCountry" TEXT,
    "notes" TEXT,
    "convertedInvoiceId" TEXT,
    "customFields" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE TABLE IF NOT EXISTS "quote_items" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT,
    "description" TEXT NOT NULL,
    "imageUrl" TEXT,
    "quantity" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    CONSTRAINT "quote_items_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "quotes_organizationId_number_key" ON "quotes"("organizationId", "number")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_idx" ON "quotes"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_status_idx" ON "quotes"("organizationId", "status")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_customerId_idx" ON "quotes"("organizationId", "customerId")`,
  `CREATE INDEX IF NOT EXISTS "quote_items_quoteId_idx" ON "quote_items"("quoteId")`,
  `CREATE TABLE IF NOT EXISTS "quote_pdf_versions" (
  "quoteId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quote_pdf_versions_pkey" PRIMARY KEY ("quoteId", "version"),
  CONSTRAINT "quote_pdf_versions_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_convertedInvoiceId_fkey"
      FOREIGN KEY ("convertedInvoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quoteId_fkey"
      FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "trackInventory" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "quantityOnHand" DECIMAL(12,4) NOT NULL DEFAULT 0`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "reorderLevel" DECIMAL(12,4) NOT NULL DEFAULT 0`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `DO $$ BEGIN
    CREATE TYPE "StockMovementType" AS ENUM ('ADJUSTMENT', 'RECEIVE', 'SALE', 'RETURN');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "stock_movements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "type" "StockMovementType" NOT NULL DEFAULT 'ADJUSTMENT',
    "quantityChange" DECIMAL(12,4) NOT NULL,
    "quantityAfter" DECIMAL(12,4) NOT NULL,
    "note" TEXT,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_organizationId_productId_idx" ON "stock_movements"("organizationId", "productId")`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_organizationId_createdAt_idx" ON "stock_movements"("organizationId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_referenceType_referenceId_idx" ON "stock_movements"("referenceType", "referenceId")`,
  `DO $$ BEGIN
    ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK', 'CARD', 'MOBILE', 'OTHER');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "amountPaid" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS "payments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "payments_organizationId_idx" ON "payments"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "payments_invoiceId_idx" ON "payments"("invoiceId")`,
  `CREATE INDEX IF NOT EXISTS "payments_paidAt_idx" ON "payments"("paidAt")`,
  `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3)`,
  `DO $$ BEGIN
    ALTER TABLE "payments" ADD CONSTRAINT "payments_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey"
      FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "organization_invites" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "role" "MemberRole" NOT NULL DEFAULT 'EMPLOYEE',
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "invitedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "organization_invites_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_invites_tokenHash_key" ON "organization_invites"("tokenHash")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_invites_organizationId_email_key" ON "organization_invites"("organizationId", "email")`,
  `CREATE INDEX IF NOT EXISTS "organization_invites_organizationId_idx" ON "organization_invites"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "organization_invites_email_idx" ON "organization_invites"("email")`,
  `DO $$ BEGIN
    ALTER TABLE "organization_invites" ADD CONSTRAINT "organization_invites_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "organization_invites" ADD CONSTRAINT "organization_invites_invitedById_fkey"
      FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "quote_items" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS "invoice_items_invoiceId_sortOrder_idx" ON "invoice_items"("invoiceId", "sortOrder")`,
  `CREATE INDEX IF NOT EXISTS "quote_items_quoteId_sortOrder_idx" ON "quote_items"("quoteId", "sortOrder")`,
  `DO $$ BEGIN
    CREATE TYPE "FulfillmentStatus" AS ENUM (
      'LOCAL_ORDERING_COMPLETED',
      'WAREHOUSE_RECEIVED',
      'QC_COMPLETED',
      'SHIPPED_TO_CHINA_CENTER',
      'SHIPPED_INTERNATIONAL',
      'CUSTOMER_RECEIVED',
      'ORDER_COMPLETED'
    );
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TYPE "FulfillmentStatus" ADD VALUE IF NOT EXISTS 'WAREHOUSE_RECEIVED' AFTER 'LOCAL_ORDERING_COMPLETED'`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "fulfillmentStatus" "FulfillmentStatus"`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "localTrackingNumber" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "internationalTrackingNumber" TEXT`,
  `CREATE INDEX IF NOT EXISTS "invoices_organizationId_fulfillmentStatus_idx" ON "invoices"("organizationId", "fulfillmentStatus")`,
  `DO $$ BEGIN
    CREATE TYPE "FulfillmentHistoryAction" AS ENUM ('ON', 'OFF');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "invoice_fulfillment_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "status" "FulfillmentStatus" NOT NULL,
    "action" "FulfillmentHistoryAction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invoice_fulfillment_events_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "invoice_fulfillment_events_invoiceId_createdAt_idx" ON "invoice_fulfillment_events"("invoiceId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "invoice_fulfillment_events_organizationId_idx" ON "invoice_fulfillment_events"("organizationId")`,
  `DO $$ BEGIN
    ALTER TABLE "invoice_fulfillment_events" ADD CONSTRAINT "invoice_fulfillment_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "invoice_fulfillment_events" ADD CONSTRAINT "invoice_fulfillment_events_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "invoices_organizationId_clientRequestId_key" ON "invoices"("organizationId", "clientRequestId") WHERE "clientRequestId" IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_idx" ON "audit_logs"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_entityType_idx" ON "audit_logs"("organizationId", "entityType")`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_createdAt_idx" ON "audit_logs"("organizationId", "createdAt")`,
  `DO $$ BEGIN
    ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "_boot_schema_ensure" (
    "id" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "_boot_schema_ensure_pkey" PRIMARY KEY ("id")
  )`,
] as const;

const DATA_BACKFILL_MARKER_ID = 'data-backfill-v1';

/** Row rewrites. Skipped after the first successful run (see `_boot_schema_ensure`). */
export const DATA_BACKFILL_STATEMENTS = [
  `UPDATE "invoices" SET "amountPaid" = "total" WHERE "status" = 'PAID' AND "amountPaid" = 0`,
  `INSERT INTO "payments" ("id", "organizationId", "invoiceId", "amount", "paidAt", "method", "createdAt", "updatedAt")
   SELECT
     'c' || substr(md5(i."id" || ':paid-backfill'), 1, 24),
     i."organizationId",
     i."id",
     i."total",
     COALESCE(i."updatedAt", i."issueDate", i."createdAt"),
     'CASH',
     NOW(),
     NOW()
   FROM "invoices" i
   WHERE i."status" = 'PAID'
     AND i."total" > 0
     AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."invoiceId" = i."id")`,
  // Only documents whose lines are all still 0. A later save (0, 1, 2, …) must not be rewritten on the next boot.
  `WITH ranked AS (
    SELECT
      i."id",
      ROW_NUMBER() OVER (PARTITION BY i."invoiceId" ORDER BY i."id") - 1 AS "ord"
    FROM "invoice_items" i
    WHERE NOT EXISTS (
      SELECT 1
      FROM "invoice_items" other
      WHERE other."invoiceId" = i."invoiceId"
        AND other."sortOrder" <> 0
    )
  )
  UPDATE "invoice_items" AS items
  SET "sortOrder" = ranked."ord"
  FROM ranked
  WHERE items."id" = ranked."id"
    AND items."sortOrder" IS DISTINCT FROM ranked."ord"`,
  `WITH ranked AS (
    SELECT
      q."id",
      ROW_NUMBER() OVER (PARTITION BY q."quoteId" ORDER BY q."id") - 1 AS "ord"
    FROM "quote_items" q
    WHERE NOT EXISTS (
      SELECT 1
      FROM "quote_items" other
      WHERE other."quoteId" = q."quoteId"
        AND other."sortOrder" <> 0
    )
  )
  UPDATE "quote_items" AS items
  SET "sortOrder" = ranked."ord"
  FROM ranked
  WHERE items."id" = ranked."id"
    AND items."sortOrder" IS DISTINCT FROM ranked."ord"`,
] as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    await this.$connect();
    // Verify the actual runtime database, not just the deployment migration target.
    // The additional phone is nullable; the ALTER preserves all existing rows.
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "alternatePhone" TEXT`);
      await tx.customer.findFirst({ select: { id: true, alternatePhone: true } });
    });
    this.logger.log('Customer additional phone database column verified');
    await this.ensureRequiredSchema();
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "quotes" ADD COLUMN IF NOT EXISTS "portalVisible" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);`);
      await tx.quote.findFirst({select:{id:true,portalVisible:true,deletedAt:true}});
    });
    // Use the same live Prisma connection as invoice writes, not a separate
    // deployment-time CLI connection. Do not serve traffic until the table exists.
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "public"."invoice_qc_photos" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "invoiceId" TEXT NOT NULL REFERENCES "public"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        "position" INTEGER NOT NULL,
        "dataUrl" TEXT NOT NULL
      )`);
      await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "invoice_qc_photos_invoiceId_position_idx" ON "public"."invoice_qc_photos"("invoiceId", "position")`);
      await tx.invoiceQcPhoto.findFirst({ select: { id: true } });
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "public"."invoice_package_photos" ("id" TEXT PRIMARY KEY, "invoiceId" TEXT NOT NULL UNIQUE REFERENCES "public"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE, "dataUrl" TEXT NOT NULL)`);
      await tx.invoicePackagePhoto.findFirst({select:{id:true}});
      await tx.$executeRawUnsafe(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "qcApprovalState" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalRevision" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalReason" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalDecidedAt" TIMESTAMP(3)`);
      await tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION enforce_invoice_qc_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."qcApprovalState" IS NOT NULL AND NEW."qcApprovalState" IS NULL THEN
    RAISE EXCEPTION 'QC approval requirement cannot be cleared';
  END IF;
  IF NEW."qcApprovalState" IN ('PENDING','ISSUE') AND NEW."fulfillmentStatus"::text IN ('SHIPPED_TO_CHINA_CENTER','SHIPPED_INTERNATIONAL','CUSTOMER_RECEIVED','ORDER_COMPLETED') THEN
    RAISE EXCEPTION 'Customer QC approval required before shipment';
  END IF;
  RETURN NEW;
END;
$$`);
      await tx.$executeRawUnsafe(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoice_qc_approval_guard' AND tgrelid = 'public.invoices'::regclass) THEN
          CREATE TRIGGER invoice_qc_approval_guard BEFORE UPDATE ON "invoices" FOR EACH ROW EXECUTE FUNCTION enforce_invoice_qc_approval();
        END IF;
      END $$`);
      await tx.invoice.findFirst({select:{qcApprovalState:true,qcApprovalRevision:true,qcApprovalReason:true,qcApprovalDecidedAt:true}});

    });
    this.logger.log('QC photo database table verified');
    // The production migration history can skip newly introduced tables. Ensure
    // both meeting tables exist on the actual runtime connection before readiness.
    await this.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('soloflow-google-calendar-schema-v1',0))::text AS locked`;
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "google_calendar_connections" (
 "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "encryptedRefreshToken" TEXT NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 PRIMARY KEY ("organizationId","userId")
)`);
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "customer_meetings" (
 "id" TEXT PRIMARY KEY,
 "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "hostUserId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "startsAt" TIMESTAMP(3) NOT NULL,
 "endsAt" TIMESTAMP(3) NOT NULL,
 "timeZone" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PENDING',
 "meetUrl" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
)`);
      await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "customer_meetings_organizationId_customerId_startsAt_idx" ON "customer_meetings"("organizationId","customerId","startsAt")`);
      await tx.googleCalendarConnection.findFirst({select:{organizationId:true,userId:true,encryptedRefreshToken:true,updatedAt:true}});
      await tx.customerMeeting.findFirst({select:{id:true,organizationId:true,customerId:true,hostUserId:true,startsAt:true,endsAt:true,timeZone:true,status:true,meetUrl:true,createdAt:true,updatedAt:true}});
    });
    this.logger.log('Google Calendar database tables verified');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /** Idempotent column/table repair. Invoice reads call this again after a query failure. */
  async ensureRequiredSchema() {
    for (const sql of REQUIRED_SCHEMA_STATEMENTS) {
      try {
        await this.$executeRawUnsafe(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Fresh DBs may not have tables yet; migrate deploy / db push creates them.
        this.logger.warn(`Schema ensure skipped: ${message}`);
      }
    }

    await this.runDataBackfill();
  }

  private async runDataBackfill() {
    if (process.env.SOLOFLOW_SKIP_BOOT_DATA_BACKFILL === 'true') {
      this.logger.log('Skipping boot data backfill (SOLOFLOW_SKIP_BOOT_DATA_BACKFILL=true)');
      return;
    }

    try {
      const existing = await this.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "_boot_schema_ensure" WHERE "id" = '${DATA_BACKFILL_MARKER_ID}' LIMIT 1`,
      );
      if (existing.length > 0) return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Boot data backfill skipped; marker lookup failed: ${message}`);
      return;
    }

    for (const sql of DATA_BACKFILL_STATEMENTS) {
      try {
        await this.$executeRawUnsafe(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Boot data backfill skipped: ${message}`);
        return;
      }
    }

    try {
      await this.$executeRawUnsafe(
        `INSERT INTO "_boot_schema_ensure" ("id", "completedAt") VALUES ('${DATA_BACKFILL_MARKER_ID}', CURRENT_TIMESTAMP) ON CONFLICT ("id") DO NOTHING`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Boot data backfill marker insert failed: ${message}`);
    }
  }
}
)
  )
  `CREATE TABLE IF NOT EXISTS "customer_wallet_transactions" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL REFERENCES "customer_wallets"("customerId") ON DELETE CASCADE ON UPDATE CASCADE,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_wallet_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_wallet_transactions_currency_code_check" CHECK ("currency" ~ '^[A-Z]{3}`,
  `CREATE TABLE IF NOT EXISTS "export_accounting_workspaces" (
  "organizationId" TEXT PRIMARY KEY REFERENCES "organizations"("id") ON DELETE CASCADE,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "data" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE TABLE IF NOT EXISTS "export_accounting_history" (
  "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "revision" INTEGER NOT NULL,
  "actorId" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("organizationId", "revision")
)`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentContact" JSONB`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "staffSyncedAt" TIMESTAMP(3)`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "isDropshipper" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "dropshipperNumber" TEXT`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "dropshipperPrefix" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "partnerOrderNumber" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "endRecipientName" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "endRecipientAddress" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentCarrier" TEXT`,
  `CREATE TABLE IF NOT EXISTS "dropship_portals" (
    "customerId" TEXT PRIMARY KEY REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE "dropship_portals" ADD COLUMN IF NOT EXISTS "linkNonce" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentWeightKg" DECIMAL(10,3)`,
  `CREATE TABLE IF NOT EXISTS "dropship_stock" (
    "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "allocated" DECIMAL(12,4) NOT NULL,
    PRIMARY KEY ("customerId","productId"),
    CHECK ("allocated" >= 0)
  )`,
  `ALTER TABLE "dropship_stock" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT`,
  `CREATE TABLE IF NOT EXISTS "dropship_imported_shipments" (
  "customerId" TEXT PRIMARY KEY REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "rows" JSONB NOT NULL
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dropship_portals_tokenHash_key" ON "dropship_portals"("tokenHash")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "customers_organizationId_dropshipperNumber_key" ON "customers"("organizationId", "dropshipperNumber")`,
  `WITH missing AS (
    SELECT "id", "organizationId", ROW_NUMBER() OVER (PARTITION BY "organizationId" ORDER BY "createdAt", "id") AS row
    FROM "customers" WHERE "isDropshipper" AND "dropshipperNumber" IS NULL
  ), available AS (
    SELECT org.id, LPAD(n::TEXT, 4, '0') AS number, ROW_NUMBER() OVER (PARTITION BY org.id ORDER BY CASE WHEN n = 0 THEN 10000 ELSE n END) AS row
    FROM (SELECT DISTINCT "organizationId" AS id FROM missing) org
    CROSS JOIN GENERATE_SERIES(0, 9999) n
    WHERE NOT EXISTS (SELECT 1 FROM "customers" c WHERE c."organizationId" = org.id AND c."dropshipperNumber" = LPAD(n::TEXT, 4, '0'))
  )
  UPDATE "customers" c SET "dropshipperNumber" = a.number
  FROM missing m JOIN available a ON a.id = m."organizationId" AND a.row = m.row
  WHERE c.id = m.id AND c."dropshipperNumber" IS NULL`,
  `DO $$ BEGIN
    ALTER TABLE "customers" ADD CONSTRAINT "customers_dropshipper_number_format_check"
      CHECK ("dropshipperNumber" IS NULL OR "dropshipperNumber" ~ '^[0-9]{4}$');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "customers" ADD CONSTRAINT "customers_dropshipper_number_required_check"
      CHECK (NOT "isDropshipper" OR "dropshipperNumber" IS NOT NULL);
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3)`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3)`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "fxRates" JSON NOT NULL DEFAULT '{"USD":1,"CNY":7.25,"EUR":0.92,"GBP":0.79}'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "costCurrency" TEXT NOT NULL DEFAULT 'CNY'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "dashboardCurrency" TEXT NOT NULL DEFAULT 'USD'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "fxEnabled" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "quotePrefix" TEXT NOT NULL DEFAULT 'QUO'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "quoteNextNum" INTEGER NOT NULL DEFAULT 1`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shippingCostCny" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "inputTaxRate" DECIMAL(5,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "inputTaxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "vendorId" TEXT`,
  `ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "unitCostCny" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `DO $$ BEGIN ALTER TYPE "ShippingMethod" ADD VALUE 'LOCAL'; EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN ALTER TYPE "ShippingTerms" ADD VALUE 'LOCAL'; EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'CONVERTED');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "vendors" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "address" JSONB NOT NULL DEFAULT '{}',
    "taxId" TEXT,
    "notes" TEXT,
    "customFields" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "vendors_organizationId_idx" ON "vendors"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "vendors_organizationId_email_idx" ON "vendors"("organizationId", "email")`,
  `DO $$ BEGIN
    ALTER TABLE "vendors" ADD CONSTRAINT "vendors_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "invoices" ALTER COLUMN "customerId" DROP NOT NULL;
  EXCEPTION WHEN others THEN NULL; END $$`,
  `CREATE INDEX IF NOT EXISTS "invoices_organizationId_vendorId_idx" ON "invoices"("organizationId", "vendorId")`,
  `DO $$ BEGIN
    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_vendorId_fkey"
      FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "quotes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "shipping" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "shippingMethod" "ShippingMethod",
    "shippingTerms" "ShippingTerms",
    "shippingFromCountry" TEXT,
    "shippingToCountry" TEXT,
    "notes" TEXT,
    "convertedInvoiceId" TEXT,
    "customFields" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE TABLE IF NOT EXISTS "quote_items" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT,
    "description" TEXT NOT NULL,
    "imageUrl" TEXT,
    "quantity" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    CONSTRAINT "quote_items_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "quotes_organizationId_number_key" ON "quotes"("organizationId", "number")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_idx" ON "quotes"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_status_idx" ON "quotes"("organizationId", "status")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_customerId_idx" ON "quotes"("organizationId", "customerId")`,
  `CREATE INDEX IF NOT EXISTS "quote_items_quoteId_idx" ON "quote_items"("quoteId")`,
  `CREATE TABLE IF NOT EXISTS "quote_pdf_versions" (
  "quoteId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quote_pdf_versions_pkey" PRIMARY KEY ("quoteId", "version"),
  CONSTRAINT "quote_pdf_versions_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_convertedInvoiceId_fkey"
      FOREIGN KEY ("convertedInvoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quoteId_fkey"
      FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "trackInventory" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "quantityOnHand" DECIMAL(12,4) NOT NULL DEFAULT 0`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "reorderLevel" DECIMAL(12,4) NOT NULL DEFAULT 0`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `DO $$ BEGIN
    CREATE TYPE "StockMovementType" AS ENUM ('ADJUSTMENT', 'RECEIVE', 'SALE', 'RETURN');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "stock_movements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "type" "StockMovementType" NOT NULL DEFAULT 'ADJUSTMENT',
    "quantityChange" DECIMAL(12,4) NOT NULL,
    "quantityAfter" DECIMAL(12,4) NOT NULL,
    "note" TEXT,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_organizationId_productId_idx" ON "stock_movements"("organizationId", "productId")`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_organizationId_createdAt_idx" ON "stock_movements"("organizationId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_referenceType_referenceId_idx" ON "stock_movements"("referenceType", "referenceId")`,
  `DO $$ BEGIN
    ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK', 'CARD', 'MOBILE', 'OTHER');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "amountPaid" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS "payments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "payments_organizationId_idx" ON "payments"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "payments_invoiceId_idx" ON "payments"("invoiceId")`,
  `CREATE INDEX IF NOT EXISTS "payments_paidAt_idx" ON "payments"("paidAt")`,
  `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3)`,
  `DO $$ BEGIN
    ALTER TABLE "payments" ADD CONSTRAINT "payments_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey"
      FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "organization_invites" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "role" "MemberRole" NOT NULL DEFAULT 'EMPLOYEE',
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "invitedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "organization_invites_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_invites_tokenHash_key" ON "organization_invites"("tokenHash")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_invites_organizationId_email_key" ON "organization_invites"("organizationId", "email")`,
  `CREATE INDEX IF NOT EXISTS "organization_invites_organizationId_idx" ON "organization_invites"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "organization_invites_email_idx" ON "organization_invites"("email")`,
  `DO $$ BEGIN
    ALTER TABLE "organization_invites" ADD CONSTRAINT "organization_invites_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "organization_invites" ADD CONSTRAINT "organization_invites_invitedById_fkey"
      FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "quote_items" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS "invoice_items_invoiceId_sortOrder_idx" ON "invoice_items"("invoiceId", "sortOrder")`,
  `CREATE INDEX IF NOT EXISTS "quote_items_quoteId_sortOrder_idx" ON "quote_items"("quoteId", "sortOrder")`,
  `DO $$ BEGIN
    CREATE TYPE "FulfillmentStatus" AS ENUM (
      'LOCAL_ORDERING_COMPLETED',
      'WAREHOUSE_RECEIVED',
      'QC_COMPLETED',
      'SHIPPED_TO_CHINA_CENTER',
      'SHIPPED_INTERNATIONAL',
      'CUSTOMER_RECEIVED',
      'ORDER_COMPLETED'
    );
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TYPE "FulfillmentStatus" ADD VALUE IF NOT EXISTS 'WAREHOUSE_RECEIVED' AFTER 'LOCAL_ORDERING_COMPLETED'`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "fulfillmentStatus" "FulfillmentStatus"`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "localTrackingNumber" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "internationalTrackingNumber" TEXT`,
  `CREATE INDEX IF NOT EXISTS "invoices_organizationId_fulfillmentStatus_idx" ON "invoices"("organizationId", "fulfillmentStatus")`,
  `DO $$ BEGIN
    CREATE TYPE "FulfillmentHistoryAction" AS ENUM ('ON', 'OFF');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "invoice_fulfillment_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "status" "FulfillmentStatus" NOT NULL,
    "action" "FulfillmentHistoryAction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invoice_fulfillment_events_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "invoice_fulfillment_events_invoiceId_createdAt_idx" ON "invoice_fulfillment_events"("invoiceId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "invoice_fulfillment_events_organizationId_idx" ON "invoice_fulfillment_events"("organizationId")`,
  `DO $$ BEGIN
    ALTER TABLE "invoice_fulfillment_events" ADD CONSTRAINT "invoice_fulfillment_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "invoice_fulfillment_events" ADD CONSTRAINT "invoice_fulfillment_events_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "invoices_organizationId_clientRequestId_key" ON "invoices"("organizationId", "clientRequestId") WHERE "clientRequestId" IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_idx" ON "audit_logs"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_entityType_idx" ON "audit_logs"("organizationId", "entityType")`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_createdAt_idx" ON "audit_logs"("organizationId", "createdAt")`,
  `DO $$ BEGIN
    ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "_boot_schema_ensure" (
    "id" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "_boot_schema_ensure_pkey" PRIMARY KEY ("id")
  )`,
] as const;

const DATA_BACKFILL_MARKER_ID = 'data-backfill-v1';

/** Row rewrites. Skipped after the first successful run (see `_boot_schema_ensure`). */
export const DATA_BACKFILL_STATEMENTS = [
  `UPDATE "invoices" SET "amountPaid" = "total" WHERE "status" = 'PAID' AND "amountPaid" = 0`,
  `INSERT INTO "payments" ("id", "organizationId", "invoiceId", "amount", "paidAt", "method", "createdAt", "updatedAt")
   SELECT
     'c' || substr(md5(i."id" || ':paid-backfill'), 1, 24),
     i."organizationId",
     i."id",
     i."total",
     COALESCE(i."updatedAt", i."issueDate", i."createdAt"),
     'CASH',
     NOW(),
     NOW()
   FROM "invoices" i
   WHERE i."status" = 'PAID'
     AND i."total" > 0
     AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."invoiceId" = i."id")`,
  // Only documents whose lines are all still 0. A later save (0, 1, 2, …) must not be rewritten on the next boot.
  `WITH ranked AS (
    SELECT
      i."id",
      ROW_NUMBER() OVER (PARTITION BY i."invoiceId" ORDER BY i."id") - 1 AS "ord"
    FROM "invoice_items" i
    WHERE NOT EXISTS (
      SELECT 1
      FROM "invoice_items" other
      WHERE other."invoiceId" = i."invoiceId"
        AND other."sortOrder" <> 0
    )
  )
  UPDATE "invoice_items" AS items
  SET "sortOrder" = ranked."ord"
  FROM ranked
  WHERE items."id" = ranked."id"
    AND items."sortOrder" IS DISTINCT FROM ranked."ord"`,
  `WITH ranked AS (
    SELECT
      q."id",
      ROW_NUMBER() OVER (PARTITION BY q."quoteId" ORDER BY q."id") - 1 AS "ord"
    FROM "quote_items" q
    WHERE NOT EXISTS (
      SELECT 1
      FROM "quote_items" other
      WHERE other."quoteId" = q."quoteId"
        AND other."sortOrder" <> 0
    )
  )
  UPDATE "quote_items" AS items
  SET "sortOrder" = ranked."ord"
  FROM ranked
  WHERE items."id" = ranked."id"
    AND items."sortOrder" IS DISTINCT FROM ranked."ord"`,
] as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    await this.$connect();
    // Verify the actual runtime database, not just the deployment migration target.
    // The additional phone is nullable; the ALTER preserves all existing rows.
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "alternatePhone" TEXT`);
      await tx.customer.findFirst({ select: { id: true, alternatePhone: true } });
    });
    this.logger.log('Customer additional phone database column verified');
    await this.ensureRequiredSchema();
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "quotes" ADD COLUMN IF NOT EXISTS "portalVisible" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);`);
      await tx.quote.findFirst({select:{id:true,portalVisible:true,deletedAt:true}});
    });
    // Use the same live Prisma connection as invoice writes, not a separate
    // deployment-time CLI connection. Do not serve traffic until the table exists.
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "public"."invoice_qc_photos" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "invoiceId" TEXT NOT NULL REFERENCES "public"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        "position" INTEGER NOT NULL,
        "dataUrl" TEXT NOT NULL
      )`);
      await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "invoice_qc_photos_invoiceId_position_idx" ON "public"."invoice_qc_photos"("invoiceId", "position")`);
      await tx.invoiceQcPhoto.findFirst({ select: { id: true } });
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "public"."invoice_package_photos" ("id" TEXT PRIMARY KEY, "invoiceId" TEXT NOT NULL UNIQUE REFERENCES "public"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE, "dataUrl" TEXT NOT NULL)`);
      await tx.invoicePackagePhoto.findFirst({select:{id:true}});
      await tx.$executeRawUnsafe(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "qcApprovalState" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalRevision" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalReason" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalDecidedAt" TIMESTAMP(3)`);
      await tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION enforce_invoice_qc_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."qcApprovalState" IS NOT NULL AND NEW."qcApprovalState" IS NULL THEN
    RAISE EXCEPTION 'QC approval requirement cannot be cleared';
  END IF;
  IF NEW."qcApprovalState" IN ('PENDING','ISSUE') AND NEW."fulfillmentStatus"::text IN ('SHIPPED_TO_CHINA_CENTER','SHIPPED_INTERNATIONAL','CUSTOMER_RECEIVED','ORDER_COMPLETED') THEN
    RAISE EXCEPTION 'Customer QC approval required before shipment';
  END IF;
  RETURN NEW;
END;
$$`);
      await tx.$executeRawUnsafe(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoice_qc_approval_guard' AND tgrelid = 'public.invoices'::regclass) THEN
          CREATE TRIGGER invoice_qc_approval_guard BEFORE UPDATE ON "invoices" FOR EACH ROW EXECUTE FUNCTION enforce_invoice_qc_approval();
        END IF;
      END $$`);
      await tx.invoice.findFirst({select:{qcApprovalState:true,qcApprovalRevision:true,qcApprovalReason:true,qcApprovalDecidedAt:true}});

    });
    this.logger.log('QC photo database table verified');
    // The production migration history can skip newly introduced tables. Ensure
    // both meeting tables exist on the actual runtime connection before readiness.
    await this.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('soloflow-google-calendar-schema-v1',0))::text AS locked`;
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "google_calendar_connections" (
 "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "encryptedRefreshToken" TEXT NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 PRIMARY KEY ("organizationId","userId")
)`);
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "customer_meetings" (
 "id" TEXT PRIMARY KEY,
 "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "hostUserId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "startsAt" TIMESTAMP(3) NOT NULL,
 "endsAt" TIMESTAMP(3) NOT NULL,
 "timeZone" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PENDING',
 "meetUrl" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
)`);
      await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "customer_meetings_organizationId_customerId_startsAt_idx" ON "customer_meetings"("organizationId","customerId","startsAt")`);
      await tx.googleCalendarConnection.findFirst({select:{organizationId:true,userId:true,encryptedRefreshToken:true,updatedAt:true}});
      await tx.customerMeeting.findFirst({select:{id:true,organizationId:true,customerId:true,hostUserId:true,startsAt:true,endsAt:true,timeZone:true,status:true,meetUrl:true,createdAt:true,updatedAt:true}});
    });
    this.logger.log('Google Calendar database tables verified');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /** Idempotent column/table repair. Invoice reads call this again after a query failure. */
  async ensureRequiredSchema() {
    for (const sql of REQUIRED_SCHEMA_STATEMENTS) {
      try {
        await this.$executeRawUnsafe(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Fresh DBs may not have tables yet; migrate deploy / db push creates them.
        this.logger.warn(`Schema ensure skipped: ${message}`);
      }
    }

    await this.runDataBackfill();
  }

  private async runDataBackfill() {
    if (process.env.SOLOFLOW_SKIP_BOOT_DATA_BACKFILL === 'true') {
      this.logger.log('Skipping boot data backfill (SOLOFLOW_SKIP_BOOT_DATA_BACKFILL=true)');
      return;
    }

    try {
      const existing = await this.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "_boot_schema_ensure" WHERE "id" = '${DATA_BACKFILL_MARKER_ID}' LIMIT 1`,
      );
      if (existing.length > 0) return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Boot data backfill skipped; marker lookup failed: ${message}`);
      return;
    }

    for (const sql of DATA_BACKFILL_STATEMENTS) {
      try {
        await this.$executeRawUnsafe(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Boot data backfill skipped: ${message}`);
        return;
      }
    }

    try {
      await this.$executeRawUnsafe(
        `INSERT INTO "_boot_schema_ensure" ("id", "completedAt") VALUES ('${DATA_BACKFILL_MARKER_ID}', CURRENT_TIMESTAMP) ON CONFLICT ("id") DO NOTHING`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Boot data backfill marker insert failed: ${message}`);
    }
  }
}
)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "customer_wallet_transactions_customerId_idempotencyKey_key"
    ON "customer_wallet_transactions"("customerId", "idempotencyKey")`,
  `CREATE INDEX IF NOT EXISTS "customer_wallet_transactions_customerId_createdAt_idx"
    ON "customer_wallet_transactions"("customerId", "createdAt")`,
  `CREATE OR REPLACE FUNCTION create_customer_welcome_wallet()
    RETURNS TRIGGER AS $
    DECLARE wallet_rows INTEGER;
    BEGIN
      INSERT INTO "customer_wallets" ("customerId", "balance", "currency", "createdAt", "updatedAt")
      VALUES (NEW."id", 5.00, 'USD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("customerId") DO NOTHING;
      GET DIAGNOSTICS wallet_rows = ROW_COUNT;
      IF wallet_rows = 1 THEN
        INSERT INTO "customer_wallet_transactions"
          ("id", "customerId", "type", "amount", "currency", "description", "idempotencyKey", "createdAt")
        VALUES
          ('welcome-' || NEW."id", NEW."id", 'WELCOME_GIFT', 5.00, 'USD',
           'Sourcing Center welcome gift', 'WELCOME_GIFT_V1', CURRENT_TIMESTAMP)
        ON CONFLICT ("customerId", "idempotencyKey") DO NOTHING;
      END IF;
      RETURN NEW;
    END;
    $ LANGUAGE plpgsql`,
  `DO $
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'customers_welcome_wallet_after_insert'
          AND tgrelid = 'customers'::regclass
          AND NOT tgisinternal
      ) THEN
        CREATE TRIGGER customers_welcome_wallet_after_insert
          AFTER INSERT ON "customers"
          FOR EACH ROW EXECUTE FUNCTION create_customer_welcome_wallet();
      END IF;
    END;
    $`,`,
  `CREATE TABLE IF NOT EXISTS "export_accounting_workspaces" (
  "organizationId" TEXT PRIMARY KEY REFERENCES "organizations"("id") ON DELETE CASCADE,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "data" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE TABLE IF NOT EXISTS "export_accounting_history" (
  "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "revision" INTEGER NOT NULL,
  "actorId" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("organizationId", "revision")
)`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentContact" JSONB`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "staffSyncedAt" TIMESTAMP(3)`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "isDropshipper" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "dropshipperNumber" TEXT`,
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "dropshipperPrefix" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "partnerOrderNumber" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "endRecipientName" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "endRecipientAddress" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentCarrier" TEXT`,
  `CREATE TABLE IF NOT EXISTS "dropship_portals" (
    "customerId" TEXT PRIMARY KEY REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE "dropship_portals" ADD COLUMN IF NOT EXISTS "linkNonce" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shipmentWeightKg" DECIMAL(10,3)`,
  `CREATE TABLE IF NOT EXISTS "dropship_stock" (
    "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "allocated" DECIMAL(12,4) NOT NULL,
    PRIMARY KEY ("customerId","productId"),
    CHECK ("allocated" >= 0)
  )`,
  `ALTER TABLE "dropship_stock" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT`,
  `CREATE TABLE IF NOT EXISTS "dropship_imported_shipments" (
  "customerId" TEXT PRIMARY KEY REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "rows" JSONB NOT NULL
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dropship_portals_tokenHash_key" ON "dropship_portals"("tokenHash")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "customers_organizationId_dropshipperNumber_key" ON "customers"("organizationId", "dropshipperNumber")`,
  `WITH missing AS (
    SELECT "id", "organizationId", ROW_NUMBER() OVER (PARTITION BY "organizationId" ORDER BY "createdAt", "id") AS row
    FROM "customers" WHERE "isDropshipper" AND "dropshipperNumber" IS NULL
  ), available AS (
    SELECT org.id, LPAD(n::TEXT, 4, '0') AS number, ROW_NUMBER() OVER (PARTITION BY org.id ORDER BY CASE WHEN n = 0 THEN 10000 ELSE n END) AS row
    FROM (SELECT DISTINCT "organizationId" AS id FROM missing) org
    CROSS JOIN GENERATE_SERIES(0, 9999) n
    WHERE NOT EXISTS (SELECT 1 FROM "customers" c WHERE c."organizationId" = org.id AND c."dropshipperNumber" = LPAD(n::TEXT, 4, '0'))
  )
  UPDATE "customers" c SET "dropshipperNumber" = a.number
  FROM missing m JOIN available a ON a.id = m."organizationId" AND a.row = m.row
  WHERE c.id = m.id AND c."dropshipperNumber" IS NULL`,
  `DO $$ BEGIN
    ALTER TABLE "customers" ADD CONSTRAINT "customers_dropshipper_number_format_check"
      CHECK ("dropshipperNumber" IS NULL OR "dropshipperNumber" ~ '^[0-9]{4}$');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "customers" ADD CONSTRAINT "customers_dropshipper_number_required_check"
      CHECK (NOT "isDropshipper" OR "dropshipperNumber" IS NOT NULL);
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3)`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3)`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "fxRates" JSON NOT NULL DEFAULT '{"USD":1,"CNY":7.25,"EUR":0.92,"GBP":0.79}'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "costCurrency" TEXT NOT NULL DEFAULT 'CNY'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "dashboardCurrency" TEXT NOT NULL DEFAULT 'USD'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "fxEnabled" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "quotePrefix" TEXT NOT NULL DEFAULT 'QUO'`,
  `ALTER TABLE "organization_settings" ADD COLUMN IF NOT EXISTS "quoteNextNum" INTEGER NOT NULL DEFAULT 1`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "shippingCostCny" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "inputTaxRate" DECIMAL(5,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "inputTaxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "vendorId" TEXT`,
  `ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "unitCostCny" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `DO $$ BEGIN ALTER TYPE "ShippingMethod" ADD VALUE 'LOCAL'; EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN ALTER TYPE "ShippingTerms" ADD VALUE 'LOCAL'; EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'CONVERTED');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "vendors" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "address" JSONB NOT NULL DEFAULT '{}',
    "taxId" TEXT,
    "notes" TEXT,
    "customFields" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "vendors_organizationId_idx" ON "vendors"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "vendors_organizationId_email_idx" ON "vendors"("organizationId", "email")`,
  `DO $$ BEGIN
    ALTER TABLE "vendors" ADD CONSTRAINT "vendors_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "invoices" ALTER COLUMN "customerId" DROP NOT NULL;
  EXCEPTION WHEN others THEN NULL; END $$`,
  `CREATE INDEX IF NOT EXISTS "invoices_organizationId_vendorId_idx" ON "invoices"("organizationId", "vendorId")`,
  `DO $$ BEGIN
    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_vendorId_fkey"
      FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "quotes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "shipping" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "shippingMethod" "ShippingMethod",
    "shippingTerms" "ShippingTerms",
    "shippingFromCountry" TEXT,
    "shippingToCountry" TEXT,
    "notes" TEXT,
    "convertedInvoiceId" TEXT,
    "customFields" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE TABLE IF NOT EXISTS "quote_items" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT,
    "description" TEXT NOT NULL,
    "imageUrl" TEXT,
    "quantity" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    CONSTRAINT "quote_items_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "quotes_organizationId_number_key" ON "quotes"("organizationId", "number")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_idx" ON "quotes"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_status_idx" ON "quotes"("organizationId", "status")`,
  `CREATE INDEX IF NOT EXISTS "quotes_organizationId_customerId_idx" ON "quotes"("organizationId", "customerId")`,
  `CREATE INDEX IF NOT EXISTS "quote_items_quoteId_idx" ON "quote_items"("quoteId")`,
  `CREATE TABLE IF NOT EXISTS "quote_pdf_versions" (
  "quoteId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quote_pdf_versions_pkey" PRIMARY KEY ("quoteId", "version"),
  CONSTRAINT "quote_pdf_versions_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_convertedInvoiceId_fkey"
      FOREIGN KEY ("convertedInvoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quoteId_fkey"
      FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "trackInventory" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "quantityOnHand" DECIMAL(12,4) NOT NULL DEFAULT 0`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "reorderLevel" DECIMAL(12,4) NOT NULL DEFAULT 0`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `DO $$ BEGIN
    CREATE TYPE "StockMovementType" AS ENUM ('ADJUSTMENT', 'RECEIVE', 'SALE', 'RETURN');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "stock_movements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "type" "StockMovementType" NOT NULL DEFAULT 'ADJUSTMENT',
    "quantityChange" DECIMAL(12,4) NOT NULL,
    "quantityAfter" DECIMAL(12,4) NOT NULL,
    "note" TEXT,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_organizationId_productId_idx" ON "stock_movements"("organizationId", "productId")`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_organizationId_createdAt_idx" ON "stock_movements"("organizationId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "stock_movements_referenceType_referenceId_idx" ON "stock_movements"("referenceType", "referenceId")`,
  `DO $$ BEGIN
    ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK', 'CARD', 'MOBILE', 'OTHER');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "amountPaid" DECIMAL(12,2) NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS "payments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "payments_organizationId_idx" ON "payments"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "payments_invoiceId_idx" ON "payments"("invoiceId")`,
  `CREATE INDEX IF NOT EXISTS "payments_paidAt_idx" ON "payments"("paidAt")`,
  `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3)`,
  `DO $$ BEGIN
    ALTER TABLE "payments" ADD CONSTRAINT "payments_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey"
      FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "organization_invites" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "role" "MemberRole" NOT NULL DEFAULT 'EMPLOYEE',
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "invitedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "organization_invites_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_invites_tokenHash_key" ON "organization_invites"("tokenHash")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_invites_organizationId_email_key" ON "organization_invites"("organizationId", "email")`,
  `CREATE INDEX IF NOT EXISTS "organization_invites_organizationId_idx" ON "organization_invites"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "organization_invites_email_idx" ON "organization_invites"("email")`,
  `DO $$ BEGIN
    ALTER TABLE "organization_invites" ADD CONSTRAINT "organization_invites_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "organization_invites" ADD CONSTRAINT "organization_invites_invitedById_fkey"
      FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "quote_items" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS "invoice_items_invoiceId_sortOrder_idx" ON "invoice_items"("invoiceId", "sortOrder")`,
  `CREATE INDEX IF NOT EXISTS "quote_items_quoteId_sortOrder_idx" ON "quote_items"("quoteId", "sortOrder")`,
  `DO $$ BEGIN
    CREATE TYPE "FulfillmentStatus" AS ENUM (
      'LOCAL_ORDERING_COMPLETED',
      'WAREHOUSE_RECEIVED',
      'QC_COMPLETED',
      'SHIPPED_TO_CHINA_CENTER',
      'SHIPPED_INTERNATIONAL',
      'CUSTOMER_RECEIVED',
      'ORDER_COMPLETED'
    );
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TYPE "FulfillmentStatus" ADD VALUE IF NOT EXISTS 'WAREHOUSE_RECEIVED' AFTER 'LOCAL_ORDERING_COMPLETED'`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "fulfillmentStatus" "FulfillmentStatus"`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "localTrackingNumber" TEXT`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "internationalTrackingNumber" TEXT`,
  `CREATE INDEX IF NOT EXISTS "invoices_organizationId_fulfillmentStatus_idx" ON "invoices"("organizationId", "fulfillmentStatus")`,
  `DO $$ BEGIN
    CREATE TYPE "FulfillmentHistoryAction" AS ENUM ('ON', 'OFF');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "invoice_fulfillment_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "status" "FulfillmentStatus" NOT NULL,
    "action" "FulfillmentHistoryAction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invoice_fulfillment_events_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "invoice_fulfillment_events_invoiceId_createdAt_idx" ON "invoice_fulfillment_events"("invoiceId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "invoice_fulfillment_events_organizationId_idx" ON "invoice_fulfillment_events"("organizationId")`,
  `DO $$ BEGIN
    ALTER TABLE "invoice_fulfillment_events" ADD CONSTRAINT "invoice_fulfillment_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "invoice_fulfillment_events" ADD CONSTRAINT "invoice_fulfillment_events_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "invoices_organizationId_clientRequestId_key" ON "invoices"("organizationId", "clientRequestId") WHERE "clientRequestId" IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_idx" ON "audit_logs"("organizationId")`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_entityType_idx" ON "audit_logs"("organizationId", "entityType")`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_createdAt_idx" ON "audit_logs"("organizationId", "createdAt")`,
  `DO $$ BEGIN
    ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `CREATE TABLE IF NOT EXISTS "_boot_schema_ensure" (
    "id" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "_boot_schema_ensure_pkey" PRIMARY KEY ("id")
  )`,
] as const;

const DATA_BACKFILL_MARKER_ID = 'data-backfill-v1';

/** Row rewrites. Skipped after the first successful run (see `_boot_schema_ensure`). */
export const DATA_BACKFILL_STATEMENTS = [
  `UPDATE "invoices" SET "amountPaid" = "total" WHERE "status" = 'PAID' AND "amountPaid" = 0`,
  `INSERT INTO "payments" ("id", "organizationId", "invoiceId", "amount", "paidAt", "method", "createdAt", "updatedAt")
   SELECT
     'c' || substr(md5(i."id" || ':paid-backfill'), 1, 24),
     i."organizationId",
     i."id",
     i."total",
     COALESCE(i."updatedAt", i."issueDate", i."createdAt"),
     'CASH',
     NOW(),
     NOW()
   FROM "invoices" i
   WHERE i."status" = 'PAID'
     AND i."total" > 0
     AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."invoiceId" = i."id")`,
  // Only documents whose lines are all still 0. A later save (0, 1, 2, …) must not be rewritten on the next boot.
  `WITH ranked AS (
    SELECT
      i."id",
      ROW_NUMBER() OVER (PARTITION BY i."invoiceId" ORDER BY i."id") - 1 AS "ord"
    FROM "invoice_items" i
    WHERE NOT EXISTS (
      SELECT 1
      FROM "invoice_items" other
      WHERE other."invoiceId" = i."invoiceId"
        AND other."sortOrder" <> 0
    )
  )
  UPDATE "invoice_items" AS items
  SET "sortOrder" = ranked."ord"
  FROM ranked
  WHERE items."id" = ranked."id"
    AND items."sortOrder" IS DISTINCT FROM ranked."ord"`,
  `WITH ranked AS (
    SELECT
      q."id",
      ROW_NUMBER() OVER (PARTITION BY q."quoteId" ORDER BY q."id") - 1 AS "ord"
    FROM "quote_items" q
    WHERE NOT EXISTS (
      SELECT 1
      FROM "quote_items" other
      WHERE other."quoteId" = q."quoteId"
        AND other."sortOrder" <> 0
    )
  )
  UPDATE "quote_items" AS items
  SET "sortOrder" = ranked."ord"
  FROM ranked
  WHERE items."id" = ranked."id"
    AND items."sortOrder" IS DISTINCT FROM ranked."ord"`,
] as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    await this.$connect();
    // Verify the actual runtime database, not just the deployment migration target.
    // The additional phone is nullable; the ALTER preserves all existing rows.
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "alternatePhone" TEXT`);
      await tx.customer.findFirst({ select: { id: true, alternatePhone: true } });
    });
    this.logger.log('Customer additional phone database column verified');
    await this.ensureRequiredSchema();
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "quotes" ADD COLUMN IF NOT EXISTS "portalVisible" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);`);
      await tx.quote.findFirst({select:{id:true,portalVisible:true,deletedAt:true}});
    });
    // Use the same live Prisma connection as invoice writes, not a separate
    // deployment-time CLI connection. Do not serve traffic until the table exists.
    await this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "public"."invoice_qc_photos" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "invoiceId" TEXT NOT NULL REFERENCES "public"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        "position" INTEGER NOT NULL,
        "dataUrl" TEXT NOT NULL
      )`);
      await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "invoice_qc_photos_invoiceId_position_idx" ON "public"."invoice_qc_photos"("invoiceId", "position")`);
      await tx.invoiceQcPhoto.findFirst({ select: { id: true } });
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "public"."invoice_package_photos" ("id" TEXT PRIMARY KEY, "invoiceId" TEXT NOT NULL UNIQUE REFERENCES "public"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE, "dataUrl" TEXT NOT NULL)`);
      await tx.invoicePackagePhoto.findFirst({select:{id:true}});
      await tx.$executeRawUnsafe(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "qcApprovalState" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalRevision" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalReason" TEXT, ADD COLUMN IF NOT EXISTS "qcApprovalDecidedAt" TIMESTAMP(3)`);
      await tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION enforce_invoice_qc_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."qcApprovalState" IS NOT NULL AND NEW."qcApprovalState" IS NULL THEN
    RAISE EXCEPTION 'QC approval requirement cannot be cleared';
  END IF;
  IF NEW."qcApprovalState" IN ('PENDING','ISSUE') AND NEW."fulfillmentStatus"::text IN ('SHIPPED_TO_CHINA_CENTER','SHIPPED_INTERNATIONAL','CUSTOMER_RECEIVED','ORDER_COMPLETED') THEN
    RAISE EXCEPTION 'Customer QC approval required before shipment';
  END IF;
  RETURN NEW;
END;
$$`);
      await tx.$executeRawUnsafe(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoice_qc_approval_guard' AND tgrelid = 'public.invoices'::regclass) THEN
          CREATE TRIGGER invoice_qc_approval_guard BEFORE UPDATE ON "invoices" FOR EACH ROW EXECUTE FUNCTION enforce_invoice_qc_approval();
        END IF;
      END $$`);
      await tx.invoice.findFirst({select:{qcApprovalState:true,qcApprovalRevision:true,qcApprovalReason:true,qcApprovalDecidedAt:true}});

    });
    this.logger.log('QC photo database table verified');
    // The production migration history can skip newly introduced tables. Ensure
    // both meeting tables exist on the actual runtime connection before readiness.
    await this.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('soloflow-google-calendar-schema-v1',0))::text AS locked`;
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "google_calendar_connections" (
 "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "encryptedRefreshToken" TEXT NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 PRIMARY KEY ("organizationId","userId")
)`);
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "customer_meetings" (
 "id" TEXT PRIMARY KEY,
 "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "customerId" TEXT NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "hostUserId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "startsAt" TIMESTAMP(3) NOT NULL,
 "endsAt" TIMESTAMP(3) NOT NULL,
 "timeZone" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PENDING',
 "meetUrl" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
)`);
      await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "customer_meetings_organizationId_customerId_startsAt_idx" ON "customer_meetings"("organizationId","customerId","startsAt")`);
      await tx.googleCalendarConnection.findFirst({select:{organizationId:true,userId:true,encryptedRefreshToken:true,updatedAt:true}});
      await tx.customerMeeting.findFirst({select:{id:true,organizationId:true,customerId:true,hostUserId:true,startsAt:true,endsAt:true,timeZone:true,status:true,meetUrl:true,createdAt:true,updatedAt:true}});
    });
    this.logger.log('Google Calendar database tables verified');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /** Idempotent column/table repair. Invoice reads call this again after a query failure. */
  async ensureRequiredSchema() {
    for (const sql of REQUIRED_SCHEMA_STATEMENTS) {
      try {
        await this.$executeRawUnsafe(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Fresh DBs may not have tables yet; migrate deploy / db push creates them.
        this.logger.warn(`Schema ensure skipped: ${message}`);
      }
    }

    await this.runDataBackfill();
  }

  private async runDataBackfill() {
    if (process.env.SOLOFLOW_SKIP_BOOT_DATA_BACKFILL === 'true') {
      this.logger.log('Skipping boot data backfill (SOLOFLOW_SKIP_BOOT_DATA_BACKFILL=true)');
      return;
    }

    try {
      const existing = await this.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "_boot_schema_ensure" WHERE "id" = '${DATA_BACKFILL_MARKER_ID}' LIMIT 1`,
      );
      if (existing.length > 0) return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Boot data backfill skipped; marker lookup failed: ${message}`);
      return;
    }

    for (const sql of DATA_BACKFILL_STATEMENTS) {
      try {
        await this.$executeRawUnsafe(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Boot data backfill skipped: ${message}`);
        return;
      }
    }

    try {
      await this.$executeRawUnsafe(
        `INSERT INTO "_boot_schema_ensure" ("id", "completedAt") VALUES ('${DATA_BACKFILL_MARKER_ID}', CURRENT_TIMESTAMP) ON CONFLICT ("id") DO NOTHING`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Boot data backfill marker insert failed: ${message}`);
    }
  }
}
