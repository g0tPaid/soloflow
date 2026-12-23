'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { invoiceAmountPaid, invoiceBalanceDue } from '@flowbooks/shared';
import { UnsavedDraftBanner } from '@/components/invoices/unsaved-draft-banner';
import { InvoiceStatusBadge } from '@/components/invoices/invoice-status-badge';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { dedupeInvoicePages, loadInvoiceList } from '@/lib/offline/invoice-list';
import { offlineQueryOptions } from '@/lib/offline/network';
import { cn, formatCurrency } from '@/lib/utils';

export default function SimpleInvoicesPage() {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const { data, isLoading, error, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['invoices', organizationId, unpaidOnly ? 'unpaid' : null, false],
    queryFn: ({ pageParam }) =>
      loadInvoiceList({
        token: session!.accessToken!,
        organizationId: organizationId!,
        params: { page: pageParam, limit: 50, listFilter: unpaidOnly ? 'unpaid' : undefined },
      }),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.totalPages ? last.pagination.page + 1 : undefined,
    enabled: !!session?.accessToken && !!organizationId,
    staleTime: 0,
    ...offlineQueryOptions,
  });
  const invoices = dedupeInvoicePages(data?.pages.map((page) => page.data) ?? []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
        <Button asChild size="lg" className="gap-2">
          <Link href="/simple/invoices/new"><Plus className="h-5 w-5" />New invoice</Link>
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="Show">
        {[false, true].map((unpaid) => (
          <button
            key={String(unpaid)}
            type="button"
            aria-pressed={unpaidOnly === unpaid}
            onClick={() => setUnpaidOnly(unpaid)}
            className={cn('min-h-11 rounded-lg text-sm font-medium', unpaidOnly === unpaid ? 'bg-background shadow-sm' : 'text-muted-foreground')}
          >
            {unpaid ? 'Not paid' : 'All'}
          </button>
        ))}
      </div>
      {session?.user?.id && organizationId ? (
        <UnsavedDraftBanner kind="invoice" userId={session.user.id} organizationId={organizationId} resumeHref="/simple/invoices/new" />
      ) : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load invoices.'}</p> : null}
      {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-muted" /> : null}
      {data && invoices.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">{unpaidOnly ? 'No unpaid invoices.' : 'No invoices yet.'}</p>
      ) : null}
      <div className="space-y-3">
        {invoices.map((invoice) => {
          const waiting = invoice.syncState === 'pending' || invoice.syncState === 'error';
          const partlyPaid = invoiceAmountPaid(invoice) > 0.005 && invoiceBalanceDue(invoice) > 0.005;
          return (
            <Link key={invoice.id} href={`/simple/invoices/${invoice.id}`} className="block rounded-2xl border bg-card p-4 shadow-sm active:bg-accent">
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold">{invoice.customer?.name ?? 'Customer'}</span>
                  <span className="block text-sm text-muted-foreground">{invoice.number} · {new Date(invoice.issueDate).toLocaleDateString('en-GB')}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-base font-semibold tabular-nums">{formatCurrency(Number(invoice.total), invoice.currency)}</span>
                  <InvoiceStatusBadge status={invoice.status} />
                </span>
              </span>
              {partlyPaid ? <span className="mt-2 block text-sm text-amber-800">Still to pay: {formatCurrency(invoiceBalanceDue(invoice), invoice.currency)}</span> : null}
              {waiting ? <span className="mt-2 block text-sm text-amber-800">Waiting for internet</span> : null}
            </Link>
          );
        })}
      </div>
      {hasNextPage ? (
        <Button type="button" size="lg" variant="outline" className="w-full" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      ) : null}
    </div>
  );
}
