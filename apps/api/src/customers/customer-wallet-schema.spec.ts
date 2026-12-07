import { REQUIRED_SCHEMA_STATEMENTS } from '../prisma/prisma.service';

describe('customer welcome wallet schema', () => {
  const startupSql = REQUIRED_SCHEMA_STATEMENTS.join('\n');

  it('creates a wallet and one-time USD welcome gift only after new customer inserts', () => {
    expect(startupSql).toContain('CREATE TABLE IF NOT EXISTS "customer_wallets"');
    expect(startupSql).toContain('CREATE TABLE IF NOT EXISTS "customer_wallet_transactions"');
    expect(startupSql).toContain('CREATE OR REPLACE FUNCTION create_customer_welcome_wallet()');
    expect(startupSql).toContain('VALUES (NEW."id", 5.00, \'USD\', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)');
    expect(startupSql).toContain("'WELCOME_GIFT_V1'");
    expect(startupSql).toContain('AFTER INSERT ON "customers"');
    expect(startupSql).toContain('ON CONFLICT ("customerId") DO NOTHING');
    expect(startupSql).toContain('ON CONFLICT ("customerId", "idempotencyKey") DO NOTHING');
  });
});
