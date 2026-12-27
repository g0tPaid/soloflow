import { fromUsd, leadSourceFromFields, parseFxRates, toUsd, type LeadSource } from '@flowbooks/shared';
import type { PrismaService } from '../prisma/prisma.service';

type Totals = { customers: number; paying: number; received: number; currencyComplete: boolean };
export type LeadSourceRow = Totals & { source: LeadSource | null };
export type LeadAdRow = Totals & { id: string; headline: string };
const empty = (): Totals => ({ customers: 0, paying: 0, received: 0, currencyComplete: true });

export async function leadSourceReport(prisma: PrismaService, organizationId: string, days: number, now = Date.now()) {
  const since = new Date(now - days * 86_400_000);
  const [settings, customers, captured] = await Promise.all([
    prisma.organizationSettings.findUnique({ where: { organizationId }, select: { currency: true, fxEnabled: true, fxRates: true } }),
    prisma.customer.findMany({
      where: { organizationId, isActive: true, createdAt: { gte: since } },
      select: { id: true, customFields: true, invoices: { where: { organizationId, status: { in: ['PAID', 'PARTIAL'] } }, select: { status: true, currency: true, total: true, amountPaid: true } } },
    }),
    prisma.auditLog.findMany({
      where: { organizationId, entityType: 'customer', action: 'ads.attribution.captured', createdAt: { gte: since } },
      select: { entityId: true },
    }),
  ]);
  const currency = (settings?.currency || 'USD').toUpperCase();
  const rates = parseFxRates(settings?.fxRates);
  const fxEnabled = settings?.fxEnabled !== false;
  const fromGoogleAd = new Set(captured.map(log => log.entityId));
  const rows = new Map<LeadSource | null, LeadSourceRow>();
  const ads = new Map<string, LeadAdRow>();
  const total = empty();

  for (const customer of customers) {
    const fields = customer.customFields;
    const info = leadSourceFromFields(fields);
    const decided = fields && typeof fields === 'object' && 'leadSource' in fields;
    const source = info.source ?? (!decided && fromGoogleAd.has(customer.id) ? 'GOOGLE_ADS' : null);
    const row = rows.get(source) ?? { source, ...empty() };
    rows.set(source, row);
    const targets: Totals[] = [total, row];
    if (info.ad) {
      const ad = ads.get(info.ad.id) ?? { ...info.ad, ...empty() };
      ads.set(info.ad.id, ad);
      targets.push(ad);
    }
    const payments = customer.invoices
      .map(invoice => ({ currency: invoice.currency.toUpperCase(), amount: Number(invoice.status === 'PAID' ? invoice.total : invoice.amountPaid) }))
      .filter(payment => payment.amount > 0);
    for (const target of targets) {
      target.customers++;
      if (payments.length) target.paying++;
      for (const payment of payments) {
        if (payment.currency === currency) target.received += payment.amount;
        else if (fxEnabled) target.received += fromUsd(toUsd(payment.amount, payment.currency, rates), currency, rates);
        else target.currencyComplete = false;
      }
    }
  }
  return {
    days, currency, total,
    sources: [...rows.values()].sort((a, b) => Number(a.source === null) - Number(b.source === null) || b.customers - a.customers),
    ads: [...ads.values()].sort((a, b) => b.customers - a.customers),
  };
}
