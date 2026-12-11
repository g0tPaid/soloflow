'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { FileCheck2, FileText } from 'lucide-react';
import { api, type CustomerNdaRecord } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { NdaWhatsappStatus } from '@/components/customers/nda-whatsapp-status';

function dateLabel(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function statusLabel(status: CustomerNdaRecord['status']) {
  return status === 'DRAFT' ? 'Not issued' : status === 'PENDING' ? 'Pending' : status === 'SIGNED' ? 'Signed' : 'Cancelled';
}

export default function NdaManagementPage() {
  const { data: session } = useSession();
  const { organizationId, organization, isReady } = useOrganizationId();
  const token = session?.accessToken;
  const isAdmin = organization?.role === 'OWNER' || organization?.role === 'ADMIN';
  const query = useQuery({
    queryKey: ['customer-ndas', organizationId],
    queryFn: () => api.customerNdas.listAll(token!, organizationId!),
    enabled: !!token && !!organizationId && isAdmin,
    refetchInterval: 15000,
  });
  const records = query.data ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">Customer agreements</p>
          <h1 className="text-2xl font-semibold tracking-tight">NDA Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track issued, pending, signed and cancelled customer agreements.</p>
        </div>
        <Button asChild variant="outline"><Link href="/customers">Open customers</Link></Button>
      </div>
      {!isReady || query.isLoading ? <div className="h-40 animate-pulse rounded-lg bg-muted" /> : null}
      {query.isError ? <p role="alert" className="text-sm text-destructive">{query.error instanceof Error ? query.error.message : 'Could not load NDA records.'}</p> : null}
      {!query.isLoading && !query.isError && records.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No customer NDAs have been created yet. Open a customer profile and select Create NDA.</CardContent></Card>
      ) : null}
      {records.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><FileCheck2 className="h-5 w-5" /> All customer NDAs ({records.length})</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {records.map(record => (
              <div key={record.id} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(130px,.8fr)_minmax(140px,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <Link href={`/customers/${record.customerId}`} className="font-semibold hover:underline">{record.customer?.name ?? 'Customer'}</Link>
                  <p className="text-xs text-muted-foreground">{record.number}</p>
                </div>
                <div>
                  <span className="rounded-full border px-2.5 py-1 text-xs font-medium">{statusLabel(record.status)}</span>
                  <div className="mt-2"><NdaWhatsappStatus record={record} /></div>
                </div>
                <div className="text-xs text-muted-foreground">
                  <p>Created: {dateLabel(record.createdAt)}</p>
                  <p>Sent: {dateLabel(record.sentAt)}</p>
                  <p>Signed: {dateLabel(record.signedAt)}</p>
                </div>
                <Button asChild size="sm" variant="outline" className="gap-2">
                  <Link href={`/customers/${record.customerId}`}><FileText className="h-4 w-4" /> Open profile</Link>
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
