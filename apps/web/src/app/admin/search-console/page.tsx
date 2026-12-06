'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { AdminPageHeader, AdminStatCard, AdminTable } from '@/components/admin/admin-shell';

type Row = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };
type Report = { site: string; startDate: string; endDate: string; totals: Row | null; daily: Row[]; queries: Row[]; pages: Row[]; countries: Row[] };
const num = (value: number) => value.toLocaleString();
const pct = (value: number) => (value * 100).toFixed(2) + '%';

function Breakdown({ title, label, rows }: { title: string; label: string; rows: Row[] }) {
  return <section className="space-y-3"><h2 className="font-medium">{title}</h2>
    <AdminTable columns={[label, 'Clicks', 'Impressions', 'CTR', 'Avg. position']} rows={rows.map(r => [
      <span key="label" className="block max-w-md break-all">{r.keys?.[0] ?? '—'}</span>,
      num(r.clicks), num(r.impressions), pct(r.ctr), r.position.toFixed(1),
    ])} />
  </section>;
}

export default function SearchConsolePage() {
  const { data: session } = useSession();
  const [days, setDays] = useState(28);
  const token = session?.accessToken;
  const report = useQuery({
    queryKey: ['admin-search-console', session?.user?.email, days],
    queryFn: () => apiFetch<Report>('/admin/search-console/report?days=' + days, { token: token! }),
    enabled: !!token && !!session?.user?.isSuperAdmin,
    staleTime: 300000, retry: false,
  });
  const data = report.data;
  const daily = [...(data?.daily ?? [])].sort((a,b) => (a.keys?.[0] ?? '').localeCompare(b.keys?.[0] ?? ''));
  const max = Math.max(1, ...daily.map(r => r.clicks));
  return <div className="space-y-6">
    <AdminPageHeader title="Google Search Console" description="Sourcing.center organic Google Search performance · Read-only" />
    <div className="flex flex-wrap items-center gap-2">
      {[7,28,90].map(n => <Button key={n} variant={days === n ? 'default' : 'outline'} size="sm" onClick={() => setDays(n)}>Last {n} days</Button>)}
      <Button size="sm" variant="outline" disabled={report.isFetching || !token} onClick={() => void report.refetch()}>Refresh</Button>
      <Button size="sm" variant="outline" asChild><Link href="/admin">Admin home</Link></Button>
    </div>
    <p className="text-sm text-muted-foreground">Reports use finalized Google Search data, ending three days ago to allow for reporting delays. Search clicks are not sales or WhatsApp leads.</p>
    {report.isPending && <p>Loading search performance…</p>}
    {report.isError && <p role="alert" className="rounded-xl border border-destructive p-4 text-sm text-destructive">{report.error instanceof Error ? report.error.message : 'Unable to load Search Console.'}</p>}
    {data && <>
      <p className="text-sm text-muted-foreground">{data.site} · {data.startDate} — {data.endDate}</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AdminStatCard label="Total clicks" value={num(data.totals?.clicks ?? 0)} />
        <AdminStatCard label="Total impressions" value={num(data.totals?.impressions ?? 0)} />
        <AdminStatCard label="Average CTR" value={data.totals ? pct(data.totals.ctr) : '—'} />
        <AdminStatCard label="Average position" value={data.totals ? data.totals.position.toFixed(1) : '—'} />
      </div>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="font-medium">Daily search clicks</h2>
        {daily.length ? <div className="mt-4 flex h-40 items-end gap-px" aria-label="Daily click trend">
          {daily.map(r => <div key={r.keys?.[0]} className="flex-1 rounded-t bg-primary/80" style={{height: (r.clicks/max*100) + '%'}} title={(r.keys?.[0] ?? '') + ': ' + r.clicks + ' clicks'} />)}
        </div> : <p className="mt-3 text-sm text-muted-foreground">No daily data for this period.</p>}
        {daily.length > 0 && <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{daily[0]?.keys?.[0]}</span><span>{daily[daily.length-1]?.keys?.[0]}</span></div>}
      </section>
      <Breakdown title="Top search queries" label="Keyword" rows={data.queries} />
      <Breakdown title="Top landing pages" label="Page" rows={data.pages} />
      <Breakdown title="Top countries" label="Country code" rows={data.countries} />
      <details className="space-y-3"><summary className="cursor-pointer font-medium">Daily performance table</summary><Breakdown title="Daily performance" label="Date" rows={daily} /></details>
      <p className="text-xs text-muted-foreground">Breakdowns show up to 50 rows each. Google may omit anonymized queries; breakdown totals may differ from property totals.</p>
    </>}
  </div>;
}
