'use client';

import { invoicePathForRoute } from '@/lib/invoice-version';
import { DROPSHIPPING_PARTNER_INVOICE_TITLE, isDropshippingPartnerInvoice } from '@flowbooks/shared';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileInput, Pencil, Banknote, Send, Printer } from 'lucide-react';
import { api, type InvoicePayment } from '@/lib/api';
import { loadCustomers, loadProducts } from '@/lib/offline/catalog';
import { offlineQueryOptions } from '@/lib/offline/network';
import { loadInvoiceScreen, type InvoiceScreenData } from '@/lib/offline/load-invoice';
import { PendingInvoiceDetail } from '@/components/invoices/pending-invoice-detail';
import { applyFulfillmentStatus, fulfillmentStatusPatch } from '@/lib/fulfillment-cache';
import { useOrganizationId } from '@/hooks/use-organization';
import { InvoiceForm } from '@/components/invoices/invoice-form';
import { InvoiceStatusBadge } from '@/components/invoices/invoice-status-badge';
import {
  FulfillmentControls,
  FulfillmentStatusBadge,
} from '@/components/invoices/fulfillment-controls';
import { CancelOrderButton } from '@/components/invoices/cancel-order-button';
import { DownloadInvoicePdfButton } from '@/components/invoices/download-invoice-pdf-button';
import { DropshipPortalControls } from '@/components/customers/dropship-portal-controls';
import { TelegramNotificationButton } from '@/components/invoices/telegram-notification-button';
import { WarehouseNotificationButton } from '@/components/invoices/warehouse-notification-button';
import { WarehouseLabelButton } from '@/components/invoices/warehouse-label-button';
import { ShareInvoiceWhatsAppButton } from '@/components/invoices/share-invoice-whatsapp-button';
import { RecordPaymentDialog } from '@/components/invoices/record-payment-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  invoiceAmountPaid,
  invoiceBalanceDue,
  isReceiptEligible,
  paymentMethodLabel,
  type UpdateInvoiceInput,
} from '@flowbooks/shared';
import { formatCurrency } from '@/lib/utils';

