import { InvoiceStatus, PaymentMethod, Prisma } from '@flowbooks/database';
import { InvoicesService } from './invoices.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { InventoryService } from '../inventory/inventory.service';

describe('wallet invoice split payments', () => {
  const requestId = '01a23456-1234-1234-1234-123456789abc';
  const invoice = {
    id: 'invoice', number: 'INV-1', organizationId: 'org', customerId: 'buyer', vendorId: null,
    status: InvoiceStatus.PARTIAL, total: new Prisma.Decimal('100'), amountPaid: new Prisma.Decimal('20'),
    currency: 'USD', payments: [{ amount: new Prisma.Decimal('20'), voidedAt: null, method: PaymentMethod.BANK }], items: [],
  };
  const setup = () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'buyer' }]),
      organizationMember: { findUnique: jest.fn().mockResolvedValue({ role: 'ADMIN', user: { suspendedAt: null } }) },
      invoice: { findFirst: jest.fn().mockResolvedValue(invoice), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findFirstOrThrow: jest.fn().mockResolvedValue({ ...invoice, amountPaid: new Prisma.Decimal('50') }) },
      customerWallet: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      customerWalletTransaction: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      payment: { create: jest.fn().mockResolvedValue({ id: 'payment' }), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn().mockResolvedValue(invoice.payments) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn().mockImplementation(fn => fn(tx)) };
    const service = new InvoicesService(prisma as unknown as PrismaService, { syncInvoiceSaleStock: jest.fn() } as unknown as InventoryService);
    return { tx, service, prisma };
  };
  const dto = { amount: 30, walletAmount: 5, walletRequestId: requestId, method: 'BANK' as const };
  it('atomically records separate wallet and bank payment rows with the exact debit', async () => {
    const { tx, service, prisma } = setup();
    await service.recordPayment('org', 'invoice', dto, 'admin');
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    expect(tx.customerWallet.updateMany).toHaveBeenCalledWith({ where: { customerId: 'buyer', currency: 'USD', balance: { gte: 5 } }, data: { balance: { decrement: 5 } } });
    expect(tx.payment.create).toHaveBeenNthCalledWith(1, { data: expect.objectContaining({ invoiceId: 'invoice', amount: 5, method: PaymentMethod.WALLET }) });
    expect(tx.payment.create).toHaveBeenNthCalledWith(2, { data: expect.objectContaining({ invoiceId: 'invoice', amount: 25, method: PaymentMethod.BANK }) });
    expect(tx.invoice.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { amountPaid: 50, status: InvoiceStatus.PARTIAL } }));
    expect(tx.customerWalletTransaction.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'INVOICE_PAYMENT', amount: 5, idempotencyKey: 'invoice-payment:invoice:' + requestId }) });
  });
  it('accepts wallet-only payments without a zero external payment', async () => {
    const { tx, service } = setup();
    await service.recordPayment('org', 'invoice', { ...dto, amount: 5 }, 'admin');
    expect(tx.payment.create).toHaveBeenCalledTimes(1);
    expect(tx.payment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ amount: 5, method: PaymentMethod.WALLET }) });
  });
  it('does not double charge a retried request', async () => {
    const { tx, service } = setup();
    tx.customerWalletTransaction.findUnique.mockResolvedValue({ id: 'previous' });
    await service.recordPayment('org', 'invoice', dto, 'admin');
    expect(tx.invoice.updateMany).not.toHaveBeenCalled();
    expect(tx.customerWallet.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
  it('rejects insufficient funds or currency mismatch without writing payment rows', async () => {
    const { tx, service } = setup();
    tx.customerWallet.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.recordPayment('org', 'invoice', dto, 'admin')).rejects.toThrow('Insufficient wallet balance');
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.customerWalletTransaction.create).not.toHaveBeenCalled();
  });
  it('rejects overpayment and unauthorized wallet use', async () => {
    const { tx, service } = setup();
    await expect(service.recordPayment('org', 'invoice', { ...dto, amount: 81 }, 'admin')).rejects.toThrow('exceeds');
    tx.organizationMember.findUnique.mockResolvedValue({ role: 'MEMBER', user: { suspendedAt: null } });
    await expect(service.recordPayment('org', 'invoice', dto, 'staff')).rejects.toThrow('owners and admins');
    expect(tx.customerWallet.updateMany).not.toHaveBeenCalled();
  });
  it('returns wallet funds when marking an invoice unpaid, preserving the ledger', async () => {
    const { tx, service } = setup();
    const walletPayment = { id: 'wallet-payment', organizationId: 'org', amount: new Prisma.Decimal('5'), method: PaymentMethod.WALLET, voidedAt: null };
    tx.invoice.findFirst.mockResolvedValue({ ...invoice, amountPaid: new Prisma.Decimal('5'), payments: [walletPayment] });
    Object.assign(tx.invoice, { update: jest.fn().mockResolvedValue({ id: 'invoice' }) });
    tx.invoice.findFirstOrThrow.mockResolvedValue({ ...invoice, status: InvoiceStatus.SENT, amountPaid: new Prisma.Decimal('0') });
    await service.markAsUnpaid('org', 'invoice', 5, 'admin');
    expect(tx.customerWallet.updateMany).toHaveBeenCalledWith({ where: { customerId: 'buyer', currency: 'USD' }, data: { balance: { increment: walletPayment.amount } } });
    expect(tx.customerWalletTransaction.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'INVOICE_REFUND', idempotencyKey: 'invoice-refund:wallet-payment' }) });
    expect(tx.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { invoiceId: 'invoice', organizationId: 'org', voidedAt: null } }));
  });
  it('refuses direct editing of a wallet payment instead of bypassing the ledger', async () => {
    const { tx, service } = setup();
    tx.invoice.findFirst.mockResolvedValue({ ...invoice, payments: [{ id: 'wallet-payment', organizationId: 'org', amount: 5, method: PaymentMethod.WALLET, voidedAt: null }] });
    await expect(service.correctPayment('org', 'invoice', 'wallet-payment', { amount: 4 })).rejects.toThrow('refund the wallet');
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });
});
