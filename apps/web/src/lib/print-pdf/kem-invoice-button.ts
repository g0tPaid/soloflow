import type { Invoice } from '@/lib/api';
// Presentation is independent of payment eligibility. The API is authoritative
// for the current balance, currency, customer, invoice status, and merchant.
export function showKemInvoiceButton(invoice: Pick<Invoice,'organizationId'|'vendorId'>,repMarkets=false,isQuote=false){
  return !repMarkets&&!isQuote&&invoice.organizationId==='cmrem7stc0002o30ltqmas7oh'&&!invoice.vendorId;
}
export function kemInvoiceCheckoutUrl(downloadUrl?:string){
  return downloadUrl&&/^https:\/\/soloflow\.practicalthings\.store\/api\/pdf\/public-invoice\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(downloadUrl)?downloadUrl+'/kem':undefined;
}
