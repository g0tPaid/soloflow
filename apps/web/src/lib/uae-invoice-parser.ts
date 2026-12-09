// UAE invoice text parser. Unknown/ambiguous fields remain null for manual review.
import type { PurchaseScan } from '@/components/expenses/add-expense-form';

export function normalizeInvoiceText(input: string) {
  return input.replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0))
    .replace(/\u066b/g, '.').replace(/\u066c/g, ',').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\r/g, '').replace(/[\t\u00a0]/g, ' ');
}
const amountPattern = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';
function amount(s: string): number | null {
  const v = Number(s.replace(/,/g, ''));
  return Number.isFinite(v) && v >= 0 && v < 1e10 ? v : null;
}
function unique<T>(values: T[]): T | null {
  const distinct = [...new Set(values)];
  return distinct.length === 1 ? distinct[0] : null;
}
function labeledAmount(lines: string[], label: RegExp, exclude?: RegExp) {
  const values: number[] = [];
  for (const line of lines) {
    if (exclude?.test(line)) continue;
    const m = line.match(label);
    if (!m || m.index === undefined) continue;
    const rest = line.slice(m.index + m[0].length).replace(/\b(?:AED|DHS?)\b|د\.?\s*إ\.?|درهم/gi, '').trim();
    const v = rest.match(new RegExp('^[:= -]*(' + amountPattern + ')\\s*$'));
    if (v) { const n = amount(v[1]); if (n !== null) values.push(n); }
  }
  return unique(values);
}
function parseDate(raw: string) {
  let m = raw.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  let y: number, mo: number, d: number;
  if (m) { y=+m[1]; mo=+m[2]; d=+m[3]; }
  else {
    m=raw.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/);
    if (!m) return null;
    d=+m[1]; mo=+m[2]; y=+m[3]; // UAE day/month/year
  }
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const iso = [y,String(mo).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
  const date = new Date(iso);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === iso ? iso : null;
}
export function parseUaeInvoice(input: string): PurchaseScan {
  const text = normalizeInvoiceText(input);
  const lines = text.split('\n').map(s=>s.trim()).filter(Boolean);
  const vendorNames: string[] = [], numbers: string[] = [], dates: string[] = [], supplierTrns: string[] = [], otherTrns: string[] = [];
  let buyerSection = false;
  for (const line of lines) {
    if (/^(?:bill(?:ed)? to|ship to|customer|buyer|المشتري|العميل)\b/i.test(line)) buyerSection = true;
    if (/^(?:supplier|seller|vendor)\b/i.test(line) || /^(?:المورد|البائع)/.test(line)) buyerSection = false;
    const vendor = line.match(/^(?:supplier|seller|vendor)(?:\s+name)?\s*[:=-]\s*(.+)$/i) || line.match(/^(?:اسم المورد|اسم البائع)\s*[:=-]\s*(.+)$/);
    if (vendor && vendor[1].length <= 160) vendorNames.push(vendor[1]);
    const num = line.match(/(?:\b(?:tax\s+)?invoice\s*(?:no\.?|number|#)|رقم\s*الفاتورة)\s*[:#=-]?\s*([A-Z0-9][A-Z0-9/_-]{0,49})\s*$/i);
    if (num) numbers.push(num[1]);
    if (/(?:\binvoice\s+date\b|^date\s*[:=-]|تاريخ\s*الفاتورة)/i.test(line)) {
      const d=parseDate(line); if(d) dates.push(d);
    }
    const trn=line.match(/(?:\bTRN\b|tax\s+registration(?:\s+(?:number|no\.?))?|الرقم\s*الضريبي)\s*[:#=-]?\s*((?:\d[ -]?){15})(?!\d)/i);
    if (trn) {
      const value=trn[1].replace(/\D/g,'');
      if (/^(?:supplier|seller|vendor)\b/i.test(line)) supplierTrns.push(value);
      else if (!buyerSection && !/\b(?:customer|buyer|recipient)\b/i.test(line)) otherTrns.push(value);
    }
  }
  // Recognize company legal names in the header only when explicitly identifiable.
  if (!vendorNames.length) {
    const candidate=lines.slice(0,5).filter(l=>/\b(?:L\.?L\.?C\.?|FZE|FZCO|LTD\.?|EST\.?)\s*$/i.test(l) && !/\b(?:buyer|customer|bill to)\b/i.test(l));
    if(candidate.length===1) vendorNames.push(candidate[0]);
  }
  const subtotal = labeledAmount(lines, /(?:\bsub\s*total\b|\btotal\s+(?:before|excluding|excl\.?)\s*(?:vat|tax)\b|الإجمالي\s*قبل\s*الضريبة)/i);
  const vat = labeledAmount(lines, /(?:\b(?:total\s+)?(?:vat|tax)(?:\s+(?:amount|total))?\b(?:\s*\(?\s*\d+(?:\.\d+)?\s*%\s*\)?)?|(?:ضريبة القيمة المضافة|مبلغ الضريبة)(?:\s*\d+\s*%)?)/i, /\b(?:sub\s*total|before|excluding|inclusive|including|TRN|registration|invoice)\b/i);
  const total = labeledAmount(lines, /(?:\b(?:grand\s+total|total\s+(?:amount|due|payable|including\s+vat|incl\.?\s+vat)|amount\s+payable)\b|^total\b|الإجمالي\s*(?:شامل\s*الضريبة|النهائي)|المبلغ\s*الإجمالي)/i, /\b(?:sub\s*total|before|excluding|excl|tax\s+amount|vat\s+amount)\b/i);
  const currency = /\bAED\b|\bDHS\b|د\.?\s*إ\.?|درهم\s*إماراتي/i.test(text) && !/\b(?:USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|CNY)\b/i.test(text) ? 'AED' : null;
  const items: PurchaseScan['lines'] = [];
  // Only parse conventional Description / Qty / Unit price / Amount rows under a matching header.
  let inItems = false;
  const rowPattern = new RegExp('^(.+?)\\s+(' + amountPattern + ')\\s+(' + amountPattern + ')\\s+(' + amountPattern + ')$');
  for (const line of lines) {
    if (/(?:description|item|الصنف|الوصف)/i.test(line) && /(?:qty|quantity|الكمية)/i.test(line) && /(?:unit price|rate|سعر الوحدة)/i.test(line) && /(?:amount|total|المبلغ)/i.test(line)) {
      inItems = true; continue;
    }
    if (!inItems) continue;
    if (/^(?:sub\s*total|total|grand total|vat|tax|discount|shipping|الإجمالي|الضريبة)\b/i.test(line)) { inItems=false; continue; }
    const m = line.match(rowPattern);
    if (!m) continue;
    const quantity=amount(m[2]), unitPrice=amount(m[3]), lineAmount=amount(m[4]);
    if (quantity !== null && quantity > 0 && unitPrice !== null && lineAmount !== null &&
        Math.abs(Math.round(quantity*unitPrice*100)/100-lineAmount)<=0.02) {
      items.push({description:m[1],quantity,unitPrice,amount:lineAmount});
    }
  }
  return { vendorName:unique(vendorNames), trn: unique(supplierTrns.length?supplierTrns:otherTrns),
    number:unique(numbers), issueDate:unique(dates), currency, subtotal, vat, total, lines:items.slice(0,100), rawText:text.slice(0,30000) };
}
