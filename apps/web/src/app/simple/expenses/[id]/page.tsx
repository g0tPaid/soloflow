'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { BackLink } from '@/components/simple/party-pages';
import { ExpenseTotals } from '@/components/simple/simple-expense-form';
import { useOrganizationId } from '@/hooks/use-organization';
import { api } from '@/lib/api';

export default function SimpleExpensePage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const { data, error } = useQuery({
    queryKey: ['expenses', organizationId, 'simple-one', id],
    queryFn: () => api.expenses.get(session!.accessToken!, organizationId!, id),
    enabled: !!session?.accessToken && !!organizationId,
  });
  const vat = Number(data?.inputTaxAmount ?? 0);
  const trn = data?.vendor?.taxId?.trim();

  return (
    <div className="space-y-4">
      <BackLink href="/simple/expenses">Expenses</BackLink>
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load this expense.'}</p> : null}
      {data ? (
        <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm">
          <div>
            <h1 className="text-xl font-semibold">{data.vendor?.name ?? 'Expense'}</h1>
            <p className="text-sm text-muted-foreground">Bill {data.number} · {new Date(data.issueDate).toLocaleDateString('en-GB')}</p>
            {trn ? <p className="text-sm text-muted-foreground">TRN {trn}</p> : null}
          </div>
          {data.items?.map((item) => <p key={item.id}>{item.name || item.description}</p>)}
          <ExpenseTotals net={data.totalCost} vat={vat} total={data.totalCost + vat} currency={data.currency} />
          {data.notes ? <p className="text-sm text-muted-foreground">{data.notes}</p> : null}
          {vat > 0 && !trn && data.vendor ? (
            <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              This VAT is not deducted because the vendor has no TRN. <Link className="font-semibold underline" href={`/simple/vendors/${data.vendor.id}`}>Add the TRN</Link>
            </p>
          ) : null}
        </section>
      ) : error ? null : <div className="h-64 animate-pulse rounded-2xl bg-muted" />}
    </div>
  );
}
