import type { Invoice, Organization } from '@/lib/api';
// Only render embedded images or images hosted by our existing invoice origin.
// Never allow a public PDF request to trigger arbitrary server-side URL fetching.
function portalPdfImage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length <= 6000000) return value;
  if (/^\/uploads\/[\w./%+-]+$/.test(value) && !value.includes('..') && !/%(?:2e|2f|5c)/i.test(value)) return value;
  try {
    const u = new URL(value);
    if (u.origin === 'https://soloflow.practicalthings.store' && /^\/uploads\/[\w./%+-]+$/.test(u.pathname) && !/%(?:2e|2f|5c)/i.test(u.pathname)) return u.href;
  } catch { /* not an approved image */ }
  return undefined;
}


export function sanitizePortalInvoice(invoice: Invoice, org: Organization) {
  const branding = org.settings?.branding;
  if (branding && typeof branding === 'object' && !Array.isArray(branding)) {
    const safe = { ...branding } as Record<string, unknown>;
    for (const key of ['invoiceSignature','invoiceOffer1','invoiceOffer2','invoiceOffer3','invoiceOffer4','invoiceBanner']) safe[key] = portalPdfImage(safe[key]);
    if (org.settings) org.settings.branding = safe as typeof org.settings.branding;
  }
  org.logo = portalPdfImage(org.logo) ?? null;
  invoice.items = (invoice.items ?? []).map(item => ({ ...item, imageUrl: portalPdfImage(item.imageUrl) ?? null, product: undefined }));
}
