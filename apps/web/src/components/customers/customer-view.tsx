import { CustomerUpdatesPanel } from '@/components/customers/customer-updates-panel';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type UpdateInvoiceInput, CUSTOMER_TIER_LABELS, customerTierFromFields } from '@flowbooks/shared';
import { api, apiFetch } from '@/lib/api';
import { DropshipShipmentImport } from '@/components/customers/dropship-shipment-import';
import { DropshipStock } from '@/components/customers/dropship-stock';
import { DropshipPortalControls } from '@/components/customers/dropship-portal-controls';
import { CustomerNdaPanel } from '@/components/customers/customer-nda-panel';
import { CustomerBalanceWallet } from '@/components/customers/customer-balance-wallet';
import { FilePlus, Pencil, Trash2, MessageCircle, XCircle } from 'lucide-react';
import { FulfillmentControls } from '@/components/invoices/fulfillment-controls';
import { InvoiceStatusBadge } from '@/components/invoices/invoice-status-badge';
import { QuoteStatusBadge } from '@/components/quotes/quote-status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { customerDropshipperId } from '@/lib/dropshipper-id';
import type { Customer, Invoice, QuoteStatus } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { isDropshippingPartnerInvoice } from '@flowbooks/shared';
import { getMobileInvoiceData } from '@/lib/print-pdf/mobile-invoice-data';
import { resolveImageSrc } from '@/lib/organization-branding';

function formatAddress(address?: Customer['address'] | null): string {
  if (!address) return '';
  const cityLine = [address.city, address.state, address.postalCode].filter(Boolean).join(', ');
  return [address.line1, address.line2, cityLine, address.country]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join('\n');
}

function contactRows(customer: Customer): Array<[string, string]> {
  const address = formatAddress(customer.address);
  const tier = customerTierFromFields(customer.customFields);
  const identity = customer.customFields?.whatsappIdentity;
  const whatsappName = identity && typeof identity === 'object' && 'username' in identity && typeof identity.username === 'string' ? identity.username : '';
  const whatsappLinked = identity && typeof identity === 'object' && 'userId' in identity;
  const rows: Array<[string, string | null | undefined]> = [
    ['WhatsApp', whatsappName ? '@' + whatsappName : whatsappLinked ? 'Linked' : null],
    ['Dropshipper ID', customerDropshipperId(customer)],
    ['Customer tier', tier ? CUSTOMER_TIER_LABELS[tier] : null],
    ['Email', customer.email],
    ['Phone', customer.phone],
    ['Additional phone', customer.alternatePhone],
    ['TRN', customer.taxId],
    ['Currency', customer.currency],
    ['Address', address],
    ['Notes', customer.notes],
  ];
  return rows.flatMap(([label, value]) => {
    const text = value?.trim();
    return text ? [[label, text]] : [];
  });
}

function formatDate(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString();
}

type CustomerQuoteRow = {
  id: string;
  number: string;
  status: QuoteStatus;
  total: string | number;
  currency: string;
  validUntil?: string | null;
  issueDate: string;
};

type BalanceGroup = {
  currency: string;
  balanceDue: number;
  invoiceCount: number;
};

