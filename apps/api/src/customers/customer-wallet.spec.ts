import { CustomersService } from './customers.service';
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

describe('Platinum customer wallet', () => {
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
      customFields: { customerTier: 'PLATINUM' },
    });
    tx.$queryRaw.mockResolvedValue([{ customFields: { customerTier: 'PLATINUM' } }]);
    tx.customerWallet.findUnique.mockResolvedValue(null);
    tx.customerWallet.upsert.mockResolvedValue({
      customerId: 'cus_1',
      balance: '250.00',
      currency: 'AED',
    });
    prisma.$transaction.mockImplementation((callback) => callback(tx));
  });

  it('returns a zero USD wallet for a Platinum customer without a saved balance', async () => {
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

  it('does not expose a wallet to non-Platinum customers', async () => {
    prisma.customer.findFirst.mockResolvedValue({
      id: 'cus_1',
      organizationId: 'org_1',
      customFields: { customerTier: 'GOLD' },
    });

    await expect(service.getWallet('org_1', 'admin_1', 'cus_1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.customerWallet.findUnique).not.toHaveBeenCalled();
  });

  it('checks the tier again while holding the customer row lock before saving', async () => {
    tx.$queryRaw.mockResolvedValue([{ customFields: { customerTier: 'SILVER' } }]);

    await expect(service.updateWallet('org_1', 'admin_1', 'cus_1', { balance: 10, currency: 'USD' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(tx.customerWallet.upsert).not.toHaveBeenCalled();
  });

  it('rejects a customer belonging to another organization', async () => {
    prisma.customer.findFirst.mockResolvedValue(null);

    await expect(service.getWallet('org_1', 'admin_1', 'cus_1')).rejects.toThrow('Customer not found');
  });
});
