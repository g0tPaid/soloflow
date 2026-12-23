'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Loader2, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { api, type VatSalesSummary } from '@/lib/api';
import { downloadPdfToDevice } from '@/lib/save-pdf-to-device';
import { formatCurrency } from '@/lib/utils';
import { vatPeriod } from '@/lib/vat-period';
import { buildVatReportPdf } from '@/lib/vat-report-pdf';

const aed = (value: number) => formatCurrency(value, 'AED');

function BasisCard({ title, hint, sales, inputVat }: { title: string; hint: string; sales: VatSalesSummary; inputVat: number }) {
  const rows = [
    ['Sales with VAT', sales.salesWithVatAed],
    ['Sales without VAT', sales.salesWithoutVatAed],
    ['VAT on sales', sales.outputVatAed],
    ['VAT on purchases', -inputVat],
  ] as const;
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-sm">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{hint} · {sales.invoiceCount} {sales.invoiceCount === 1 ? 'invoice' : 'invoices'}</p>
      <dl className="mt-4 space-y-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 text-sm">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{aed(value)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t pt-3 text-lg font-semibold">
          <dt>{sales.netVatAed >= 0 ? 'VAT to pay' : 'VAT refund'}</dt>
          <dd className="tabular-nums">{aed(Math.abs(sales.netVatAed))}</dd>
        </div>
      </dl>
    </section>
  );
}

export default function SimpleVatPage() {
  const { data: session } = useSession();
  const { organizationId, organization } = useOrganizationId();
  const [offset, setOffset] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const frequency = organization?.settings?.taxConfig?.filingFrequency === 'monthly' ? 'monthly' : 'quarterly';
  const period = vatPeriod(frequency, offset);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['reports-vat', organizationId, period.from, period.to],
    queryFn: () => api.reports.vat(session!.accessToken!, organizationId!, { from: period.from, to: period.to }),
    enabled: !!session?.accessToken && !!organization,
  });

  async function share() {
    if (!data || sharing) return;
    setSharing(true);
    setShareError('');
    try {
      await downloadPdfToDevice(await buildVatReportPdf(data, organization?.name ?? ''));
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not make the PDF.');
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">VAT report</h1>
      <div className="flex items-center justify-between rounded-2xl border bg-card p-2">
        <Button type="button" variant="ghost" className="h-12 w-12 p-0" aria-label="Earlier period" onClick={() => setOffset((value) => value - 1)}>
          <ChevronLeft className="h-6 w-6" />
        </Button>
        <p className="text-base font-semibold" aria-live="polite">{period.label}</p>
        <Button type="button" variant="ghost" className="h-12 w-12 p-0" aria-label="Later period" disabled={offset >= 0} onClick={() => setOffset((value) => value + 1)}>
          <ChevronRight className="h-6 w-6" />
        </Button>
      </div>
      {isLoading ? <div className="h-64 animate-pulse rounded-2xl bg-muted" /> : null}
      {error ? (
        <div role="alert" className="rounded-2xl border border-destructive/50 p-5 text-center text-sm">
          <p className="text-destructive">{error instanceof Error ? error.message : 'Could not load the VAT report.'}</p>
          <Button type="button" variant="outline" className="mt-3" onClick={() => void refetch()}>Try again</Button>
        </div>
      ) : null}
      {data ? (
        <>
          <p className="text-sm text-muted-foreground">
            TRN {data.companyTrn ?? 'not set'} · File and pay by {new Date(`${data.period.filingDueDate}T00:00:00`).toLocaleDateString('en-GB')}
          </p>
          {data.unconvertedCount > 0 ? (
            <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {data.unconvertedCount} foreign-currency {data.unconvertedCount === 1 ? 'record is' : 'records are'} not included, because currency conversion is switched off.
            </p>
          ) : null}
          {data.boxes.box9.nonRecoverableVatAmount > 0 ? (
            <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {aed(data.boxes.box9.nonRecoverableVatAmount)} of purchase VAT is not deducted, because the vendor has no TRN. <Link href="/simple/vendors" className="font-semibold underline">Check vendors</Link>
            </p>
          ) : null}
          <BasisCard title="All issued invoices" hint="Paid or not" sales={data.salesBasis.issued} inputVat={data.boxes.box9.vatAmount} />
          <BasisCard title="Paid invoices only" hint="Fully paid" sales={data.salesBasis.paid} inputVat={data.boxes.box9.vatAmount} />
          <p className="text-sm text-muted-foreground">
            VAT is usually due on issued invoices, even before the customer pays. Check with your accountant before filing.
          </p>
          <Button type="button" size="lg" className="h-12 w-full gap-2 text-base" disabled={sharing} onClick={() => void share()}>
            {sharing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Share2 className="h-5 w-5" />}
            {sharing ? 'Preparing PDF…' : 'Share VAT report'}
          </Button>
          {shareError ? <p role="alert" className="text-sm text-destructive">{shareError}</p> : null}
        </>
      ) : null}
    </div>
  );
}
