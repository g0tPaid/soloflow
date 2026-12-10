'use client';

import { DROPSHIPPER_INVOICE_DRAFT_ID, type InvoicePdfVersion, invoicePathForRoute, invoiceVersionForPath, isDropshipperInvoicePath } from '@/lib/invoice-version';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, FileText, Pencil, Download, Loader2, FileInput, Banknote, Trash2 } from 'lucide-react';
import { api, type Invoice, type InvoiceStatus } from '@/lib/api';
import { dedupeInvoicePages, loadInvoiceList } from '@/lib/offline/invoice-list';
import { getOfflineStore } from '@/lib/offline/store';
import { offlineQueryOptions } from '@/lib/offline/network';
import { PendingSyncBadge } from '@/components/invoices/pending-sync-badge';
import { useSyncStatus } from '@/components/offline/sync-provider';
import { applyFulfillmentStatusToPage, fulfillmentStatusPatch } from '@/lib/fulfillment-cache';
import { cn, formatCurrency } from '@/lib/utils';
import { useOrganizationId } from '@/hooks/use-organization';
import { resolveInvoicePdfFile } from '@/lib/offline/resolve-invoice-pdf';
import { downloadPdfToDevice } from '@/lib/save-pdf-to-device';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InvoiceProductPreview } from '@/components/invoices/invoice-product-preview';
import { InvoiceStatusBadge } from '@/components/invoices/invoice-status-badge';
import {
  FulfillmentControls,
  FulfillmentHistoryList,
  FulfillmentStatusBadge,
} from '@/components/invoices/fulfillment-controls';
import { InvoiceListFilterBar } from '@/components/invoices/invoice-list-filter-bar';
import {
  InvoiceViewToggle,
  readInvoiceListView,
  writeInvoiceListView,
  type InvoiceListView,
} from '@/components/invoices/invoice-view-toggle';
import { RecordPaymentDialog } from '@/components/invoices/record-payment-dialog';
import { UnsavedDraftBanner } from '@/components/invoices/unsaved-draft-banner';
import {
  DROPSHIPPING_PARTNER_INVOICE_TITLE,
  invoiceAmountPaid,
  invoiceBalanceDue,
  invoiceListFilterEmptyLabel,
  isReceiptEligible,
  type InvoiceListFilter,
  type UpdateInvoiceInput,
} from '@flowbooks/shared';

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

function invoicePayState(invoice: Invoice) {
  const closed = invoice.status === 'CANCELLED' || invoice.status === 'VOID';
  const paidAmount = invoiceAmountPaid(invoice);
  const balanceDue = invoiceBalanceDue(invoice);
  const isPaid = !closed && (invoice.status === 'PAID' || balanceDue <= 0.005);
  const isPartial = !closed && !isPaid && paidAmount > 0.005;
  const canRecordPayment = !closed && !isPaid;
  return { paidAmount, balanceDue, isPaid, isPartial, canRecordPayment, closed };
}

function canDeleteInvoice(invoice: Invoice) {
  return ['DRAFT', 'SENT', 'VIEWED', 'OVERDUE'].includes(invoice.status)
    && invoiceAmountPaid(invoice) <= 0
    && !invoice.fulfillmentStatus && !invoice.localTrackingNumber && !invoice.internationalTrackingNumber
    && !invoice.fulfillmentEvents?.length && !invoice.payments?.length;
}

function invoiceSurfaceClass(invoice: Invoice, layout: 'card' | 'row') {
  if (invoice.status === 'CANCELLED') {
    return layout === 'card'
      ? 'border-rose-300 bg-rose-50/80 dark:border-rose-800 dark:bg-rose-950/40'
      : 'bg-rose-50/80 dark:bg-rose-950/40';
  }
  const { isPaid, isPartial } = invoicePayState(invoice);
  if (layout === 'row') {
    return isPaid
      ? 'bg-emerald-50/70 dark:bg-emerald-950/40'
      : isPartial
        ? 'bg-amber-50/60 dark:bg-amber-950/30'
        : undefined;
  }
  return isPaid
    ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/40'
    : isPartial
      ? 'border-amber-300 bg-amber-50/60 dark:border-amber-700 dark:bg-amber-950/30'
      : 'border-border hover:bg-accent/20';
}

