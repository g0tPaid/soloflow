import { createHmac, timingSafeEqual } from 'node:crypto';

const ttl = 365 * 24 * 60 * 60;
function mac(payload: string, portalHash: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret || (process.env.NODE_ENV === 'production' && secret === 'dev-secret')) throw new Error('Invoice signing unavailable');
  return createHmac('sha256', secret).update('soloflow:portal-invoice:v1:').update(portalHash).update(':').update(payload).digest();
}
export function createPortalInvoiceToken(id: string, portalHash: string) {
  const payload = 'p1_' + Buffer.from(JSON.stringify({ i: id, e: Math.floor(Date.now()/1000) + ttl })).toString('base64url');
  return payload + '.' + mac(payload, portalHash).toString('base64url');
}
export function portalInvoiceClaims(token: unknown) {
  if (typeof token !== 'string' || token.length > 1500 || !/^p1_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  try {
    const [payload, signature] = token.split('.');
    const c = JSON.parse(Buffer.from(payload.slice(3), 'base64url').toString('utf8'));
    if (typeof c.i !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(c.i) || !Number.isSafeInteger(c.e) || c.e <= Date.now()/1000 || c.e > Date.now()/1000 + ttl + 60) return null;
    return { id: c.i as string, payload, signature };
  } catch { return null; }
}
export function verifyPortalInvoiceToken(token: unknown, portalHash: string) {
  const claims = portalInvoiceClaims(token);
  if (!claims) return false;
  try {
    const actual = Buffer.from(claims.signature, 'base64url');
    const expected = mac(claims.payload, portalHash);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}