function CustomerInvoiceOrderSummary({ invoice, customer }: { invoice: Invoice; customer: Customer }) {
  if (!customer.isDropshipper && !isDropshippingPartnerInvoice(invoice)) return null;
  const data = getMobileInvoiceData({ ...invoice, customer });
  const order = data.dropshipOrder;
  return (
    <section aria-label={`Order details for ${invoice.number}`} className="mx-3 mb-3 overflow-hidden rounded-lg border bg-muted/30 text-sm">
      <div className="space-y-1 px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Dropshipping order</p>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="min-w-0 break-words"><span className="text-muted-foreground">Ship to: </span><strong>{order?.name || 'Not entered'}</strong></span>
          <span className="break-all text-xs text-muted-foreground">Order: <span className="font-medium text-foreground">{order?.orderNumber || 'Not entered'}</span></span>
        </div>
        {!!order?.address.length && <p className="whitespace-pre-line break-words text-xs text-muted-foreground">{order.address.join('\n')}</p>}
      </div>
      <div className="divide-y border-t bg-background/60">
        {data.items.length ? data.items.map(item => (
          <div key={item.id} className="flex items-start gap-2 px-3 py-2">
            {item.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={resolveImageSrc(item.image)} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-md border object-cover" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="break-words text-xs font-medium">{item.title}</p>
              {item.description && <p className="whitespace-pre-line break-words text-xs text-muted-foreground">{item.description}</p>}
              <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{item.quantity}</p>
            </div>
            <p className="shrink-0 text-xs font-semibold tabular-nums">{item.amount}</p>
          </div>
        )) : <p className="px-3 py-2 text-xs text-muted-foreground">No product details available.</p>}
      </div>
    </section>
  );
}

function ShipmentStatusControls({ invoice, organizationId, customer }: { invoice: Invoice; organizationId: string; customer: Customer }) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (data: UpdateInvoiceInput) => {
      if (!session?.accessToken) throw new Error('Please sign in again.');
      return api.invoices.update(session.accessToken, organizationId, invoice.id, data);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['invoice', organizationId, invoice.id] });
      await queryClient.invalidateQueries({ queryKey: ['customer-activity', organizationId] });
    },
  });
  return (
    <div className="space-y-2 border-t px-3 py-3">
      <p className="text-xs font-semibold text-muted-foreground">Shipment status · {invoice.number}</p>
      <FulfillmentControls qcInvoiceAccess={organizationId ? {invoiceId:invoice.id,organizationId} : undefined} whatsappRecipient={{customerId: customer.id, organizationId, name: customer.name, phone: customer.phone, invoiceNumber: invoice.number}} idPrefix={`customer-${invoice.id}`} layout="compact" status={invoice.fulfillmentStatus} qcPhotoCount={mutation.data?.qcPhotoCount ?? mutation.data?._count?.qcPhotos ?? invoice.qcPhotoCount ?? invoice._count?.qcPhotos} qcApprovalState={invoice.qcApprovalState} qcApprovalReason={invoice.qcApprovalReason} qcApprovalDecidedAt={invoice.qcApprovalDecidedAt} warehousePhone={customer.phone} invoiceStatus={invoice.status} shippingMethod={invoice.shippingMethod} localTrackingNumber={invoice.localTrackingNumber} internationalTrackingNumber={invoice.internationalTrackingNumber} history={invoice.fulfillmentEvents} timeZone="Asia/Shanghai" saving={mutation.isPending} disabled={!session?.accessToken} onStatusChange={(fulfillmentStatus,qcPhotos,requireQcApproval,warehouseConsentPhone,skipWarehouseNotification,packageDetails)=>{const data={fulfillmentStatus,...packageDetails,...(qcPhotos?{qcPhotos}:{}),...(requireQcApproval!==undefined?{requireQcApproval}:{}),...(warehouseConsentPhone?{warehouseConsentPhone}:{}),...(skipWarehouseNotification?{skipWarehouseNotification}:{})};if(qcPhotos||packageDetails||fulfillmentStatus==='QC_COMPLETED')return mutation.mutateAsync(data);mutation.mutate(data)}} onTrackingSave={tracking=>mutation.mutate(tracking)}/>
      <p role="status" className="text-xs text-muted-foreground">{mutation.isPending ? 'Saving…' : mutation.isSuccess ? 'Saved · customer link updates automatically.' : 'Choose In progress or Completed for each shipment stage.'}</p>
      {mutation.isError ? <p role="alert" className="text-xs text-destructive">{mutation.error.message}</p> : null}
    </div>
  );
}

