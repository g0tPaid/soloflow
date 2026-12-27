import { leadSourceReport } from './lead-sources';
import type { PrismaService } from '../prisma/prisma.service';

describe('Lead source report', () => {
  const paid = (total: number, currency = 'USD') => ({ status: 'PAID', currency, total, amountPaid: total });
  const report = (customers: unknown[], settings: unknown = { currency: 'USD', fxEnabled: false }) => leadSourceReport({
    organizationSettings: { findUnique: jest.fn().mockResolvedValue(settings) },
    customer: { findMany: jest.fn().mockResolvedValue(customers) },
    auditLog: { findMany: jest.fn().mockResolvedValue([{ entityId: 'g' }, { entityId: 'cleared' }]) },
  } as unknown as PrismaService, 'org', 30);

  it('counts customers and money by source, putting unmarked customers last', async () => {
    const result = await report([
      { id: 'n1', customFields: {}, invoices: [] }, { id: 'n2', customFields: null, invoices: [] },
      { id: 'cleared', customFields: { leadSource: null }, invoices: [] },
      { id: 'g', customFields: {}, invoices: [paid(100), { status: 'PARTIAL', currency: 'USD', total: 500, amountPaid: 50 }] },
      { id: 'm', customFields: { leadSource: 'META_ADS', leadAd: { id: '1', headline: 'Lamp' } }, invoices: [{ status: 'PARTIAL', currency: 'USD', total: 80, amountPaid: 0 }] },
    ]);
    expect(result.sources.map(row => [row.source, row.customers, row.paying, row.received])).toEqual([['GOOGLE_ADS', 1, 1, 150], ['META_ADS', 1, 0, 0], [null, 3, 0, 0]]);
    expect(result.ads).toEqual([expect.objectContaining({ id: '1', headline: 'Lamp', customers: 1 })]);
    expect(result.total).toMatchObject({ customers: 5, paying: 1, received: 150 });
  });
  it('does not add up currencies it cannot convert', async () => {
    const result = await report([{ id: 'a', customFields: { leadSource: 'REFERRAL' }, invoices: [paid(100, 'AED')] }]);
    expect(result.total).toMatchObject({ paying: 1, received: 0, currencyComplete: false });
  });
});
