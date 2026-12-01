import { describe,it,expect } from 'vitest';
import { showKemInvoiceButton,kemInvoiceCheckoutUrl } from './kem-invoice-button';
describe('Kem mobile invoice visibility',()=>{
  const invoice={organizationId:'cmrem7stc0002o30ltqmas7oh',vendorId:null};
  it('shows the button for the merchant regardless of invoice status or currency',()=>{
    expect(showKemInvoiceButton(invoice)).toBe(true);
    expect(showKemInvoiceButton(invoice,true)).toBe(false);
    expect(showKemInvoiceButton(invoice,false,true)).toBe(false);
    expect(showKemInvoiceButton({...invoice,organizationId:'other'})).toBe(false);
    expect(showKemInvoiceButton({...invoice,vendorId:'vendor'})).toBe(false);
  });
  it('only links to signed invoice capability routes',()=>{
    expect(kemInvoiceCheckoutUrl('https://soloflow.practicalthings.store/api/pdf/public-invoice/abc.def')).toBe('https://soloflow.practicalthings.store/api/pdf/public-invoice/abc.def/kem');
    expect(kemInvoiceCheckoutUrl('https://evil.example/api/pdf/public-invoice/abc.def')).toBeUndefined();
    expect(kemInvoiceCheckoutUrl(undefined)).toBeUndefined();
  });
});