type Props = {
  customer: Customer;
  portalOrganizationId?: string;
  onDelete?: () => void;
  onSendWelcome?: () => void;
  sendingWelcome?: boolean;
  welcomeFeedback?: string | null;
  deleting?: boolean;
  deleteError?: string | null;
  invoices: Invoice[];
  invoicesLoading?: boolean;
  invoicesError?: string | null;
  invoiceTotal?: number;
  balances?: BalanceGroup[];
  balancesLoading?: boolean;
  balancesError?: string | null;
  quotes?: CustomerQuoteRow[];
  quoteCount?: number;
  onCancelRecord?: (kind: 'invoice' | 'quote', id: string) => void;
  cancellingRecord?: string;
  cancelError?: string | null;
};

export function CustomerView({
  customer,
  portalOrganizationId,
  onDelete,
  onSendWelcome,
  sendingWelcome = false,
  welcomeFeedback,
  deleting = false,
  deleteError,
  invoices,
  invoicesLoading = false,
  invoicesError = null,
  invoiceTotal,
  balances = [],
  balancesLoading = false,
  balancesError = null,
  quotes = [],
  quoteCount,
  onCancelRecord,
  cancellingRecord,
  cancelError,
}: Props) {
  const {data: membershipSession}=useSession();
  const membershipPhone=(customer.phone??'').replace(/[\s()-]/g,'');
  const membershipMutation=useMutation({
    mutationFn:()=>apiFetch<{state:string}>('/customers/'+encodeURIComponent(customer.id)+'/whatsapp-membership',{
      method:'POST',token:membershipSession?.accessToken,organizationId:portalOrganizationId,
      body:JSON.stringify({consent:true,expectedPhone:membershipPhone})
    }),
  });
  const membershipFeedback:Record<string,string>={
    accepted:'WhatsApp accepted the membership notification.',
    no_upgrade:'No recorded upgrade to the current membership tier.',
    consent_required:'Customer permission is required.',
    missing_phone_or_link:'Save a valid international phone and generate the private link first.',
    ambiguous_phone:'More than one customer uses this number. Verify the correct customer.',
    already_attempted:'Recently sent or delivery is uncertain. Check WhatsApp before resending.',
    template_not_ready:'The approved Meta membership upgrade template is not ready.',
    media_not_ready:'The membership header image could not be prepared.',
    not_configured:'WhatsApp gateway is not configured.',
    rejected:'WhatsApp rejected the notification.',
    unknown:'Delivery is uncertain. Check WhatsApp before resending.',
    skipped:'Customer details changed. Refresh before sending.',
  };
  const rows = contactRows(customer);
  const shownTotal = invoiceTotal ?? invoices.length;
  const cancelButton = (kind: 'invoice' | 'quote', record: {id: string; number: string; status: string; amountPaid?: number | string | null}) => {
    if (!onCancelRecord || ['CANCELLED','VOID','CONVERTED'].includes(record.status)) return null;
    const paid = kind === 'invoice' && (['PAID','PARTIAL'].includes(record.status) || Number(record.amountPaid || 0) > 0);
    return <div className="flex justify-end px-3 pb-2">
      <Button type="button" size="sm" variant="outline" className="h-7 gap-1 border-destructive/30 px-2 text-xs text-destructive hover:bg-destructive/10"
        disabled={!!cancellingRecord} aria-label={`Cancel ${kind} ${record.number}`}
        onClick={() => {
          if (window.confirm(`Cancel ${kind} ${record.number}? The record will be retained as cancelled.` + (paid ? ' Recorded payments will remain; this does not issue a refund. Confirm you have arranged any necessary refund separately.' : ''))) onCancelRecord(kind, record.id);
        }}><XCircle className="h-3.5 w-3.5" />{cancellingRecord === record.id ? 'Cancelling…' : `Cancel ${kind}`}</Button>
    </div>;
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">{customer.isDropshipper ? 'Dropshipping partner' : 'Customer'}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{customer.name}</h1>
          {portalOrganizationId ? (
            <DropshipPortalControls key={customer.id} customerId={customer.id} organizationId={portalOrganizationId} isDropshipper={customer.isDropshipper === true} onResendLink={onSendWelcome ? () => { if (window.confirm('Resend the private dashboard link to ' + customer.name + ' at ' + (customer.phone || 'their saved number') + '? Confirm the customer agreed to receive it.')) onSendWelcome(); } : undefined} resending={sendingWelcome || deleting} />
          ) : null}
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <Button asChild className="gap-2 bg-[#E40046] text-white hover:bg-[#c4003c]">
            <Link href={`${customer.isDropshipper ? "/dropshipper-invoices" : "/invoices"}/new?customer=${customer.id}`}>
              <FilePlus className="h-4 w-4" />
              {customer.isDropshipper ? 'Add shipment invoice' : 'New invoice'}
            </Link>
          </Button>
          <Button asChild variant="outline" className="gap-2">
            <Link href={`/customers/${customer.id}/edit`}>
              <Pencil className="h-4 w-4" />
              Edit
            </Link>
          </Button>
          {onSendWelcome && <Button type="button" className="gap-2 bg-[#128C7E] text-white hover:bg-[#075E54]" disabled={sendingWelcome || deleting} onClick={() => {
            if (window.confirm('Send a WhatsApp welcome message to ' + customer.name + ' at ' + (customer.phone || 'their saved number') + '? Confirm the customer has agreed to receive it.')) onSendWelcome();
          }}><MessageCircle className="h-4 w-4" />{sendingWelcome ? 'Sending…' : 'Send WhatsApp welcome'}</Button>}
          {welcomeFeedback && <p role="status" className="max-w-xs text-sm text-muted-foreground">{welcomeFeedback}</p>}
          {portalOrganizationId&&<Button type="button" className="gap-2 bg-[#128C7E] text-white hover:bg-[#075E54]" disabled={membershipMutation.isPending||!membershipSession?.accessToken||!/^\+[1-9]\d{6,14}$/.test(membershipPhone)} onClick={()=>{
            if(window.confirm('Send or resend the latest '+CUSTOMER_TIER_LABELS[customerTierFromFields(customer.customFields)]+' membership upgrade to '+customer.name+' at '+membershipPhone+'? Confirm they have opted in to WhatsApp membership notifications.'))membershipMutation.mutate();
          }}><MessageCircle className="h-4 w-4"/>{membershipMutation.isPending?'Sending…':'Send membership WhatsApp notification'}</Button>}
          {membershipMutation.data&&<p role="status" className="max-w-xs text-sm text-muted-foreground">{membershipFeedback[membershipMutation.data.state]??'Notification not confirmed.'}</p>}
          {membershipMutation.isError&&<p role="alert" className="max-w-xs text-sm text-destructive">{membershipMutation.error instanceof Error?membershipMutation.error.message:'Could not send membership notification.'}</p>}
          {onDelete && <Button type="button" variant="outline" className="gap-2 border-destructive/40 text-destructive hover:bg-destructive/10" disabled={deleting} onClick={() => {
            if (window.confirm('Delete ' + customer.name + '? Their private dashboard link will stop working. Existing invoices and quotes will be retained.')) onDelete();
          }}><Trash2 className="h-4 w-4" />{deleting ? 'Deleting…' : 'Delete customer'}</Button>}
          {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
        </div>
      </div>

      {portalOrganizationId ? <CustomerUpdatesPanel key={customer.id} customerId={customer.id} organizationId={portalOrganizationId} phone={customer.phone} /> : null}
      {portalOrganizationId ? <CustomerNdaPanel customerId={customer.id} organizationId={portalOrganizationId} /> : null}
      {portalOrganizationId ? (
        <CustomerBalanceWallet customerId={customer.id} organizationId={portalOrganizationId} />
      ) : null}

      {customer.isDropshipper && portalOrganizationId ? (
        <div key={customer.id} className="space-y-6">
          <DropshipStock customerId={customer.id} organizationId={portalOrganizationId} />
          <DropshipShipmentImport customerId={customer.id} organizationId={portalOrganizationId} />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Balance due</CardTitle>
        </CardHeader>
        <CardContent>
          {balancesLoading ? <div className="h-10 animate-pulse rounded-md bg-muted" /> : null}
          {balancesError ? <p className="text-sm text-destructive">{balancesError}</p> : null}
          {!balancesLoading && !balancesError && balances.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing outstanding. Cancelled, void, and draft invoices are not included.</p>
          ) : null}
          {balances.length > 0 ? (
            <ul className="space-y-2">
              {balances.map((group) => (
                <li key={group.currency} className="flex items-baseline justify-between gap-3">
                  <span className="text-lg font-medium tabular-nums">
                    {formatCurrency(group.balanceDue, group.currency)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {group.invoiceCount} open {group.invoiceCount === 1 ? 'invoice' : 'invoices'}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contact details</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No contact details yet.</p>
          ) : (
            <dl className="space-y-3">
              {rows.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 whitespace-pre-line text-sm">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>

      {cancelError && <p role="alert" className="rounded-md border border-destructive/30 p-3 text-sm text-destructive">{cancelError}</p>}
      <Card>
        <CardHeader>
          <CardTitle>Quotes</CardTitle>
        </CardHeader>
        <CardContent>
          {quotes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No quotes yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {quotes.map((quote) => (
                <li key={quote.id}>
                  <Link
                    href={`/quotes/${quote.id}`}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-muted/50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{quote.number}</span>
                      <span className="text-xs text-muted-foreground">{formatDate(quote.issueDate)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <QuoteStatusBadge status={quote.status} />
                      <span className="text-sm tabular-nums">{formatCurrency(Number(quote.total), quote.currency)}</span>
                    </span>
                  </Link>
                  {cancelButton('quote', quote)}
                </li>
              ))}
            </ul>
          )}
          {quoteCount != null && quoteCount > quotes.length ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Showing the latest {quotes.length} of {quoteCount} quotes.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Invoices</CardTitle>
        </CardHeader>
        <CardContent>
          {invoicesLoading ? <div className="h-16 animate-pulse rounded-md bg-muted" /> : null}
          {invoicesError ? <p className="text-sm text-destructive">{invoicesError}</p> : null}
          {!invoicesLoading && !invoicesError && invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No invoices yet.</p>
          ) : null}
          {invoices.length > 0 ? (
            <ul className="divide-y rounded-lg border">
              {invoices.map((invoice) => (
                <li key={invoice.id}>
                  <Link
                    href={`/invoices/${invoice.id}`}
                    aria-label={invoice.number}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-muted/50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{invoice.number}</span>
                      <span className="text-xs text-muted-foreground">{formatDate(invoice.issueDate)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <InvoiceStatusBadge status={invoice.status} />
                      <span className="text-sm tabular-nums">
                        {formatCurrency(Number(invoice.total), invoice.currency)}
                      </span>
                    </span>
                  </Link>
                  <CustomerInvoiceOrderSummary invoice={invoice} customer={customer} />
                  {cancelButton('invoice', invoice)}
                  {portalOrganizationId && invoice.status !== 'CANCELLED' && invoice.status !== 'VOID' ? (
                    <ShipmentStatusControls invoice={invoice} organizationId={portalOrganizationId} customer={customer} />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {invoices.length > 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {shownTotal > invoices.length
                ? `Showing ${invoices.length} of ${shownTotal} invoices.`
                : `Showing all ${invoices.length} ${invoices.length === 1 ? 'invoice' : 'invoices'}.`}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Link href="/customers" className="inline-block text-sm text-primary hover:underline">
        ← Back to customers
      </Link>
    </div>
  );
}
