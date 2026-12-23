import { ExpensesService } from './expenses.service';

describe('ExpensesService vendor expenses', () => {
  const vendor = { id: 'v1', name: 'Supplier' };
  function setup(settings: object) {
    const prisma = {
      organizationSettings: { findUnique: jest.fn().mockResolvedValue(settings) },
      vendor: { findFirst: jest.fn().mockResolvedValue({ id: 'v1' }) },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([{ id: 'e1', number: 'B-1', total: 0, totalCost: 100, inputTaxAmount: 5, vendor, customer: null, items: [] }]),
        count: jest.fn().mockResolvedValue(1),
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...data, id: 'e1', items: [] })),
      },
    };
    return { prisma, service: new ExpensesService(prisma as never) };
  }

  it('lists only vendor bills when asked, with their VAT', async () => {
    const { prisma, service } = setup({});
    const result = await service.findAll('org', 1, 50, undefined, true);
    expect(prisma.invoice.findMany.mock.calls[0][0].where).toEqual({ organizationId: 'org', vendorId: { not: null } });
    expect(result.data[0]).toMatchObject({ totalCost: 100, inputTaxAmount: 5 });
    await service.findAll('org', 1, 50);
    expect(prisma.invoice.findMany.mock.calls[1][0].where).toEqual({ organizationId: 'org' });
  });

  it('records a purchase with input VAT and no income', async () => {
    const { prisma, service } = setup({ costCurrency: 'AED', currency: 'AED' });
    await service.create('org', { vendorId: 'v1', number: 'B-1', issueDate: '2026-12-01', currency: 'AED', inputTaxRate: 5, items: [{ description: 'Boxes', quantity: 1, unitPrice: 0, unitCostCny: 95.24 }] });
    expect(prisma.invoice.create.mock.calls[0][0].data).toMatchObject({ vendorId: 'v1', customerId: null, total: 0, totalCost: 95.24, inputTaxAmount: 4.76 });
  });
});
