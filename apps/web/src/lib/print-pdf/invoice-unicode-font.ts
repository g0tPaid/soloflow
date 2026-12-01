import { Font } from '@react-pdf/renderer';

const family = 'InvoiceNotoSans';
let registered = false;

/** Helvetica cannot encode Cyrillic, Greek or many extended Latin letters.
 * Use locally bundled Unicode fonts for those documents without changing the
 * appearance of existing plain Latin invoices.
 */
export function invoiceUnicodeFont(...values: (string | null | undefined)[]): string {
  if (!values.some(value => value && /[\u0100-\u024f\u0370-\u052f\u1e00-\u1eff]/u.test(value))) return 'Helvetica';
  if (!registered) {
    // Shared by server and browser PDF renderers: do not import Node-only modules.
    const directory = typeof window === 'undefined'
      ? process.cwd() + '/public/fonts/'
      : new URL('/fonts/', window.location.origin).href;
    Font.register({ family, fonts: [
      { src: directory + 'NotoSans-Regular.ttf', fontWeight: 400 },
      { src: directory + 'NotoSans-Bold.ttf', fontWeight: 700 },
    ] });
    registered = true;
  }
  return family;
}
