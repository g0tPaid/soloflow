'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronRight, Plus, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';

export default function SimpleExpensesPage() {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const { data, isLoading, error, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['expenses', organizationId, 'simple'],
    queryFn: ({ pageParam }) => api.expenses.list(session!.accessToken!, organizationId!, { page: pageParam, limit: 50, vendorOnly: 'true' }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.pagination.page < last.pagination.totalPages ? last.pagination.page + 1 : undefined),
    enabled: !!session?.accessToken && !!organizationId,
  });
  // This list also holds sales invoices when the server does not know `vendorOnly` yet.
  const expenses = (data?.pages.flatMap((page) => page.data) ?? []).filter((expense) => expense.vendor);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Expenses</h1>
        <Button asChild size="lg"><Link href="/simple/expenses/new"><Plus className="mr-2 h-4 w-4" />Add expense</Link></Button>
      </div>
      <Link href="/simple/vendors" className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card px-4 font-medium shadow-sm active:bg-accent">
        <Store className="h-5 w-5 text-red-600" aria-hidden /><span className="flex-1">Vendors</span><ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden />
      </Link>
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load expenses.'}</p> : null}
      {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-muted" /> : null}
      {data && expenses.length === 0 && !hasNextPage ? <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">No expenses yet.</p> : null}
      <div className="space-y-3">
        {expenses.map((expense) => (
          <Link key={expense.id} href={`/simple/expenses/${expense.id}`} className="flex items-start justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm active:bg-accent">
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold">{expense.vendor?.name}</span>
              <span className="block text-sm text-muted-foreground">{expense.number} · {new Date(expense.issueDate).toLocaleDateString('en-GB')}</span>
            </span>
            <span className="shrink-0 text-base font-semibold tabular-nums">{formatCurrency(expense.totalCost + (expense.inputTaxAmount ?? 0), expense.currency)}</span>
          </Link>
        ))}
      </div>
      {hasNextPage ? (
        <Button type="button" size="lg" variant="outline" className="w-full" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>{isFetchingNextPage ? 'Loading…' : 'Show more'}</Button>
      ) : null}
    </div>
  );
}
