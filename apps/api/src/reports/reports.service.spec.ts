import { ReportsService } from './reports.service';

const base = {
  issueDate: new Date('2026-11-05T00:00:00Z'), currency: 'AED', customerId: 'c1', vendorId: null,
  shipping: 0, discount: 0, taxRate: 5, inputTaxAmount: 0, inputTaxRate: 0, total: 0, totalCost: 0,
  customer: { id: 'c1', name: 'Customer' }, vendor: null,
};
const sale = (id: string, status: string, subtotal: number, taxAmount: number, extra = {}) =>
  ({ ...base, id, number: id, status, subtotal, taxAmount, ...extra });
const purchase = { ...base, id: 'p1', number: 'P1', status: 'PAID', customerId: null, customer: null, vendorId: 'v1',
  vendor: { id: 'v1', name: 'Vendor', taxId: '100000000000003' }, subtotal: 0, taxAmount: 0, inputTaxAmount: 10 };

function report(rows: unknown[], settings: unknown = {}) {
  const prisma = {
    organizationSettings: { findUnique: async () => settings },
    invoice: { findMany: async () => rows },
  };
  return new ReportsService(prisma as never).getVatReturn('org', '2026-10-01', '2026-12-31');
}

describe('VAT report sales basis', () => {
  const rows = [
    sale('paid', 'PAID', 1000, 50), sale('sent', 'SENT', 400, 20), sale('part', 'PARTIAL', 200, 10),
    sale('zero', 'PAID', 300, 0), sale('draft', 'DRAFT', 900, 45), sale('void', 'VOID', 900, 45),
    sale('cancelled', 'CANCELLED', 900, 45), purchase,
  ];

  it('separates issued from paid, and VAT from no-VAT sales', async () => {
    const { salesBasis, issuedLines } = await report(rows);
    expect(salesBasis.issued).toEqual({ invoiceCount: 4, salesWithVatAed: 1600, salesWithoutVatAed: 300, outputVatAed: 80, netVatAed: 70 });
    expect(salesBasis.paid).toEqual({ invoiceCount: 2, salesWithVatAed: 1000, salesWithoutVatAed: 300, outputVatAed: 50, netVatAed: 40 });
    expect(issuedLines.map((line) => line.id)).toEqual(['paid', 'sent', 'part', 'zero']);
  });

  it('keeps the existing report figures on paid invoices only', async () => {
    const result = await report(rows);
    expect(result.totals).toEqual({ standardRatedSuppliesAed: 1300, outputVatAed: 50, recoverableInputVatAed: 10, nonRecoverableInputVatAed: 0, netVatAed: 40 });
    expect(result.counts).toEqual({ salesInvoices: 2, purchaseExpenses: 1 });
  });

  it('reports how many foreign-currency records were left out', async () => {
    const usd = sale('usd', 'SENT', 100, 5, { currency: 'USD' });
    expect((await report([usd], { fxEnabled: false })).unconvertedCount).toBe(1);
    const converted = await report([usd], { fxEnabled: true, fxRates: { AED: 3.67 } });
    expect(converted.unconvertedCount).toBe(0);
    expect(converted.salesBasis.issued.outputVatAed).toBe(18.35);
  });
});
