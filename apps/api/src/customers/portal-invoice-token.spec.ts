import { createPortalInvoiceToken, portalInvoiceClaims, verifyPortalInvoiceToken } from './portal-invoice-token';
describe('portal invoice capability', () => {
  it('binds the invoice to the current portal digest and rejects tampering', () => {
    const old = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-portal-secret';
    try {
      const token = createPortalInvoiceToken('invoice-1', 'a'.repeat(64));
      expect(portalInvoiceClaims(token)?.id).toBe('invoice-1');
      expect(verifyPortalInvoiceToken(token, 'a'.repeat(64))).toBe(true);
      expect(verifyPortalInvoiceToken(token, 'b'.repeat(64))).toBe(false);
      expect(verifyPortalInvoiceToken(token.replace(/\.[A-Za-z0-9_-]+$/, '.'+'x'.repeat(43)), 'a'.repeat(64))).toBe(false);
      expect(token).not.toContain('a'.repeat(64));
    } finally { if (old === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = old; }
  });
});
