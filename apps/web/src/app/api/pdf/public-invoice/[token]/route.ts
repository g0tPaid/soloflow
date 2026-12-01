import { NextResponse } from 'next/server';
import { renderToBuffer } from '@react-pdf/renderer';
import type { Invoice, Organization } from '@/lib/api';
import { apiFetch } from '@/lib/api';
import { buildPdfDocument } from '@/lib/print-pdf/pdf-documents';
import { sanitizePortalInvoice } from '@/lib/print-pdf/portal-invoice-data';
import { getServerApiBaseUrl } from '@/lib/server-api-url';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!token || token.length > 1500 || !/^[a-zA-Z0-9_.-]+$/.test(token)) {
    return NextResponse.json({ error: 'Invalid invoice link' }, { status: 404 });
  }

  try {
    // The API verifies a signed, expiring, invoice-scoped capability token and
    // returns only the customer-facing fields. This route needs no login.
    let data: { invoice: Invoice; org: Organization };
    if (token.startsWith('p1_')) {
      const response = await fetch(getServerApiBaseUrl() + '/dropship-portal/official-invoice', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error('Private invoice unavailable');
      data = await response.json();
      if (!data.invoice || !data.org || data.invoice.organizationId !== data.org.id) throw new Error('Invalid invoice');
      sanitizePortalInvoice(data.invoice, data.org);
    } else {
      data = await apiFetch<{ invoice: Invoice; org: Organization }>(`/public/invoices/download/${encodeURIComponent(token)}`);
    }
    const { invoice, org } = data;
    const baseUrl = token.startsWith('p1_') ? 'https://soloflow.practicalthings.store' : new URL(request.url).origin;
    const pdf = await renderToBuffer(buildPdfDocument(
      { type: 'invoices', invoice, org },
      baseUrl,
    ));
    const filename = invoice.number.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 100) || 'invoice';

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}-invoice.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'This invoice download link is unavailable or has expired.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
