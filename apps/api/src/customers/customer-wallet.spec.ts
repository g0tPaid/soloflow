import { CustomersService } from './customers.service';
import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

describe('Customer wallet', () => {
  const tx = {
    $queryRaw: jest.fn(),
    customerWallet: { findUnique: jest.fn(), upsert: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    organizationMember: { findUnique: jest.fn() },
    customer: { findFirst: jest.fn() },
    customerWallet: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new CustomersService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.organizationMember.findUnique.mockResolvedValue({
      role: 'ADMIN',
      user: { suspendedAt: null },
    });
    prisma.customer.findFirst.mockResolvedValue({
      id: 'cus_1',
      organizationId: 'org_1',
      customFields: { customerTier: 'GOLD' },
    });
    tx.$queryRaw.mockResolvedValue([{ id: 'cus_1' }]);
    tx.customerWallet.findUnique.mockResolvedValue(null);
    tx.customerWallet.upsert.mockResolvedValue({
      customerId: 'cus_1',
      balance: '250.00',
      currency: 'AED',
    });
    prisma.$transaction.mockImplementation((callback) => callback(tx));
  });

  it('returns a zero USD wallet for any customer without a saved balance', async () => {
    prisma.customerWallet.findUnique.mockResolvedValue(null);
    await expect(service.getWallet('org_1', 'admin_1', 'cus_1')).resolves.toEqual({
      customerId: 'cus_1',
      balance: '0.00',
      currency: 'USD',
      createdAt: null,
      updatedAt: null,
    });
  });

  it('saves the chosen amount and currency and records an audit event', async () => {
    tx.customerWallet.findUnique.mockResolvedValue({
      balance: { toString: () => '100.00' },
      currency: 'USD',
    });

    await service.updateWallet('org_1', 'admin_1', 'cus_1', { balance: 250, currency: 'AED' });

    expect(tx.customerWallet.upsert).toHaveBeenCalledWith({
      where: { customerId: 'cus_1' },
      create: { customerId: 'cus_1', balance: expect.anything(), currency: 'AED' },
      update: { balance: expect.anything(), currency: 'AED' },
    });
    const savedBalance = tx.customerWallet.upsert.mock.calls[0][0].create.balance;
    expect(savedBalance.toFixed(2)).toBe('250.00');
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org_1',
        userId: 'admin_1',
        entityType: 'customer',
        entityId: 'cus_1',
        action: 'customer.wallet_balance_updated',
        metadata: {
          previousBalance: '100.00',
          previousCurrency: 'USD',
          balance: '250.00',
          currency: 'AED',
        },
      }),
    });
  });

  it('does not allow staff members to read or edit wallet balances', async () => {
    prisma.organizationMember.findUnique.mockResolvedValue({
      role: 'SALES',
      user: { suspendedAt: null },
    });

    await expect(service.getWallet('org_1', 'staff_1', 'cus_1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateWallet('org_1', 'staff_1', 'cus_1', { balance: 10, currency: 'USD' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.customerWallet.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('allows non-Platinum customers to read their wallet', async () => {
    prisma.customer.findFirst.mockResolvedValue({
      id: 'cus_1',
      organizationId: 'org_1',
      customFields: { customerTier: 'BRONZE' },
    });
    prisma.customerWallet.findUnique.mockResolvedValue({ customerId: 'cus_1', balance: '5.00', currency: 'USD' });

    await expect(service.getWallet('org_1', 'admin_1', 'cus_1')).resolves.toMatchObject({
      balance: '5.00',
      currency: 'USD',
    });
    expect(prisma.customerWallet.findUnique).toHaveBeenCalledWith({ where: { customerId: 'cus_1' } });
  });

  it('allows every tier to update a wallet while locking the customer row', async () => {
    tx.$queryRaw.mockResolvedValue([{ id: 'cus_1' }]);
    await expect(service.updateWallet('org_1', 'admin_1', 'cus_1', { balance: 10, currency: 'USD' }))
      .resolves.toMatchObject({ customerId: 'cus_1' });
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.customerWallet.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { customerId: 'cus_1' },
      create: expect.objectContaining({ currency: 'USD' }),
    }));
  });

  it('rejects a customer belonging to another organization', async () => {
    prisma.customer.findFirst.mockResolvedValue(null);
    await expect(service.getWallet('org_1', 'admin_1', 'cus_1')).rejects.toThrow('Customer not found');
  });
});
