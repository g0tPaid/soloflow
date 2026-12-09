import { createCustomerNdaPdf, type CustomerNdaSnapshot } from './customer-nda-pdf';

const snapshot: CustomerNdaSnapshot = {
  number: 'NDA-20261207-ABC123',
  createdAt: '2026-12-07T00:00:00.000Z',
  effectiveDate: 'Upon the Customer electronic signature',
  company: { legalName: 'Xiamen Ajmal Seven Color Trading Co Ltd', tradingName: 'Sourcing Center', representative: 'AJMAL ABDUL JABBAR AHAMED', title: 'Managing Director' },
  customer: { name: 'Customer Example', phone: '+971500000000', address: 'Dubai, UAE' },
  clauses: [{ title: '1. PURPOSE', body: 'Confidential sourcing discussions.' }],
};

describe('createCustomerNdaPdf', () => {
  it('creates a valid draft PDF with the existing company seal', () => {
    const pdf = createCustomerNdaPdf(snapshot);
    expect(pdf.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    expect(pdf.toString('latin1')).toContain('/Seal');
    expect(pdf.toString('latin1')).toContain('DRAFT - This copy is not an executed agreement.');
    expect(pdf.toString('latin1')).toContain('Status: Ready for review and digital signature');
    expect(pdf.toString('latin1')).toContain('Company execution location: Xiamen, China');
    expect(pdf.toString('latin1')).toContain('/Logo');
    expect(pdf.toString('latin1')).not.toContain('Digitally signed by customer');
  });

  it('includes a customer signature image in the signed PDF', () => {
    const signature = 'data:image/jpeg;base64,/9j/2Q==';
    const pdf = createCustomerNdaPdf(snapshot, signature, new Date('2026-12-07T12:00:00.000Z'), 'I accept this agreement.');
    expect(pdf.toString('latin1')).toContain('/CustomerSig');
    expect(pdf.toString('latin1')).toContain('Customer signed at: 2026-12-07T12:00:00.000Z');
    expect(pdf.toString('latin1')).not.toContain('DRAFT - This copy is not an executed agreement.');
    expect(pdf.toString('latin1')).toContain('Status: Digitally signed by customer');
    expect(pdf.toString('latin1')).toContain('Recorded consent: I accept this agreement.');
  });
});
