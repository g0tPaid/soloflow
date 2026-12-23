'use client';

import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQueryClient } from '@tanstack/react-query';
import { BackLink, useParties, useSaveParty } from '@/components/simple/party-pages';
import { SimpleExpenseForm } from '@/components/simple/simple-expense-form';
import { useOrganizationId } from '@/hooks/use-organization';
import { api } from '@/lib/api';
import { toExpenseInput, type SimpleExpense } from '@/lib/simple-expense';

export default function SimpleNewExpensePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const { organizationId, organization, businessCurrency } = useOrganizationId();
  const vendors = useParties('vendor');
  const saveVendor = useSaveParty('vendor');

  async function save(expense: SimpleExpense) {
    if (!session?.accessToken || !organizationId) throw new Error('Please sign out and sign in again, then retry.');
    const created = await api.expenses.create(session.accessToken, organizationId, toExpenseInput(expense, organization?.settings));
    for (const key of ['expenses', 'reports-vat', 'dashboard-metrics']) void queryClient.invalidateQueries({ queryKey: [key, organizationId] });
    router.push(`/simple/expenses/${created.id}`);
  }

  return (
    <div className="space-y-4">
      <BackLink href="/simple/expenses">Expenses</BackLink>
      <h1 className="text-2xl font-semibold tracking-tight">New expense</h1>
      {vendors.isError ? <p role="alert" className="text-sm text-destructive">Could not load your vendors. Check the internet and try again.</p> : null}
      {vendors.data && organization ? (
        <SimpleExpenseForm vendors={vendors.data} currency={businessCurrency} onCreateVendor={(data) => saveVendor(data)} onSubmit={save} />
      ) : vendors.isError ? null : <div className="h-64 animate-pulse rounded-2xl bg-muted" />}
    </div>
  );
}
