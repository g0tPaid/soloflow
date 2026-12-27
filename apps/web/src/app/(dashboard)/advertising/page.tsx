'use client';

import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';
import { LeadSourcesReport } from '@/components/advertising/lead-sources-report';

type Metrics = { impressions: number; clicks: number; spend: number; conversions: number; conversionValue: number };
type Campaign = Metrics & { id: string; name: string; status: string };
type AttributionRow = { campaignId: string; campaignName: string; leads: number; payingCustomers: number; paidOrders: number; sales: number; recordedCost: number; partialCollections: number; currencyComplete: boolean };
type Attribution = { firstDate: string; endDate: string; unverified: number; totals: AttributionRow; campaigns: AttributionRow[]; fxEstimated: boolean };
type Report = { configured: false } | { configured: true; currency: string | null; totals: Metrics; campaigns: Campaign[]; fetchedAt: string; attribution?: Attribution | null };
const count = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const ratio = (n: number, d: number) => d > 0 ? n / d : null;

export default function AdvertisingPage() {
  const { data: session, status } = useSession();
  const [days, setDays] = useState('30');
  const { organizationId, organization, isReady } = useOrganizationId();
  const allowed = !!organizationId && ['OWNER','ADMIN'].includes(organization?.role ?? '');
  const reporting = useQuery({
    queryKey: ['google-ads-report', days, session?.user?.id, organizationId],
    enabled: allowed && !!session?.accessToken,
    queryFn: () => apiFetch<Report>('/google-ads/report?days=' + days, { token: session!.accessToken!, organizationId: organizationId! }),
    staleTime: 300_000,
    retry: false,
  });
  if (status === 'loading' || !isReady) return <p>Loading.</p>;
  if (!allowed) return <p>Advertising reports are restricted to SoloFlow administrators.</p>;
  const data = reporting.data;
  const money = (n: number | null) => n == null ? '-' : data?.configured && data.currency ? new Intl.NumberFormat(undefined, { style: 'currency', currency: data.currency }).format(n) : count(n);
  const totals = data?.configured ? data.totals : null;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Google Ads</h1><p className="text-sm text-muted-foreground">Sourcing Center · Read-only advertising performance</p></div>
      <div className="flex items-center gap-2">
        <select className="rounded-md border bg-background px-3 py-2 text-sm" aria-label="Report period" value={days} onChange={e => setDays(e.target.value)}>
          <option value="7">Last 7 days</option><option value="14">Last 14 days</option><option value="30">Last 30 days</option>
        </select>
        <button className="rounded-md border px-3 py-2 text-sm" onClick={() => void reporting.refetch()} disabled={reporting.isFetching}>Refresh</button>
      </div>
    </div>
    <a href="/business-profile" className="inline-block text-sm underline">Google Business Profile</a>
    {session?.accessToken && <LeadSourcesReport token={session.accessToken} organizationId={organizationId} days={days} />}
    {reporting.isLoading && <p>Loading Google Ads report.</p>}
    {reporting.error && <p className="rounded-lg border p-4 text-sm text-destructive">{reporting.error.message}</p>}
    {data?.configured === false && <p className="rounded-lg border p-4">Google Ads credentials are not configured on the API.</p>}
    {totals && data?.configured && <>
      <p className="text-xs text-muted-foreground">Last updated {new Date(data.fetchedAt).toLocaleString()}. Conversions reflect your existing Google Ads conversion actions, not necessarily paying customers.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[
          ['Ad spend', money(totals.spend)], ['Clicks', count(totals.clicks)], ['Impressions', count(totals.impressions)],
          ['Tracked conversions', count(totals.conversions)], ['Cost per conversion', money(ratio(totals.spend, totals.conversions))],
          ['Average cost per click', money(ratio(totals.spend, totals.clicks))],
        ].map(([label,value]) => <div className="rounded-xl border bg-card p-4" key={label}><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-xl font-semibold">{value}</p></div>)}
      </div>
      <div className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Campaign performance</h2>
        <p className="mb-4 text-sm text-muted-foreground">Campaigns sorted by advertising spend. Compare tracked conversions and cost per conversion to identify effective campaigns.</p>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead><tr className="border-b text-muted-foreground">{['Campaign','Status','Spend','Clicks','Conversions','Cost / conversion','CTR'].map(label => <th className="p-3" key={label}>{label}</th>)}</tr></thead>
            <tbody>{data.campaigns.map(c => <tr className="border-b" key={c.id}><td className="p-3 font-medium">{c.name}</td><td className="p-3">{c.status}</td><td className="p-3">{money(c.spend)}</td><td className="p-3">{count(c.clicks)}</td><td className="p-3">{count(c.conversions)}</td><td className="p-3">{money(ratio(c.spend,c.conversions))}</td><td className="p-3">{c.impressions > 0 ? count(100*c.clicks/c.impressions)+'%' : '-'}</td></tr>)}</tbody>
          </table>
          {!data.campaigns.length && <p className="p-3 text-muted-foreground">No campaign performance found for this period.</p>}
        </div>
      </div>
      <div className="rounded-xl border bg-card p-4 space-y-4">
        <div><h2 className="text-lg font-semibold">Customer & order attribution</h2><p className="text-sm text-muted-foreground">Verified Google Ads clicks linked to new WhatsApp customers and their actual SoloFlow invoices. Historical leads without references are not guessed.</p></div>
        {data.attribution ? <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {[
              ['Verified new customers', count(data.attribution.totals.leads)],
              ['Paying customers', count(data.attribution.totals.payingCustomers)],
              ['Fully paid orders', count(data.attribution.totals.paidOrders)],
              ['Paid invoice sales', money(data.attribution.totals.currencyComplete ? data.attribution.totals.sales : null)],
              ['Cost per paying customer', money(ratio(totals.spend,data.attribution.totals.payingCustomers))],
              ['Tracked return on ad spend', data.attribution.totals.currencyComplete && data.attribution.totals.leads > 0 && totals.spend > 0 ? (data.attribution.totals.sales/totals.spend).toFixed(2)+'x' : '-'],
              ['Partial payments collected', money(data.attribution.totals.currencyComplete ? data.attribution.totals.partialCollections : null)],
              ['Recorded gross profit after ads', data.attribution.totals.currencyComplete && data.attribution.totals.leads > 0 ? money(data.attribution.totals.sales-data.attribution.totals.recordedCost-totals.spend) : '-'],
              ['Unmatched / pending references', count(data.attribution.unverified)],
            ].map(([label,value]) => <div className="rounded-lg border p-3" key={label}><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-lg font-semibold">{value}</p></div>)}
          </div>
          <p className="text-xs text-muted-foreground">Click cohort {data.attribution.firstDate} to {data.attribution.endDate} (end exclusive). Paid invoices are counted to date. Revenue and costs use configured SoloFlow exchange rates when enabled; recorded gross profit is not net profit. Metrics only include verified references.</p>
          <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm">
            <thead><tr className="border-b text-muted-foreground">{['Campaign','New customers','Paying customers','Paid sales','CAC','ROAS'].map(s => <th className="p-3" key={s}>{s}</th>)}</tr></thead>
            <tbody>{data.attribution.campaigns.map(c => {const ad=data.campaigns.find(a=>a.id===c.campaignId); return <tr className="border-b" key={c.campaignId}><td className="p-3 font-medium">{c.campaignName || ad?.name || c.campaignId}</td><td className="p-3">{count(c.leads)}</td><td className="p-3">{count(c.payingCustomers)}</td><td className="p-3">{money(c.currencyComplete?c.sales:null)}</td><td className="p-3">{money(ad?ratio(ad.spend,c.payingCustomers):null)}</td><td className="p-3">{ad && ad.spend>0 && c.currencyComplete ? (c.sales/ad.spend).toFixed(2)+'x' : '-'}</td></tr>;})}</tbody>
          </table></div>
          {!data.attribution.campaigns.length && <p className="text-sm text-muted-foreground">No verified new customers in the selected period yet. Attribution starts when a new customer sends a WhatsApp message with an ad reference.</p>}
        </> : <p className="text-sm text-muted-foreground">Customer attribution is temporarily unavailable.</p>}
      </div>
      <p className="text-sm text-muted-foreground">Reporting only · No campaign, bidding or budget controls.</p>
    </>}
  </div>;
}
