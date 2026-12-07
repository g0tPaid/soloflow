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


describe('receipt payment correction', () => {
  const payment={id:'payment-1',organizationId:'org',amount:40,paidAt:new Date('2026-12-01'),method:'BANK',note:'deposit',voidedAt:null};
  const invoice={id:'invoice-1',organizationId:'org',status:InvoiceStatus.PARTIAL,total:100,amountPaid:60,payments:[payment,{...payment,id:'payment-2',amount:20}]};
  const setup=()=>{
    const tx={invoice:{findFirst:jest.fn().mockResolvedValue(invoice),update:jest.fn().mockResolvedValue({...invoice,amountPaid:50})},payment:{updateMany:jest.fn().mockResolvedValue({count:1}),create:jest.fn().mockResolvedValue({id:'replacement'})},auditLog:{create:jest.fn().mockResolvedValue({})}};
    const prisma={$transaction:jest.fn().mockImplementation(fn=>fn(tx))};
    return {tx,service:new InvoicesService(prisma as unknown as PrismaService,{} as InventoryService)};
  };
  it('retains the old payment, inserts a replacement, and recalculates the receipt',async()=>{
    const {tx,service}=setup();
    await service.correctPayment('org','invoice-1','payment-1',{amount:30,note:'corrected'});
    expect(tx.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{id:'payment-1',organizationId:'org',invoiceId:'invoice-1',voidedAt:null}}));
    expect(tx.payment.create).toHaveBeenCalledWith({data:expect.objectContaining({invoiceId:'invoice-1',organizationId:'org',amount:30,method:'BANK',note:'corrected'})});
    expect(tx.invoice.update).toHaveBeenCalledWith(expect.objectContaining({data:{amountPaid:50,status:InvoiceStatus.PARTIAL}}));
    expect(tx.auditLog.create).toHaveBeenCalledWith({data:expect.objectContaining({action:'invoice.payment_corrected'})});
  });
  it('rejects a correction exceeding the invoice total before changing any payment',async()=>{
    const {tx,service}=setup();
    await expect(service.correctPayment('org','invoice-1','payment-1',{amount:90})).rejects.toThrow('exceed');
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
  it('rejects an unrelated or inactive payment',async()=>{
    const {tx,service}=setup();
    await expect(service.correctPayment('org','invoice-1','unrelated',{amount:30})).rejects.toThrow('no longer active');
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });
});
