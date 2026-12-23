'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { invoiceAmountPaid, invoiceBalanceDue, isReceiptEligible } from '@flowbooks/shared';
import { SharePdfButton } from '@/components/simple/share-pdf-button';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';

export default function SimpleReceiptsPage() {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const { data, isLoading, error, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['receipts', organizationId, 'simple'],
    queryFn: ({ pageParam }) => api.invoices.list(session!.accessToken!, organizationId!, { page: pageParam, limit: 100 }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.pagination.page < last.pagination.totalPages ? last.pagination.page + 1 : undefined),
    enabled: !!session?.accessToken && !!organizationId,
  });
  const paid = (data?.pages.flatMap((page) => page.data) ?? []).filter((invoice) => isReceiptEligible(invoice));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Receipts</h1>
        <p className="text-muted-foreground">Invoices with money received.</p>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load receipts.'}</p> : null}
      {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-muted" /> : null}
      {data && paid.length === 0 && !hasNextPage ? (
        <div className="rounded-2xl border border-dashed p-6 text-center">
          <p className="font-medium">No receipts yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Open an invoice and tap Record payment. The receipt will then appear here.</p>
          <Button asChild size="lg" className="mt-4"><Link href="/simple/invoices">Go to invoices</Link></Button>
        </div>
      ) : null}
      {paid.map((invoice) => (
        <section key={invoice.id} className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
          <Link href={`/simple/invoices/${invoice.id}`} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block truncate font-semibold">{invoice.customer?.name ?? 'Customer'}</span>
              <span className="block text-sm text-muted-foreground">Invoice {invoice.number}</span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-semibold tabular-nums">{formatCurrency(invoiceAmountPaid(invoice), invoice.currency)}</span>
              {invoiceBalanceDue(invoice) > 0.005 ? <span className="block text-sm text-amber-800">{formatCurrency(invoiceBalanceDue(invoice), invoice.currency)} left</span> : null}
            </span>
          </Link>
          {organizationId ? <SharePdfButton type="receipts" id={invoice.id} number={invoice.number} organizationId={organizationId} variant="outline" /> : null}
        </section>
      ))}
      {hasNextPage ? (
        <Button type="button" size="lg" variant="outline" className="w-full" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {isFetchingNextPage ? 'Loading…' : 'Look at older invoices'}
        </Button>
      ) : null}
    </div>
  );
}
