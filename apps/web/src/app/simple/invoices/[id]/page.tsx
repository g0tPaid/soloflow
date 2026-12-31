'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Banknote, Pencil, Send } from 'lucide-react';
import { invoiceAmountPaid, invoiceBalanceDue, isReceiptEligible, paymentMethodLabel } from '@flowbooks/shared';
import { InvoiceForm } from '@/components/invoices/invoice-form';
import { InvoiceStatusBadge } from '@/components/invoices/invoice-status-badge';
import { PendingInvoiceDetail } from '@/components/invoices/pending-invoice-detail';
import { RecordPaymentDialog } from '@/components/invoices/record-payment-dialog';
import { SharePdfButton } from '@/components/simple/share-pdf-button';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { api, type InvoicePayment } from '@/lib/api';
import { loadCustomers, loadProducts } from '@/lib/offline/catalog';
import { loadInvoiceScreen } from '@/lib/offline/load-invoice';
import { offlineQueryOptions } from '@/lib/offline/network';
import { formatCurrency } from '@/lib/utils';

export default function SimpleInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const { organizationId, businessCurrency } = useOrganizationId();
  const token = session?.accessToken;
  const enabled = !!token && !!organizationId;
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const { data: screen, isLoading, error } = useQuery({
    queryKey: ['invoice', id, organizationId],
    queryFn: () => loadInvoiceScreen({ token: token!, organizationId: organizationId!, invoiceId: id }),
    enabled,
    ...offlineQueryOptions,
  });
  const { data: customers } = useQuery({
    queryKey: ['customers', organizationId],
    queryFn: () => loadCustomers({ token: token!, organizationId: organizationId! }),
    enabled: enabled && editing,
    ...offlineQueryOptions,
  });
  const { data: products } = useQuery({
    queryKey: ['products', organizationId],
    queryFn: () => loadProducts({ token: token!, organizationId: organizationId! }),
    enabled: enabled && editing,
    ...offlineQueryOptions,
  });
  const invoice = screen?.invoice;

  useEffect(() => {
    if (screen?.aliasId && screen.aliasId !== id) router.replace(`/simple/invoices/${screen.aliasId}`);
  }, [screen?.aliasId, id, router]);

  async function refresh() {
    await Promise.all(
      [['invoice', id, organizationId], ['invoices', organizationId], ['receipts', organizationId], ['reports-vat', organizationId]].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
  }

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function removePayment(payment: InvoicePayment) {
    if (!invoice || !token || !organizationId) return;
    const amount = formatCurrency(Number(payment.amount), invoice.currency);
    if (!window.confirm(`Remove this ${amount} payment? Use this only if it was entered by mistake.`)) return;
    void run(() => api.invoices.voidPayment(token, organizationId, invoice.id, payment.id));
  }

  if (invoice && (screen?.syncState === 'pending' || screen?.syncState === 'error')) {
    return <PendingInvoiceDetail invoice={invoice} syncState={screen.syncState} syncError={screen.syncError} organizationId={organizationId ?? undefined} />;
  }

  const closed = invoice?.status === 'VOID' || invoice?.status === 'CANCELLED';
  const payments = (invoice?.payments ?? []).filter((payment) => !payment.voidedAt);

  return (
    <div className="space-y-5">
      <Link href="/simple/invoices" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground">
        <ArrowLeft className="h-4 w-4" />All invoices
      </Link>
      {isLoading ? <div className="h-64 animate-pulse rounded-2xl bg-muted" /> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load this invoice.'}</p> : null}
      {invoice && organizationId ? (
        <>
          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold">{invoice.customer?.name ?? 'Customer'}</h1>
                <p className="text-sm text-muted-foreground">Invoice {invoice.number} · {new Date(invoice.issueDate).toLocaleDateString('en-GB')}</p>
              </div>
              <InvoiceStatusBadge status={invoice.status} />
            </div>
            <dl className="mt-4 space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">VAT</dt><dd className="tabular-nums">{formatCurrency(Number(invoice.taxAmount ?? 0), invoice.currency)}</dd></div>
              <div className="flex justify-between text-lg font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatCurrency(Number(invoice.total), invoice.currency)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Paid</dt><dd className="tabular-nums">{formatCurrency(invoiceAmountPaid(invoice), invoice.currency)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Still to pay</dt><dd className="font-medium tabular-nums">{formatCurrency(invoiceBalanceDue(invoice), invoice.currency)}</dd></div>
            </dl>
          </section>

          <div className="space-y-3">
            <SharePdfButton type="invoices" id={invoice.id} number={invoice.number} organizationId={organizationId} />
            {invoice.status === 'DRAFT' ? (
              <div>
                <Button type="button" size="lg" variant="outline" className="h-12 w-full gap-2 text-base" disabled={busy} onClick={() => void run(() => api.invoices.markAsSent(token!, organizationId, invoice.id))}>
                  <Send className="h-5 w-5" />Mark as sent
                </Button>
                <p className="mt-1 text-sm text-muted-foreground">Tap this once the customer has the invoice.</p>
              </div>
            ) : null}
            {!closed && invoiceBalanceDue(invoice) > 0.005 ? (
              <Button type="button" size="lg" variant="outline" className="h-12 w-full gap-2 text-base" onClick={() => setPaying(true)}>
                <Banknote className="h-5 w-5" />Record payment
              </Button>
            ) : null}
            {isReceiptEligible(invoice) ? (
              <SharePdfButton type="receipts" id={invoice.id} number={invoice.number} organizationId={organizationId} variant="outline" />
            ) : null}
            {!closed ? (
              <Button type="button" size="lg" variant="outline" className="h-12 w-full gap-2 text-base" onClick={() => setEditing((open) => !open)}>
                <Pencil className="h-5 w-5" />{editing ? 'Close editing' : 'Edit invoice'}
              </Button>
            ) : null}
            {actionError ? <p role="alert" className="text-sm text-destructive">{actionError}</p> : null}
          </div>

          {payments.length ? (
            <section>
              <h2 className="mb-2 font-semibold">Payments received</h2>
              <ul className="divide-y rounded-2xl border">
                {payments.map((payment) => (
                  <li key={payment.id} className="flex items-center justify-between gap-3 p-4">
                    <span>
                      <span className="block font-medium tabular-nums">{formatCurrency(Number(payment.amount), invoice.currency)}</span>
                      <span className="block text-sm text-muted-foreground">{new Date(payment.paidAt).toLocaleDateString('en-GB')} · {paymentMethodLabel(payment.method)}</span>
                    </span>
                    {!closed ? <Button type="button" variant="ghost" disabled={busy} onClick={() => removePayment(payment)}>Remove</Button> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {editing ? (
            <InvoiceForm
              key={`${invoice.id}-${invoice.status}-${invoice.amountPaid ?? 0}`}
              mode="edit"
              invoice={invoice}
              customers={customers?.data ?? []}
              products={products?.data ?? []}
              defaultCurrency={businessCurrency}
              draftIdentity={session?.user?.id ? { userId: session.user.id, organizationId } : null}
              onSubmit={async (data) => { await api.invoices.update(token!, organizationId, id, data); }}
              onSaved={async () => { await refresh(); setEditing(false); }}
            />
          ) : null}

          {paying ? (
            <RecordPaymentDialog
              invoice={invoice}
              organizationId={organizationId}
              onClose={() => setPaying(false)}
              onRecorded={() => { setPaying(false); void refresh(); }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
