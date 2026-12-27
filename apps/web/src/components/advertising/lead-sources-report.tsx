'use client';

import { useQuery } from '@tanstack/react-query';
import { LEAD_SOURCE_LABELS, type LeadSource } from '@flowbooks/shared';
import { apiFetch } from '@/lib/api';

type Totals = { customers: number; paying: number; received: number; currencyComplete: boolean };
type Report = {
  days: number;
  currency: string;
  total: Totals;
  sources: (Totals & { source: LeadSource | null })[];
  ads: (Totals & { id: string; headline: string })[];
};

export function LeadSourcesReport({ token, organizationId, days }: { token: string; organizationId: string; days: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['lead-sources', organizationId, days],
    queryFn: () => apiFetch<Report>('/google-ads/lead-sources?days=' + days, { token, organizationId }),
    retry: false,
  });
  const money = (row: Totals) => row.currencyComplete && data
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: data.currency }).format(row.received) : '-';
  const rate = (row: Totals) => row.customers ? (100 * row.paying / row.customers).toFixed(row.paying ? 1 : 0) + '%' : '-';
  const cells = (row: Totals) => <>
    <td className="px-2 py-3 text-right tabular-nums sm:px-3">{row.customers.toLocaleString()}</td>
    <td className="px-2 py-3 text-right tabular-nums sm:px-3">{row.paying.toLocaleString()}</td>
    <td className="hidden p-3 text-right tabular-nums sm:table-cell">{rate(row)}</td>
    <td className="px-2 py-3 text-right tabular-nums sm:px-3">{money(row)}</td>
  </>;
  const head = (first: string) => <thead><tr className="border-b text-muted-foreground">
    <th className="py-3 pr-2 text-left font-medium sm:pl-3">{first}</th>
    {['New', 'Paid', 'Paid rate', 'Received'].map(label => <th className={(label === 'Paid rate' ? 'hidden sm:table-cell ' : '') + 'px-2 py-3 text-right font-medium sm:px-3'} key={label}>{label}</th>)}
  </tr></thead>;

  return (
    <section aria-labelledby="lead-sources-title" className="space-y-4 rounded-xl border bg-card p-4">
      <div>
        <h2 id="lead-sources-title" className="text-lg font-semibold">Where your customers come from</h2>
        <p className="text-sm text-muted-foreground">Customers added in the last {days} days, and what they have paid so far.</p>
      </div>
      {isLoading && <p className="text-sm text-muted-foreground">Loading lead sources…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
      {data && !data.total.customers && <p className="text-sm text-muted-foreground">No new customers in this period.</p>}
      {data && data.total.customers > 0 && <>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            {head('Source')}
            <tbody>{data.sources.map(row => <tr className="border-b" key={row.source ?? 'none'}>
              <td className="py-3 pr-2 font-medium sm:pl-3">{row.source ? LEAD_SOURCE_LABELS[row.source] : 'Not marked yet'}</td>{cells(row)}
            </tr>)}</tbody>
            <tfoot><tr className="font-semibold"><td className="py-3 pr-2 sm:pl-3">Total</td>{cells(data.total)}</tr></tfoot>
          </table>
        </div>
        {data.ads.length > 0 && <div className="overflow-x-auto">
          <h3 className="text-sm sm:px-3 font-semibold">Facebook and Instagram ads</h3>
          <table className="w-full text-sm">
            {head('Ad')}
            <tbody>{data.ads.map(row => <tr className="border-b" key={row.id}>
              <td className="break-words py-3 pr-2 font-medium sm:pl-3" title={'Ad ' + row.id}>{row.headline || 'Ad ' + row.id}</td>{cells(row)}
            </tr>)}</tbody>
          </table>
        </div>}
        <p className="text-xs text-muted-foreground">Google, Facebook and Instagram ad leads fill in by themselves. For everyone else, open the customer and tap where they came from.</p>
      </>}
    </section>
  );
}
