CREATE TABLE "customer_wallets" (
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
);
