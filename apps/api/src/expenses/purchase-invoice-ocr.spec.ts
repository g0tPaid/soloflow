import { parseInvoiceEntities, scanPurchaseInvoice } from './purchase-invoice-ocr';

describe('UAE purchase invoice OCR', () => {
  const field = (type: string, mentionText: string, confidence = 0.99) => ({ type, mentionText, confidence });
  it('extracts a UAE vendor invoice, VAT and purchase lines', () => {
    const parsed = parseInvoiceEntities([
      field('supplier_name', 'Example Trading LLC'), field('supplier_tax_id', '100123456789012'),
      field('invoice_id', 'INV-123'), { ...field('invoice_date', '09/12/2026'), normalizedValue: { dateValue: { year: 2026, month: 12, day: 9 } } },
      { ...field('total_amount', '105.00'), normalizedValue: { moneyValue: { currencyCode: 'AED', units: '105', nanos: 0 } } },
      field('net_amount', '100.00'), field('total_tax_amount', '5.00'),
      { type: 'line_item', properties: [field('line_item/description', 'Packaging'), field('line_item/quantity', '2'), field('line_item/unit_price', '50.00'), field('line_item/amount', '100.00')] },
    ]);
    expect(parsed).toMatchObject({ vendorName: 'Example Trading LLC', trn: '100123456789012', number: 'INV-123', issueDate: '2026-12-09', currency: 'AED', subtotal: 100, vat: 5, total: 105, lines: [{ description: 'Packaging', quantity: 2, unitPrice: 50, amount: 100 }] });
  });
  it('leaves ambiguous values and invalid TRNs missing rather than guessing', () => {
    expect(parseInvoiceEntities([field('supplier_tax_id','12345'), field('invoice_id','INV-123', 0.4), field('total_tax_amount','unknown')])).toMatchObject({ trn: null, number: null, vat: null, currency: null, lines: [] });
  });
  it('rejects invalid uploaded files before contacting the OCR provider', async () => {
    await expect(scanPurchaseInvoice({ mimeType: 'image/png', content: 'YWJj' })).rejects.toThrow('Invalid or oversized invoice file');
  });
});
