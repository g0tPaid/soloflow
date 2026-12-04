import {describe,expect,it} from 'vitest';
import {amountInWords,requiredDocumentFields} from './documents';
describe('trade document layout data',()=>{
  it('spells invoice amounts with minor units',()=>{
    expect(amountInWords(1200,'USD')).toBe('USD ONE THOUSAND TWO HUNDRED ONLY');
    expect(amountInWords(1234.56,'CNY')).toBe('CNY ONE THOUSAND TWO HUNDRED THIRTY FOUR AND 56/100 ONLY');
    expect(amountInWords(0,'AED')).toBe('AED ZERO ONLY');
  });
  it('requires a named place and transport-appropriate Incoterm',()=>{
    const seller={name:'Sample',address:'Xiamen',uscc:'91350200MAE8W9E67A'};
    const base={id:'sample',number:'SAMPLE-001',date:'2026-11-27',customer:'Sample buyer',customerAddress:'Dubai',customerCountry:'UAE',product:'Sample product',unit:'pcs',qty:10,unitPrice:20,currency:'USD',paymentTerms:'Advance'};
    expect(requiredDocumentFields({...base,incoterm:'FOB Xiamen',transportMethod:'Air freight'},seller,'Proforma Invoice')).toContain('Use a transport-appropriate Incoterm (sea rules are sea/inland waterway only)');
    expect(requiredDocumentFields({...base,incoterm:'FCA Xiamen',transportMethod:'Air freight'},seller,'Proforma Invoice')).toEqual([]);
    expect(requiredDocumentFields({...base,incoterm:'FCA Xiamen',paymentTerms:''},seller,'Quotation')).toContain('Payment terms');
    expect(requiredDocumentFields({...base,incoterm:'FCA Xiamen'},seller,'Quotation')).toEqual([]);
  });
});

it('validates service invoices without Incoterms, ports, HS codes or packing',()=>{
  const seller={name:'Company',address:'Xiamen',uscc:'91350200MAE8W9E67A'};
  const service={id:'service',transactionType:'SERVICE',number:'M2-SERVICE',date:'2026-12-04',customer:'Buyer',customerAddress:'Dubai',customerCountry:'UAE',product:'Consultation',unit:'service',qty:1,unitPrice:200,currency:'USD',paymentTerms:'Advance'};
  for(const kind of ['Quotation','Proforma Invoice','Commercial Invoice'] as const)expect(requiredDocumentFields(service,seller,kind)).toEqual([]);
  expect(requiredDocumentFields(service,seller,'Packing List')).toContain('Packing lists are not applicable to services');
  expect(requiredDocumentFields({...service,unitPrice:0},seller,'Quotation')).toContain('Positive unit price');
});
