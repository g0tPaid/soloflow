import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { isolateInvoiceButton } from './isolate-invoice-button';
import { widenV5Button } from './widen-v5-buttons';

/** Use the same prepared local artwork as the normal Mobile Invoice.
 * A missing image must never remove a payment/download link from a PDF.
 */
export async function loadMobileInvoiceButtons(): Promise<{ wise: string; download: string }> {
  const asset = async (filename: string, kind: 'wise' | 'download') => {
    try {
      const bytes = await readFile(path.join(process.cwd(), 'public', filename));
      const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const clean = isolateInvoiceButton(data, info.width, info.height);
      const wide = widenV5Button(clean.pixels, clean.width, clean.height, kind);
      const png = await sharp(wide.pixels, { raw: { width: wide.width, height: wide.height, channels: 4 } }).png().toBuffer();
      return 'data:image/png;base64,' + png.toString('base64');
    } catch {
      return '';
    }
  };
  const [wise, download] = await Promise.all([
    asset('Pay with Wise Button.png', 'wise'),
    asset('Sourcing Center Download Invoice Button.png', 'download'),
  ]);
  return { wise, download };
}
