'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, FileText, MessageCircle, RefreshCw, XCircle, Clock3, CheckCircle2 } from 'lucide-react';
import { api, type CustomerNdaRecord } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { NdaWhatsappStatus } from './nda-whatsapp-status';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const statusLabel: Record<CustomerNdaRecord['status'], string> = {
  DRAFT: 'Not issued',
  PENDING: 'Pending',
  SIGNED: 'Signed',
  CANCELLED: 'Cancelled',
};

function dateLabel(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function resultMessage(state?: string) {
  switch (state) {
    case 'accepted': return 'WhatsApp accepted the NDA notification. Check the recipient phone for delivery.';
    case 'unknown': return 'Delivery is uncertain. Check WhatsApp before sending again.';
    case 'template_pending': return 'The NDA WhatsApp template has been submitted to Meta and is awaiting approval. Try again after it is approved.';
    case 'media_not_ready': return 'The approved NDA image is unavailable. Check the WhatsApp template header or configured image URL.';
    case 'template_not_ready': return 'The NDA WhatsApp template is not approved or does not match the required format.';
    case 'not_configured': return 'The WhatsApp gateway is not configured.';
    case 'rejected': return 'WhatsApp rejected the notification. Check the recipient number and template status.';
    default: return state ? 'WhatsApp notification was not confirmed: ' + state : '';
  }
}

export function CustomerNdaPanel({ customerId, organizationId }: { customerId: string; organizationId: string }) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const token = session?.accessToken;
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [feedback, setFeedback] = useState('');

  const query = useQuery({
    queryKey: ['customer-ndas', organizationId, customerId],
    queryFn: () => api.customerNdas.listForCustomer(token!, organizationId, customerId),
    enabled: !!token && !!organizationId,
    refetchInterval: 15000,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['customer-ndas', organizationId, customerId] }),
      queryClient.invalidateQueries({ queryKey: ['customer-ndas', organizationId] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: () => api.customerNdas.create(token!, organizationId, customerId),
    onSuccess: async () => { setFeedback('NDA created. Review it, then send it to the customer.'); await refresh(); },
    onError: error => setFeedback(error instanceof Error ? error.message : 'Could not create the NDA.'),
  });

  const sendMutation = useMutation({
    mutationFn: ({ ndaId, resend }: { ndaId: string; resend: boolean }) =>
      resend
        ? api.customerNdas.resend(token!, organizationId, customerId, ndaId, true)
        : api.customerNdas.send(token!, organizationId, customerId, ndaId, true),
    onSuccess: async result => { setFeedback(resultMessage(result.state)); setWhatsappConsent(false); await refresh(); },
    onError: error => setFeedback(error instanceof Error ? error.message : 'Could not send the NDA.'),
  });

  const cancelMutation = useMutation({
    mutationFn: (ndaId: string) => api.customerNdas.cancel(token!, organizationId, customerId, ndaId),
    onSuccess: async () => { setFeedback('Unsigned NDA request cancelled. Its signing link has been revoked.'); await refresh(); },
    onError: error => setFeedback(error instanceof Error ? error.message : 'Could not cancel the NDA.'),
  });

  async function download(record: CustomerNdaRecord) {
    try {
      const blob = await api.customerNdas.download(token!, organizationId, customerId, record.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = record.number + (record.status === 'SIGNED' ? '-signed.pdf' : '-draft.pdf');
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not download the NDA.');
    }
  }

  const records = query.data ?? [];
  const active = records.find(record => record.status === 'DRAFT' || record.status === 'PENDING');
  const busy = createMutation.isPending || sendMutation.isPending || cancelMutation.isPending;

  return (
    <Card className="border-primary/20">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2"><FileCheck2 className="h-5 w-5 text-primary" /> Non-Disclosure Agreement</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">Create and manage this customer's confidentiality agreement. A saved full address and international phone number are required.</p>
        </div>
        <Button asChild size="sm" variant="outline"><Link href="/ndas">NDA Management</Link></Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isLoading ? <div className="h-12 animate-pulse rounded-md bg-muted" /> : null}
        {query.isError ? <p role="alert" className="text-sm text-destructive">{query.error instanceof Error ? query.error.message : 'Could not load NDAs.'}</p> : null}
        {!query.isLoading && !query.isError && records.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No NDA has been issued to this customer.</div>
        ) : null}

        {active ? (
          <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">{active.number}</p>
                <p className="text-xs text-muted-foreground">Created {dateLabel(active.createdAt)}</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium">
                {active.status === 'PENDING' ? <Clock3 className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                {statusLabel[active.status]}
              </span>
            </div>

            <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
              <p>Sent: {dateLabel(active.sentAt)}</p>
              <p>Last notification: {dateLabel(active.lastSentAt)}</p>
              <p>Expires: {dateLabel(active.expiresAt)}</p>
            </div>

            <NdaWhatsappStatus record={active} />
            {(active.status === 'DRAFT' || active.status === 'PENDING') ? (
              <div className="space-y-3 border-t pt-3">
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={whatsappConsent} onChange={event => setWhatsappConsent(event.target.checked)} className="mt-1 h-4 w-4 rounded border" />
                  <span>I confirm this customer has opted in to receive WhatsApp notifications.</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" className="gap-2 bg-[#128C7E] text-white hover:bg-[#075E54]" disabled={!whatsappConsent || busy} onClick={() => sendMutation.mutate({ ndaId: active.id, resend: active.status === 'PENDING' })}>
                    {active.status === 'PENDING' ? <RefreshCw className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
                    {sendMutation.isPending ? 'Sending…' : active.status === 'PENDING' ? 'Resend notification' : 'Send NDA via WhatsApp'}
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="gap-2" disabled={busy} onClick={() => void download(active)}>
                    <FileText className="h-4 w-4" /> Download NDA draft
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="gap-2 border-destructive/30 text-destructive" disabled={busy} onClick={() => {
                    if (window.confirm('Cancel this unsigned NDA request? Any signing link already sent will stop working.')) cancelMutation.mutate(active.id);
                  }}>
                    <XCircle className="h-4 w-4" /> Cancel request
                  </Button>
                </div>
              </div>
            ) : null}
            {active.status === 'SIGNED' ? null : null}
          </div>
        ) : null}

        {records.filter(record => record.status === 'SIGNED' || record.status === 'CANCELLED').map(record => (
          <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <div className="min-w-0">
              <p className="font-medium">{record.number}</p>
              <p className="text-xs text-muted-foreground">{statusLabel[record.status]} · {record.status === 'SIGNED' ? dateLabel(record.signedAt) : dateLabel(record.cancelledAt)}</p>
              {record.signerName ? <p className="text-xs text-muted-foreground">Signed by {record.signerName}</p> : null}
              <div className="mt-2"><NdaWhatsappStatus record={record} /></div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" className="gap-1" disabled={busy} onClick={() => void download(record)}>
                <FileText className="h-4 w-4" /> {record.status === 'SIGNED' ? 'Download signed NDA' : 'Download record'}
              </Button>
              <details className="self-center text-xs text-muted-foreground">
                <summary className="cursor-pointer select-none">Signature history</summary>
                <ol className="mt-2 space-y-1">
                  {(record.events ?? []).map(event => <li key={event.id}>{event.action.replaceAll('_', ' ')} · {dateLabel(event.createdAt)} · {event.actorType}</li>)}
                </ol>
              </details>
            </div>
          </div>
        ))}

        {!active && <Button type="button" className="gap-2" disabled={busy || query.isLoading} onClick={() => { setFeedback(''); createMutation.mutate(); }}>
          <FileCheck2 className="h-4 w-4" /> {createMutation.isPending ? 'Creating…' : 'Create NDA'}
        </Button>}

        {feedback ? <p role="status" className="text-sm text-muted-foreground">{feedback}</p> : null}
        {records.length > 0 && !records.some(record => record.status === 'SIGNED' || record.status === 'CANCELLED') ? (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none">Signature history</summary>
            <ol className="mt-2 space-y-1">
              {(active?.events ?? []).map(event => <li key={event.id}>{event.action.replaceAll('_', ' ')} · {dateLabel(event.createdAt)} · {event.actorType}</li>)}
            </ol>
          </details>
        ) : null}
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Customer signing is linked to their private dashboard access; no independent ID or OTP verification is currently configured.
        </div>
      </CardContent>
    </Card>
  );
}
