CREATE TABLE "customer_wallet_transactions" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_wallet_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_wallet_transactions_wallet_fkey"
      FOREIGN KEY ("customerId") REFERENCES "customer_wallets"("customerId")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "customer_wallet_transactions_currency_code_check" CHECK ("currency" ~ '^[A-Z]{3}$')
);

CREATE UNIQUE INDEX "customer_wallet_transactions_customerId_idempotencyKey_key"
  ON "customer_wallet_transactions"("customerId", "idempotencyKey");
CREATE INDEX "customer_wallet_transactions_customerId_createdAt_idx"
  ON "customer_wallet_transactions"("customerId", "createdAt");

CREATE OR REPLACE FUNCTION create_customer_welcome_wallet()
RETURNS TRIGGER AS $$
DECLARE
  wallet_rows INTEGER;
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
$$ LANGUAGE plpgsql;

DO $$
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
$$;
