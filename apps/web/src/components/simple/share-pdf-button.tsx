'use client';

import { useState } from 'react';
import { Loader2, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';
import { fetchServerPdfFile } from '@/lib/fetch-server-pdf';
import { resolveInvoicePdfFile } from '@/lib/offline/resolve-invoice-pdf';
import { downloadPdfToDevice } from '@/lib/save-pdf-to-device';

const LABELS = { invoices: 'Share invoice', receipts: 'Share receipt', quotes: 'Share quote' } as const;

/** One button per document: saves the PDF and opens the phone's share menu. */
export function SharePdfButton({
  type,
  id,
  number,
  organizationId,
  variant = 'default',
}: {
  type: keyof typeof LABELS;
  id: string;
  number: string;
  organizationId: string;
  variant?: 'default' | 'outline';
}) {
  const { organization } = useOrganizationId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function share() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const safeNumber = number.replace(/[^a-zA-Z0-9-_]/g, '_');
      const filename = `${type === 'receipts' ? 'Receipt-' : ''}${safeNumber}.pdf`;
      const file =
        type === 'invoices'
          ? await resolveInvoicePdfFile({ documentId: id, organizationId, organization, filename })
          : await fetchServerPdfFile(type, id, { organizationId, filename });
      await downloadPdfToDevice(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the PDF. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full">
      <Button type="button" size="lg" variant={variant} className="h-12 w-full gap-2 text-base" disabled={busy} onClick={() => void share()}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Share2 className="h-5 w-5" />}
        {busy ? 'Preparing PDF…' : LABELS[type]}
      </Button>
      {error ? <p role="alert" className="mt-1 text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
