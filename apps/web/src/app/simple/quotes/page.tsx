'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { UnsavedDraftBanner } from '@/components/invoices/unsaved-draft-banner';
import { QuoteStatusBadge } from '@/components/quotes/quote-status-badge';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';

export default function SimpleQuotesPage() {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const { data, isLoading, error, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['quotes', organizationId],
    queryFn: ({ pageParam }) => api.quotes.list(session!.accessToken!, organizationId!, { page: pageParam, limit: 50 }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.pagination.page < last.pagination.totalPages ? last.pagination.page + 1 : undefined),
    enabled: !!session?.accessToken && !!organizationId,
  });
  const quotes = data?.pages.flatMap((page) => page.data) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Quotes</h1>
        <Button asChild size="lg" className="gap-2"><Link href="/simple/quotes/new"><Plus className="h-5 w-5" />New quote</Link></Button>
      </div>
      {session?.user?.id && organizationId ? (
        <UnsavedDraftBanner kind="quote" userId={session.user.id} organizationId={organizationId} resumeHref="/simple/quotes/new" />
      ) : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load quotes.'}</p> : null}
      {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-muted" /> : null}
      {data && quotes.length === 0 ? <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">No quotes yet.</p> : null}
      {quotes.map((quote) => (
        <Link key={quote.id} href={`/simple/quotes/${quote.id}`} className="flex items-start justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm active:bg-accent">
          <span className="min-w-0">
            <span className="block truncate font-semibold">{quote.customer?.name ?? 'Customer'}</span>
            <span className="block text-sm text-muted-foreground">{quote.number} · {new Date(quote.issueDate).toLocaleDateString('en-GB')}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-semibold tabular-nums">{formatCurrency(Number(quote.total), quote.currency)}</span>
            <QuoteStatusBadge status={quote.status} />
          </span>
        </Link>
      ))}
      {hasNextPage ? (
        <Button type="button" size="lg" variant="outline" className="w-full" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      ) : null}
    </div>
  );
}