function PaymentStatePill({ invoice }: { invoice: Invoice }) {
  const { isPaid, isPartial, closed } = invoicePayState(invoice);
  if (closed) return null;
  if (isPaid) {
    return (
      <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white">
        Paid
      </span>
    );
  }
  if (isPartial) {
    return (
      <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-medium text-white">
        Partial
      </span>
    );
  }
  return (
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
      Unpaid
    </span>
  );
}

function InvoiceListDownloadButton({
  invoiceId,
  organizationId,
  number,
  version,
}: {
  invoiceId: string;
  organizationId: string;
  number: string;
  version?: InvoicePdfVersion;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function handleDownload(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const filename = `${number.replace(/[^a-zA-Z0-9-_]/g, '_')}${version ? `-v${version}` : ''}.pdf`;
      const file = await resolveInvoicePdfFile({
        documentId: invoiceId,
        organizationId,
        filename,
        version,
      });
      await downloadPdfToDevice(file);
    } catch {
      if (version) {
        setError(true);
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      window.open(
        `/print/invoices/${invoiceId}?org=${encodeURIComponent(organizationId)}`,
        '_blank',
        'noopener,noreferrer',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="flex-1 gap-1.5 sm:flex-none"
      onClick={handleDownload}
      disabled={busy}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
      {busy ? 'PDF…' : error ? 'Retry download' : 'Download'}
    </Button>
  );
}

export default function InvoicesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const dropshippingPartner = isDropshipperInvoicePath(pathname);
  const version = invoiceVersionForPath(pathname);
  const v7PreviewList = pathname === '/invoices-v7';
  const invoicePath = invoicePathForRoute(pathname);
  const { data: session } = useSession();
  const { organizationId, organization, isReady } = useOrganizationId();
  const invoiceOpenHref = (invoiceId: string) =>
    v7PreviewList
      ? `/print/invoices/${encodeURIComponent(invoiceId)}?version=7${organizationId ? '&org=' + encodeURIComponent(organizationId) : ''}`
      : version === 6
      ? `/print/invoices/${encodeURIComponent(invoiceId)}?version=6${organizationId ? '&org=' + encodeURIComponent(organizationId) : ''}`
      : `${invoicePath}/${invoiceId}`;
  const invoiceEditHref = (invoiceId: string) =>
    version === 6
      ? `${invoicePath}/${encodeURIComponent(invoiceId)}?edit=1#edit-line-items`
      : `${invoicePath}/${invoiceId}#edit-line-items`;
  const timeZone = organization?.settings?.timezone;
  const queryClient = useQueryClient();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [paymentInvoice, setPaymentInvoice] = useState<Invoice | null>(null);
  const [listFilter, setListFilter] = useState<InvoiceListFilter | null>(null);
  const [invoiceView, setInvoiceView] = useState<InvoiceListView>('card');
  const { requestSync, syncing } = useSyncStatus();

  useEffect(() => {
    setInvoiceView(readInvoiceListView(window.localStorage));
  }, []);

  function changeInvoiceView(next: InvoiceListView) {
    setInvoiceView(next);
    writeInvoiceListView(window.localStorage, next);
  }

  const {
    data,
    isLoading,
    error,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: ['invoices', organizationId, listFilter, dropshippingPartner],
    queryFn: ({ pageParam }) =>
      loadInvoiceList({
        token: session!.accessToken!,
        organizationId: organizationId!,
        params: {
          page: pageParam,
          limit: 50,
          listFilter: listFilter ?? undefined,
          dropshippingPartner: dropshippingPartner ? 'true' : undefined,
        },
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.pagination.page < lastPage.pagination.totalPages ? lastPage.pagination.page + 1 : undefined,
    enabled: !!session?.accessToken && !!organizationId,
    staleTime: 0,
    ...offlineQueryOptions,
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: InvoiceStatus }) =>
      api.invoices.update(session!.accessToken!, organizationId!, id, { status }),
    onSuccess: async () => {
      await refreshInvoiceQueries();
    },
  });

  const unpaidMutation = useMutation({
    mutationFn: (invoice: Invoice) =>
      api.invoices.markAsUnpaid(session!.accessToken!, organizationId!, invoice.id, invoiceAmountPaid(invoice)),
    onSuccess: async (invoice) => {
      await Promise.all([
        refreshInvoiceQueries(),
        queryClient.invalidateQueries({ queryKey: ['invoice', invoice.id, organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['customer-activity', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['reports-vat', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['inventory-summary', organizationId] }),
      ]);
    },
  });

  const fulfillmentMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateInvoiceInput }) =>
      api.invoices.update(session!.accessToken!, organizationId!, id, data),
    onMutate: async ({ id, data }) => {
      const fulfillmentStatus = fulfillmentStatusPatch(data);
      if (fulfillmentStatus === undefined || !organizationId) return;
      await queryClient.cancelQueries({ queryKey: ['invoices', organizationId] });
      const previous = queryClient.getQueriesData({ queryKey: ['invoices', organizationId] });
      queryClient.setQueriesData({ queryKey: ['invoices', organizationId] }, (current) => {
        if (current && typeof current === 'object' && 'pages' in current) {
          const infinite = current as { pages: Array<{ data: Invoice[] }> };
          return {
            ...infinite,
            pages: infinite.pages.map(
              (page) => applyFulfillmentStatusToPage(page, id, fulfillmentStatus) ?? page,
            ),
          };
        }
        return applyFulfillmentStatusToPage(
          current as { data: Invoice[] } | undefined,
          id,
          fulfillmentStatus,
        );
      });
      return { previous };
    },
    onError: (_error, _variables, context) => {
      for (const [key, snapshot] of context?.previous ?? []) {
        queryClient.setQueryData(key, snapshot);
      }
    },
    onSettled: async () => {
      await refreshInvoiceQueries();
    },
  });

  const invoices = dedupeInvoicePages(data?.pages.map((page) => page.data) ?? []);
  const invoiceTotal = data?.pages[0]?.pagination.total ?? invoices.length;

  async function refreshInvoiceQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['receipts', organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-metrics', organizationId] }),
    ]);
  }

  function markStatus(id: string, status: InvoiceStatus, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (statusMutation.isPending) return;
    statusMutation.mutate({ id, status });
  }

  function markUnpaid(invoice: Invoice, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!session?.accessToken || !organizationId || unpaidMutation.isPending || statusMutation.isPending) return;
    const amount = formatCurrency(invoiceAmountPaid(invoice), invoice.currency);
    if (!window.confirm(`Mark invoice ${invoice.number} as unpaid? This will void all recorded payments (${amount}) while preserving their history. This is for correcting mistaken payment records only; it does not refund money.`)) return;
    statusMutation.reset();
    unpaidMutation.mutate(invoice);
  }

  async function deleteInvoice(invoice: Invoice, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!session?.accessToken || !organizationId || deletingId || !canDeleteInvoice(invoice)) return;
    if (!window.confirm(`Permanently delete invoice ${invoice.number}? This cannot be undone.`)) return;
    setDeletingId(invoice.id);
    setDeleteError('');
    try {
      await api.invoices.delete(session.accessToken, organizationId, invoice.id);
      await getOfflineStore().deleteInvoice(organizationId, invoice.id).catch(() => undefined);
      queryClient.removeQueries({ queryKey: ['invoice-print', invoice.id, organizationId] });
      await Promise.all([
        refreshInvoiceQueries(),
        queryClient.invalidateQueries({ queryKey: ['reports-vat', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', organizationId] }),
      ]);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete invoice.');
    } finally {
      setDeletingId(null);
    }
  }

  async function convertToQuote(id: string, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!session?.accessToken || !organizationId || convertingId) return;
    const ok = window.confirm(
      'Convert this invoice to a quote? It will be removed from Invoices and no longer count in reports or totals.',
    );
    if (!ok) return;
    setConvertingId(id);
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
    } catch {
      setConvertingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-medium tracking-tight">{v7PreviewList ? 'Invoice 7 · Preview' : version === 8 ? 'Rep.markets Invoice' : version === 5 ? 'Mobile Invoice' : dropshippingPartner ? DROPSHIPPING_PARTNER_INVOICE_TITLE : `Invoice ${version ?? 1}`}</h1>
            <p className="text-sm text-muted-foreground">{v7PreviewList ? 'Choose an invoice to review the new red design. Version 7 PDF is not enabled yet.' : version === 6 ? 'Modern 80 mm receipts, optimized for phones' : version === 8 ? 'Rep.markets mobile receipt invoices' : version === 5 ? 'Mobile receipt invoices' : 'Create and manage invoices'}</p>
          </div>
          {organizationId && (
            <Button asChild>
              <Link href={`${invoicePath}/new`}>
                <Plus className="h-4 w-4" />
                New invoice
              </Link>
            </Button>
          )}
        </div>
        {organizationId && (
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <InvoiceListFilterBar value={listFilter} onChange={setListFilter} />
            <InvoiceViewToggle value={invoiceView} onChange={changeInvoiceView} />
          </div>
        )}
      </div>

      {session?.user?.id && organizationId ? (
        <UnsavedDraftBanner
          kind="invoice"
          userId={session.user.id}
          organizationId={organizationId}
          documentId={dropshippingPartner ? DROPSHIPPER_INVOICE_DRAFT_ID : undefined}
          resumeHref={dropshippingPartner ? `${invoicePath}/new` : undefined}
        />
      ) : null}

      {invoices.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Showing {invoices.length} of {invoiceTotal}
        </p>
      ) : null}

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

      {(unpaidMutation.isError || statusMutation.isError) && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {(unpaidMutation.error ?? statusMutation.error) instanceof Error
            ? (unpaidMutation.error ?? statusMutation.error)!.message : 'Could not update invoice payment status.'}
        </p>
      )}
      {deleteError ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{deleteError}</p> : null}

      {error && (
        <Card className="border-destructive/50">
          <CardContent className="py-6 text-sm text-destructive">
            {error instanceof Error ? error.message : 'Failed to load invoices'}
          </CardContent>
        </Card>
      )}

      {isLoading && organizationId && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      )}

      {!isLoading && !error && organizationId && invoices.length === 0 && listFilter && (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {invoiceListFilterEmptyLabel(listFilter)}
          </CardContent>
        </Card>
      )}

      {!isLoading && !error && organizationId && invoices.length === 0 && !listFilter && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <FileText className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="font-medium">No invoices yet</p>
            <p className="mb-4 mt-1 text-sm text-muted-foreground">
              Create your first invoice to start billing customers
            </p>
            <Button asChild>
              <Link href={`${invoicePath}/new`}>Create invoice</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {invoices.length > 0 && invoiceView === 'list' && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Invoice</th>
                <th className="px-3 py-3 font-medium">Customer</th>
                <th className="px-3 py-3 text-right font-medium">Total</th>
                <th className="px-3 py-3 text-right font-medium">Paid</th>
                <th className="px-3 py-3 text-right font-medium">Balance</th>
                <th className="px-3 py-3 font-medium">Payment</th>
                <th className="px-3 py-3 font-medium">Fulfillment</th>
                <th className="px-3 py-3 font-medium">Due</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => {
                const { paidAmount, balanceDue, canRecordPayment } = invoicePayState(invoice);
                const unsynced = invoice.syncState === 'pending' || invoice.syncState === 'error';
                return (
                  <tr
                    key={invoice.id}
                    className={cn('border-b last:border-b-0 align-top', invoiceSurfaceClass(invoice, 'row'))}
                  >
                    <td className="px-4 py-3">
                      <Link href={invoiceOpenHref(invoice.id)} className="font-medium text-foreground hover:underline">
                        {invoice.number}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">
                      {invoice.customer?.name ?? 'Unknown customer'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatCurrency(Number(invoice.total), invoice.currency)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatCurrency(paidAmount, invoice.currency)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatCurrency(balanceDue, invoice.currency)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <InvoiceStatusBadge status={invoice.status} />
                        <PendingSyncBadge
                          state={invoice.syncState}
                          error={invoice.syncError}
                          onRetry={() => void requestSync()}
                          retrying={syncing}
                        />
                        <PaymentStatePill invoice={invoice} />
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="space-y-2">
                        <FulfillmentStatusBadge status={invoice.fulfillmentStatus} qcPhotoCount={invoice.qcPhotoCount ?? invoice._count?.qcPhotos} invoiceStatus={invoice.status} shippingMethod={invoice.shippingMethod} />
                        {!unsynced && invoice.status !== 'CANCELLED' && invoice.status !== 'VOID' ? (
                          <details className="min-w-[240px] rounded-lg border p-2">
                            <summary className="cursor-pointer text-xs font-semibold text-primary">Update shipment status</summary>
                            <div className="mt-3">
                  <FulfillmentControls qcInvoiceAccess={organizationId ? {invoiceId:invoice.id,organizationId} : undefined}
                    idPrefix={`table-${invoice.id}`}
                    layout="compact"
                    disabled={fulfillmentMutation.isPending}
                    status={invoice.fulfillmentStatus}
                    qcPhotoCount={invoice.qcPhotoCount ?? invoice._count?.qcPhotos}
                    invoiceStatus={invoice.status}
                    shippingMethod={invoice.shippingMethod}
                    localTrackingNumber={invoice.localTrackingNumber}
                    internationalTrackingNumber={invoice.internationalTrackingNumber}
                    saving={
                      fulfillmentMutation.isPending && fulfillmentMutation.variables?.id === invoice.id
                    }
                    error={
                      fulfillmentMutation.isError && fulfillmentMutation.variables?.id === invoice.id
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
                      if (fulfillmentStatus === 'QC_COMPLETED' || qcPhotos || packageDetails) return fulfillmentMutation.mutateAsync({ id: invoice.id, data });
                      fulfillmentMutation.mutate({ id: invoice.id, data });
                    }}
                    onTrackingSave={(tracking) =>
                      fulfillmentMutation.mutate({ id: invoice.id, data: tracking })
                    }
                  />
                            </div>
                          </details>
                        ) : <FulfillmentHistoryList history={invoice.fulfillmentEvents} timeZone={timeZone} hideWhenEmpty />}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">
                      {formatDate(invoice.dueDate)}
                    </td>
                    <td className="px-4 py-3">
                      {!unsynced && (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button asChild size="sm" className="gap-1.5 bg-[#E40046] text-white hover:bg-[#c4003c]">
                          <Link href={invoiceEditHref(invoice.id)}>
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Link>
                        </Button>
                        <Button asChild size="sm" variant="outline">
                          <Link href={`${invoicePath}/new?from=${invoice.id}`}>Use again</Link>
                        </Button>
                        {canDeleteInvoice(invoice) && (
                          <Button type="button" size="sm" variant="outline" className="gap-1.5 border-red-300 text-red-600 hover:bg-red-600 hover:text-white" disabled={!!deletingId || !!convertingId || statusMutation.isPending || fulfillmentMutation.isPending} onClick={(e) => void deleteInvoice(invoice, e)}>
                            <Trash2 className="h-3.5 w-3.5" />
                            {deletingId === invoice.id ? 'Deleting…' : 'Delete'}
                          </Button>
                        )}
                        {canRecordPayment && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-1.5 border-amber-500 text-amber-800 hover:bg-amber-600 hover:text-white"
                            onClick={() => setPaymentInvoice(invoice)}
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Record payment
                          </Button>
                        )}
                      </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {invoices.length > 0 && invoiceView === 'card' && (
        <div className={version===5?"space-y-2":"space-y-3"}>
          {invoices.map((invoice) => {
            const { paidAmount, balanceDue, isPaid, isPartial, canRecordPayment } = invoicePayState(invoice);
            const unsynced = invoice.syncState === 'pending' || invoice.syncState === 'error';
            return (
              <div
                key={invoice.id}
                className={cn('rounded-xl border bg-card transition-colors', invoiceSurfaceClass(invoice, 'card'))}
              >
                <CardContent className={cn("flex flex-col",version===5?"gap-2 p-2.5 sm:p-3":"gap-4 p-4")}>
                  <div className={cn("flex flex-col sm:flex-row sm:items-center sm:justify-between",version===5?"gap-2":"gap-4")}>
                  <Link href={invoiceOpenHref(invoice.id)} className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{invoice.number}</span>
                      <InvoiceStatusBadge status={invoice.status} />
                      <PendingSyncBadge
                        state={invoice.syncState}
                        error={invoice.syncError}
                        onRetry={() => void requestSync()}
                        retrying={syncing}
                      />
                      <FulfillmentStatusBadge status={invoice.fulfillmentStatus} qcPhotoCount={invoice.qcPhotoCount ?? invoice._count?.qcPhotos} invoiceStatus={invoice.status} shippingMethod={invoice.shippingMethod} />
                      <PaymentStatePill invoice={invoice} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {invoice.customer?.name ?? 'Unknown customer'}
                    </p>
                    <p className="text-xs text-muted-foreground sm:hidden">
                      Due {formatDate(invoice.dueDate)}
                    </p>
                  </Link>

                  <div className={cn("flex flex-col sm:items-end",version===5?"gap-1.5":"gap-3")}>
                    <div className="text-right">
                      <p className={cn("font-medium tabular-nums",version===5?"text-base":"text-lg")}>
                        {formatCurrency(Number(invoice.total), invoice.currency)}
                      </p>
                      {isPartial && (
                        <p className="text-xs font-medium text-amber-800">
                          Paid {formatCurrency(paidAmount, invoice.currency)} · Balance{' '}
                          {formatCurrency(balanceDue, invoice.currency)}
                        </p>
                      )}
                    </div>
                    <p className="hidden text-xs text-muted-foreground sm:block">
                      Due {formatDate(invoice.dueDate)}
                    </p>
                    {!unsynced && (
                    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                      <Button
                        asChild
                        size="sm"
                        className="flex-1 gap-1.5 bg-[#E40046] text-white hover:bg-[#c4003c] sm:flex-none"
                      >
                        <Link href={invoiceEditHref(invoice.id)}>
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Link>
                      </Button>
                      <Button asChild size="sm" variant="outline" className="flex-1 sm:flex-none">
                        <Link href={`${invoicePath}/new?from=${invoice.id}`}>Use again</Link>
                      </Button>
                      {canRecordPayment && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="flex-1 gap-1.5 border-amber-500 text-amber-800 hover:bg-amber-600 hover:text-white sm:flex-none"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setPaymentInvoice(invoice);
                          }}
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          Record payment
                        </Button>
                      )}
                      {organizationId && (
                        <InvoiceListDownloadButton
                          invoiceId={invoice.id}
                          organizationId={organizationId}
                          number={invoice.number}
                          version={version}
                        />
                      )}
                      {invoice.customerId && !invoice.vendorId && invoice.status!=='VOID' && invoice.status!=='CANCELLED' && (
                        <Button asChild type="button" variant="outline" size="sm" className="flex-1 sm:flex-none">
                          <Link href={'/invoices/'+encodeURIComponent(invoice.id)+'?warehouseLabel=1'} onClick={e=>e.stopPropagation()}>QR label</Link>
                        </Button>
                      )}
                      {invoice.customerId && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="flex-1 gap-1.5 sm:flex-none"
                          disabled={convertingId === invoice.id}
                          onClick={(e) => void convertToQuote(invoice.id, e)}
                        >
                          <FileInput className="h-3.5 w-3.5" />
                          {convertingId === invoice.id ? 'Converting…' : 'To quote'}
                        </Button>
                      )}
                      {canDeleteInvoice(invoice) && (
                          <Button type="button" size="sm" variant="outline" className="gap-1.5 border-red-300 text-red-600 hover:bg-red-600 hover:text-white" disabled={!!deletingId || !!convertingId || statusMutation.isPending || fulfillmentMutation.isPending} onClick={(e) => void deleteInvoice(invoice, e)}>
                            <Trash2 className="h-3.5 w-3.5" />
                            {deletingId === invoice.id ? 'Deleting…' : 'Delete'}
                          </Button>
                        )}
                      {canRecordPayment && (
                        <button
                          type="button"
                          onClick={(e) => markStatus(invoice.id, 'PAID', e)}
                          disabled={statusMutation.isPending}
                          className="flex-1 rounded-full border border-emerald-500 bg-white px-3 py-2 text-xs font-medium text-emerald-700 transition hover:bg-emerald-600 hover:text-white sm:flex-none sm:py-1"
                        >
                          Mark as paid
                        </button>
                      )}
                      {!invoice.vendorId && !!invoice.customerId && (invoice.status === 'PAID' || isPartial || invoiceAmountPaid(invoice) > 0.005) && invoice.status !== 'CANCELLED' && invoice.status !== 'VOID' && (
                        <button
                          type="button"
                          onClick={(e) => markUnpaid(invoice, e)}
                          disabled={statusMutation.isPending || unpaidMutation.isPending}
                          className="flex-1 rounded-full border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 sm:flex-none sm:py-1"
                        >
                          {unpaidMutation.isPending && unpaidMutation.variables?.id === invoice.id ? 'Updating…' : 'Mark as unpaid'}
                        </button>
                      )}
                      {isReceiptEligible(invoice) && organizationId && (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="flex-1 sm:flex-none"
                        >
                          <Link
                            href={`/print/receipts/${invoice.id}?org=${encodeURIComponent(organizationId)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Receipt
                          </Link>
                        </Button>
                      )}
                    </div>
                    )}
                    {unsynced && organizationId ? (
                      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                        <InvoiceListDownloadButton
                          invoiceId={invoice.id}
                          organizationId={organizationId}
                          number={invoice.number}
                          version={version}
                        />
                      </div>
                    ) : null}
                  </div>
                  </div>
                  <InvoiceProductPreview invoice={invoice} href={invoiceOpenHref(invoice.id)} />
                  {!unsynced && (
                  <FulfillmentControls qcInvoiceAccess={organizationId ? {invoiceId:invoice.id,organizationId} : undefined}
                    idPrefix={invoice.id}
                    layout="compact"
                    collapseByDefault={version===5}
                    disabled={invoice.status === 'CANCELLED' || invoice.status === 'VOID' || fulfillmentMutation.isPending}
                    status={invoice.fulfillmentStatus}
                    qcPhotoCount={invoice.qcPhotoCount ?? invoice._count?.qcPhotos}
                    invoiceStatus={invoice.status}
                    shippingMethod={invoice.shippingMethod}
                    localTrackingNumber={invoice.localTrackingNumber}
                    internationalTrackingNumber={invoice.internationalTrackingNumber}
                    saving={
                      fulfillmentMutation.isPending && fulfillmentMutation.variables?.id === invoice.id
                    }
                    error={
                      fulfillmentMutation.isError && fulfillmentMutation.variables?.id === invoice.id
                        ? fulfillmentMutation.error instanceof Error
                          ? fulfillmentMutation.error.message
                          : 'Could not update fulfillment'
                        : undefined
                    }
                    history={invoice.fulfillmentEvents}
                    timeZone={timeZone}
                    warehousePhone={invoice.customer?.phone}
                    onStatusChange={(fulfillmentStatus, qcPhotos, requireQcApproval, warehouseConsentPhone, skipWarehouseNotification, packageDetails) => {
                      const data = { fulfillmentStatus, ...packageDetails, ...(qcPhotos ? { qcPhotos } : {}), ...(requireQcApproval !== undefined ? { requireQcApproval } : {}), ...(warehouseConsentPhone ? { warehouseConsentPhone } : {}), ...(skipWarehouseNotification ? { skipWarehouseNotification } : {}) };
                      if (fulfillmentStatus === 'QC_COMPLETED' || qcPhotos || packageDetails) return fulfillmentMutation.mutateAsync({ id: invoice.id, data });
                      fulfillmentMutation.mutate({ id: invoice.id, data });
                    }}
                    onTrackingSave={(tracking) =>
                      fulfillmentMutation.mutate({ id: invoice.id, data: tracking })
                    }
                  />
                  )}
                </CardContent>
              </div>
            );
          })}
        </div>
      )}

      {hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          disabled={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      ) : null}

      {paymentInvoice && organizationId && (
        <RecordPaymentDialog
          invoice={paymentInvoice}
          organizationId={organizationId}
          onClose={() => setPaymentInvoice(null)}
          onRecorded={async () => {
            setPaymentInvoice(null);
            await refreshInvoiceQueries();
          }}
        />
      )}
    </div>
  );
}
