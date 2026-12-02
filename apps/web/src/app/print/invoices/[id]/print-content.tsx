'use client';

import Link from 'next/link';
import { use, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ORG_STORAGE_KEY, useOrganizationId } from '@/hooks/use-organization';
import { offlineQueryOptions } from '@/lib/offline/network';
import { loadInvoiceScreen } from '@/lib/offline/load-invoice';
import { cachePrintImageUrls, collectInvoiceImageUrls, collectOrganizationImageUrls } from '@/lib/print-pdf/embed-print-images';
import { resolveImageSrc, parseBranding } from '@/lib/organization-branding';
import { PrintPageToolbar } from '@/components/print/print-page-toolbar';
import { InvoicePrintView } from '@/components/print/invoice-print-view';
import { MobileInvoiceView } from '@/components/print/mobile-invoice-view';
import { showKemInvoiceButton } from '@/lib/print-pdf/kem-invoice-button';
import { InvoiceV6View } from '@/components/print/invoice-v6-view';
import { InvoiceV7View } from '@/components/print/invoice-v7-view';
import { invoicePdfVersion } from '@/lib/invoice-version';
import { buildWhatsAppMessage } from '@/components/invoices/share-invoice-whatsapp-button';

export function InvoicePrintPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const searchParams = useSearchParams();
  const orgFromUrl = searchParams.get('org');
  const sharePhone = searchParams.get('phone');
  const embed = searchParams.get('embed') === '1';
  const autoPrint = searchParams.get('autoprint') === '1' && searchParams.get('version') === '1';
  const printedInvoice = useRef<string | null>(null);
  const receiptVersion = invoicePdfVersion(searchParams.get('version'));
  const repMarkets = receiptVersion === 8;
  const mobileInvoice = receiptVersion === 5 || repMarkets;
  const modernInvoice = receiptVersion === 6;
  const previewV7 = searchParams.get('version') === '7';
  const { data: session, status: sessionStatus } = useSession();
  const { organizationId: orgFromHook, organization, isReady } = useOrganizationId();

  const organizationId = orgFromHook ?? orgFromUrl;

  useEffect(() => {
    if (!orgFromUrl || orgFromHook) return;
    localStorage.setItem(ORG_STORAGE_KEY, orgFromUrl);
  }, [orgFromUrl, orgFromHook]);

  const callbackUrl = useMemo(() => {
    const query = new URLSearchParams();
    if (orgFromUrl) query.set('org', orgFromUrl);
    if (autoPrint) { query.set('version', '1'); query.set('autoprint', '1'); }
    if (previewV7) query.set('version', '7');
    else if (mobileInvoice || modernInvoice) query.set('version', String(receiptVersion));
    return `/print/invoices/${id}${query.size ? `?${query}` : ''}`;
  }, [id, orgFromUrl, mobileInvoice, modernInvoice, previewV7, receiptVersion, autoPrint]);

  const canFetch =
    sessionStatus === 'authenticated' && !!session?.accessToken && !!organizationId;

  const { data: orgDetail, isFetching: isFetchingOrg } = useQuery({
    queryKey: ['organization', organizationId],
    queryFn: () => api.organizations.get(session!.accessToken!, organizationId!),
    enabled: canFetch,
  });

  const {
    data: screen,
    isError,
    error,
  } = useQuery({
    queryKey: ['invoice-print', id, organizationId],
    queryFn: () =>
      loadInvoiceScreen({
        token: session?.accessToken ?? '',
        organizationId: organizationId!,
        invoiceId: id,
      }),
    enabled: canFetch,
    staleTime: 0,
    retry: 1,
    ...offlineQueryOptions,
  });
  const invoice = screen?.invoice;
  const {data: mobileDownloadUrl} = useQuery({
    queryKey: ['mobile-invoice-public-url',id,organizationId],
    enabled: canFetch && receiptVersion===5 && !!invoice && showKemInvoiceButton(invoice),
    staleTime: 5*60*1000,
    retry: 1,
    queryFn: async () => {
      const response=await fetch('/api/pdf/public-invoice-token/'+encodeURIComponent(id)+'?org='+encodeURIComponent(organizationId!),{cache:'no-store',credentials:'same-origin'});
      if(!response.ok)throw new Error('Invoice link unavailable');
      const result=await response.json() as {url:string};
      return result.url;
    },
  });


  useEffect(() => {
    if (!invoice) return;
    const brandingPreload = parseBranding(orgDetail?.settings?.branding);
    const urls = [
      orgDetail?.logo,
      brandingPreload.invoiceBanner,
      brandingPreload.invoiceSignature,
      brandingPreload.invoiceOffer1,
      brandingPreload.invoiceOffer2,
      brandingPreload.invoiceOffer3,
      brandingPreload.invoiceOffer4,
      ...(invoice.items ?? []).flatMap((item) => [item.imageUrl, item.product?.imageUrl]),
    ]
      .map((url) => (url?.startsWith('http') ? url : resolveImageSrc(url)))
      .filter(Boolean) as string[];
    for (const src of urls) {
      const img = new window.Image();
      img.src = src;
    }
    const orgForCache = orgDetail ?? organization;
    void cachePrintImageUrls([
      ...collectInvoiceImageUrls(invoice),
      ...(orgForCache ? collectOrganizationImageUrls(orgForCache) : []),
    ]).catch(() => undefined);
  }, [invoice, orgDetail, organization]);

  // Only the explicit Invoice 1 shortcut opens the system print dialog.
  useEffect(() => {
    if (!autoPrint || !canFetch || !invoice || isError || isFetchingOrg || (!isReady && !orgFromUrl)) return;
    if (printedInvoice.current === id) return;
    let cancelled = false;
    const printOnce = () => {
      if (cancelled || printedInvoice.current === id) return;
      printedInvoice.current = id;
      window.print();
    };
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('.invoice-print img'));
    const timeout = window.setTimeout(printOnce, 12000);
    void Promise.allSettled([
      document.fonts.ready,
      ...images.map((image) => image.decode()),
    ]).then(() => {
      window.clearTimeout(timeout);
      printOnce();
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [autoPrint, canFetch, invoice, id, isError, isFetchingOrg, isReady, orgFromUrl, orgDetail, organization]);

  if (sessionStatus === 'loading' || (!isReady && !orgFromUrl)) {
    return <p className="p-8 text-center text-sm text-gray-500">Preparing invoice…</p>;
  }

  if (sessionStatus === 'unauthenticated') {
    return (
      <div className="p-8 text-center text-sm text-gray-600">
        <p className="font-medium text-gray-900">Sign in to download this invoice</p>
        <p className="mt-2">
          <Link
            href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className="text-red-600 underline hover:text-red-700"
          >
            Go to login
          </Link>
        </p>
      </div>
    );
  }

  if (isReady && !organizationId) {
    return (
      <div className="p-8 text-center text-sm text-gray-600">
        <p className="font-medium text-gray-900">No organization selected</p>
        <p className="mt-2">
          <Link href="/onboarding" className="text-red-600 underline hover:text-red-700">
            Set up your organization
          </Link>
        </p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-8 text-center text-sm text-red-600">
        <p className="font-medium">Could not load invoice</p>
        <p className="mt-2">{error instanceof Error ? error.message : 'Unknown error'}</p>
      </div>
    );
  }

  if (!canFetch || !invoice) {
    return <p className="p-8 text-center text-sm text-gray-500">Preparing invoice…</p>;
  }

  const org = orgDetail ?? organization;
  const safeFilename = `${invoice.number.replace(/[^a-zA-Z0-9-_]/g, '_')}${modernInvoice ? '-v6-redesign' : repMarkets ? '-v8' : mobileInvoice ? '-v5' : ''}.pdf`;
  const whatsappMessage = buildWhatsAppMessage(invoice);

  return (
    <>
      {!embed && (previewV7 ? (
        <div className="no-print sticky top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-red-100 bg-white/95 px-3 py-3 text-center text-sm shadow-sm backdrop-blur">
          <Link href={`/invoices/${encodeURIComponent(id)}`} className="font-semibold text-slate-800 underline">Back to invoice</Link>
          <span className="rounded-full bg-red-50 px-3 py-1 font-semibold text-red-700">Invoice 7 · Design preview only</span>
          <span className="text-xs text-slate-500">PDF download will be built after design approval</span>
        </div>
      ) : (
        <PrintPageToolbar
          backHref={modernInvoice ? '/invoices-v6' : `${repMarkets ? '/invoices-v8' : mobileInvoice ? '/invoices-v5' : '/invoices'}/${id}`}
          backLabel={modernInvoice ? 'Back to Invoice 6 list' : 'Back to invoice'}
          editHref={modernInvoice ? `/invoices-v6/${encodeURIComponent(id)}?edit=1` : undefined}
          documentType="invoices"
          documentId={id}
          organizationId={organizationId}
          organization={org}
          filename={safeFilename}
          invoiceVersion={modernInvoice ? 6 : repMarkets ? 8 : mobileInvoice ? 5 : undefined}
          whatsappMessage={whatsappMessage}
          whatsappPhone={sharePhone ?? invoice.customer?.phone ?? undefined}
          emailSubject={`Invoice ${invoice.number}`}
          emailBody={whatsappMessage}
        />
      ))}

      {autoPrint && (
        <div className="no-print mx-auto max-w-[820px] px-4 py-2 text-center">
          <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800">
            Print Invoice
          </button>
        </div>
      )}

      {previewV7 ? <InvoiceV7View invoice={invoice} organization={org} /> : modernInvoice ? <InvoiceV6View invoice={invoice} organization={org} /> : mobileInvoice ? <MobileInvoiceView invoice={invoice} organization={org} repMarkets={repMarkets} downloadUrl={mobileDownloadUrl} /> : <InvoicePrintView invoice={invoice} org={org} />}

      <style jsx global>{`
        @media print {
          .no-print {
            display: none !important;
          }
          body {
            background: white !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .invoice-print {
            max-width: 100% !important;
            padding: 0 !important;
          }
          .invoice-header {
            max-height: 30vh !important;
          }
          .invoice-banner img {
            max-height: none !important;
            height: auto !important;
            width: 100% !important;
            object-fit: contain !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .invoice-product-image {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .bill-to-celebrate {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
      `}</style>
    </>
  );
}
