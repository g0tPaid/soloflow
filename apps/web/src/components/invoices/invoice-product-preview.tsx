'use client';

import Link from 'next/link';
import { ImageIcon } from 'lucide-react';
import type { Invoice } from '@/lib/api';
import { resolveImageSrc } from '@/lib/organization-branding';
import { formatCurrency } from '@/lib/utils';
import { isDropshippingPartnerInvoice } from '@flowbooks/shared';

export function InvoiceProductPreview({ invoice, href }: { invoice: Invoice; href: string }) {
  const items = invoice.productPreview ?? invoice.items ?? [];
  const dropship = Boolean(invoice.customer?.isDropshipper || isDropshippingPartnerInvoice(invoice) || invoice.partnerOrderNumber);
  if (!items.length && !dropship) return null;
  const count = Math.max(items.length, invoice.productCount ?? items.length);
  const shown = items.slice(0, 2);
  const price = (value: string | number) => formatCurrency(Number(value), invoice.currency);
  return (
    <div className="space-y-1">
    {items.length > 0 && <section aria-label={'Products for ' + invoice.number} className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/20 px-2 py-1.5">
      <span className="shrink-0 text-[10px] font-medium text-muted-foreground">Products ({count})</span>
      <div className="grid min-w-0 flex-1 gap-1.5 sm:grid-cols-2">
        {shown.map(item => {
          const image = resolveImageSrc(item.imageUrl || item.product?.imageUrl);
          const title = item.name?.trim() || item.description?.trim() || 'Product';
          const description = item.description?.trim();
          return (
            <div key={item.id} className="flex min-w-0 items-center gap-2 rounded-md bg-background px-1.5 py-1">
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
                <ImageIcon aria-hidden className="h-4 w-4 text-muted-foreground" />
                {image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={image} alt={title} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" onError={e => { e.currentTarget.hidden = true; e.currentTarget.style.display = 'none'; }} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium" title={title}>{title}</p>
                {description && description !== title && <p className="truncate text-[10px] text-muted-foreground" title={description}>{description}</p>}
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className="text-xs font-semibold">{price(item.amount)}</p>
                <p className="text-[10px] text-muted-foreground">{Number(item.quantity)} × {price(item.unitPrice)}</p>
              </div>
            </div>
          );
        })}
      </div>
      {count > shown.length && <Link href={href} className="shrink-0 text-[11px] font-medium text-primary hover:underline">+{count - shown.length} more</Link>}
    </section>}
    {dropship && (
      <section aria-label={'Dropshipping order for ' + invoice.number} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-md border bg-muted/20 px-2 py-1 text-[11px]">
        <span className="font-semibold text-muted-foreground">Dropshipping order</span>
        <span><span className="text-muted-foreground">Dropshipper: </span><strong>{invoice.customer?.name || 'Not entered'}</strong>{invoice.customer?.dropshipperNumber && <span className="text-muted-foreground"> · {[invoice.customer.dropshipperPrefix, invoice.customer.dropshipperNumber].filter(Boolean).join('-')}</span>}</span>
        <span><span className="text-muted-foreground">Order no.: </span><strong>{invoice.partnerOrderNumber || 'Not entered'}</strong></span>
        {invoice.customer?.phone && <span className="break-all"><span className="text-muted-foreground">Contact: </span>{invoice.customer.phone}</span>}
        {invoice.customer?.email && <span className="break-all">{invoice.customer.email}</span>}
        <span><span className="text-muted-foreground">End customer: </span>{invoice.endRecipientName || 'Not entered'}</span>
        {invoice.endRecipientAddress && <span className="min-w-0 break-words"><span className="text-muted-foreground">Ship to: </span>{invoice.endRecipientAddress}</span>}
      </section>
    )}
    </div>
  );
}
