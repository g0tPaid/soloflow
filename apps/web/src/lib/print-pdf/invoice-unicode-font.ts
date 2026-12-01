import { Font } from '@react-pdf/renderer';
import path from 'node:path';

const family = 'InvoiceNotoSans';
let registered = false;

/** Helvetica cannot encode Cyrillic, Greek or many extended Latin letters.
 * Use locally bundled Unicode fonts for those documents without changing the
 * appearance of existing plain Latin invoices.
 */
export function invoiceUnicodeFont(...values: (string | null | undefined)[]): string {
  if (!values.some(value => value && /[\u0100-\u024f\u0370-\u052f\u1e00-\u1eff]/u.test(value))) return 'Helvetica';
  if (!registered) {
    Font.register({ family, fonts: [
      { src: path.join(process.cwd(), 'public', 'fonts', 'NotoSans-Regular.ttf'), fontWeight: 400 },
      { src: path.join(process.cwd(), 'public', 'fonts', 'NotoSans-Bold.ttf'), fontWeight: 700 },
    ] });
    registered = true;
  }
  return family;
}
