'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getOfflineStore } from '@/lib/offline/store';
import { api } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';
import { CustomerWallet } from '@/components/customers/customer-wallet';
import { PhotoBucket } from '@/components/customers/photo-bucket';
import { CustomerMeetings } from '@/components/customers/customer-meetings';
import { LeadSourcePicker } from '@/components/customers/lead-source-picker';
import { CustomerView } from '@/components/customers/customer-view';

export default function CustomerViewPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = params.id as string;
  const { data: session, status } = useSession();
  const { organizationId, organization, isReady } = useOrganizationId();

  const token = session?.accessToken;
  const canFetch = status === 'authenticated' && !!token && !!organizationId;

  const customerQuery = useQuery({
    queryKey: ['customer', organizationId, id],
    queryFn: () => api.customers.get(token!, organizationId!, id),
    enabled: canFetch,
  });

  const invoicesQuery = useQuery({
    queryKey: ['invoices', organizationId, 'customer', id],
    queryFn: async () => {
      // The API caps page size at 100, so fetch every page for this customer.
      const limit = 100;
      let page = 1;
      const seen = new Set<string>();
      const all: Awaited<ReturnType<typeof api.invoices.list>>['data'] = [];
      let first: Awaited<ReturnType<typeof api.invoices.list>> | undefined;
      for (;;) {
        const res = await api.invoices.list(token!, organizationId!, { customerId: id, limit, page });
        first ??= res;
        for (const inv of res.data) {
          if (!seen.has(inv.id)) {
            seen.add(inv.id);
            all.push(inv);
          }
        }
        if (page >= res.pagination.totalPages || res.data.length === 0) break;
        page += 1;
      }
      return { data: all, pagination: { ...first!.pagination, page: 1, limit: all.length, total: all.length, totalPages: 1 } };
    },
    enabled: canFetch,
  });

  const activityQuery = useQuery({
    queryKey: ['customer-activity', organizationId, id],
    queryFn: () => api.customers.activity(token!, organizationId!, id),
    enabled: canFetch,
  });

  const welcomeMutation = useMutation({
    mutationFn: () => api.customers.sendWelcome(token!, organizationId!, id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customer', organizationId, id] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async ({ kind, id: recordId }: { kind: 'invoice' | 'quote'; id: string }) => {
      if (kind === 'invoice') await api.invoices.cancelOrder(token!, organizationId!, recordId);
      else await api.quotes.update(token!, organizationId!, recordId, { status: 'CANCELLED' });
    },
    onSuccess: async (_result, record) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['quotes', organizationId] }),
        queryClient.invalidateQueries({ queryKey: [record.kind, organizationId, record.id] }),
        queryClient.invalidateQueries({ queryKey: ['customer-activity', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard', organizationId] }),
      ]);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.customers.remove(token!, organizationId!, id),
    onSuccess: async () => {
      try {
        const store = getOfflineStore();
        const rows = await store.readCustomers(organizationId!);
        await store.writeCustomers(organizationId!, rows.filter(row => row.id !== id));
      } catch { /* The online customer list remains authoritative. */ }
      await queryClient.invalidateQueries({ queryKey: ['customers', organizationId] });
      router.replace('/customers');
    },
  });

  if (status === 'loading' || !isReady || customerQuery.isLoading) {
    return <div className="h-40 animate-pulse rounded-lg bg-muted" />;
  }

  if (!token) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-12 text-center">
        <p className="text-muted-foreground">Please sign in again.</p>
        <Link href="/login" className="text-sm text-primary hover:underline">
          Go to login →
        </Link>
      </div>
    );
  }

  if (!organizationId) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-12 text-center">
        <p className="text-muted-foreground">Set up your business first.</p>
        <Link href="/onboarding" className="text-sm text-primary hover:underline">
          Create your organization →
        </Link>
      </div>
    );
  }

  if (customerQuery.isError || !customerQuery.data) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-12 text-center">
        <p className="text-destructive">
          {customerQuery.error instanceof Error ? customerQuery.error.message : 'Could not load customer'}
        </p>
        <Link href="/customers" className="text-sm text-primary hover:underline">
          Back to customers →
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
    <LeadSourcePicker key={'source-' + id} customer={customerQuery.data} token={token} organizationId={organizationId} />
    {(organization?.role === 'OWNER' || organization?.role === 'ADMIN') && <CustomerMeetings token={token} org={organizationId} id={id} />}
    {(organization?.role === 'OWNER' || organization?.role === 'ADMIN') && <CustomerWallet token={token} org={organizationId} />}
    {(organization?.role === 'OWNER' || organization?.role === 'ADMIN') && <PhotoBucket key={id} customerId={id} customerName={customerQuery.data.name} token={token} organizationId={organizationId} />}
    <CustomerView
      customer={customerQuery.data}
      onSendWelcome={organization?.role === 'ADMIN' || organization?.role === 'OWNER' ? () => welcomeMutation.mutate() : undefined}
      sendingWelcome={welcomeMutation.isPending}
      welcomeFeedback={welcomeMutation.isError ? welcomeMutation.error.message : welcomeMutation.data?.status === 'accepted' ? 'WhatsApp accepted the welcome message. Check the recipient phone for delivery.' : welcomeMutation.data?.status === 'failed' ? 'WhatsApp did not confirm sending. Check the API logs before retrying.' : null}
      onDelete={organization?.role === 'ADMIN' || organization?.role === 'OWNER' ? () => deleteMutation.mutate() : undefined}
      deleting={deleteMutation.isPending || deleteMutation.isSuccess}
      deleteError={deleteMutation.isError ? deleteMutation.error.message : null}
      portalOrganizationId={organization?.role === 'ADMIN' || organization?.role === 'OWNER' ? organizationId : undefined}
      onCancelRecord={organization?.role === 'ADMIN' || organization?.role === 'OWNER' ? (kind, recordId) => cancelMutation.mutate({kind, id: recordId}) : undefined}
      cancellingRecord={cancelMutation.isPending ? cancelMutation.variables?.id : undefined}
      cancelError={cancelMutation.isError ? cancelMutation.error.message : null}
      invoices={invoicesQuery.data?.data ?? []}
      invoicesLoading={invoicesQuery.isLoading}
      balances={activityQuery.data?.balances ?? []}
      balancesLoading={activityQuery.isLoading}
      balancesError={
        activityQuery.isError
          ? activityQuery.error instanceof Error
            ? activityQuery.error.message
            : 'Could not load the balance'
          : null
      }
      quotes={activityQuery.data?.quotes ?? []}
      quoteCount={activityQuery.data?.quoteCount}
      invoicesError={
        invoicesQuery.isError
          ? invoicesQuery.error instanceof Error
            ? invoicesQuery.error.message
            : 'Could not load invoices'
          : null
      }
      invoiceTotal={invoicesQuery.data?.pagination.total}
    />
    </div>
  );
}
