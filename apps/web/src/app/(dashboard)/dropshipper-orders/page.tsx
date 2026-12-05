'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { Package, MapPin, Copy, Search, Truck, RefreshCw } from 'lucide-react';
import { api, type StaffDropshipperOrder } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';
import { resolveImageSrc } from '@/lib/organization-branding';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { InvoiceStatusBadge } from '@/components/invoices/invoice-status-badge';
import { FulfillmentStatusBadge } from '@/components/invoices/fulfillment-controls';

function addressLines(order: StaffDropshipperOrder) {
  const contact = order.shipmentContact;
  return [order.endRecipientAddress, contact?.addressLine2,
    [contact?.city, contact?.region, contact?.postcode].filter(Boolean).join(', '),
    contact?.country || order.shippingToCountry].filter((line): line is string => typeof line === 'string' && !!line.trim());
}

function OrderCard({order}: {order: StaffDropshipperOrder}) {
  const [copyState, setCopyState] = useState('');
  const address = addressLines(order);
  const phone = order.shipmentContact?.phone;
  const price = (value: number | string) => formatCurrency(Number(value), order.currency);
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText([order.endRecipientName, ...address, phone ? 'Phone: '+phone : null].filter(Boolean).join('\n'));
      setCopyState('Copied');
    } catch { setCopyState('Could not copy; select the address manually.'); }
  }
  return (
    <article className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b bg-muted/30 p-4">
        <div className="min-w-0">
          <Link className="break-all font-semibold text-primary hover:underline" href={'/dropshipper-invoices/'+order.id}>{order.number}</Link>
          <p className="mt-1 text-xs text-muted-foreground">{new Date(order.issueDate).toLocaleDateString()} · Partner order: {order.partnerOrderNumber || 'Not entered'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InvoiceStatusBadge status={order.status} />
          <FulfillmentStatusBadge status={order.fulfillmentStatus} invoiceStatus={order.status} shippingMethod={order.shippingMethod} />
        </div>
      </header>
      <div className="grid gap-5 p-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="min-w-0">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Package className="size-4"/> Products ({order.items.length})</h2>
          <div className="space-y-2">
            {order.items.map(item=>{
              const image = resolveImageSrc(item.imageUrl);
              const name = item.name || item.description || 'Product';
              return <div key={item.id} className="flex items-start gap-3 rounded-xl border p-3">
                <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                  <Package className="size-5 text-muted-foreground"/>
                  {image && <img src={image} alt={name} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" onError={e=>{e.currentTarget.style.display='none';}}/>}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium text-sm">{name}</p>
                  {item.description!==name && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.description}</p>}
                  {item.sku && <p className="text-xs text-muted-foreground">SKU: {item.sku}</p>}
                  <p className="mt-1 text-sm font-semibold">Qty: {item.quantity}</p>
                  <p className="text-xs text-muted-foreground">{price(item.unitPrice)} each · {price(item.amount)}</p>
                </div>
              </div>;
            })}
            {!order.items.length && <p className="text-sm text-muted-foreground">No products saved.</p>}
          </div>
          <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
            <span>Total <strong>{price(order.total)}</strong></span>
            <span>Paid <strong>{price(order.amountPaid)}</strong></span>
          </div>
        </section>
        <section className="min-w-0 space-y-3">
          <div className="rounded-xl border bg-muted/20 p-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><MapPin className="size-4"/> End customer / Ship to</h2>
            <p className="mt-3 break-words font-semibold">{order.endRecipientName || 'Recipient not entered'}</p>
            <div className="mt-1 whitespace-pre-wrap break-words text-sm">{address.length? address.join('\n') : 'Address not entered'}</div>
            <p className="mt-2 break-all text-sm">Phone: {phone || 'Not entered'}</p>
            {(!order.endRecipientName || !order.endRecipientAddress || !phone) && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Check missing recipient details before shipping.</p>}
            <Button variant="outline" size="sm" className="mt-3 gap-2" disabled={!address.length} onClick={()=>void copyAddress()}><Copy className="size-4"/> Copy address</Button>
            {copyState && <p role="status" className="mt-1 text-xs text-muted-foreground">{copyState}</p>}
          </div>
          <div className="rounded-xl border p-3">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Truck className="size-4"/> Shipping details</h2>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
              {[
                ['Carrier',order.shipmentCarrier],
                ['Method',order.shippingMethod],
                ['Weight',order.shipmentWeightKg!=null?order.shipmentWeightKg+' kg':null],
                ['Local tracking',order.localTrackingNumber],
                ['International tracking',order.internationalTrackingNumber],
              ].map(([label,value])=><div className="contents" key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-all font-medium">{value || 'Not entered'}</dd></div>)}
            </dl>
          </div>
          <Button asChild variant="outline" className="w-full"><Link href={'/dropshipper-invoices/'+order.id}>Open invoice</Link></Button>
        </section>
      </div>
    </article>
  );
}

export default function DropshipperOrdersPage(){
  const {data:session}=useSession();
  const {organizationId,isReady}=useOrganizationId();
  const [selection,setSelection]=useState<{org:string;id:string}|null>(null);
  const [page,setPage]=useState(1);
  const [input,setInput]=useState('');
  const [search,setSearch]=useState('');
  const partners=useQuery({
    queryKey:['staff-dropshippers',organizationId,session?.user?.email],
    queryFn:()=>api.invoices.staffDropshippers(session!.accessToken!,organizationId!),
    enabled:!!session?.accessToken&&!!organizationId, gcTime:0,
  });
  const selected=selection && selection.org===organizationId ? selection.id : '';
  const active=partners.data?.find(partner=>partner.id===selected);
  const orders=useQuery({
    queryKey:['staff-dropshipper-orders',organizationId,session?.user?.email,selected,page,search],
    queryFn:()=>api.invoices.staffDropshipperOrders(session!.accessToken!,organizationId!,{customerId:selected,page,search}),
    enabled:!!session?.accessToken&&!!organizationId&&!!active, gcTime:0,
  });
  return <div className="mx-auto max-w-6xl space-y-5">
    <header><h1 className="text-2xl font-semibold tracking-tight">Dropshipper Orders</h1><p className="text-sm text-muted-foreground">Staff packing and fulfillment workspace · read-only order details</p></header>
    <div className="space-y-3 rounded-2xl border bg-card p-4">
      <label className="block text-sm font-medium" htmlFor="staff-dropshipper">Select dropshipper</label>
      <select id="staff-dropshipper" value={selected} disabled={!partners.data} className="h-11 w-full rounded-lg border bg-background px-3 text-sm" onChange={e=>{setSelection(organizationId?{org:organizationId,id:e.target.value}:null);setPage(1);setSearch('');setInput('');}}>
        <option value="">{partners.isFetching?'Loading dropshippers…':'Choose a dropshipper'}</option>
        {partners.data?.map(p=><option key={p.id} value={p.id}>{p.name}{p.dropshipperNumber?' · '+[p.dropshipperPrefix,p.dropshipperNumber].filter(Boolean).join('-'):''}</option>)}
      </select>
      {partners.error && <p role="alert" className="text-sm text-destructive">{partners.error.message}</p>}
      {isReady&&!organizationId && <p className="text-sm text-muted-foreground">Select an organization first.</p>}
      {partners.data?.length===0 && <p className="text-sm text-muted-foreground">No active dropshippers found.</p>}
      {active && <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();setPage(1);setSearch(input.trim());}}>
        <input aria-label="Search selected dropshipper orders" className="min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm" placeholder="Invoice, order, recipient or product" value={input} onChange={e=>setInput(e.target.value)} maxLength={160}/>
        <Button type="submit" variant="outline" className="gap-1"><Search className="size-4"/> Search</Button>
        <Button type="button" variant="ghost" onClick={()=>{setInput('');setSearch('');setPage(1);}}>Clear</Button>
      </form>}
    </div>
    {!active && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Choose a dropshipper to see their products and shipping addresses.</p>}
    {active && <>
      <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium">{active.name} · {orders.data?.pagination.total??'…'} orders</p><Button variant="outline" size="sm" disabled={orders.isFetching} onClick={()=>void orders.refetch()}><RefreshCw className="mr-1 size-4"/> Refresh</Button></div>
      {orders.isLoading && <p className="text-sm text-muted-foreground">Loading orders…</p>}
      {orders.error && <p role="alert" className="text-sm text-destructive">{orders.error.message}</p>}
      {orders.data?.data.length===0 && <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No matching orders.</p>}
      <div className="space-y-4">{orders.data?.data.map(order=><OrderCard key={order.id} order={order}/>)}</div>
      {orders.data && <div className="flex items-center justify-between gap-3"><Button variant="outline" disabled={page<=1||orders.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs text-muted-foreground">Page {page} of {orders.data.pagination.totalPages}</span><Button variant="outline" disabled={page>=orders.data.pagination.totalPages||orders.isFetching} onClick={()=>setPage(p=>p+1)}>Next</Button></div>}
    </>}
  </div>;
}
