'use client';

import { useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateCustomerInput } from '@flowbooks/shared';
import { QuoteForm } from '@/components/quotes/quote-form';
import { UAE_STANDARD_VAT_RATE } from '@/components/simple/simple-mode';
import { useOrganizationId } from '@/hooks/use-organization';
import { api, type Customer } from '@/lib/api';
import { loadCustomers, loadProducts } from '@/lib/offline/catalog';
import { offlineQueryOptions } from '@/lib/offline/network';

export default function SimpleNewQuotePage() {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const { organizationId, organization, businessCurrency } = useOrganizationId();
  const token = session?.accessToken;
  const enabled = !!token && !!organizationId;
  const [added, setAdded] = useState<Customer[]>([]);

  const customersQuery = useQuery({
    queryKey: ['customers', organizationId],
    queryFn: () => loadCustomers({ token: token!, organizationId: organizationId! }),
    enabled,
    ...offlineQueryOptions,
  });
  const productsQuery = useQuery({
    queryKey: ['products', organizationId],
    queryFn: () => loadProducts({ token: token!, organizationId: organizationId! }),
    enabled,
    ...offlineQueryOptions,
  });
  const nextNumber = useQuery({
    queryKey: ['quote-next-number', organizationId],
    queryFn: () => api.quotes.nextNumber(token!, organizationId!),
    enabled,
  });

  const vatRegistered = organization?.settings?.taxConfig?.vatRegistered === true;
  const initialValues = useMemo(() => (vatRegistered ? { taxRate: UAE_STANDARD_VAT_RATE } : undefined), [vatRegistered]);
  const listed = customersQuery.data?.data ?? [];
  const customers = [...listed, ...added.filter((extra) => !listed.some((customer) => customer.id === extra.id))];

  async function createCustomer(data: CreateCustomerInput) {
    const customer = await api.customers.create(token!, organizationId!, data);
    setAdded((current) => [...current, customer]);
    void queryClient.invalidateQueries({ queryKey: ['customers', organizationId] });
    return customer;
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">New quote</h1>
      {customersQuery.isError ? <p role="alert" className="text-sm text-destructive">Could not load your customers. Check the internet and try again.</p> : null}
      {!enabled || customersQuery.isLoading || productsQuery.isLoading ? (
        <div className="h-64 animate-pulse rounded-2xl bg-muted" />
      ) : (
        <QuoteForm
          mode="create"
          customers={customers}
          products={productsQuery.data?.data ?? []}
          defaultCurrency={businessCurrency}
          suggestedNumber={nextNumber.data?.number}
          initialValues={initialValues}
          draftIdentity={session?.user?.id ? { userId: session.user.id, organizationId } : null}
          onCreateCustomer={createCustomer}
          onSubmit={(data) => api.quotes.create(token, organizationId, data)}
        />
      )}
    </div>
  );
}
