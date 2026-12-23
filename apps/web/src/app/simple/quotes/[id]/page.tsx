'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileInput, Pencil } from 'lucide-react';
import { QuoteForm } from '@/components/quotes/quote-form';
import { QuoteStatusBadge } from '@/components/quotes/quote-status-badge';
import { SharePdfButton } from '@/components/simple/share-pdf-button';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { api } from '@/lib/api';
import { loadCustomers, loadProducts } from '@/lib/offline/catalog';
import { formatCurrency } from '@/lib/utils';

export default function SimpleQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const { organizationId, businessCurrency } = useOrganizationId();
  const token = session?.accessToken;
  const enabled = !!token && !!organizationId;
  const [editing, setEditing] = useState(false);
  const [converting, setConverting] = useState(false);
  const [actionError, setActionError] = useState('');

  const { data: quote, isLoading, error } = useQuery({
    queryKey: ['quote', id, organizationId],
    queryFn: () => api.quotes.get(token!, organizationId!, id),
    enabled,
  });
  const { data: customers } = useQuery({
    queryKey: ['customers', organizationId],
    queryFn: () => loadCustomers({ token: token!, organizationId: organizationId! }),
    enabled: enabled && editing,
  });
  const { data: products } = useQuery({
    queryKey: ['products', organizationId],
    queryFn: () => loadProducts({ token: token!, organizationId: organizationId! }),
    enabled: enabled && editing,
  });

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['quote', id, organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['quotes', organizationId] }),
    ]);
  }

  async function convert() {
    if (!token || !organizationId || converting) return;
    setConverting(true);
    setActionError('');
    try {
      const { invoice } = await api.quotes.convert(token, organizationId, id);
      await queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] });
      await refresh();
      router.push(`/simple/invoices/${invoice.id}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not make the invoice.');
      setConverting(false);
    }
  }

  return (
    <div className="space-y-5">
      <Link href="/simple/quotes" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground">
        <ArrowLeft className="h-4 w-4" />All quotes
      </Link>
      {isLoading ? <div className="h-64 animate-pulse rounded-2xl bg-muted" /> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load this quote.'}</p> : null}
      {quote && organizationId ? (
        <>
          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold">{quote.customer?.name ?? 'Customer'}</h1>
                <p className="text-sm text-muted-foreground">Quote {quote.number} · {new Date(quote.issueDate).toLocaleDateString('en-GB')}</p>
              </div>
              <QuoteStatusBadge status={quote.status} />
            </div>
            <p className="mt-4 flex justify-between text-lg font-semibold"><span>Total</span><span className="tabular-nums">{formatCurrency(Number(quote.total), quote.currency)}</span></p>
          </section>
          <div className="space-y-3">
            <SharePdfButton type="quotes" id={quote.id} number={quote.number} organizationId={organizationId} />
            {quote.convertedInvoiceId ? (
              <Button asChild size="lg" variant="outline" className="h-12 w-full text-base"><Link href={`/simple/invoices/${quote.convertedInvoiceId}`}>Open its invoice</Link></Button>
            ) : (
              <Button type="button" size="lg" variant="outline" className="h-12 w-full gap-2 text-base" disabled={converting} onClick={() => void convert()}>
                <FileInput className="h-5 w-5" />{converting ? 'Making invoice…' : 'Turn into invoice'}
              </Button>
            )}
            {quote.status !== 'CONVERTED' ? (
              <Button type="button" size="lg" variant="outline" className="h-12 w-full gap-2 text-base" onClick={() => setEditing((open) => !open)}>
                <Pencil className="h-5 w-5" />{editing ? 'Close editing' : 'Edit quote'}
              </Button>
            ) : null}
            {actionError ? <p role="alert" className="text-sm text-destructive">{actionError}</p> : null}
          </div>
          {editing ? (
            <QuoteForm
              mode="edit"
              quote={quote}
              customers={customers?.data ?? []}
              products={products?.data ?? []}
              defaultCurrency={businessCurrency}
              draftIdentity={session?.user?.id ? { userId: session.user.id, organizationId } : null}
              onSubmit={async (data) => { await api.quotes.update(token!, organizationId, id, data); }}
              onSaved={async () => { await refresh(); setEditing(false); }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