export function InvoiceDetailPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const invoicePath = invoicePathForRoute(usePathname());
  const searchParams = useSearchParams();
  const isNew = searchParams.get('new') === '1';
  const { data: session } = useSession();
  const { organizationId, organization, businessCurrency, isReady } = useOrganizationId();
  const timeZone = organization?.settings?.timezone;
  const queryClient = useQueryClient();
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState('');
  const [showPayment, setShowPayment] = useState(false);
  const [editingPayment, setEditingPayment] = useState<InvoicePayment | null>(null);
  const [voidingPaymentId, setVoidingPaymentId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState('');

  const markSentMutation = useMutation({
    mutationFn: async () => {
      if (!session?.accessToken || !organizationId) throw new Error('Sign in to mark this invoice as sent.');
      return api.invoices.markAsSent(session.accessToken, organizationId, id);
    },
    onSuccess: async () => {
      await refreshInvoice();
    },
  });

  const fulfillmentMutation = useMutation({
    mutationFn: (data: UpdateInvoiceInput) =>
      api.invoices.update(session!.accessToken!, organizationId!, id, data),
    onMutate: async (data) => {
      const fulfillmentStatus = fulfillmentStatusPatch(data);
      if (fulfillmentStatus === undefined || !organizationId) return;
      const detailKey = ['invoice', id, organizationId] as const;
      await queryClient.cancelQueries({ queryKey: detailKey });
      const previous = queryClient.getQueryData<InvoiceScreenData>(detailKey);
      queryClient.setQueryData<InvoiceScreenData>(detailKey, (current) =>
        current
          ? { ...current, invoice: applyFulfillmentStatus(current.invoice, fulfillmentStatus) }
          : current,
      );
      return { previous, detailKey };
    },
    onError: (_error, _variables, context) => {
      if (context?.detailKey) queryClient.setQueryData(context.detailKey, context.previous);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['invoice', id, organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] });
    },
  });

  const { data: screen, isLoading, error } = useQuery({
    queryKey: ['invoice', id, organizationId],
    queryFn: () =>
      loadInvoiceScreen({
        token: session!.accessToken!,
        organizationId: organizationId!,
        invoiceId: id,
      }),
    enabled: !!session?.accessToken && !!organizationId,
    ...offlineQueryOptions,
  });
  const invoice = screen?.invoice;

  const { data: customersData } = useQuery({
    queryKey: ['customers', organizationId],
    queryFn: () => loadCustomers({ token: session!.accessToken!, organizationId: organizationId! }),
    enabled: !!session?.accessToken && !!organizationId,
    ...offlineQueryOptions,
  });

  const { data: productsData } = useQuery({
    queryKey: ['products', organizationId],
    queryFn: () => loadProducts({ token: session!.accessToken!, organizationId: organizationId! }),
    enabled: !!session?.accessToken && !!organizationId,
    ...offlineQueryOptions,
  });

  useEffect(() => {
    if (screen?.aliasId && screen.aliasId !== id) {
      router.replace(`${invoicePath}/${screen.aliasId}${isNew ? '?new=1' : ''}`);
    }
  }, [screen?.aliasId, id, router, isNew, invoicePath]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash === '#edit-receipt') {
      const el = document.getElementById('edit-receipt');
      if (el) window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
      return;
    }
    if (window.location.hash !== '#edit-line-items' && window.location.hash !== '#edit-invoice') {
      return;
    }
    const el =
      document.getElementById('edit-line-items') ?? document.getElementById('edit-invoice');
    if (el) {
      window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    }
  }, [invoice]);

  async function handleUpdate(data: UpdateInvoiceInput) {
    await api.invoices.update(session!.accessToken!, organizationId!, id, data);
  }

  async function refreshInvoice() {
    await queryClient.invalidateQueries({ queryKey: ['invoice', id, organizationId] });
    await queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] });
    await queryClient.invalidateQueries({ queryKey: ['receipts', organizationId] });
    await queryClient.invalidateQueries({ queryKey: ['receipt-print', id, organizationId] });
    await queryClient.invalidateQueries({ queryKey: ['dashboard-metrics', organizationId] });
  }

  async function handleConvert() {
    if (!session?.accessToken || !organizationId || converting) return;
    const ok = window.confirm(
      'Convert this invoice to a quote? It will be removed from Invoices and no longer count in reports or totals.',
    );
    if (!ok) return;
    setConverting(true);
    setConvertError('');
    try {
      const { quote } = await api.invoices.convert(session.accessToken, organizationId, id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['quotes', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['receipts', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-metrics', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['reports-vat', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['inventory-summary', organizationId] }),
      ]);
      router.push(`/quotes/${quote.id}`);
    } catch (err) {
      setConvertError(err instanceof Error ? err.message : 'Failed to convert invoice');
      setConverting(false);
    }
  }

  function openPrintUrl(url: string) {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) {
      window.location.href = url;
    }
  }

  function openReceipt() {
    if (!organizationId) return;
    openPrintUrl(`/print/receipts/${id}?org=${encodeURIComponent(organizationId)}`);
  }

  function scrollToEdit() {
    const el =
      document.getElementById('edit-line-items') ?? document.getElementById('edit-invoice');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (invoice && (screen?.syncState === 'pending' || screen?.syncState === 'error')) {
    return (
      <PendingInvoiceDetail
        invoice={invoice}
        syncState={screen.syncState}
        syncError={screen.syncError}
        organizationId={organizationId ?? undefined}
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {isNew && invoice && organizationId && (
        <Card className="border-[#E40046]/30 bg-[#E40046]/5">
          <CardContent className="flex flex-col gap-4 py-4">
            <div>
              <p className="font-medium">Invoice created successfully</p>
              <p className="text-sm text-muted-foreground">
                Download the PDF, then share it with your customer on WhatsApp.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-end">
              <DownloadInvoicePdfButton
                invoiceId={id}
                organizationId={organizationId}
                filename={`${invoice.number.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`}
                size="lg"
              />
              <ShareInvoiceWhatsAppButton
                invoice={invoice}
                invoiceId={id}
                organizationId={organizationId}
                size="lg"
                fullWidth
              />
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {invoice && isDropshippingPartnerInvoice(invoice)
              ? DROPSHIPPING_PARTNER_INVOICE_TITLE
              : invoice ? `Invoice ${invoice.number}` : 'Invoice'}
          </h1>
          {invoice && isDropshippingPartnerInvoice(invoice) ? (
            <p className="text-sm text-muted-foreground">{invoice.number}</p>
          ) : null}
          {invoice && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <InvoiceStatusBadge status={invoice.status} />
              <FulfillmentStatusBadge status={invoice.fulfillmentStatus} qcPhotoCount={invoice.qcPhotoCount ?? invoice._count?.qcPhotos} invoiceStatus={invoice.status} shippingMethod={invoice.shippingMethod} />
            </div>
          )}
        </div>
        <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
          {invoice && organizationId && (
            <>
              <div className="flex w-full flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  size="lg"
                  onClick={scrollToEdit}
                  className="flex-1 gap-2 bg-[#E40046] text-white hover:bg-[#c4003c]"
                >
                  <Pencil className="h-4 w-4" />
                  Edit invoice
                </Button>
                {invoice.status !== 'VOID' &&
                  invoice.status !== 'CANCELLED' &&
                  invoiceBalanceDue(invoice) > 0.005 && (
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      className="flex-1 gap-2 border-amber-500 text-amber-800 hover:bg-amber-600 hover:text-white"
                      onClick={() => setShowPayment(true)}
                    >
                      <Banknote className="h-4 w-4" />
                      Record payment
                    </Button>
                  )}
              </div>
              {invoice.status === 'DRAFT' && invoice.customerId && !invoice.vendorId && (
                <>
                  <Button
                    type="button"
                    size="lg"
                    className="gap-2 bg-blue-600 text-white hover:bg-blue-700"
                    disabled={markSentMutation.isPending || !session?.accessToken}
                    onClick={() => markSentMutation.mutate()}
                  >
                    <Send className="h-4 w-4" />
                    {markSentMutation.isPending ? 'Marking as sent…' : 'Mark as Sent'}
                  </Button>
                  {markSentMutation.isError && (
                    <p role="alert" className="text-sm text-destructive sm:text-right">
                      {markSentMutation.error instanceof Error ? markSentMutation.error.message : 'Could not mark invoice as sent.'}
                    </p>
                  )}
                </>
              )}
              {invoicePath === '/invoices-v5' || invoicePath === '/invoices-v8' ? (
                <Button asChild variant="outline" size="lg">
                  <Link href={`/print/invoices/${id}?version=${invoicePath === '/invoices-v8' ? 8 : 5}&org=${encodeURIComponent(organizationId)}`}>
                    {invoicePath === '/invoices-v8' ? 'Preview Rep.markets Invoice' : 'Preview Mobile Invoice'}
                  </Link>
                </Button>
              ) : null}
              {!isNew && (
                <>
                  <DownloadInvoicePdfButton
                    invoiceId={id}
                    organizationId={organizationId}
                    filename={`${invoice.number.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`}
                  />
                  <ShareInvoiceWhatsAppButton
                    invoice={invoice}
                    invoiceId={id}
                    organizationId={organizationId}
                    fullWidth
                  />
                </>
              )}
              <Button asChild type="button" size="lg" variant="outline">
                <Link href={`${invoicePath}/new?from=${invoice.id}`}>Use as new invoice</Link>
              </Button>
              {invoice.customerId && (
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  onClick={() => void handleConvert()}
                  disabled={converting}
                  className="gap-2"
                >
                  <FileInput className="h-4 w-4" />
                  {converting ? 'Converting…' : 'Convert to quote'}
                </Button>
              )}
              <WarehouseLabelButton key={invoice.id} invoice={invoice} initialOpen={searchParams.get('warehouseLabel')==='1'} />
              <Button asChild type="button" variant="outline" className="w-full gap-2">
                <a href={`/print/invoices/${encodeURIComponent(id)}?version=1&autoprint=1&org=${encodeURIComponent(organizationId)}`} target="_blank" rel="noopener noreferrer">
                  <Printer className="h-4 w-4" />
                  Print Invoice
                </a>
              </Button>
              {invoice.customerId && !invoice.vendorId && <TelegramNotificationButton invoiceId={invoice.id} organizationId={organizationId} />}
              <CancelOrderButton invoice={invoice} organizationId={organizationId} />
              {convertError && (
                <p className="text-sm text-destructive sm:text-right">{convertError}</p>
              )}
            </>
          )}
              {invoice && isReceiptEligible(invoice) && organizationId && (
                <button
                  type="button"
                  onClick={openReceipt}
                  className="inline-flex h-9 items-center justify-center rounded-md bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700"
                >
                  Download receipt
                </button>
              )}
          <Link href={invoicePath} className="text-sm text-primary hover:underline sm:text-right">
            ← Back to invoices
          </Link>
        </div>
      </div>

      {invoice?.customerId && !invoice.vendorId && organizationId && (
        <DropshipPortalControls
          key={organizationId + ':' + invoice.customerId}
          customerId={invoice.customerId}
          organizationId={organizationId}
          invoiceMode
        />
      )}

      {isReady && !organizationId && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <p className="text-muted-foreground mb-4">No organization selected</p>
            <Link href="/onboarding" className="text-primary hover:underline text-sm">
              Create your organization →
            </Link>
          </CardContent>
        </Card>
      )}

      {error && (
        <Card className="border-destructive/50">
          <CardContent className="py-6 text-sm text-destructive">
            {error instanceof Error ? error.message : 'Failed to load invoice'}
          </CardContent>
        </Card>
      )}

      {isLoading && organizationId && (
        <div className="h-64 animate-pulse rounded-lg bg-muted" />
      )}

      {invoice && organizationId && (
        <>
          <Card>
            <CardContent className="py-5">
              <FulfillmentControls qcInvoiceAccess={organizationId ? {invoiceId:invoice.id,organizationId} : undefined}
                whatsappRecipient={invoice.customerId && !invoice.vendorId ? {customerId: invoice.customerId, organizationId, name: invoice.customer?.name, phone: invoice.customer?.phone, invoiceNumber: invoice.number} : undefined}
                idPrefix={invoice.id}
                status={invoice.fulfillmentStatus}
                qcPhotoCount={invoice.qcPhotoCount ?? invoice._count?.qcPhotos}
                invoiceStatus={invoice.status}
                shippingMethod={invoice.shippingMethod}
                localTrackingNumber={invoice.localTrackingNumber}
                internationalTrackingNumber={invoice.internationalTrackingNumber}
                saving={fulfillmentMutation.isPending}
                error={
                  fulfillmentMutation.isError
                    ? fulfillmentMutation.error instanceof Error
                      ? fulfillmentMutation.error.message
                      : 'Could not update fulfillment'
                    : undefined
                }
                history={invoice.fulfillmentEvents}
                timeZone={timeZone}
                qcApprovalState={invoice.qcApprovalState}
                qcApprovalReason={invoice.qcApprovalReason}
                qcApprovalDecidedAt={invoice.qcApprovalDecidedAt}
                warehousePhone={invoice.customer?.phone}
                onStatusChange={(fulfillmentStatus, qcPhotos, requireQcApproval, warehouseConsentPhone, skipWarehouseNotification, packageDetails) => {
                  const data = { fulfillmentStatus, ...packageDetails, ...(qcPhotos ? { qcPhotos } : {}), ...(requireQcApproval !== undefined ? { requireQcApproval } : {}), ...(warehouseConsentPhone ? { warehouseConsentPhone } : {}), ...(skipWarehouseNotification ? { skipWarehouseNotification } : {}) };
                  if (fulfillmentStatus === 'QC_COMPLETED' || qcPhotos || packageDetails) return fulfillmentMutation.mutateAsync(data);
                  fulfillmentMutation.mutate(data);
                }}
                qcNotification={invoice.qcApprovalState==='PENDING'?<WarehouseNotificationButton kind="qc" invoiceId={invoice.id} organizationId={organizationId} disabled={fulfillmentMutation.isPending} />:undefined}
                warehouseNotification={<WarehouseNotificationButton invoiceId={invoice.id} organizationId={organizationId} disabled={fulfillmentMutation.isPending} />}
                onTrackingSave={(tracking) => fulfillmentMutation.mutate(tracking)}
              />
            </CardContent>
          </Card>
          <Card id="edit-receipt" className="scroll-mt-20">
            <CardContent className="space-y-4 py-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-medium">Payments</p>
                  <p className="text-sm text-muted-foreground">
                    Receipts use the current saved invoice and active payments. Edit a payment only to correct its actual recorded details.
                  </p>
                </div>
                <div className="text-sm sm:text-right">
                  <p>
                    Paid{' '}
                    <span className="font-medium tabular-nums">
                      {formatCurrency(invoiceAmountPaid(invoice), invoice.currency)}
                    </span>
                  </p>
                  <p>
                    Balance due{' '}
                    <span className="font-medium tabular-nums">
                      {formatCurrency(invoiceBalanceDue(invoice), invoice.currency)}
                    </span>
                  </p>
                </div>
              </div>
              {(invoice.payments ?? []).length > 0 && (
                <ul className="divide-y rounded-lg border">
                  {(invoice.payments ?? []).map((payment) => {
                    const removed = Boolean(payment.voidedAt);
                    return (
                      <li
                        key={payment.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                      >
                        <div>
                          <p className={removed ? 'font-medium text-muted-foreground line-through' : 'font-medium'}>
                            {formatCurrency(Number(payment.amount), invoice.currency)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(payment.paidAt).toLocaleDateString()} ·{' '}
                            {paymentMethodLabel(payment.method)}
                            {payment.note ? ` · ${payment.note}` : ''}
                            {removed ? ' · Removed' : ''}
                          </p>
                        </div>
                        {!removed && invoice.status !== 'VOID' ? (
                          <div className="flex flex-wrap items-center gap-1">{invoice.status!=='CANCELLED'&&payment.method!=='WALLET'&&<Button type="button" size="sm" variant="outline" disabled={!!voidingPaymentId} onClick={()=>setEditingPayment(payment)}><Pencil className="h-3 w-3"/>Edit payment</Button>}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={voidingPaymentId === payment.id}
                            onClick={() => {
                              const confirmed = window.confirm(
                                `Remove this ${formatCurrency(Number(payment.amount), invoice.currency)} payment? ${payment.method === 'WALLET' ? 'The amount is returned to the customer wallet. ' : ''}The balance is recalculated. The other payments stay, and this one remains on the invoice as removed.`,
                              );
                              if (!confirmed || !session?.accessToken || !organizationId) return;
                              setVoidingPaymentId(payment.id);
                              setPaymentError('');
                              void api.invoices
                                .voidPayment(session.accessToken, organizationId, invoice.id, payment.id)
                                .then(async () => {
                                  await refreshInvoice();
                                })
                                .catch((err: unknown) => {
                                  setPaymentError(err instanceof Error ? err.message : 'Could not remove the payment');
                                })
                                .finally(() => setVoidingPaymentId(null));
                            }}
                          >
                            {voidingPaymentId === payment.id ? 'Removing…' : 'Remove'}
                          </Button></div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
              {paymentError ? <p className="text-sm text-destructive">{paymentError}</p> : null}
              {invoice.status !== 'VOID' &&
                invoice.status !== 'CANCELLED' &&
                invoiceBalanceDue(invoice) > 0.005 && (
                  <Button
                    type="button"
                    variant="outline"
                    className="gap-2"
                    onClick={() => setShowPayment(true)}
                  >
                    <Banknote className="h-4 w-4" />
                    Record payment
                  </Button>
                )}
            </CardContent>
          </Card>
          <div id="edit-invoice" className="scroll-mt-20">
            <InvoiceForm
              key={`${invoice.id}-${invoice.status}-${invoice.amountPaid ?? 0}`}
              mode="edit"
              invoice={invoice}
              customers={customersData?.data ?? []}
              products={productsData?.data ?? []}
              defaultCurrency={businessCurrency}
              draftIdentity={
                session?.user?.id && organizationId
                  ? { userId: session.user.id, organizationId }
                  : null
              }
              onSubmit={handleUpdate}
              onSaved={refreshInvoice}
            />
          </div>
          {(showPayment || editingPayment) && (
            <RecordPaymentDialog
              key={editingPayment?.id ?? 'new-payment'}
              editingPayment={editingPayment ?? undefined}
              invoice={invoice}
              organizationId={organizationId}
              onClose={() => { setShowPayment(false); setEditingPayment(null); }}
              onRecorded={async () => {
                setShowPayment(false);
                setEditingPayment(null);
                await queryClient.invalidateQueries({ queryKey: ['receipt-print', id, organizationId] });
                await queryClient.invalidateQueries({ queryKey: ['invoice', id, organizationId] });
                await queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] });
                await queryClient.invalidateQueries({ queryKey: ['receipts', organizationId] });
                await queryClient.invalidateQueries({ queryKey: ['dashboard-metrics', organizationId] });
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
