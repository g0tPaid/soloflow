import { fromUsd, parseFxRates, toUsd } from '@flowbooks/shared';
import type { PrismaService } from '../prisma/prisma.service';

type Row = { campaignId: string; campaignName: string; leads: number; payingCustomers: number; paidOrders: number; sales: number; recordedCost: number; partialCollections: number; currencyComplete: boolean };
function empty(campaignId = '', campaignName = ''): Row { return { campaignId, campaignName, leads:0, payingCustomers:0, paidOrders:0, sales:0, recordedCost:0, partialCollections:0, currencyComplete:true }; }
function dateKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
  return part('year') + '-' + part('month') + '-' + part('day');
}
export async function adsCustomerAttribution(prisma: PrismaService, organizationId: string, days: number, currency: string, timezone: string) {
  const today = dateKey(new Date(), timezone);
  const end = new Date(today + 'T00:00:00Z');
  const start = new Date(end.getTime() - days * 86400000);
  const firstDate = start.toISOString().slice(0,10);
  const settings = await prisma.organizationSettings.findUnique({ where:{organizationId},select:{fxEnabled:true,fxRates:true} });
  const rates = parseFxRates(settings?.fxRates);
  const fxEnabled = settings?.fxEnabled !== false;
  type Attribution = { state?:string; clickDate?:string; capturedAt?:string; campaignId?:string;campaignName?:string };
  const logs = await prisma.auditLog.findMany({ where:{organizationId,entityType:'customer',action:{in:['ads.attribution.captured','ads.attribution.result']},createdAt:{gte:new Date(start.getTime()-86400000)}},select:{entityId:true,action:true,metadata:true},orderBy:{createdAt:'asc'} });
  const evidence = new Map<string,Attribution>();
  for (const log of logs) {
    if (!log.entityId || !log.metadata || typeof log.metadata !== 'object' || Array.isArray(log.metadata)) continue;
    if (log.action === 'ads.attribution.captured') evidence.set(log.entityId,{...log.metadata as Attribution,state:'PENDING'});
    else if (evidence.has(log.entityId)) evidence.set(log.entityId,log.metadata as Attribution);
  }
  const customers = await prisma.customer.findMany({
    where: { organizationId, id:{in:[...evidence.keys()]} },
    select: {id:true,invoices:{where:{organizationId,status:{in:['PAID','PARTIAL']}},select:{status:true,currency:true,total:true,amountPaid:true,totalCost:true}}},
  });
  const totals = empty(), campaigns = new Map<string,Row>();
  let unverified = 0;
  for (const customer of customers) {
    const a = evidence.get(customer.id);
    if (!a) continue;
    let day = a.clickDate;
    if (!day && a.capturedAt) { const d = new Date(a.capturedAt); if (Number.isFinite(d.valueOf())) day = dateKey(d,timezone); }
    if (!day || day < firstDate || day >= today) continue;
    if (a.state !== 'VERIFIED' || !a.campaignId) { unverified++; continue; }
    const row = campaigns.get(a.campaignId) ?? empty(a.campaignId,a.campaignName ?? '');
    campaigns.set(a.campaignId,row);
    row.leads++;totals.leads++;
    const paid = customer.invoices.some(i => i.status==='PAID' ? Number(i.total)>0 : Number(i.amountPaid)>0);
    if (paid) {row.payingCustomers++;totals.payingCustomers++;}
    for (const invoice of customer.invoices) {
      const invoiceCurrency = invoice.currency.toUpperCase();
      if (invoice.status === 'PAID') {row.paidOrders++;totals.paidOrders++;}
      if (invoiceCurrency !== currency && !fxEnabled) {row.currencyComplete=false;totals.currencyComplete=false;continue;}
      const convert = (n: unknown) => invoiceCurrency===currency ? Number(n) : fromUsd(toUsd(Number(n),invoiceCurrency,rates),currency,rates);
      if (invoice.status === 'PAID') {
        const sale=convert(invoice.total), cost=convert(invoice.totalCost);
        row.sales+=sale;totals.sales+=sale;row.recordedCost+=cost;totals.recordedCost+=cost;
      } else { const amount=convert(invoice.amountPaid);row.partialCollections+=amount;totals.partialCollections+=amount; }
    }
  }
  return { firstDate, endDate:today, unverified, totals, campaigns:[...campaigns.values()], fxEstimated:fxEnabled };
}
