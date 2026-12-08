import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { createSign } from 'node:crypto';

type Entity = {
  type?: string; mentionText?: string; confidence?: number;
  normalizedValue?: { text?: string; moneyValue?: { units?: string | number; nanos?: number; currencyCode?: string }; dateValue?: { year?: number; month?: number; day?: number } };
  properties?: Entity[];
};

function entity(entities: Entity[], type: string) { return entities.find(e => e.type === type); }
function stringValue(e?: Entity) {
  if (!e || (e.confidence ?? 0) < 0.65) return null;
  return (e.mentionText || e.normalizedValue?.text || '').trim().slice(0, 300) || null;
}
function numeric(e?: Entity): number | null {
  if (!e || (e.confidence ?? 0) < 0.65) return null;
  const money = e.normalizedValue?.moneyValue;
  if (money) {
    const n = Number(money.units ?? 0) + Number(money.nanos ?? 0) / 1e9;
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  const text = (e.normalizedValue?.text || e.mentionText || '').trim().replace(/,/g, '');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function isoDate(e?: Entity) {
  if (!e || (e.confidence ?? 0) < 0.65) return null;
  const d = e.normalizedValue?.dateValue;
  const raw = d?.year && d.month && d.day ? [d.year, String(d.month).padStart(2, '0'), String(d.day).padStart(2, '0')].join('-') : e.normalizedValue?.text;
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw ? raw : null;
}
export function parseInvoiceEntities(entities: Entity[]) {
  const get = (type: string) => entity(entities, type);
  const total = numeric(get('total_amount'));
  const subtotal = numeric(get('net_amount'));
  const vat = numeric(get('total_tax_amount'));
  const currency = get('total_amount')?.normalizedValue?.moneyValue?.currencyCode || stringValue(get('currency'));
  const trn = stringValue(get('supplier_tax_id'))?.replace(/\s/g, '') ?? null;
  const lines = entities.filter(e => e.type === 'line_item').slice(0, 100).map(e => {
    const field = (name: string) => entity(e.properties ?? [], 'line_item/' + name);
    return { description: stringValue(field('description')), quantity: numeric(field('quantity')), unitPrice: numeric(field('unit_price')), amount: numeric(field('amount')) };
  });
  return { vendorName: stringValue(get('supplier_name')), trn: trn && /^\d{15}$/.test(trn) ? trn : null,
    number: stringValue(get('invoice_id')), issueDate: isoDate(get('invoice_date')), currency: currency?.toUpperCase() ?? null,
    subtotal, vat, total, lines };
}

export async function scanPurchaseInvoice(body: { mimeType?: unknown; content?: unknown }) {
  if (!body || typeof body.content !== 'string' || typeof body.mimeType !== 'string' ||
    !['application/pdf','image/jpeg','image/png'].includes(body.mimeType) ||
    body.content.length > 7_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.content)) {
    throw new BadRequestException('Upload a PDF, JPEG or PNG up to 5 MB.');
  }
  const bytes = Buffer.from(body.content, 'base64');
  const valid = body.mimeType === 'application/pdf' ? bytes.subarray(0, 5).toString() === '%PDF-' :
    body.mimeType === 'image/jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 :
    bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (!valid || bytes.length > 5 * 1024 * 1024) throw new BadRequestException('Invalid or oversized invoice file.');
  const resource = process.env.PURCHASE_OCR_PROCESSOR;
  const credentials = process.env.PURCHASE_OCR_SERVICE_ACCOUNT_JSON;
  const match = resource?.match(/^projects\/[a-zA-Z0-9_-]+\/locations\/(us|eu)\/processors\/[a-zA-Z0-9_-]+$/);
  if (!match || !credentials) throw new ServiceUnavailableException('Purchase invoice OCR is not configured yet.');
  try {
    const account = JSON.parse(credentials) as { client_email: string; private_key: string };
    const now = Math.floor(Date.now() / 1000);
    const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const claim = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
    const signature = createSign('RSA-SHA256').update(claim).sign(account.private_key, 'base64url');
    const token = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: claim + '.' + signature }), signal: AbortSignal.timeout(15000) });
    if (!token.ok) throw new Error('Authorization failed');
    const auth = await token.json() as { access_token?: string };
    if (!auth.access_token) throw new Error('Missing access token');
    const response = await fetch('https://' + match[1] + '-documentai.googleapis.com/v1/' + resource + ':process', {
      method: 'POST', headers: { Authorization: 'Bearer ' + auth.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawDocument: { content: body.content, mimeType: body.mimeType } }), signal: AbortSignal.timeout(45000)
    });
    if (!response.ok) throw new Error('Processor rejected document');
    const result = await response.json() as { document?: { entities?: Entity[] } };
    return parseInvoiceEntities(result.document?.entities ?? []);
  } catch {
    throw new ServiceUnavailableException('Could not scan invoice. Check OCR configuration or enter the bill manually.');
  }
}
