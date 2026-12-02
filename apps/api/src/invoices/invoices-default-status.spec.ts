import { InvoiceStatus } from '@flowbooks/database';
import { InvoicesService } from './invoices.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { InventoryService } from '../inventory/inventory.service';

describe('new customer invoice status', () => {
  it.each([false, true])('creates an unpaid SENT invoice (dropshipping=%s)', async (dropshippingPartner) => {
    const create = jest.fn().mockImplementation(async ({ data }) => ({ id: 'invoice-id', ...data }));
    const upsert = jest.fn().mockResolvedValue({});
    const tx = { invoice: { create }, organizationSettings: { upsert } };
    const prisma = {
      organizationSettings: { findUnique: jest.fn().mockResolvedValue({ invoicePrefix: 'INV', invoiceNextNum: 1, currency: 'USD' }) },
      $transaction: jest.fn().mockImplementation(fn => fn(tx)),
    };
    const inventory = { syncInvoiceSaleStock: jest.fn() };
    const service = new InvoicesService(prisma as unknown as PrismaService, inventory as unknown as InventoryService);
    const result = await service.create('org-id', { customerId: 'customer-id', currency: 'USD', dropshippingPartner, items: [{ description: 'Product', quantity: 1, unitPrice: 20 }] });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: InvoiceStatus.SENT, amountPaid: 0, total: 20 }) }));
    expect(result.status).toBe(InvoiceStatus.SENT);
    expect(inventory.syncInvoiceSaleStock).not.toHaveBeenCalled();
  });
});
