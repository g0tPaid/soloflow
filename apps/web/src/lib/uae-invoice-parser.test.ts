import { describe, expect, it } from 'vitest';
import { parseUaeInvoice } from './uae-invoice-parser';

describe('UAE purchase invoice OCR parser', () => {
  it('reads a labeled English AED invoice and reconciled purchase lines', () => {
    const result = parseUaeInvoice([
      'Example Trading LLC','Supplier TRN: 100123456789012','Tax invoice no: INV-123',
      'Invoice date: 09/12/2026','Currency: AED','Description Qty Unit price Amount',
      'Packaging 2 50.00 100.00','Subtotal AED 100.00','VAT (5%) AED 5.00','Grand total AED 105.00',
    ].join('\n'));
    expect(result).toMatchObject({ vendorName:'Example Trading LLC',trn:'100123456789012',
      number:'INV-123',issueDate:'2026-12-09',currency:'AED',subtotal:100,vat:5,total:105,
      lines:[{description:'Packaging',quantity:2,unitPrice:50,amount:100}] });
  });
  it('normalizes Arabic digits and decimal separator', () => {
    expect(parseUaeInvoice('اسم المورد: شركة المثال\nرقم الفاتورة: ١٢٣\nتاريخ الفاتورة: ٠٩/١٢/٢٠٢٦\nAED\nالإجمالي قبل الضريبة: ١٠٠\nضريبة القيمة المضافة: ٥\nالإجمالي النهائي: ١٠٥')).toMatchObject({vendorName:'شركة المثال',number:'123',issueDate:'2026-12-09',currency:'AED',subtotal:100,vat:5,total:105});
  });
  it('does not infer ambiguous totals, invalid dates, mixed currencies or missing fields', () => {
    expect(parseUaeInvoice('AED USD\nInvoice date: 31/02/2026\nGrand total: 105\nGrand total: 200')).toMatchObject({currency:null,issueDate:null,total:null,vat:null,subtotal:null,lines:[]});
  });
  it('does not mistake a separate customer TRN for a supplier TRN', () => {
    expect(parseUaeInvoice('TRN: 100123456789012\nBill to: Customer\nTRN: 100987654321098').trn).toBe('100123456789012');
  });
});
