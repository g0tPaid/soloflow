import { renderCustomerProjects } from '@/lib/customer-projects-html';
import { quoteRequestButton, quoteRequestDialog, quoteRequestStyles, quoteRequestScript } from '@/lib/portal-quote-request-html';
import type { CustomerProject } from '@/lib/customer-projects';
import { createHash, randomBytes } from 'node:crypto';
import { shipmentProgress, shipmentProgressLabel, fulfillmentRank, isCustomerTier, CUSTOMER_TIER_LABELS, paymentMethodLabel } from '@flowbooks/shared';
import { getServerApiBaseUrl } from '@/lib/server-api-url';
import { resolveCountry } from '@/lib/countries';
import { sevenColorMark } from '@/lib/print-pdf/sourcing-brand-mark';
import { stageArtData } from './stage-art-data';
import { wisePaymentArtwork, kemPaymentArtwork } from './payment-artwork';
import { sanitizePortalInvoice } from '@/lib/print-pdf/portal-invoice-data';
import { publicInvoiceDownloadUrl } from '@/lib/public-invoice-download-url';
import { loadMobileInvoiceButtons } from '@/lib/print-pdf/mobile-invoice-buttons';
import { showKemInvoiceButton, kemInvoiceCheckoutUrl } from '@/lib/print-pdf/kem-invoice-button';

export const dynamic = 'force-dynamic';

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https: data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

type Item = {
  name: string | null;
  description: string;
  imageUrl: string | null;
  quantity: string;
  unitPrice: string;
  amount: string;
};

type Shipment = {
  number: string;
  issueDate?: string;
  createdAt?: string;
  awaiting?: boolean;
  status?: string;
  staffTrackingStatus?: string;
  shippedAt: string | null;
  shipmentUpdatedAt?: string | null;
  shipmentWeightKg: string | null;
  partnerOrderNumber: string | null;
  endRecipientName: string | null;
  endRecipientAddress: string | null;
  shipmentContact?: { addressLine2?: string; city?: string; region?: string; postcode?: string; country?: string };
  shipmentCarrier: string | null;
  shippingToCountry: string | null;
  shippingMethod: string | null;
  fulfillmentStatus: string | null;
  internationalTrackingNumber: string | null;
  localTrackingNumber: string | null;
  currency: string;
  subtotal: string;
  shipping: string;
  taxAmount: string;
  discount: string;
  total: string;
  amountPaid?: string;
  payments?: { amount: string; method: string; paidAt: string }[];
  items: Item[];
  qcPhotos?: { id: string }[];
  packagePhoto?: { id: string } | null;
  qcApprovalState?: 'PENDING' | 'APPROVED' | 'ISSUE' | null;
  qcApprovalRevision?: string | null;
  qcApprovalReason?: string | null;
  qcApprovalDecidedAt?: string | null;
};

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]!);
}


function announcementBanner(value: unknown, requestedSpeed: unknown) {
  const message = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  if (!message) return '';
  const text = escapeHtml(message);
  const speed = typeof requestedSpeed === 'number' && Number.isInteger(requestedSpeed) && requestedSpeed >= 1 && requestedSpeed <= 10 ? requestedSpeed : 5;
  const duration = Math.max(13, Math.min(75, Math.ceil(message.length / 5.5))) * Math.pow(1.22, 5 - speed);
  return '<style>.sc-announcement{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;min-height:26px;margin:4px 0 10px;padding:3px 9px;border:1px solid #ecd9df;border-radius:12px;background:linear-gradient(110deg,#fff3f6,#fff);color:#74243a;font-size:11px;line-height:1.4;overflow:hidden}.sc-announcement-tag{display:inline-flex;align-items:center;gap:4px;flex:none;font-size:9px;font-weight:750;letter-spacing:.07em;color:#a72543}.sc-announcement-mark{display:block;width:14px;height:14px;object-fit:contain;flex:none}.sc-announcement-window{flex:1;min-width:0;overflow:hidden;white-space:nowrap}.sc-announcement-track{position:relative;left:0;display:block;width:max-content;direction:ltr;white-space:nowrap;animation:sc-news-enter-right-exit-left var(--sc-announcement-duration,24s) linear infinite normal}.sc-announcement-track span{display:block;box-sizing:border-box;padding:0}.sc-announcement-pause{flex:none;font-size:10px;cursor:pointer;display:flex;align-items:center;gap:3px}.sc-announcement-toggle{width:12px;height:12px;margin:0;accent-color:#a72543;flex:none}.sc-announcement:hover .sc-announcement-track,.sc-announcement:focus-within .sc-announcement-track,.sc-announcement-toggle:checked~.sc-announcement-window .sc-announcement-track{animation-play-state:paused}.sc-announcement-toggle:checked~.sc-announcement-window .sc-announcement-track{animation:none;display:block;width:auto;min-width:0;white-space:normal;overflow-wrap:anywhere}.sc-announcement-toggle:checked~.sc-announcement-window [aria-hidden=true]{display:none}@keyframes sc-news-enter-right-exit-left{0%{left:100%;transform:translateX(0)}100%{left:0;transform:translateX(-100%)}}@media(prefers-reduced-motion:reduce){.sc-announcement-track{animation:none;display:block;width:auto;min-width:0;white-space:normal;overflow-wrap:anywhere}.sc-announcement-track [aria-hidden=true]{display:none}.sc-announcement-toggle,.sc-announcement-pause{display:none}}</style>' +
    '<aside class="sc-announcement" aria-label="Company news and offers" style="--sc-announcement-duration:'+duration+'s"><span class="sc-announcement-tag"><img class="sc-announcement-mark" src="https://sourcing.center/_next/image?q=75&amp;url=%2Fseven-color-mark-clear.png&amp;w=128" width="14" height="14" alt="" aria-hidden="true" decoding="async" referrerpolicy="no-referrer">NEWS</span><input id="sc-announcement-pause" class="sc-announcement-toggle" type="checkbox" aria-label="Pause scrolling and show full announcement"><div class="sc-announcement-window"><div class="sc-announcement-track"><span>'+text+'</span></div></div><label class="sc-announcement-pause" for="sc-announcement-pause">Pause</label></aside>';
}

function imageUrl(value: string | null) {
  if (!value) return null;
  if (/^\/uploads\/[\w./%+-]+$/.test(value) && !value.includes('..')) return value;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function money(amount: string, currency: string) {
  const number = Number(amount);
  if (!Number.isFinite(number)) return '—';
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' }).format(number);
  } catch {
    return currency + ' ' + number.toFixed(2);
  }
}

// Invoice amounts are stored to two decimal places. Sum integer cents.
function isPaymentInvoice(shipment: Shipment) {
  // Complete private portals deliberately display draft orders awaiting payment.
  // Count drafts with a payable amount, but never empty placeholder drafts.
  return ['SENT','VIEWED','PARTIAL','PAID','OVERDUE'].includes(shipment.status ?? '') ||
    (shipment.status === 'DRAFT' && Number(shipment.total) > 0);
}
function invoiceBalance(shipment: Shipment) {
  if (!isPaymentInvoice(shipment)) return null;
  const total = Number(shipment.total), paid = Number(shipment.amountPaid);
  if (shipment.amountPaid == null || !Number.isFinite(total) || !Number.isFinite(paid) || total < 0 || paid < 0) return null;
  const cents = Math.max(0, Math.round(total * 100) - Math.round(paid * 100));
  // A zero balance alone is not a payment confirmation (e.g. a new draft).
  return { cents, paid: shipment.status === 'PAID' && cents === 0 };
}
function portalProgress(shipment: Shipment) {
  const inactive = shipment.status === 'CANCELLED' || shipment.status === 'VOID';
  const balance = invoiceBalance(shipment);
  const paid = shipment.status === 'PAID' && (balance?.paid ?? false);
  // Issued orders can progress operationally before payment is received.
  // Preserve saved checkpoints without ever marking an outstanding payment complete.
  const recordedProgress = ['SENT', 'VIEWED', 'PARTIAL', 'OVERDUE'].includes(shipment.status ?? '') && fulfillmentRank(shipment.fulfillmentStatus) > 0;
  const awaitingPayment = !inactive && !paid && !recordedProgress;
  const fulfillment = awaitingPayment ? null : shipment.fulfillmentStatus;
  const invoiceStatus = !inactive && !paid ? 'SENT' : shipment.status;
  return { inactive, awaitingPayment, stages: shipmentProgress(fulfillment, invoiceStatus, shipment.shippingMethod),
    status: awaitingPayment ? 'Awaiting payment' : !inactive && fulfillment==='QC_COMPLETED' && shipment.qcApprovalState==='PENDING' ? 'Awaiting QC approval' : !inactive && fulfillment==='QC_COMPLETED' && shipment.qcApprovalState==='ISSUE' ? 'QC issue reported · shipment on hold' : shipmentProgressLabel(fulfillment, invoiceStatus, shipment.shippingMethod) };
}
function paymentSummary(shipments: Shipment[], selected: string, view: string) {
  const eligible = shipments.filter(isPaymentInvoice);
  if (eligible.some(s => !invoiceBalance(s))) return '';
  const paid = eligible.filter(s => invoiceBalance(s)?.paid);
  const unpaid = eligible.filter(s => invoiceBalance(s)?.paid === false);
  const balances = new Map<string, number>();
  for (const invoice of unpaid) balances.set(invoice.currency, (balances.get(invoice.currency) ?? 0) + invoiceBalance(invoice)!.cents);
  const tile = (filter: string, label: string, count: number) => {
    const symbol = filter === 'paid' ? '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>' : '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 8V6a2 2 0 0 1 2-2h12M21 11h-5a2 2 0 0 0 0 4h5"/>';
    return '<a class="wallet-payment-tab '+filter+'" aria-current="'+(selected===filter)+'" href="?view='+view+(selected===filter?'':'&amp;orders='+filter)+'"><span class="wallet-payment-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+symbol+'</svg><span>'+label+'</span><svg class="wallet-payment-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></span><strong>'+count+'</strong><small>'+label+' invoices</small></a>';
  };
  return '<section class="wallet-payment-summary" aria-label="Invoice payments"><h2>Invoice payments</h2><div class="wallet-payment-tabs">'+tile('paid','Paid',paid.length)+tile('unpaid','Unpaid',unpaid.length)+'</div>'+
    (selected==='unpaid'?'<div class="wallet-outstanding"><span>Total outstanding · '+unpaid.length+' unpaid invoice'+(unpaid.length===1?'':'s')+'</span>'+
      (balances.size?[...balances].sort(([a],[b])=>a.localeCompare(b)).map(([currency,cents])=>'<strong>'+escapeHtml(money((cents/100).toFixed(2),currency))+'</strong>').join(''):'<strong>No outstanding balance</strong>')+
      '<small>Remaining amount after recorded payments, including draft orders awaiting payment. Void and cancelled invoices excluded.</small></div>':'')+'</section>';
}
function detail(label: string, value: string | null) {
  if (!value) return '';
  return '<div><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value) + '</dd></div>';
}

type PortalQuote = {
  number: string; issueDate: string; validUntil: string | null; status: string; currency: string;
  subtotal: string; shipping: string; discount: string; taxAmount: string; total: string;
  items: (Omit<Item, 'imageUrl'> & { imageUrl?: string | null })[];
};

function quoteSection(quotes: PortalQuote[], imagesDeferred = false, archived = false) {
  const labels: Record<string, string> = { DRAFT: 'Draft quotation', SENT: 'Awaiting response', ACCEPTED: 'Accepted', REJECTED: 'Declined', EXPIRED: 'Expired', CANCELLED: 'Cancelled', CONVERTED: 'Converted to invoice' };
  const issued = quotes.filter(quote => Object.prototype.hasOwnProperty.call(labels, quote.status));
  if (!issued.length) return '';
  return (archived ? '<details class="wallet-details" data-order="converted-quotation-history"><summary><span>Original quotations (' + issued.length + ')</span><span class="wallet-chevron" aria-hidden="true"></span></summary><p class="partner">These quotations were converted to invoices. Historical prices and products are preserved; see your current invoice above for the latest order details.</p><div class="shipments list">' : '<section aria-label="Quotations"><h2>Quotations (' + issued.length + ')</h2><div class="shipments list">') +
    issued.map(quote => {
      const price = (value: string) => money(value, quote.currency);
      const status = quote.status === 'SENT' && quote.validUntil && Date.parse(quote.validUntil) < Date.now() ? 'Expired' : labels[quote.status];
      return '<article class="wallet-order quote-card"><header><div><p class="eyebrow">Quotation</p><h2>' + escapeHtml(quote.number) +
        '</h2><p class="wallet-date">Quoted on ' + escapeHtml(quote.issueDate.slice(0, 10)) + '</p></div><span class="badge' +
        (['DRAFT', 'SENT'].includes(quote.status) ? ' awaiting' : '') + '">' + escapeHtml(status) + '</span></header><dl class="totals">' +
        detail(archived ? 'Original quote total' : 'Quote total', price(quote.total)) + '</dl><details class="wallet-details quote-details" data-order="quote:' + escapeHtml(quote.number) + '"' + (archived ? '' : ' open') + '><summary><span>View quotation details · ' + quote.items.length + (quote.items.length === 1 ? ' item' : ' items') + '</span><span class="wallet-chevron" aria-hidden="true"></span></summary>' + (quote.validUntil ? '<dl class="details">' + detail('Valid until', quote.validUntil.slice(0, 10)) + '</dl>' : '') + '<ul aria-label="Quoted products" class="quote-products">' + (quote.items.length ? '' : '<li class="quote-empty">No products listed.</li>') +
        quote.items.map(item => {
          const title = item.name || item.description || 'Product';
          const image = imageUrl(item.imageUrl ?? null);
          const thumb = image ? '<span class="quote-thumb"><img src="' + escapeHtml(image) + '" alt="' + escapeHtml(title) + '" width="64" height="64" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>' : '<span class="quote-thumb quote-placeholder" aria-hidden="true">' + (imagesDeferred ? '…' : '—') + '</span>';
          return '<li>' + thumb + '<div class="quote-product-info"><strong>' + escapeHtml(title) + '</strong>' +
            (item.name && item.description && item.name !== item.description ? '<p>' + escapeHtml(item.description) + '</p>' : '') +
            '<small>Qty ' + escapeHtml(item.quantity) + ' × ' + escapeHtml(price(item.unitPrice)) + '</small></div><strong class="quote-line-total">' + escapeHtml(price(item.amount)) + '</strong></li>';
        }).join('') +
        '</ul><dl class="totals">' + detail('Products', price(quote.subtotal)) + detail('Shipping', price(quote.shipping)) +
        (Number(quote.discount) > 0 ? detail('Discount', price(quote.discount)) : '') +
        (Number(quote.taxAmount) > 0 ? detail('Tax', price(quote.taxAmount)) : '') + detail('Total', price(quote.total)) +
        '</dl></details></article>';
    }).join('') + (archived ? '</div></details>' : '</div></section>');
}

function trackShipmentButton() {
  return '<a class="track-shipment" href="https://www.sourcing.center/track" target="_blank" rel="noopener noreferrer">Track shipment <span aria-hidden="true">↗</span></a>';
}

// One cached sprite supplies all eight 3D landmarks, including the current stage hero.
function stageIllustration(value: string) {
  return '<span class="stage-art" data-stage="'+escapeHtml(value)+'" aria-hidden="true"></span>';
}

function customerFlag(country: unknown) {
  const resolved = resolveCountry(country);
  if (!resolved) return '';
  const {name, flag} = resolved;
  return '<span class="customer-flag" role="img" aria-label="'+escapeHtml(name)+'" title="'+escapeHtml(name)+'">'+flag+'</span>';
}

function tierBadge(value: unknown) {
  const tier = isCustomerTier(value) ? value : 'SILVER';
  const walletButton = '<div class="customer-pass-row"><button type="button" class="customer-pass-button" data-add-google-wallet><img src="https://developers.google.com/static/wallet/images/branding/temp-wallet-primary.png" alt="Add to Google Wallet" height="28" referrerpolicy="no-referrer"></button>' + quoteRequestButton + '<span class="customer-pass-status" role="status"></span></div>' + quoteRequestDialog;
  return '<div class="customer-tier-line"><span class="customer-tier tier-'+tier.toLowerCase()+'"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.5 20 6v7c0 4-4 7-8 8.5C8 20 4 17 4 13V6l8-3.5Z" fill="currentColor" opacity=".17" stroke="currentColor" stroke-width="1.6"/><path d="m12 6.5 1.6 3.2 3.5.5-2.5 2.5.6 3.5-3.2-1.7-3.2 1.7.6-3.5-2.5-2.5 3.5-.5Z" fill="currentColor"/></svg>'+CUSTOMER_TIER_LABELS[tier]+' Customer</span></div>'+walletButton;
}

type PortalWallet = { balance: string; currency: string; welcomeGift?: { amount: string; currency: string; description?: string; createdAt?: string } | null; history?: { type: string; amount: string; currency: string; description: string; createdAt: string }[] };

function customerWalletCard(wallet?: PortalWallet | null) {
  if (!wallet || typeof wallet.balance !== 'string' || typeof wallet.currency !== 'string') return '';
  const amount = money(wallet.balance, wallet.currency);
  if (amount === '—') return '';
  const gift = wallet.welcomeGift && typeof wallet.welcomeGift.amount === 'string' && typeof wallet.welcomeGift.currency === 'string'
    ? '<div class="customer-wallet-gift"><span>Welcome Gift</span><strong>+' + escapeHtml(money(wallet.welcomeGift.amount, wallet.welcomeGift.currency)) + '</strong></div>'
    : '';
  const giftBadge = gift ? '<span class="customer-wallet-badge">Welcome Gift</span>' : '';
  const rows = (wallet.history ?? []).filter(row => row.type === 'INVOICE_PAYMENT' || row.type === 'INVOICE_REFUND').map(row => '<div class="customer-wallet-gift"><span>' + escapeHtml(row.description) + '<small style="display:block;font-size:10px">' + escapeHtml(row.createdAt.slice(0,10)) + '</small></span><strong style="color:' + (row.type === 'INVOICE_PAYMENT' ? '#b42333' : '#198754') + '">' + (row.type === 'INVOICE_PAYMENT' ? '−' : '+') + escapeHtml(money(row.amount,row.currency)) + '</strong></div>').join('');
  const history = rows ? '<div class="customer-wallet-history"><h3>Wallet transaction history</h3>' + rows + '</div>' : '';
  return '<section class="customer-wallet" aria-label="My Wallet"><details class="wallet-details customer-wallet-disclosure" data-order="customer-wallet-summary"><summary><span class="customer-wallet-title"><span class="customer-wallet-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="3" stroke="currentColor" stroke-width="1.7"/><path d="M21 10h-5a2 2 0 0 0 0 4h5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="16" cy="12" r=".8" fill="currentColor"/></svg></span><strong>My Wallet</strong></span><strong class="customer-wallet-balance" title="Available balance">' + escapeHtml(amount) + '</strong>' + giftBadge + '<span class="customer-wallet-chevron" aria-hidden="true"></span></summary><div class="customer-wallet-body">' + gift + history + '<p class="customer-wallet-note">Use your wallet balance when paying your Sourcing Center invoices.</p></div></details></section>';
}

function vipArrival() {
  return '<div class="vip-arrival" aria-hidden="true"><svg viewBox="0 0 400 100" focusable="false" xmlns="http://www.w3.org/2000/svg">' +
    '<defs><linearGradient id="vip-carpet" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#a81c34"/><stop offset=".54" stop-color="#d43b4e"/><stop offset="1" stop-color="#8d142b"/></linearGradient><linearGradient id="vip-gold"><stop stop-color="#8d5816"/><stop offset=".38" stop-color="#ffdf81"/><stop offset=".66" stop-color="#bd852b"/><stop offset="1" stop-color="#775016"/></linearGradient><linearGradient id="vip-suit" x2="1" y2="1"><stop stop-color="#53515b"/><stop offset="1" stop-color="#24232b"/></linearGradient><radialGradient id="vip-shadow"><stop stop-color="#35212b" stop-opacity=".23"/><stop offset="1" stop-color="#35212b" stop-opacity="0"/></radialGradient>' +
    '<g id="vip-post"><ellipse cy="2" rx="7" ry="2.5" fill="#99713d" opacity=".3"/><ellipse rx="5.7" ry="2" fill="url(#vip-gold)"/><rect x="-1.7" y="-25" width="3.4" height="25" rx="1.5" fill="url(#vip-gold)"/><circle cy="-26" r="3.5" fill="url(#vip-gold)"/><circle cx="-1" cy="-27" r="1" fill="#fff2be"/></g>' +
    '<g id="vip-photographer"><ellipse cx="30" cy="79" rx="31" ry="6" fill="url(#vip-shadow)"/><path d="M25 49 Q16 57 19 67 L8 73 Q4 79 14 79 L34 75 Q39 73 37 66 L40 58" fill="url(#vip-suit)" stroke="#24232b" stroke-width="1.5"/><path d="M40 48 Q49 57 45 64 L53 72 Q56 77 49 79 L35 75 32 60" fill="url(#vip-suit)" stroke="#24232b" stroke-width="1.5"/><path d="M24 30 Q20 34 19 45 L23 57 Q33 63 44 54 L47 35 38 28Z" fill="url(#vip-suit)" stroke="#24232b" stroke-width="1.2"/><path d="M33 30 39 42 42 31" fill="#f7f4ee"/><path d="M38 34 40 42 41 35" fill="#9c213e"/><path d="M25 37 32 43 47 29" fill="none" stroke="#383740" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M42 36 50 28" fill="none" stroke="#e2ae88" stroke-width="6" stroke-linecap="round"/><ellipse cx="36" cy="19" rx="12" ry="13" fill="#dbab86"/><path d="M24 20 Q17 7 29 4 Q45 -2 49 13 L45 18 42 11 33 13 28 23Z" fill="#302821"/><path d="M46 19 50 24 45 26" fill="#d4a079"/><circle cx="43" cy="18" r="1.2" fill="#302821"/><rect x="47" y="14" width="20" height="15" rx="3" fill="#25252b" stroke="#15151a"/><rect x="51" y="11" width="9" height="5" rx="1.5" fill="#393943"/><rect x="63" y="17" width="8" height="10" rx="2" fill="#40434c" stroke="#16161b"/><ellipse cx="70" cy="22" rx="3" ry="5" fill="#22222a" stroke="#707984"/><rect x="48" y="16" width="4" height="2" rx="1" fill="#c0c1c5"/><path d="M48 28 Q54 31 57 27" fill="none" stroke="#e2ae88" stroke-width="5" stroke-linecap="round"/></g>' +
    '<path id="vip-flash" d="M0 -8 Q1 -1 8 0 Q1 1 0 8 Q-1 1 -8 0 Q-1 -1 0 -8Z" fill="#fff8cc" stroke="#e4ac3c" stroke-width=".8"/><radialGradient id="vip-camera-glow"><stop stop-color="#ffffff" stop-opacity=".96"/><stop offset=".3" stop-color="#fffdf4" stop-opacity=".7"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient><g id="vip-camera-burst"><circle r="12" fill="url(#vip-camera-glow)"/><path d="M0 -8 1.4 -1.4 8 0 1.4 1.4 0 8 -1.4 1.4 -8 0 -1.4 -1.4Z" fill="#ffffff"/><circle r="2.6" fill="#ffffff"/></g></defs>' +
    '<ellipse cx="200" cy="84" rx="170" ry="14" fill="url(#vip-shadow)"/><path d="M157 13H243L329 91H71Z" fill="url(#vip-carpet)"/><path d="M157 13 71 91M243 13 329 91" stroke="#f4c778" stroke-width="1.5"/><path d="M142 27H258M120 47H280M95 70H305" stroke="#f9b5ab" stroke-opacity=".24" stroke-width="1.5"/><path d="M145 40Q134 61 120 61M120 61Q105 82 91 81M255 40Q266 61 280 61M280 61Q295 82 309 81" fill="none" stroke="#8e1832" stroke-width="2.8"/>' +
    '<use href="#vip-post" x="145" y="45"/><use href="#vip-post" x="120" y="66"/><use href="#vip-post" x="91" y="86"/><use href="#vip-post" x="255" y="45"/><use href="#vip-post" x="280" y="66"/><use href="#vip-post" x="309" y="86"/><g transform="translate(8 15) scale(.9)"><use href="#vip-photographer"/></g><g transform="translate(391 7) scale(-.96 .96)"><use href="#vip-photographer"/></g><g transform="translate(361 35) scale(-.68 .68)"><use href="#vip-photographer"/></g><g class="vip-sparkles"><use class="vip-sparkle" href="#vip-flash" x="80" y="29"/><use class="vip-sparkle" href="#vip-flash" x="313" y="18"/><use class="vip-sparkle" href="#vip-flash" x="303" y="39" transform="translate(75 10) scale(.75)"/></g><g transform="translate(73 35)"><use class="vip-camera-flash vip-camera-left" href="#vip-camera-burst"/></g><g transform="translate(322 28)"><use class="vip-camera-flash vip-camera-right" href="#vip-camera-burst"/></g><g transform="translate(312 50) scale(.75)"><use class="vip-camera-flash vip-camera-small" href="#vip-camera-burst"/></g><g class="vip-gold-glints"><use href="#vip-flash" transform="translate(145 19) scale(.38)"/><use href="#vip-flash" transform="translate(280 40) scale(.38)"/><use href="#vip-flash" transform="translate(91 60) scale(.32)"/></g></svg></div>';
}

function firstOrderCard() {
  // No invoice or shipping method yet: preview the full journey, with every stage pending.
  const stages = shipmentProgress();
  const labels = ['Payment', 'Local ordering', 'Warehouse arrival', 'Quality control', 'China shipping', 'International shipping', 'Customer reception', 'Order completion'];
  const count = stages.length;
  return '<article class="first-order" aria-label="First order welcome"><header><div><p class="eyebrow">YOUR SOURCING JOURNEY</p><h2>Your private dashboard is ready</h2></div><span class="badge first-order-badge">Ready to start</span></header>' +
    '<section class="progress-panel" aria-label="Your order journey preview"><div class="stage-hero"><div class="hero-art">' + stageIllustration('LOCAL_ORDERING_COMPLETED') + '</div><div class="hero-copy"><span class="hero-kicker">READY TO GET STARTED</span><strong>Awaiting your first order</strong><p>Once you place your first order, follow its entire journey here.</p></div></div>' +
    '<div class="progress-heading"><div class="progress-steps" role="progressbar" aria-label="First order progress preview" aria-valuemin="0" aria-valuemax="' + count + '" aria-valuenow="0" aria-valuetext="0 of ' + count + ' stages completed">' + stages.map(() => '<span class="pending" aria-hidden="true"></span>').join('') + '</div><span class="progress-count">0 of ' + count + ' completed</span></div>' +
    '<ol class="shipment-progress" aria-label="Upcoming order stages">' + stages.map((stage, index) => '<li class="pending"><span class="stage-visual" aria-hidden="true">' + stageIllustration(stage.value) + '</span><span class="stage-label">' + escapeHtml(labels[index] ?? stage.label) + '<small>Pending first order</small></span><span class="progress-icon" aria-hidden="true"></span></li>').join('') + '</ol></section>' +
    '<div class="first-order-contact"><strong>Let’s start your sourcing journey.</strong><p>Send us your product requirements to get started.</p><a class="track-shipment" href="https://wa.me/8618059262730" target="_blank" rel="noopener noreferrer">Contact your sourcing team <span aria-hidden="true">↗</span></a><a class="first-order-rfq" href="https://www.sourcing.center/contact" target="_blank" rel="noopener noreferrer">Request a quote</a></div><p class="first-order-privacy">Private &amp; secure customer dashboard</p></article>';
}

function paymentReceiptEligible(shipment: Shipment) {
  return invoiceBalance(shipment)?.paid === true && typeof shipment.number === 'string' && shipment.number.length > 0 &&
    Number.isFinite(Number(shipment.total)) && Number(shipment.total) >= 0;
}

async function paymentReceipt(token: string, number: string) {
  const response = await fetch(getServerApiBaseUrl() + '/dropship-portal/paid-receipt', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, number }), cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) return new Response(null, { status: response.status === 404 ? 404 : 503, headers });
  const { invoice, org } = await response.json() as { invoice: import('@/lib/api').Invoice; org: import('@/lib/api').Organization };
  if (invoice?.status !== 'PAID' || invoice.number !== number || !org || invoice.organizationId !== org.id) {
    return new Response(null, { status: 404, headers });
  }
  // Use the identical document renderer as the SoloFlow Receipts module.
  const [{ renderToBuffer }, { buildPdfDocument }] = await Promise.all([
    import('@react-pdf/renderer'), import('@/lib/print-pdf/pdf-documents'),
  ]);
  const pdf = await renderToBuffer(buildPdfDocument({ type: 'receipts', invoice, org }, 'https://soloflow.practicalthings.store'));
  const filename = 'Payment-receipt-' + number.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 100) + '.pdf';
  return new Response(new Uint8Array(pdf), { headers: {
    ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="' + filename + '"',
  } });
}

function invoiceDownloadEligible(shipment: Shipment) {
  return typeof shipment.number === 'string' && shipment.number.trim().length > 0 && shipment.number.length <= 250;
}

async function invoiceDownload(token: string, number: string) {
  const response = await fetch(getServerApiBaseUrl() + '/dropship-portal/invoice-download', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, number }), cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) return new Response(null, { status: response.status === 404 ? 404 : 503, headers });
  const { invoice, org, officialToken } = await response.json() as { invoice: import('@/lib/api').Invoice; org: import('@/lib/api').Organization; officialToken?: string };
  if (!invoice || invoice.number !== number || !org || invoice.organizationId !== org.id) return new Response(null, { status: 404, headers });
  if (!officialToken || !/^p1_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(officialToken)) return new Response(null, { status: 503, headers });
  sanitizePortalInvoice(invoice, org);
  const [{ renderToBuffer }, { buildPdfDocument }] = await Promise.all([
    import('@react-pdf/renderer'), import('@/lib/print-pdf/pdf-documents'),
  ]);
  const buttonImages = await loadMobileInvoiceButtons();
  const pdf = await renderToBuffer(buildPdfDocument({ type: 'invoices', invoice, org }, 'https://soloflow.practicalthings.store', 5, buttonImages, publicInvoiceDownloadUrl(officialToken)));
  const filename = 'Invoice-' + number.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 100) + '.pdf';
  return new Response(new Uint8Array(pdf), { headers: {
    ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="' + filename + '"',
  } });
}

const wisePaymentUrl = 'https://wise.com/pay/me/ajmala214';
function portalPaymentEligible(invoice: { status?: string; total: unknown; amountPaid?: unknown }) {
  const total = Number(invoice.total), paid = Number(invoice.amountPaid);
  return ['SENT','VIEWED','PARTIAL','OVERDUE'].includes(invoice.status ?? '') &&
    invoice.amountPaid != null && Number.isFinite(total) && Number.isFinite(paid) && paid >= 0 &&
    Math.round(total * 100) > Math.round(paid * 100);
}
function kemCurrencyEligible(currency: string) {
  return ['USD','AED','EUR','USDT'].includes(currency.trim().toUpperCase());
}
async function invoicePayment(token: string, number: string, provider: 'wise' | 'kem') {
  const response = await fetch(getServerApiBaseUrl() + '/dropship-portal/invoice-download', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, number }), cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) return new Response(null, { status: response.status === 404 ? 404 : 503, headers });
  const { invoice, org, officialToken } = await response.json() as { invoice: import('@/lib/api').Invoice; org: import('@/lib/api').Organization; officialToken?: string };
  if (!invoice || invoice.number !== number || !org || invoice.organizationId !== org.id ||
      !showKemInvoiceButton(invoice) || !portalPaymentEligible(invoice) ||
      !officialToken || !/^p1_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(officialToken)) {
    return documentBody('<h1>Payment unavailable</h1><p>This invoice is not currently eligible for payment. Please contact your sourcing team.</p>', 404);
  }
  const destination = provider === 'wise' ? wisePaymentUrl :
    kemCurrencyEligible(invoice.currency) ? kemInvoiceCheckoutUrl(publicInvoiceDownloadUrl(officialToken)) : undefined;
  if (!destination) return documentBody('<h1>Payment unavailable</h1><p>Choose another payment method or contact your sourcing team.</p>', 404);
  return new Response(null, { status: 303, headers: { ...headers, Location: destination } });
}
function bankTransferButtons(shipment: Shipment) {
  const banks = [
    {
      id: 'mashreq', name: 'Mashreq Bank', logo: 'https://aloqabank.uz/upload/iblock/3a4/niwhlssiq4jfq1xfa6h44h1iens0fnll/mashreq_606.png',
      holder: process.env.PORTAL_MASHREQ_HOLDER, account: process.env.PORTAL_MASHREQ_ACCOUNT,
      iban: process.env.PORTAL_MASHREQ_IBAN, swift: process.env.PORTAL_MASHREQ_SWIFT,
      branch: undefined, routing: undefined, currency: undefined,
    },
    {
      id: 'boc', name: 'Bank of China', logo: 'data:image/png;base64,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',
      holder: process.env.PORTAL_BOC_HOLDER,
      account: process.env.PORTAL_BOC_ACCOUNT,
      iban: undefined,
      swift: process.env.PORTAL_BOC_SWIFT,
      branch: process.env.PORTAL_BOC_BRANCH,
      routing: process.env.PORTAL_BOC_CNY_ROUTING,
      currency: 'CNY',
    },
  ];
  return banks.map(bank => {
    if (!bank.holder?.trim() || !bank.account?.trim() || !bank.swift?.trim() ||
        (bank.id === 'mashreq' && !bank.iban?.trim())) return '';
    if (bank.id === 'mashreq') {
      const request = 'Please send me the Mashreq bank details for invoice ' + shipment.number;
      const whatsapp = 'https://wa.me/8618059262730?text=' + encodeURIComponent(request);
      return '<a class="wallet-receipt-button wallet-mashreq-button" href="' + escapeHtml(whatsapp) +
        '" target="_blank" rel="noopener noreferrer" aria-label="Request Mashreq bank details on WhatsApp">' +
        '<img src="' + bank.logo + '" alt="" width="19" height="19"><span>Mashreq Bank</span></a>';
    }
    const request = 'Please send me the Bank of China details for invoice ' + shipment.number;
    const whatsapp = 'https://wa.me/8618059262730?text=' + encodeURIComponent(request);
    return '<a class="wallet-receipt-button wallet-mashreq-button" href="' + escapeHtml(whatsapp) +
      '" target="_blank" rel="noopener noreferrer" aria-label="Request Bank of China RMB details on WhatsApp">' +
      '<img class="portal-boc-logo" src="' + bank.logo + '" alt="" width="19" height="19"><span>Bank of China (RMB)</span></a>';
  }).join('');
}

function portalPaymentButtons(shipment: Shipment, enabled: boolean) {
  const balance = invoiceBalance(shipment);
  if (!enabled || !balance || balance.paid || balance.cents <= 0 || shipment.status === 'PAID') return '';
  const number = escapeHtml(encodeURIComponent(shipment.number));
  const payable = portalPaymentEligible(shipment);
  const wiseArt = '<span>Pay with</span><span class="wallet-wise-art" role="img" aria-label="Wise"></span>';
  const kemArt = '<span class="wallet-kem-art" aria-hidden="true"></span><span>Pay with KEM</span>';
  const button = (provider: 'Wise' | 'Kem', art: string, active: boolean) => {
    const css = 'wallet-receipt-button wallet-' + provider.toLowerCase() + '-button';
    return active
      ? '<a class="' + css + '" href="?pay' + provider + '=' + number + '">' + art + '</a>'
      : '<span class="' + css + ' wallet-payment-disabled" aria-disabled="true">' + art + '</span>';
  };
  return button('Wise', wiseArt, payable) + button('Kem', kemArt, payable && kemCurrencyEligible(shipment.currency)) +
    (payable ? bankTransferButtons(shipment) : '') +
    (!payable ? '<p class="wallet-payment-note">Payment will be available once your invoice is issued.</p>' :
      !kemCurrencyEligible(shipment.currency) ? '<p class="wallet-payment-note">KEM is unavailable for this invoice currency.</p>' : '');
}
function walletState(shipment: Shipment) {
  const { stages, awaitingPayment } = portalProgress(shipment);
  const closed = shipment.status === 'CANCELLED' || shipment.status === 'VOID' || stages.every(stage => stage.state === 'completed');
  const shipped = !awaitingPayment && shipment.status !== 'CANCELLED' && shipment.status !== 'VOID' && (Boolean(shipment.shippedAt) || stages.some(stage => stage.state === 'completed' && ['SHIPPED_INTERNATIONAL', 'CUSTOMER_RECEIVED', 'ORDER_COMPLETED'].includes(stage.value)));
  return { active: !closed, shipped };
}

function historyState(row: ImportedShipment) {
  const status = (row.status ?? '').trim().toLowerCase();
  const closed = /^(delivered|received|completed|cancelled|canceled|void)(\b|$)/.test(status);
  return { active: !closed, shipped: /^(shipped|in transit|out for delivery|delivered|received|completed)(\b|$)/.test(status) };
}

function shipmentCard(shipment: Shipment, photos: string[], _imagesDeferred = false, index = 0, isDropshipper = false, paymentsEnabled = false) {
  const deliveryAddress = [shipment.endRecipientAddress, shipment.shipmentContact?.addressLine2,
    [shipment.shipmentContact?.city, shipment.shipmentContact?.region, shipment.shipmentContact?.postcode].filter(Boolean).join(' '),
    shipment.shipmentContact?.country || shipment.shippingToCountry].filter(Boolean).join('\n');
  const recipientSummary = isDropshipper ? '<div class="wallet-recipient" aria-label="End customer delivery details"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="10" r="2.6" stroke="currentColor" stroke-width="1.7"/></svg><div><span class="wallet-recipient-label">End customer</span><strong>' + escapeHtml(shipment.endRecipientName?.trim() || 'Not provided') + '</strong><p>' + escapeHtml(deliveryAddress.trim() || 'Delivery address not provided') + '</p></div></div>' : '';
  const balance = invoiceBalance(shipment);
  const currency = shipment.currency;
  const price = (amount: string) => money(amount, currency);
  const paymentBreakdown = (shipment.payments ?? []).map(payment => detail(paymentMethodLabel(payment.method), price(payment.amount))).join('');
  const productImages = shipment.items.map(item => imageUrl(item.imageUrl));
  const products = shipment.items.map((item, i) => {
    const image = productImages[i];
    const title = item.name || item.description || 'Product';
    // Always display the actual saved photo in its own product row.
    const photo = image
      ? '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(title) + '" width="48" height="48" loading="lazy" decoding="async" referrerpolicy="no-referrer">'
      : '<div class="photo" aria-hidden="true"></div>';
    return '<li>' + photo + '<div><strong>' + escapeHtml(title) + '</strong>' +
      (item.description?.trim() && item.description.trim() !== title.trim()
        ? '<small class="attributes">' + escapeHtml(item.description.trim()) + '</small>' : '') +
      '<small>' + escapeHtml(Number(item.quantity) + ' × ' + price(item.unitPrice)) + '</small></div>' +
      '<b>' + escapeHtml(price(item.amount)) + '</b></li>';
  }).join('');
  const tracking = shipment.internationalTrackingNumber || (shipment.shippingMethod === 'LOCAL' ? shipment.localTrackingNumber : null);
  const { inactive, awaitingPayment, status, stages } = portalProgress(shipment);
  const completed = stages.filter(stage => stage.state === 'completed').length;
  const allDone = completed === stages.length;
  const currentStage = stages.find(stage => stage.state === 'in-progress') ?? stages.find(stage => stage.state === 'pending') ?? stages[stages.length - 1];
  const checkmark = '<svg class="ios-check" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false"><path d="M4.1 8.1 6.8 10.8 12 5.4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const progress = inactive ? '' : '<section class="progress-panel" aria-label="Order progress"><div class="stage-hero'+(allDone?' all-done':'')+'"'+(!allDone?' aria-current="step"':'')+'><div class="hero-art">'+stageIllustration(currentStage.value)+'</div><div class="hero-copy"><span class="hero-kicker">'+(allDone?'ORDER COMPLETE':'CURRENT STAGE')+'</span><strong>'+escapeHtml(currentStage.label)+'</strong></div><span class="wallet-stage-status'+(allDone?' complete':'')+'" aria-hidden="true">'+(allDone?checkmark:'')+'</span></div><ol class="shipment-progress" aria-label="Order progress">'+stages.filter(stage=>allDone || stage!==currentStage).map(stage=>'<li class="'+stage.state+'"'+(stage.state==='in-progress'?' aria-current="step"':'')+'><span class="stage-visual" aria-hidden="true">'+stageIllustration(stage.value)+'</span><span class="stage-label">'+escapeHtml(stage.label)+'</span><span class="progress-icon" aria-hidden="true">'+(stage.state==='completed'?checkmark:'')+'</span></li>').join('')+'</ol></section>';
  const galleryId = 'wallet-qc-' + index;
  const packageId = 'wallet-package-' + index;
  const packageUrl=shipment.packagePhoto?.id && /^[a-z0-9]{20,40}$/.test(shipment.packagePhoto.id)?'?packagePhoto='+encodeURIComponent(shipment.packagePhoto.id):null;
  const shippingPanel = '<section id="'+packageId+'" class="wallet-stage-media" tabindex="-1"><h3>International shipping package</h3><p>Package weight: '+escapeHtml(shipment.shipmentWeightKg && Number(shipment.shipmentWeightKg)>0 ? shipment.shipmentWeightKg+' kg':'Not yet recorded')+'</p>'+(!inactive?'<p style="overflow-wrap:anywhere">International tracking number: <strong>'+escapeHtml(shipment.internationalTrackingNumber?.trim() || 'Not yet recorded')+'</strong></p>':'')+(packageUrl?'<a class="wallet-package-image" href="'+packageUrl+'" target="_blank" rel="noreferrer"><img src="'+packageUrl+'" alt="Packed order before international shipping" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>':'')+shipmentPhotos(photos)+(packageUrl||photos.length?'':'<p>Package photos will appear here when available.</p>')+'</section>';
  const qcCount = (shipment.qcPhotos ?? []).filter(photo => /^[a-z0-9]{20,40}$/.test(photo.id)).length;
  const compactProgress = inactive ? '' : '<section class="wallet-stage-overview" aria-label="Order stage summary"><div class="wallet-stage-heading"><strong>Order progress</strong><span>'+completed+' of '+stages.length+' completed</span></div><ol class="wallet-stage-segments" aria-label="Shipment stages" style="--stage-count:'+stages.length+'">'+stages.map(stage=>{
    const qc=stage.value==='QC_COMPLETED', shipping=stage.value==='SHIPPED_INTERNATIONAL';
    const target=qc?galleryId:shipping?packageId:'';
    const symbol=stage.state==='completed'?checkmark:qc?'<svg viewBox="0 0 24 24" fill="none"><circle cx="10" cy="10" r="6" stroke="currentColor" stroke-width="1.8"/><path d="m15 15 5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>':shipping?'<svg viewBox="0 0 24 24" fill="none"><path d="m3 12 18-8-6 16-3-7-9-1Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>':'<span class="wallet-stage-dot"></span>';
    return '<li class="'+stage.state+(target?' photo-stage':'')+'"'+(stage.state==='in-progress'?' aria-current="step"':'')+'><button type="button" class="wallet-glass-stage" data-stage-open="'+escapeHtml(target)+'" aria-label="'+escapeHtml(stage.label+(qc?' — view QC photos':shipping?' — view package details':' — view order details'))+'"><span class="wallet-stage-symbol" aria-hidden="true">'+symbol+'</span><span class="wallet-segment-label">'+escapeHtml(stage.label)+(qc?' ('+qcCount+')':'')+'</span><span class="wallet-stage-sr">'+escapeHtml(stage.state==='completed'?'Completed':stage.state==='in-progress'?'Current stage':'Pending')+'</span></button></li>';
  }).join('')+'</ol></section>';
  return '<article class="wallet-order"><header><div><p class="eyebrow">Invoice ' + escapeHtml(shipment.number) + '</p>' +
    '<h2>' + escapeHtml(shipment.partnerOrderNumber ? 'Order ' + shipment.partnerOrderNumber : shipment.number) + '</h2>' +
    (shipment.issueDate ? '<p class="wallet-date">Invoiced on ' + escapeHtml(shipment.issueDate.slice(0, 10)) + '</p>' : '') + '</div>' +
    '<span class="badge' + (awaitingPayment || shipment.awaiting || inactive ? ' awaiting' : '') + '">' + escapeHtml(status) + '</span></header>' +
    (balance ? '<div class="wallet-invoice-payment '+(balance.paid?'paid':'unpaid')+'"><span>'+(balance.paid?'Paid in full':balance.cents===0?'Awaiting payment confirmation':Number(shipment.amountPaid)>0?'Partially paid':'Awaiting payment')+'</span><strong>'+escapeHtml(balance.paid?'Paid':balance.cents===0?'Not confirmed':price((balance.cents/100).toFixed(2))+' due')+'</strong></div>' : '') +
    compactProgress + recipientSummary +
    '<details class="wallet-details wallet-invoice-details" data-order="' + escapeHtml('invoice:' + shipment.number) + '"' + (index === 0 ? ' open' : '') + '><summary><span>Invoice details</span><span class="wallet-chevron" aria-hidden="true"></span></summary><dl class="details" id="wallet-invoice-' + index + '">' + detail('Recipient', shipment.endRecipientName || 'Not provided') +
    detail('Delivery address', [shipment.endRecipientAddress, shipment.shipmentContact?.addressLine2,
      [shipment.shipmentContact?.city, shipment.shipmentContact?.region, shipment.shipmentContact?.postcode].filter(Boolean).join(' '),
      shipment.shipmentContact?.country].filter(Boolean).join('\n')) + detail('Destination', shipment.shippingToCountry) +
    detail('Carrier', shipment.shipmentCarrier) + detail('Tracking number', tracking || 'Not yet available') +
    detail('Carrier status', shipment.staffTrackingStatus || null) +
    detail('Shipment weight', shipment.shipmentWeightKg != null ? shipment.shipmentWeightKg + ' kg' : null) + detail('Invoice date', shipment.issueDate ? shipment.issueDate.slice(0, 10) : null) + '</dl><ul aria-label="Products">' + products + '</ul>' +
    '<dl class="totals">' + detail('Products', price(shipment.subtotal)) + detail('Shipping', price(shipment.shipping)) +
    (Number(shipment.discount) > 0 ? detail('Discount', price(shipment.discount)) : '') +
    (Number(shipment.taxAmount) > 0 ? detail('Tax', price(shipment.taxAmount)) : '') +
    detail('Total', price(shipment.total)) + (balance ? detail('Amount paid', price(shipment.amountPaid!)) + paymentBreakdown + detail('Outstanding', price((balance.cents/100).toFixed(2))) : '') + '</dl></details>' +
    (invoiceDownloadEligible(shipment) ? '<div class="wallet-receipt">' +
      (paymentReceiptEligible(shipment) ? '<a class="wallet-receipt-button" href="?receipt=' + escapeHtml(encodeURIComponent(shipment.number)) + '"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Download receipt</span><small>PDF</small></a>' : '') +
      '<a class="wallet-receipt-button wallet-invoice-button" href="?invoice=' + escapeHtml(encodeURIComponent(shipment.number)) + '"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v5h4M10 12h5m-5 4h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Download invoice</span><small>PDF</small></a>' + portalPaymentButtons(shipment, paymentsEnabled) + '</div>' : '') +
    (!shipment.qcApprovalState ? '<section id="'+galleryId+'" class="wallet-stage-media wallet-visible-qc" tabindex="-1">'+(qcCount?qcPhotoGallery(shipment.qcPhotos):'<h3>QC photos (0)</h3><p>No QC photos uploaded yet.</p>')+'</section>' : '') +
    (packageUrl?shippingPanel:'') +
    '<details class="wallet-details wallet-order-details" data-order="' + escapeHtml(shipment.number) + '"><summary><span>Order details</span><span class="wallet-order-prompt">View journey &amp; shipment updates</span><span class="wallet-chevron" aria-hidden="true"></span></summary>' +
    progress + (tracking && !inactive ? '<div class="wallet-tracking">' + trackShipmentButton() + '<button type="button" class="wallet-copy" data-copy="' + escapeHtml(tracking) + '">Copy tracking no.</button></div>' : '') + (packageUrl?'':shippingPanel) + '</details>' +
    (shipment.qcApprovalState ? '<div id="'+galleryId+'" tabindex="-1">'+qcApprovalCard(shipment)+'</div>' : '') + '</article>';
}

type Stock = { name: string; sku: string | null; imageUrl: string | null; allocated: string; shipped: string; remaining: string };

function inventory(rows: Stock[]) {
  if (!rows.length) return '';
  return '<section class="inventory" aria-label="Partner stock"><h2>Your stock</h2><ul>' + rows.map((row) => {
    const image = imageUrl(row.imageUrl);
    const thumb = image ? '<img src="' + escapeHtml(image) + '" alt="" width="48" height="48" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '<div class="photo" aria-hidden="true"></div>';
    return '<li>' + thumb + '<div><strong>' + escapeHtml(row.name) + '</strong>' +
      (row.sku ? '<small>' + escapeHtml(row.sku) + '</small>' : '') + '</div><dl class="totals">' +
      detail('Allocated', row.allocated) + detail('Shipped', row.shipped) + detail('In stock', row.remaining) + '</dl></li>';
  }).join('') + '</ul></section>';
}

type ImportedShipment = { order: string; tracking: string; recipient: string; carrier: string; origin: string; destination: string; postcode: string; status?: string };

function importedHistory(rows: ImportedShipment[], view: 'list' | 'grid', photos: string[][]) {
  if (!rows.length) return '';
  return '<section aria-label="Imported shipment history"><h2>Imported shipment history</h2><div class="shipments ' + view + '">' +
    rows.map((row, index) => '<article><header><h2>' + escapeHtml(row.order ? 'Order ' + row.order : 'Shipment') +
      '</h2><span class="badge">' + escapeHtml(row.status && row.status !== 'Unknown' ? row.status : validTracking(row.tracking) ? 'Tracking recorded' : 'Tracking pending') + '</span></header>' +
      '<dl class="details">' + detail('Recipient', row.recipient) + detail('Origin', row.origin) +
      detail('Destination', row.destination) + detail('Postcode', row.postcode) + detail('Carrier', row.carrier) +
      detail('Tracking number', validTracking(row.tracking) ? row.tracking : 'Pending') + '</dl>' + (validTracking(row.tracking) ? trackShipmentButton() : '') + shipmentPhotos(photos[index] ?? []) + '</article>').join('') + '</div></section>';
}

const sourcingOrigin = 'https://sourcing.center';

type SourceCustomer = { id: string; number: string | null; prefix: string | null; sourcingEnabled?: boolean };

function hasStaffIntegration(customer: SourceCustomer | undefined) {
  return Boolean(process.env.PARTNER_SHIPMENT_PHOTO_KEY && customer?.number &&
    (customer.sourcingEnabled || customer.id === process.env.PARTNER_SHIPMENT_PHOTO_CUSTOMER_ID));
}

function validTracking(value: string | null | undefined) {
  const clean = (value ?? '').trim().toUpperCase();
  return clean && !/^(WAITING.*|PENDING|UNKNOWN|N\/?A|NONE|-)$/i.test(clean) ? clean : '';
}
function normalizedOrder(value: string | null | undefined) {
  return (value ?? '').trim().replace(/^#+\s*/, '').toUpperCase();
}
function sameOrder(a: Pick<ImportedShipment, 'order' | 'tracking'>, b: Pick<ImportedShipment, 'order' | 'tracking'>) {
  const first = validTracking(a.tracking);
  const second = validTracking(b.tracking);
  if (first && second && first === second) return true;
  const order = normalizedOrder(a.order);
  return Boolean(order && order === normalizedOrder(b.order) && (!first || !second));
}
function invoiceReference(shipment: Shipment) {
  return { order: shipment.partnerOrderNumber || shipment.number, tracking: shipment.internationalTrackingNumber || shipment.localTrackingNumber || '' };
}

async function loadLiveStaffOrders(customer: SourceCustomer | undefined): Promise<ImportedShipment[] | null> {
  const key = process.env.PARTNER_SHIPMENT_PHOTO_KEY;
  const customerId = process.env.PARTNER_SHIPMENT_PHOTO_CUSTOMER_ID;
  if (!key || !customer?.number || (!customer.sourcingEnabled && customer.id !== customerId)) return [];
  try {
    const response = await fetch(sourcingOrigin + '/api/partner-shipment-orders', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ number: customer.number, prefix: customer.prefix ?? '' }),
    });
    if (!response.ok) return null;
    const { shipments } = await response.json();
    if (!Array.isArray(shipments)) return null;
    const fields = ['order', 'tracking', 'recipient', 'carrier', 'origin', 'destination', 'postcode', 'status'] as const;
    return shipments.filter((row: unknown): row is ImportedShipment => Boolean(row && typeof row === 'object' &&
      fields.every((field) => typeof (row as Record<string, unknown>)[field] === 'string')));
  } catch {
    return null;
  }
}

function mergeStaffOrders(invoices: Shipment[], imported: ImportedShipment[], live: ImportedShipment[]) {
  const unmatched = imported.filter(row => !invoices.some(invoice => sameOrder(invoiceReference(invoice), row)));
  const history: ImportedShipment[] = [];
  for (const row of live) {
    const invoice = invoices.find(invoice => sameOrder(invoiceReference(invoice), row));
    if (invoice) {
      if (row.status && row.status !== 'Unknown') invoice.staffTrackingStatus = row.status;
      if (!validTracking(invoiceReference(invoice).tracking) && validTracking(row.tracking)) {
        if (invoice.shippingMethod === 'LOCAL') invoice.localTrackingNumber = row.tracking;
        else invoice.internationalTrackingNumber = row.tracking;
      }
      if (!invoice.shipmentCarrier && row.carrier) invoice.shipmentCarrier = row.carrier;
      continue;
    }
    let index = unmatched.findIndex(previous => sameOrder(previous, row));
    // If a single matching order was imported with a corrected tracking code,
    // treat the live staff record as the current source rather than duplicating it.
    if (index < 0 && normalizedOrder(row.order)) {
      const matches = unmatched.map((previous, i) => ({ previous, i })).filter(({ previous }) => normalizedOrder(previous.order) === normalizedOrder(row.order));
      const liveMatches = live.filter(candidate => normalizedOrder(candidate.order) === normalizedOrder(row.order));
      if (matches.length === 1 && liveMatches.length === 1) index = matches[0].i;
    }
    const previous = index >= 0 ? unmatched.splice(index, 1)[0] : undefined;
    history.push(previous ? { ...previous, ...Object.fromEntries(Object.entries(row).filter(([, value]) => value !== '')) } : row);
  }
  return [...history, ...unmatched];
}

async function loadShipmentPhotos(customer: SourceCustomer | undefined, rows: Pick<ImportedShipment, 'order' | 'tracking'>[]): Promise<string[][]> {
  const key = process.env.PARTNER_SHIPMENT_PHOTO_KEY;
  const customerId = process.env.PARTNER_SHIPMENT_PHOTO_CUSTOMER_ID;
  if (!key || !customer?.number || !rows.length || (!customer.sourcingEnabled && customer.id !== customerId)) return [];
  try {
    const response = await fetch(sourcingOrigin + '/api/partner-shipment-photos', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ number: customer.number, prefix: customer.prefix ?? '', orders: rows.map(({ order, tracking }) => ({ order, tracking })) }),
    });
    if (!response.ok) return [];
    const { photos } = await response.json();
    return Array.isArray(photos) ? photos.map((group: unknown) => Array.isArray(group) ? group.filter((value): value is string =>
      typeof value === 'string' && /^\/api\/partner-shipment-photos\/[a-z0-9-]+\/[a-z0-9-]+\?expires=\d{10}&signature=[A-Za-z0-9_-]{43}$/.test(value)) : []) : [];
  } catch {
    return [];
  }
}

function qcApprovalCard(shipment: Shipment) {
  const state = shipment.qcApprovalState;
  const pending = state==='PENDING' && shipment.fulfillmentStatus==='QC_COMPLETED' && invoiceBalance(shipment)?.paid === true && !!shipment.qcPhotos?.length && /^[0-9a-f-]{36}$/.test(shipment.qcApprovalRevision||'');
  const title = state==='APPROVED'?'QC approved':state==='ISSUE'?'Issue reported · shipment on hold':pending?'Awaiting QC approval':'QC approval pending';
  return '<section class="qc-approval" aria-label="Customer quality check approval"><div class="qc-approval-heading"><strong>'+escapeHtml(shipment.number)+'</strong><span class="qc-state '+(state==='APPROVED'?'approved':'')+'">'+escapeHtml(title)+'</span></div>'+
    (pending?'<p>Our team has inspected your products. Please review them before shipment.</p>':'')+
    qcPhotoGallery(shipment.qcPhotos)+
    (state==='ISSUE'&&shipment.qcApprovalReason?'<p class="qc-issue-reason">'+escapeHtml(shipment.qcApprovalReason)+'</p>':'')+
    (pending?'<div class="qc-decision" data-number="'+escapeHtml(shipment.number)+'" data-revision="'+escapeHtml(shipment.qcApprovalRevision)+'"><button type="button" class="qc-approve" data-qc="APPROVED">✓ Approve &amp; proceed to shipment</button><details class="qc-report"><summary>Report an issue</summary><label>Describe the issue<textarea maxlength="1000" rows="3" placeholder="Wrong colour, damage, incorrect size…"></textarea></label><button type="button" class="qc-issue" data-qc="ISSUE">Submit issue</button></details><p class="qc-feedback" role="status"></p></div>':'')+'</section>';
}
function qcPhotoGallery(photos: Shipment['qcPhotos']) {
  const valid = (photos ?? []).filter(photo => /^[a-z0-9]{20,40}$/.test(photo.id));
  if (!valid.length) return '';
  return '<section class="qc-gallery" aria-label="QC photos"><h3>QC photos (' + valid.length + ')</h3><div class="shipment-photos">' +
    valid.map((photo, index) => {
      const url = '?qcPhoto=' + encodeURIComponent(photo.id);
      return '<a href="' + url + '" target="_blank" rel="noreferrer"><img src="' + url + '" alt="QC photo ' + (index+1) +
        '" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>';
    }).join('') + '</div></section>';
}

function shipmentPhotos(paths: string[]) {
  if (!paths.length) return '';
  return '<div class="shipment-photos" aria-label="Shipment photos">' + paths.map((path, index) => {
    const url = escapeHtml(sourcingOrigin + path);
    return '<a href="' + url + '" target="_blank" rel="noreferrer"><img src="' + url + '" alt="Shipment photo ' +
      (index + 1) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>';
  }).join('') + '</div>';
}

type CustomerUpdatesPage = { unreadCount?:number; readThrough?:string|null; updates: {id:string;title:string;message:string;pinned:boolean;createdAt:string;attachments:{id:string;name:string;mime:string}[]}[];hasMore:boolean };
function renderPrivateUpdates(data:CustomerUpdatesPage|null,page:number,view:string,filter:string){
  if(!data||!Array.isArray(data.updates)||(!data.updates.length&&page===1))return '';
  const entry=(u:CustomerUpdatesPage['updates'][number])=>{
    const date=new Date(u.createdAt);const timestamp=Number.isFinite(date.getTime())?date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Shanghai'})+' · '+date.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'})+' GMT+8':'';
    const attachments=(u.attachments??[]).filter(f=>/^[a-z0-9]{20,40}$/.test(f.id)).map(f=>{
      const href='?updateAttachment='+encodeURIComponent(f.id);
      return f.mime==='image/jpeg'||f.mime==='image/png'?'<a class="private-update-photo" href="'+href+'" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="'+href+'" alt="'+escapeHtml(f.name)+'"></a>':'<a class="private-update-file" href="'+href+'" download>Download '+escapeHtml(f.name)+'</a>';
    }).join('');
    return '<article class="private-update-item"><div class="private-update-meta">'+escapeHtml(timestamp)+(u.pinned?' · Pinned':'')+'</div>'+(u.title?'<h3>'+escapeHtml(u.title)+'</h3>':'')+'<p>'+escapeHtml(u.message)+'</p>'+(attachments?'<div class="private-update-attachments">'+attachments+'</div>':'')+'</article>';
  };
  const link=(p:number)=>'?view='+encodeURIComponent(view)+(filter?'&amp;orders='+encodeURIComponent(filter):'')+'&amp;updatesPage='+p+'#private-updates';
  const paging=(page>1?'<a href="'+link(page-1)+'">Previous updates</a>':'')+(data.hasMore?'<a href="'+link(page+1)+'">Older updates</a>':'');
  const unread=Number.isSafeInteger(data.unreadCount)&&Number(data.unreadCount)>0?Number(data.unreadCount):0;
  const through=typeof data.readThrough==='string'&&Number.isFinite(Date.parse(data.readThrough))?new Date(data.readThrough).toISOString():'';
  const badge=through?'<span class="private-update-unread" data-count="'+unread+'" role="status" aria-live="polite" aria-label="'+unread+' unread updates"'+(unread?'':' hidden')+'>'+(unread>99?'99+':String(unread))+'</span>':'';
  const latest = data.updates.reduce<CustomerUpdatesPage['updates'][number] | undefined>(
    (newest, update) => !newest || update.createdAt > newest.createdAt ? update : newest,
    undefined,
  );
  const preview = latest && page === 1
    ? '<span class="private-updates-preview">'+escapeHtml(latest.message.trim() || latest.title)+'</span>'
    : '';
  return '<section class="private-updates" id="private-updates" aria-label="Updates from Sourcing.center Customer Relations">'+
    '<details class="wallet-details private-updates-panel" data-order="customer-private-updates-panel"'+
    (through?' data-read-through="'+through+'"':'')+(page>1?' open':'')+'>'+
    '<summary><img class="private-updates-logo" src="'+sevenColorMark+'" width="24" height="24" alt="">'+
    '<span class="private-updates-summary-copy"><span class="private-updates-heading">Updates from Sourcing.center Customer Relations</span>'+
    preview+'</span>'+badge+'<i class="wallet-chevron" aria-hidden="true"></i></summary>'+
    '<div class="private-updates-content">'+data.updates.map(entry).join('')+
    (paging?'<nav class="private-update-pages" aria-label="Update history">'+paging+'</nav>':'')+
    '</div></details></section>';
}

const styles = `
.vip-welcome .dropship-partner-line{order:1;width:100%;display:flex;justify-content:center;margin:3px 0 1px}.dropship-partner-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border:1px solid #c6d9f5;border-radius:999px;background:linear-gradient(135deg,#f1f7ff,#dceaff);color:#28568b;font-size:11px;line-height:1.2;font-weight:750;letter-spacing:.15px;box-shadow:0 2px 8px #244d7910}.dropship-partner-badge svg{width:15px;height:15px;flex:none}

.qc-approval{margin:12px 0;padding:14px;border:1px solid #e0dfe3;border-radius:16px;background:#fff;box-shadow:0 2px 8px #2221}.qc-approval-heading{display:grid;justify-items:center;gap:5px}.qc-state{background:#fff2dc;color:#925309;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:700}.qc-state.approved{background:#e2f6e9;color:#166534}.qc-approval p{font-size:12px;margin:8px 0;color:#635a60}.qc-approval .shipment-photos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.qc-approval .shipment-photos a{display:block;aspect-ratio:1;border-radius:10px;overflow:hidden;background:#f2f2f4}.qc-approval .shipment-photos img{width:100%;height:100%;object-fit:cover}.qc-decision{display:grid;gap:8px;margin-top:12px}.qc-decision button,.qc-report summary{display:block;width:100%;border-radius:999px;padding:10px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;text-align:center}.qc-approve{background:#087e37;color:white;border:1px solid #087e37}.qc-issue,.qc-report summary{border:1px solid #d02b47;color:#b21c37;background:#fff}.qc-decision button:disabled{opacity:.6;cursor:wait}.qc-report textarea{display:block;width:100%;margin:5px 0 9px;padding:10px;border:1px solid #ccc;border-radius:10px;font:inherit;resize:vertical}.qc-report label{display:block;margin-top:8px;font-size:12px}.qc-issue-reason{white-space:pre-wrap;overflow-wrap:anywhere}

.qc-gallery{margin-top:16px}.qc-gallery h3{margin:0 0 6px;font-size:14px;font-weight:750;color:#774356}
.track-shipment{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:#8e1744;border:1px solid #8e1744;color:#fff;border-radius:12px;padding:10px 16px;font-weight:700;text-decoration:none;line-height:1.4;margin-top:16px;min-height:44px}.track-shipment:hover{background:#701237}.track-shipment:focus-visible{outline:3px solid #d894ae;outline-offset:3px}.top .track-shipment{margin-top:8px}
*{box-sizing:border-box}body{margin:0;background:#f7f6f5;color:#251b21;font:15px/1.5 system-ui,sans-serif}
/* Subtle, non-interactive Sourcing Center watermark across the customer shipment portal. */
body::after{content:"";position:fixed;inset:0;z-index:9999;pointer-events:none;user-select:none;background-repeat:repeat;background-size:360px 190px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='360' height='190' viewBox='0 0 360 190'%3E%3Ctext x='180' y='95' transform='rotate(-30 180 95)' text-anchor='middle' font-family='Arial,sans-serif' font-size='21' font-weight='600' fill='%23251b21' fill-opacity='.17'%3Ewww.sourcing.center%3C/text%3E%3C/svg%3E")}
@media(max-width:600px){body::after{background-size:280px 150px}}
main{max-width:1150px;margin:auto;padding:clamp(16px,4vw,48px)}.top,article header{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap}
h1,h2,p,dl,dd{margin:0}h1{font-size:clamp(28px,6vw,45px);letter-spacing:-.04em;line-height:1.12}h2{font-size:19px;overflow-wrap:anywhere}
.eyebrow{color:#774356;font-size:12px;font-weight:700;margin-bottom:5px}.partner{color:#695c63;margin-top:6px}nav{display:flex;gap:8px;flex-wrap:wrap}
nav a{color:#781538;border:1px solid #e6d7dd;background:#fff;border-radius:999px;padding:8px 14px;text-decoration:none;font-weight:600}
.portal-brand{display:block;width:min(100%,310px);height:auto;margin:0 auto 24px;border-radius:0;background:transparent}
.top>div{min-width:0;max-width:100%}
.partner-name{position:relative;display:inline-block;max-width:100%;overflow-wrap:anywhere;vertical-align:middle;line-height:1.2;padding:.12em .25em .16em;margin:.12em 0;color:#c62835;font-weight:700;letter-spacing:-.025em;background:transparent}
.partner-name-letters{display:inline-block;color:#c62835;overflow-wrap:anywhere;max-width:100%}
@supports ((-webkit-background-clip:text) or (background-clip:text)){.partner-name-letters{background-image:linear-gradient(110deg,transparent 38%,#ffffff15 43%,#ffffff99 49%,#ffffff15 55%,transparent 60%),linear-gradient(180deg,#c62835 0%,#d94750 22%,#c62835 48%,#ba2431 57%,#c62835 100%);background-size:270% 100%,100% 100%;background-position:100% 0,0 0;background-repeat:no-repeat;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;-webkit-text-stroke:.2px #ad2731;filter:drop-shadow(0 1px 0 #ffffff) drop-shadow(0 2px 2px #33333320)}}
.customer-id{margin-top:10px;color:#695c63;font-size:14px}.customer-id strong{color:#781538}
@media(prefers-reduced-motion:no-preference){.partner-name{animation:welcome-name .8s cubic-bezier(.2,.75,.25,1.15) both}.partner-name-letters{animation:welcome-glint 7.5s .6s linear infinite}}
@keyframes welcome-name{from{opacity:0;transform:translateY(12px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes welcome-glint{0%{background-position:100% 0,0 0}78%,100%{background-position:0 0,0 0}}
@media(prefers-reduced-transparency:reduce){.partner-name-letters{background:none;color:#c62835;-webkit-text-fill-color:currentColor;-webkit-text-stroke:0;filter:none;animation:none}}
@media(forced-colors:active){.partner-name-letters{background:none;color:CanvasText;-webkit-text-fill-color:CanvasText;-webkit-text-stroke:0;filter:none;animation:none}}
.attributes{white-space:pre-line;overflow-wrap:anywhere}.badge.awaiting{color:#795310;background:#fff1d5}
.shipment-progress{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 9px;padding:8px;margin:0 0 10px;border:1px solid #eadfe5;border-radius:9px;list-style:none;background:#faf8f9}.shipment-progress li{display:flex;align-items:flex-start;gap:5px;padding:0;border:0;min-width:0;font-size:11px;line-height:1.3;color:#77808d}.shipment-progress li span:last-child{min-width:0;overflow-wrap:anywhere}.shipment-progress li.completed{color:#18764b;font-weight:650}.shipment-progress li.in-progress{color:#b41649;font-weight:700}.progress-icon{width:13px;height:13px;border-radius:50%;border:1.5px solid #c8cbd0;display:grid;place-items:center;flex:none;font-size:9px;line-height:1;box-sizing:border-box}.completed .progress-icon{color:white;background:#198754;border-color:#198754}.in-progress .progress-icon{border:2px solid #f7c3d5;border-top-color:#e40046;animation:progress-spin .9s linear infinite}@keyframes progress-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.in-progress .progress-icon{animation:none}}
.progress-panel{padding:9px;border:1px solid #ecdce3;border-radius:12px;background:linear-gradient(145deg,#fff,#fbf6f8);margin-bottom:10px}.progress-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:#695c63;line-height:1.3}.progress-heading strong{font-size:12px;color:#781538}.progress-track{display:flex;gap:3px;margin:7px 0;height:4px}.progress-track span{flex:1;border-radius:9px;background:#e6dfe3}.progress-track .completed{background:#24a36e}.progress-track .in-progress{background:linear-gradient(90deg,#8e1744,#e75180)}.progress-panel .shipment-progress{padding:0;margin:0;border:0;background:none;gap:4px}.progress-panel .shipment-progress li{align-items:center;padding:4px 5px;border:1px solid #eae5e8;border-radius:7px;background:#fff;color:#69636c;min-height:25px}.progress-panel .shipment-progress li.completed{background:#edf9f2;border-color:#d9efe3;color:#176145}.progress-panel .shipment-progress li.in-progress{background:#fcebf2;border-color:#ecc0d2;color:#8e1744;box-shadow:inset 2px 0 #b41649}.progress-panel .progress-icon{width:14px;height:14px}.progress-panel .pending .progress-icon{border-color:#ada4ab}
nav a[aria-current=true]{background:#8e1744;color:#fff}.shipments{display:grid;gap:14px;margin:22px 0}.grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))}
article,.empty,.inventory{background:#fff;border:1px solid #ece4e7;border-radius:18px;padding:clamp(14px,3vw,24px);min-width:0}article header{margin-bottom:16px}.badge{font-size:12px;font-weight:700;color:#176145;background:#e7f6ed;border-radius:999px;padding:5px 10px}
.details{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:10px 16px}dt,small{color:#695c63;font-size:12px}dd{overflow-wrap:anywhere;white-space:pre-line;font-weight:600}
ul{padding:0;margin:16px 0;list-style:none;border-top:1px solid #efe9eb}li{display:grid;grid-template-columns:48px minmax(0,1fr) auto;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid #efe9eb}li strong{overflow-wrap:anywhere}small{display:block}
img,.photo{width:48px;height:48px;object-fit:cover;border-radius:8px;background:#f4edf0}.totals{display:flex;flex-wrap:wrap;gap:8px 20px}.totals div:last-child dd{color:#8e1744}.pagination{margin-top:16px}.inventory{margin-top:20px}.inventory ul{margin-bottom:0}.inventory li{grid-template-columns:48px minmax(0,1fr) minmax(90px,auto)}.inventory .totals{gap:5px 12px}.inventory li:last-child{border-bottom:0}.shipment-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(90px,1fr));gap:8px;margin-top:16px}.shipment-photos img{width:100%;height:100px;object-fit:cover}
@media(max-width:600px){main{padding:10px}.portal-brand{width:min(100%,220px);margin-bottom:14px}h1{font-size:24px}h2{font-size:15px}.partner{font-size:12px}.top,article header{gap:6px}.shipments{gap:8px;margin:12px 0}article,.empty,.inventory{padding:10px;border-radius:12px}article header{margin-bottom:8px}.badge{font-size:10px;padding:4px 7px}.eyebrow{font-size:10px;margin-bottom:2px}.details{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 10px}dt,small{font-size:10px}dd{font-size:12px}article ul{margin:8px 0}article ul li{grid-template-columns:36px minmax(0,1fr) auto;gap:7px;padding:6px 0;font-size:12px}article ul img,article ul .photo{width:36px;height:36px;border-radius:6px}.totals{gap:6px 12px}.shipment-photos{margin-top:8px;gap:5px}.shipment-photos img{height:75px}nav a{padding:6px 10px;font-size:11px}}
.shipments article{box-shadow:0 3px 16px #40112b08}.shipments article header{border-bottom:1px solid #f1e7ec;padding-bottom:9px}.shipments article .totals{background:#faf6f8;border-radius:8px;padding:8px 10px}.shipments article .totals div:last-child{margin-left:auto}.shipments article .totals div:last-child dd{font-size:1.15em;font-weight:750}
/* Liquid glass: luminous edge reflections over a neutral silver-white wallpaper. */
body{min-height:100vh;background:#efefef;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;isolation:isolate}
body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(ellipse at 4% 14%,#fff 0%,transparent 45%),radial-gradient(ellipse at 92% 22%,#dadada 0%,transparent 48%),radial-gradient(ellipse at 12% 58%,#e4e4e4 0%,transparent 48%),radial-gradient(ellipse at 90% 90%,#fff 0%,transparent 49%),linear-gradient(135deg,#fafafa 0%,#e9e9e9 35%,#dedede 63%,#f8f8f8 100%)}
article,.empty,.inventory{position:relative;background:linear-gradient(145deg,#ffffff9c 0%,#ffffff42 48%,#ffffff73 100%);border:1px solid #ffffffe6;border-radius:24px;box-shadow:0 14px 36px #39305522,0 2px 5px #39305512,inset 0 2px 1px #fff,inset 0 -2px 3px #ffffff88,inset 2px 0 4px #ffffff80;-webkit-backdrop-filter:blur(28px) saturate(175%);backdrop-filter:blur(28px) saturate(175%)}
article::before,.inventory::before,.empty::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(118deg,#ffffff80 0%,#ffffff0c 24%,transparent 44%,#ffffff30 76%,transparent 92%);box-shadow:inset 0 0 0 1px #ffffff65;z-index:-1}
.shipments article{box-shadow:0 14px 36px #39305522,0 2px 5px #39305512,inset 0 2px 1px #fff,inset 0 -2px 3px #ffffff88,inset 2px 0 4px #ffffff80}.shipments article header{border-color:#6a416224}
.progress-panel{background:linear-gradient(155deg,#ffffffad,#ffffff38);border:1px solid #ffffffef;border-radius:16px;box-shadow:0 5px 13px #593e6a14,inset 0 2px 1px #ffffffee,inset 0 -2px 3px #ffffff65}.progress-track{height:5px}.progress-track span{background:#bdb2cf76;box-shadow:inset 0 1px 2px #38263a29}.progress-track .completed{background:linear-gradient(180deg,#95efd0 0%,#3eb88e 42%,#188654 100%);box-shadow:inset 0 1px 0 #ffffffc0,0 1px 3px #16865430}.progress-track .in-progress{background:linear-gradient(180deg,#fbb2d1,#bc3872 65%,#8e1744);box-shadow:0 0 6px #c9447960,inset 0 1px 0 #ffffffb0}
.progress-panel .shipment-progress li{border:1px solid #ffffffe6;background:linear-gradient(170deg,#ffffffb3 0%,#ffffff38 52%,#ffffff78 100%);border-radius:10px;box-shadow:0 2px 5px #4b234615,inset 0 1px 1px #fff,inset 0 -1px 2px #ffffff88}.progress-panel .shipment-progress li.completed{background:linear-gradient(165deg,#f1fff8d9,#a7e8d18c 55%,#e0f9e9ab);border-color:#ffffffe6;color:#125a3c}.progress-panel .shipment-progress li.in-progress{background:linear-gradient(165deg,#fff1faca,#ed9fbc8c 55%,#ffd8e8c2);border-color:#fff;color:#781238;box-shadow:0 3px 8px #a8215440,inset 0 2px 1px #fff,inset 0 -1px 3px #ffffffb3}.completed .progress-icon{background:linear-gradient(180deg,#8becbd,#37ad7d 42%,#147a4c);border-color:#298f61;box-shadow:0 1px 3px #157a3440,inset 0 1px 0 #ffffff90}
.badge{background:linear-gradient(165deg,#ffffffdd,#bdebd5aa 57%,#e5ffefbb);box-shadow:0 2px 5px #24674214,inset 0 1px 1px #fff;border:1px solid #ffffffed}.badge.awaiting{background:linear-gradient(165deg,#fffdf6e8,#f5d7a4aa,#fff4d3cc)}.shipments article .totals{background:linear-gradient(155deg,#ffffffa8,#ffffff35);border:1px solid #fff;box-shadow:0 2px 8px #593e6a13,inset 0 2px 1px #fff,inset 0 -1px 2px #ffffff88;border-radius:13px}
nav a{background:linear-gradient(165deg,#ffffffdb,#ffffff42 57%,#ffffff99);border-color:#fff;box-shadow:0 4px 12px #4f243a1b,inset 0 2px 1px #fff,inset 0 -1px 2px #ffffff99;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}nav a[aria-current=true],.track-shipment{background:linear-gradient(170deg,#c65d88 0%,#a32b59 42%,#80163e 55%,#91204c 100%);border-color:#ab4b70;box-shadow:0 5px 12px #8e17443d,inset 0 2px 1px #ffffff9c,inset 0 -2px 2px #3e061b38}.track-shipment{border-radius:999px}.track-shipment:hover{background:linear-gradient(170deg,#b64c77,#751136)}
@media(max-width:600px){article,.empty,.inventory{border-radius:19px}.progress-panel{border-radius:14px}}
.loading-details{color:#695c63;font-size:12px;margin:6px 0}.loading-details a{color:#781538}
/* Defer offscreen cards until needed; all order records remain in the document. */
@supports (content-visibility:auto){.shipments.list article:not(:first-child){content-visibility:auto;contain-intrinsic-size:auto 300px}}
@media(max-width:600px){article,.empty,.inventory{-webkit-backdrop-filter:blur(12px) saturate(135%);backdrop-filter:blur(12px) saturate(135%)}nav a{-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}}
.progress-panel .completed .progress-icon{width:16px;height:16px;border:0;background:linear-gradient(165deg,#34c759,#249d46);color:#fff;box-shadow:inset 0 1px 1px #ffffff70,0 1px 2px #166b3633}.ios-check{width:14px;height:14px;display:block}
.progress-panel .shipment-progress li{gap:8px;min-height:39px;padding:5px 6px}.stage-visual{position:relative;display:grid;place-items:center;flex:0 0 31px;width:31px;height:31px;border-radius:10px;background:linear-gradient(155deg,#ffffffdf,#ffffff35);box-shadow:inset 0 1px 1px #fff,0 1px 3px #29202d12;--art-fill:#cdd0d52e}.stage-art{width:25px;height:25px;display:block;color:#73727a}.completed .stage-visual{--art-fill:#48b58c42}.completed .stage-art{color:#18764b}.in-progress .stage-visual{--art-fill:#d7508640}.in-progress .stage-art{color:#a02050;animation:stage-float 2.6s ease-in-out infinite}.stage-visual .progress-icon{position:absolute;right:-3px;bottom:-3px;background:#f5f5f5;box-shadow:0 0 0 1px #fff}.progress-panel .stage-visual .progress-icon{width:11px;height:11px}.progress-panel .completed .stage-visual .progress-icon{width:13px;height:13px}.stage-visual .ios-check{width:11px;height:11px}.stage-label{flex:1;min-width:0}@keyframes stage-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}@media(prefers-reduced-motion:reduce){.in-progress .stage-art{animation:none}}@media(max-width:350px){.progress-panel .shipment-progress li{gap:5px;padding:4px}.stage-visual{flex-basis:26px;width:26px;height:26px}.stage-art{width:22px;height:22px}}
@media(prefers-reduced-transparency:reduce){body::before{display:none}article,.empty,.inventory{background:#fff;-webkit-backdrop-filter:none;backdrop-filter:none}.progress-panel,.shipments article .totals{background:#faf6f8}.progress-panel .shipment-progress li,nav a{background:#fff}nav a[aria-current=true],.track-shipment{background:#8e1744}.progress-panel .shipment-progress li.completed{background:#e0f5e9}.progress-panel .shipment-progress li.in-progress{background:#fce4ef}}
/* Premium customer portal: a single large status landmark and compact glass tiles. */
body::after{opacity:.43}body::before{background:radial-gradient(ellipse at 15% 0%,#fff,transparent 65%),linear-gradient(145deg,#fafafa,#e4e4e6 52%,#f7f7f8)}
.portal-brand{width:min(100%,280px);margin:0 auto 14px}.top h1{font-size:clamp(20px,4.5vw,30px);font-weight:600;letter-spacing:-.035em}.partner-name{display:block;padding:0;margin:3px 0;line-height:1.17;font-weight:750;color:#8e1744}.partner-name-letters{color:#8e1744;background:none;-webkit-text-fill-color:currentColor;-webkit-text-stroke:0;filter:none;animation:none}.top{align-items:center}.top>div:last-child{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.top .track-shipment{margin:0;padding:8px 14px;min-height:38px;font-size:13px}
.shipments article{box-shadow:0 8px 25px #28232a15,inset 0 2px 1px #fff,inset 0 -2px 3px #ffffffa0}.shipments article header{background:linear-gradient(155deg,#ffffffa8,#ffffff47);border:1px solid #fff;border-radius:14px;padding:10px 12px;align-items:center;margin-bottom:10px}.shipments article header h2{font-weight:750;font-size:clamp(15px,3vw,20px);line-height:1.2}
.progress-panel{padding:0;border:0;background:none;box-shadow:none;margin:0 0 14px}.stage-hero{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);align-items:center;gap:10px;padding:9px 12px 3px;border-radius:17px 17px 0 0;background:linear-gradient(150deg,#ffffffc9,#f3f3f4b0);border:1px solid #fff;border-bottom:0;min-height:126px}.hero-art{display:grid;place-items:center;min-width:0;isolation:isolate}.hero-copy{min-width:0}.hero-kicker{display:block;color:#747179;font-size:10px;font-weight:750;letter-spacing:.1em;margin-bottom:5px}.hero-copy strong{display:block;font-size:clamp(19px,3vw,28px);line-height:1.14;letter-spacing:-.045em;color:#201c23;overflow-wrap:anywhere}.all-done .hero-copy strong{color:#176145}.stage-art{display:block;width:100%;aspect-ratio:1;background-image:url('${stageArtData}');background-size:400% 200%;background-repeat:no-repeat;mix-blend-mode:multiply;max-width:100%;height:auto}.stage-art[data-stage=AWAITING_PAYMENT]{background-position:0 0}.stage-art[data-stage=LOCAL_ORDERING_COMPLETED]{background-position:33.3333% 0}.stage-art[data-stage=WAREHOUSE_RECEIVED]{background-position:66.6667% 0}.stage-art[data-stage=QC_COMPLETED]{background-position:100% 0}.stage-art[data-stage=SHIPPED_TO_CHINA_CENTER]{background-position:0 100%}.stage-art[data-stage=SHIPPED_INTERNATIONAL]{background-position:33.3333% 100%}.stage-art[data-stage=CUSTOMER_RECEIVED]{background-position:66.6667% 100%}.stage-art[data-stage=ORDER_COMPLETED]{background-position:100% 100%}.hero-art .stage-art{width:min(100%,180px);filter:drop-shadow(0 4px 4px #2f242515)}
.progress-heading{display:grid;grid-template-columns:auto minmax(30px,1fr) auto;gap:9px;align-items:center;padding:7px 12px 12px;margin-bottom:9px;background:linear-gradient(150deg,#ffffffc9,#f3f3f4b0);border:1px solid #fff;border-top:0;border-radius:0 0 17px 17px;font-size:11px;white-space:nowrap}.progress-heading .progress-percent{font-size:23px;color:#8e1744;font-weight:800;letter-spacing:-.06em}.progress-meter{height:9px;border-radius:99px;background:#dedde1;box-shadow:inset 0 1px 2px #34303a15;overflow:hidden}.progress-meter>span{height:100%;display:block;background:linear-gradient(180deg,#b95177,#8e1744 55%,#681230);border-radius:99px;box-shadow:inset 0 1px 1px #ffffff80;transition:width .5s ease}
.progress-panel .shipment-progress{gap:6px}.progress-panel .shipment-progress li{min-height:58px;padding:5px 7px;gap:7px;border-radius:13px;background:linear-gradient(145deg,#ffffffda,#f0f0f2a0);box-shadow:0 2px 4px #25212910,inset 0 1px 1px #fff;color:#29262c;font-size:12px;line-height:1.22;font-weight:550}.progress-panel .shipment-progress li.completed{background:linear-gradient(145deg,#f8fff8,#e2f3e7);color:#176145}.progress-panel .shipment-progress li.in-progress{background:linear-gradient(145deg,#fff6f8,#f3dfe7);border-color:#a73a62;color:#781238;box-shadow:inset 0 1px 1px #fff,0 2px 5px #a73a6219}.stage-visual{flex:0 0 47px;width:47px;height:47px;background:none;box-shadow:none;border-radius:0;isolation:isolate}.stage-visual .stage-art{width:100%;height:auto}.progress-panel .shipment-progress .progress-icon{width:13px;height:13px;flex:none;margin-left:auto}.progress-panel .shipment-progress .completed .progress-icon{width:15px;height:15px}.pending .stage-art{opacity:.85}.in-progress .stage-art{animation:none}.hero-art .stage-art{animation:hero-hover 4s ease-in-out infinite}.all-done .hero-art .stage-art{animation:hero-celebrate .7s ease-out both}@keyframes hero-hover{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}@keyframes hero-celebrate{0%{transform:scale(.9)}70%{transform:scale(1.04)}100%{transform:scale(1)}}
.shipments article .details{padding:11px;border:1px solid #fff;border-radius:14px;background:linear-gradient(145deg,#ffffff9c,#ffffff42);gap:10px 14px}.shipments article ul[aria-label=Products] li{grid-template-columns:56px minmax(0,1fr) auto;gap:10px}.shipments article ul[aria-label=Products] img,.shipments article ul[aria-label=Products] .photo{width:56px;height:56px;object-fit:contain;background:#fff9;border-radius:10px}.shipments article .totals{padding:9px 12px}.shipments article .totals div:last-child dd{font-size:1.3em}
@media(max-width:600px){main{padding:12px}.portal-brand{width:min(100%,220px);margin-bottom:12px}.shipments article{padding:10px}.stage-hero{padding:6px 8px 0;gap:8px;min-height:115px}.hero-copy strong{font-size:clamp(17px,5vw,22px)}.hero-art .stage-art{width:min(100%,145px)}.progress-heading{padding:6px 9px 10px;gap:6px;font-size:10px}.progress-heading .progress-percent{font-size:21px}.progress-panel .shipment-progress li{min-height:55px;padding:4px 5px;gap:5px;font-size:11px}.stage-visual{flex-basis:38px;width:38px;height:38px}.progress-panel .shipment-progress .progress-icon{width:11px;height:11px}.progress-panel .shipment-progress .completed .progress-icon{width:13px;height:13px}.shipments article ul[aria-label=Products] li{grid-template-columns:46px minmax(0,1fr) auto;gap:8px}.shipments article ul[aria-label=Products] img,.shipments article ul[aria-label=Products] .photo{width:46px;height:46px}}
@media(max-width:350px){.stage-visual{flex-basis:29px;width:29px;height:29px}.progress-panel .shipment-progress li{gap:4px;font-size:10px}.hero-copy strong{font-size:17px}.progress-heading{font-size:9px}.progress-heading .progress-percent{font-size:18px}}
@media(prefers-reduced-motion:reduce){.hero-art .stage-art,.all-done .hero-art .stage-art{animation:none}.progress-meter>span{transition:none}}@media(prefers-reduced-transparency:reduce){.stage-hero,.progress-heading,.shipments article .details{background:#fff}}
.hero-art,.stage-visual{isolation:auto;mix-blend-mode:multiply}.stage-art{mix-blend-mode:normal}.hero-art .stage-art{filter:none}.shipment-progress .stage-label{overflow-wrap:anywhere}.shipment-progress .pending .progress-icon{border-color:#97949c}
/* Use the actual isolated Seven Color mark from the official website. Ink blends into each surface rather than reading as a bright sticker. */
.stage-art{position:relative}
.stage-art::before,.stage-art::after{content:none;position:absolute;pointer-events:none;background:url('https://sourcing.center/seven-color-mark-clear.png') center/contain no-repeat;width:12%;aspect-ratio:1;mix-blend-mode:multiply;opacity:.72;filter:brightness(.72) saturate(.72);transform-origin:center}
.stage-art[data-stage=AWAITING_PAYMENT]::after{content:"";left:65%;top:34%;width:14%;filter:brightness(0) invert(1);mix-blend-mode:screen;opacity:.91;transform:rotate(-6deg)}
.stage-art[data-stage=LOCAL_ORDERING_COMPLETED]::after{content:"";left:40%;top:29%;width:10%;transform:skewY(8deg);opacity:.64}
.stage-art[data-stage=LOCAL_ORDERING_COMPLETED]::before{content:"";left:64%;top:35%;width:8%;transform:scaleY(.5) skewX(-24deg);opacity:.60}
.stage-art[data-stage=WAREHOUSE_RECEIVED]::after{content:"";left:53%;top:32%;width:27%;aspect-ratio:2005/490;background-image:url('/icons/partner-portal-logo.webp');background-size:contain;background-position:center;filter:none;opacity:.9;transform:skewY(2deg)}
.stage-art[data-stage=WAREHOUSE_RECEIVED]::before{content:"";left:16%;top:45%;width:10%;transform:skewY(-5deg)}
.stage-art[data-stage=QC_COMPLETED]::after{content:"";left:33%;top:75%;width:11%;transform:rotate(-1deg)}
.stage-art[data-stage=SHIPPED_TO_CHINA_CENTER]::after{content:"";left:16%;top:36%;width:10%;filter:brightness(0) invert(1);mix-blend-mode:screen;opacity:.91;transform:skewY(-7deg)}
.stage-art[data-stage=SHIPPED_TO_CHINA_CENTER]::before{content:"";left:64%;top:49%;width:12%;transform:skewY(3deg);opacity:.65}
.stage-art[data-stage=SHIPPED_INTERNATIONAL]::after{content:"";left:26%;top:37%;width:7%;filter:brightness(0) invert(1);mix-blend-mode:screen;opacity:.92;transform:rotate(-22deg)}
.stage-art[data-stage=SHIPPED_INTERNATIONAL]::before{content:"";left:69%;top:43%;width:11%;transform:rotate(-26deg) skewX(-8deg);opacity:.78}
.stage-art[data-stage=CUSTOMER_RECEIVED]::before{content:"";left:33.5%;top:34.5%;width:6%;transform:skewY(7deg) skewX(-8deg);opacity:.48}
.stage-art[data-stage=CUSTOMER_RECEIVED]::after{content:"";left:31%;top:63%;width:9%;transform:skewY(8deg) skewX(-9deg);opacity:.55}
.stage-art[data-stage=ORDER_COMPLETED]::after{content:"";left:42%;top:53%;width:9%;transform:skewY(-13deg);opacity:.55}

.partner-name{display:block;color:#c42335;line-height:1.25;font-weight:800;letter-spacing:-.035em}.partner-name-letters{display:inline;color:#c42335;background-image:linear-gradient(112deg,transparent 36%,#fff7 47%,transparent 59%),linear-gradient(180deg,#e34c57 3%,#c12539 42%,#9e182c 54%,#c8293e 96%);background-size:260% 100%,100% 100%;background-position:100% 0,0 0;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;-webkit-text-stroke:.15px #a51b2d;filter:drop-shadow(0 1px 0 #fff) drop-shadow(0 2px 2px #9f24311a);box-decoration-break:clone;-webkit-box-decoration-break:clone}.customer-flag{display:inline-block;vertical-align:baseline;margin-left:.27em;font-size:.78em;line-height:1;letter-spacing:0;font-family:'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif;filter:drop-shadow(0 1px 1px #0002);white-space:nowrap}
@media(prefers-reduced-motion:no-preference){.partner-name-letters{animation:welcome-glint 8s 1s linear infinite}}@media(prefers-reduced-motion:reduce){.partner-name-letters{animation:none}}@media(prefers-reduced-transparency:reduce),(forced-colors:active){.partner-name-letters{color:#b42333;background:none;-webkit-text-fill-color:currentColor;-webkit-text-stroke:0;filter:none;animation:none}}
.progress-heading{grid-template-columns:minmax(0,1fr) auto;gap:9px;padding-top:9px}.progress-steps{display:flex;align-items:center;gap:4px;min-width:0}.progress-steps>span{flex:1;min-width:0;height:7px;border-radius:999px;background:linear-gradient(180deg,#e7e7ea,#ceced3);box-shadow:inset 0 1px 2px #28242b15}.progress-steps>.completed{background:linear-gradient(180deg,#91e6ba,#2fbd78 50%,#168556);box-shadow:inset 0 1px 1px #ffffffae,0 1px 3px #16855633}.progress-steps>.in-progress{background:linear-gradient(180deg,#ec94b4,#b82960 50%,#8e1744);box-shadow:inset 0 1px 1px #ffffffa0,0 0 5px #b8296040}.progress-count{font-weight:550;color:#65616a;white-space:nowrap}@media(max-width:350px){.progress-steps{gap:3px}.progress-heading{gap:6px}}
.customer-tier-line{margin:7px 0 4px}.customer-pass-row{order:4;display:flex;flex-direction:column;align-items:center;margin-top:-11px;margin-bottom:-10px}:root:not(.google-wallet-enabled) .customer-pass-row{display:none}.customer-pass-button{display:inline-flex;align-items:flex-start;min-height:44px;border:0;background:transparent;padding:0;cursor:pointer}.customer-pass-button img{height:28px;width:auto;display:block;mix-blend-mode:multiply}.customer-pass-button:disabled{opacity:.65;cursor:wait}.customer-pass-status:not(:empty){margin-top:4px;font-size:12px}.customer-pass-status:empty{display:none}.customer-tier{display:inline-flex;align-items:center;gap:5px;padding:5px 11px;border:1px solid #ffffffed;border-radius:999px;font-size:12px;font-weight:750;line-height:1.25;letter-spacing:.01em;box-shadow:0 3px 8px #28212b16,inset 0 1px 1px #fff,inset 0 -1px 2px #ffffff90}.customer-tier svg{width:17px;height:17px;flex:none}.tier-bronze{color:#713a20;background:linear-gradient(165deg,#fff3e7,#dba783 52%,#f2d2bf)}.tier-silver{color:#444951;background:linear-gradient(165deg,#fff,#d1d5dc 52%,#f4f5f7)}.tier-gold{color:#78500e;background:linear-gradient(165deg,#fff8d7,#f1c86d 52%,#ffedb6)}.tier-platinum{color:#364b67;background:linear-gradient(165deg,#fff,#c5d5e9 50%,#eef5ff);box-shadow:0 3px 8px #3c567520,inset 0 1px 1px #fff,inset 0 -1px 2px #ffffff90}.customer-tier-line+.customer-id{margin-top:5px}
/* First-order onboarding uses the existing glass cards and 3D stage sprite. */
.first-order{grid-column:1/-1}.first-order .first-order-badge{color:#781538;background:linear-gradient(165deg,#fff,#f1dce5 57%,#fff)}.first-order .hero-copy strong{color:#8e1744}.first-order .hero-copy p{font-size:12px;color:#695c63;line-height:1.4;margin-top:6px}.first-order .shipment-progress li.pending{color:#605c64}.first-order .shipment-progress .stage-art{opacity:.7;filter:saturate(.65)}.first-order .stage-label small{font-size:10px;line-height:1.3;margin-top:3px;font-weight:400}.first-order-contact{text-align:center;padding:12px;border:1px solid #fff;border-radius:14px;background:linear-gradient(145deg,#ffffff9c,#ffffff42)}.first-order-contact>strong{font-size:16px;color:#251b21}.first-order-contact p{font-size:13px;color:#695c63;margin:4px 0 0}.first-order-contact .track-shipment{margin-top:12px}.first-order-rfq{display:block;color:#781538;font-weight:600;font-size:12px;margin:10px auto 0;width:fit-content}.first-order-privacy{text-align:center;color:#695c63;font-size:11px;margin-top:10px}@media(max-width:600px){.first-order .hero-copy p{font-size:11px}.first-order .stage-label small{font-size:9px}.first-order-contact .track-shipment{width:100%;font-size:13px}.first-order-contact>strong{font-size:14px}}
/* Defer off-screen card layout and painting without hiding or dropping orders. */
@supports(content-visibility:auto){.shipments>article:not(:first-child){content-visibility:auto;contain-intrinsic-size:auto 650px}}
/* Compact VIP arrival; the customer name and actual tier remain live text. */
.vip-top{display:flex;flex-direction:column;align-items:center;gap:10px}.vip-top .vip-welcome{display:flex;flex-direction:column;align-items:center;width:min(100%,430px);text-align:center}.vip-welcome h1{width:100%;order:0}.vip-welcome .partner-name{font-size:clamp(27px,5.8vw,39px)}.vip-arrival{order:1;width:min(100%,340px);margin:-3px auto -10px;pointer-events:none;line-height:0}.vip-arrival svg{display:block;width:100%;height:auto;overflow:visible}.vip-welcome .customer-tier-line{order:2;position:relative;margin:0 0 4px}.vip-welcome .customer-id{order:3;margin-top:3px}.vip-top>div:last-child{justify-content:center}.vip-sparkle{opacity:.82}.vip-camera-flash,.vip-gold-glints{opacity:0;pointer-events:none}
@media(prefers-reduced-motion:no-preference){
.vip-camera-flash{transform-box:fill-box;transform-origin:center;animation:vip-camera-pulse 5.3s ease-out infinite}
.vip-camera-left{animation-delay:.5s}.vip-camera-right{animation:vip-camera-double 6.1s ease-out 2.1s infinite}.vip-camera-small{animation-duration:4.7s;animation-delay:3.5s}
.vip-sparkle{animation:vip-glint 5.7s ease-in-out infinite}.vip-sparkle:nth-child(2){animation-delay:1.7s}.vip-sparkle:nth-child(3){animation-delay:3.2s}
.vip-gold-glints{animation:vip-gold-shimmer 6.4s ease-in-out 1.1s infinite}
@keyframes vip-camera-pulse{0%,5%,100%{opacity:0;transform:scale(.65)}1.3%{opacity:.88;transform:scale(1)}3%{opacity:.35;transform:scale(1.12)}}
@keyframes vip-camera-double{0%,4%,8%,100%{opacity:0;transform:scale(.65)}1%,5%{opacity:.84;transform:scale(1)}2.5%,6.5%{opacity:.3;transform:scale(1.1)}}
@keyframes vip-glint{0%,82%,100%{opacity:.7}89%,93%{opacity:1}}
@keyframes vip-gold-shimmer{0%,75%,100%{opacity:0}83%{opacity:.55}92%{opacity:.18}}
}@media(max-width:600px){.vip-arrival{width:min(100%,300px)}.vip-top{gap:8px}.vip-welcome .partner-name{font-size:clamp(25px,6.5vw,32px)}}@media(max-width:350px){.vip-arrival{width:min(100%,250px)}}

/* Wallet-style customer dashboard. Existing VIP carpet, stage art and watermark are unchanged. */
.wallet-timeline{margin:6px 0 13px;padding:11px 3px 4px}.wallet-timeline-scroll{overflow-x:auto;scrollbar-width:thin;overscroll-behavior-inline:contain;padding:7px 0 3px}.wallet-timeline-steps{display:grid;grid-template-columns:repeat(var(--stage-count),minmax(0,1fr));min-width:calc(var(--stage-count) * 44px);list-style:none;margin:0;padding:0;border:0}.wallet-timeline-steps .wallet-node{position:relative;display:flex;flex-direction:column;align-items:center;gap:7px;text-align:center;min-width:0;padding:0 2px;border:0}.wallet-node:not(:first-child)::before{content:"";position:absolute;top:10px;right:50%;width:100%;height:2px;background:#d4d5d9;z-index:0}.wallet-node.connected::before{background:#34b65c}.wallet-dot{position:relative;z-index:1;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#fafafa;border:2px solid #d4d5d9;color:#fff;box-sizing:border-box}.wallet-dot svg{width:15px;height:15px}.wallet-node.completed .wallet-dot{background:#27b44e;border-color:#27b44e}.wallet-node.in-progress .wallet-dot{background:#fff;border:3px solid #27b44e}.wallet-node.highlighted .wallet-dot{box-shadow:0 0 0 3px #34c75925,0 0 9px #34c75970}.wallet-node-label{display:block;font-size:11px;font-weight:600;line-height:1.2;color:#34343a;overflow-wrap:anywhere;max-width:100%}.wallet-node.pending .wallet-node-label{color:#70717a}.wallet-stage-caption{margin:12px 0 0;font-size:12px;line-height:1.4;font-weight:650;color:#176145}.wallet-stage-caption span{display:inline-block;padding:6px 10px;background:#e8f7ed;border-radius:9px}.wallet-details>summary .wallet-chevron{margin-left:auto}.wallet-details .stage-hero{border-radius:17px;border-bottom:1px solid #fff;margin-bottom:8px}.wallet-details .stage-hero+.shipment-progress{margin-top:6px}
@media(max-width:600px){.wallet-timeline{padding:7px 0 3px}.wallet-node-label{font-size:10px}.wallet-timeline-steps{min-width:calc(var(--stage-count) * 40px)}.wallet-stage-caption{font-size:11px}}
.wallet-recipient{display:flex;align-items:flex-start;gap:9px;margin:0 0 10px;padding:10px 12px;background:#f8f8fa;border:1px solid #e7e7ec;border-radius:12px;color:#30323b}.wallet-recipient>svg{width:18px;height:18px;flex:0 0 18px;margin-top:3px;color:#777983}.wallet-recipient>div{min-width:0;flex:1}.wallet-recipient-label{display:block;font-size:10px;letter-spacing:.035em;color:#696b74;font-weight:650}.wallet-recipient strong{display:block;font-size:13px;line-height:1.35;margin:2px 0 3px;overflow-wrap:anywhere}.wallet-recipient p{font-size:12px;line-height:1.45;color:#555863;white-space:pre-line;overflow-wrap:anywhere}
.wallet-bank-transfer{min-width:0;text-align:left}.wallet-bank-transfer summary{display:flex;align-items:center;gap:6px;list-style:none;cursor:pointer;background:#fff;color:#24262b;border:1px solid #d9dce5}.wallet-bank-transfer summary img{object-fit:contain}.wallet-receipt .wallet-mashreq-button,.wallet-receipt .wallet-kem-button{width:144px;height:36px;padding-block:0}.wallet-receipt .wallet-mashreq-button{background:#fff;color:#24262b;border:1px solid #d9dce5}.wallet-receipt .wallet-mashreq-button img{width:19px;height:19px;flex:none;object-fit:contain}.wallet-bank-transfer dl{margin:8px 0;overflow-wrap:anywhere}.wallet-bank-transfer dl div{margin-bottom:6px}.wallet-bank-transfer dt{font-size:11px;color:#535867}.wallet-bank-transfer dd{margin:0;user-select:text}.wallet-receipt{margin:12px 0 2px;padding-top:10px;border-top:1px solid var(--wallet-line);display:flex;gap:7px;flex-wrap:wrap;justify-content:center}.wallet-receipt .wallet-receipt-button{flex:0 1 auto;min-width:128px;box-sizing:border-box;border-radius:999px;justify-content:center;min-height:36px;padding:7px 12px;font-size:12px}.wallet-receipt .wallet-receipt-button small{margin-left:3px}.wallet-receipt .wallet-invoice-button{color:#454957;border-color:#d9dce5;background:linear-gradient(150deg,#fff,#eff0f5)}.wallet-invoice-button small{color:inherit!important}.wallet-receipt .wallet-wise-button{background:#9fe870;border-color:#8bd459;color:#163300;padding:5px 10px;box-shadow:0 2px 6px #16330013}.wallet-wise-art{display:block;width:53px;height:18px;flex:none;background:url('${wisePaymentArtwork}') center/contain no-repeat}.wallet-receipt .wallet-wise-button{gap:5px;white-space:nowrap;font-weight:750}.wallet-payment-disabled{opacity:.65;cursor:not-allowed}.wallet-payment-note{flex-basis:100%;margin:0;text-align:center;font-size:10px;color:var(--wallet-muted,#626672)}.wallet-receipt .wallet-kem-button{background:linear-gradient(150deg,#343434,#171717);border-color:#171717;color:#fff;box-shadow:0 2px 6px #17171720;white-space:nowrap}.wallet-kem-art{display:block;width:42px;height:19px;flex:none;background:url('${kemPaymentArtwork}') center/contain no-repeat}.wallet-receipt .wallet-wise-button:active,.wallet-receipt .wallet-kem-button:active{transform:scale(.98)}@media(max-width:420px){.wallet-receipt .wallet-receipt-button{font-size:11px;padding:8px;gap:5px}.wallet-receipt .wallet-receipt-button svg{width:16px;height:16px}}.wallet-receipt-button{display:flex;align-items:center;gap:8px;min-height:44px;padding:9px 12px;border:1px solid #b9dfc6;background:linear-gradient(150deg,#fafffc,#e6f5eb);border-radius:12px;text-decoration:none;color:#176145;font-size:13px;font-weight:750}.wallet-receipt-button svg{width:19px;height:19px;flex:none}.wallet-receipt-button small{margin-left:auto;color:#176145;font-size:10px}.wallet-receipt-button:focus-visible{outline:2px solid #176145;outline-offset:3px}
@media(max-width:600px){
  .wallet-receipt{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-items:start;justify-content:stretch}
  .wallet-receipt>.wallet-receipt-button,.wallet-receipt>.wallet-bank-transfer>summary{width:100%;min-width:0;min-height:42px;height:42px;padding:6px 8px;box-sizing:border-box;border-radius:12px;gap:5px;font-size:12px;text-align:center}
  .wallet-receipt>.wallet-invoice-button,.wallet-receipt>a[href^="?receipt="],.wallet-receipt>.wallet-payment-note{grid-column:1/-1}
  .wallet-receipt>.wallet-invoice-button{order:-2}
  .wallet-receipt>a[href^="?receipt="]{order:-1}
  .wallet-receipt:not(:has(>.wallet-bank-transfer))>.wallet-mashreq-button,.wallet-receipt:not(:has(>.wallet-mashreq-button))>.wallet-bank-transfer{grid-column:1/-1}
  .wallet-receipt>.wallet-bank-transfer[open]{grid-column:1/-1}
  .wallet-receipt .wallet-wise-art{width:48px;height:18px}
  .wallet-receipt .wallet-kem-art{width:35px;height:18px}
  .wallet-receipt>.wallet-bank-transfer>summary img{width:19px;height:19px;flex:none}
  .wallet-receipt>.wallet-bank-transfer>summary span{min-width:0;line-height:1.15}
}
@media(max-width:360px){
  .wallet-receipt{gap:6px}
  .wallet-receipt>.wallet-receipt-button,.wallet-receipt>.wallet-bank-transfer>summary{padding-inline:5px;font-size:11px;gap:4px}
  .wallet-receipt .wallet-kem-art{width:28px}
  .wallet-receipt .wallet-wise-art{width:42px}
}
:root{color-scheme:only light;--wallet-surface:#ffffffd9;--wallet-edge:#ffffff;--wallet-text:#202127;--wallet-muted:#686a73;--wallet-line:#e5e5ea;--wallet-shadow:0 6px 22px #20243212,inset 0 1px 0 #fff}
body{background:#f3f3f5;color:var(--wallet-text)}body::before{background:linear-gradient(150deg,#fafafa,#e8e9ed 60%,#f5f5f7)}
main{max-width:1000px;padding-bottom:110px}.vip-top{gap:5px}.vip-welcome .customer-id{order:1}.vip-arrival{order:2;margin:3px auto 0}.vip-welcome .customer-tier-line{order:3;margin:7px 0 3px}.wallet-tools{width:100%;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:7px}.wallet-bottom-tools{margin:24px auto 0}.wallet-bottom-tools nav{display:flex;gap:7px;align-items:center}.wallet-bottom-tools .track-shipment{margin:0}.wallet-tools nav a,.wallet-tools .track-shipment{min-height:36px;padding:6px 12px;font-size:12px}.wallet-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;margin:14px 0 10px;background:#dedfe5a0;border-radius:15px}.wallet-tabs a{min-height:42px;display:grid;place-items:center;text-align:center;font-size:14px;padding:7px 8px;border:0;border-radius:11px;box-shadow:none;background:transparent;color:var(--wallet-muted)}.wallet-tabs a[aria-current=true]{background:var(--wallet-surface);color:var(--wallet-text);box-shadow:var(--wallet-shadow)}
.customer-wallet{margin:8px 0 10px;border:1px solid #dce0e6;border-radius:17px;background:rgba(255,255,255,.72);box-shadow:0 2px 8px #27364b08,inset 0 1px 0 #fff;color:#252a31}.customer-wallet .customer-wallet-disclosure>summary{display:flex;align-items:center;gap:8px;min-height:52px;padding:8px 12px;border:0;box-sizing:border-box;color:#252a31;list-style:none;cursor:pointer;flex-wrap:wrap}.customer-wallet-title{display:flex;align-items:center;gap:7px;flex-shrink:0}.customer-wallet-title>strong{font-size:13px;font-weight:600;white-space:nowrap}.customer-wallet-icon{display:grid;place-items:center;width:27px;height:27px;border-radius:8px;background:#e9eef4;color:#415368;flex-shrink:0}.customer-wallet-icon svg{width:18px;height:18px}.customer-wallet-balance{margin-left:auto;font-size:15px;font-weight:650;letter-spacing:-.025em;font-variant-numeric:tabular-nums;white-space:nowrap;color:#20242a}.customer-wallet-badge{border-radius:999px;padding:4px 7px;background:#e8f3ec;color:#367050;font-size:9px;font-weight:600;white-space:nowrap}.customer-wallet-chevron{width:7px;height:7px;border-right:1.5px solid #81858d;border-bottom:1.5px solid #81858d;transform:rotate(-45deg);margin:0 3px 0 1px;flex-shrink:0}.customer-wallet-disclosure[open] .customer-wallet-chevron{transform:rotate(45deg)}.customer-wallet-body{padding:0 12px 12px}.customer-wallet-gift{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid #e4e7eb;font-size:11px;color:#68717e}.customer-wallet-gift>strong{color:#268456;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}.customer-wallet-history h3{font-size:11px;font-weight:600;color:#68717e;margin:8px 0 4px}.customer-wallet-note{font-size:11px;line-height:1.45;color:#697586;margin:4px 0 0}@media(max-width:360px){.customer-wallet .customer-wallet-disclosure>summary{gap:5px;padding:7px 8px}.customer-wallet-title{gap:5px}.customer-wallet-title>strong{font-size:12px}.customer-wallet-balance{font-size:13px}.customer-wallet-badge{font-size:8px;padding:3px 5px}}@media(prefers-reduced-transparency:reduce){.customer-wallet{background:#f7f8fa}}.wallet-overview{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.wallet-overview>div{min-width:0;padding:12px 10px;border:1px solid var(--wallet-edge);border-radius:17px;background:var(--wallet-surface);box-shadow:var(--wallet-shadow)}.wallet-overview strong{display:block;font-size:clamp(22px,5vw,32px);line-height:1.1;font-variant-numeric:tabular-nums;letter-spacing:-.05em}.wallet-overview span{display:block;font-size:clamp(10px,2.8vw,13px);line-height:1.3;color:var(--wallet-muted);margin-top:4px}.wallet-update{font-size:11px;text-align:center;color:var(--wallet-muted);margin:10px 0 0}
.shipments .wallet-order{border:1px solid var(--wallet-edge);border-radius:21px;background:var(--wallet-surface);box-shadow:var(--wallet-shadow);padding:14px;content-visibility:visible;contain-intrinsic-size:none;overflow:visible}.shipments .wallet-order header{background:none;border:0;box-shadow:none;padding:0 0 10px;margin:0;align-items:flex-start}.wallet-order header h2{font-size:clamp(17px,4.5vw,21px)}.wallet-date{font-size:11px;margin-top:3px;color:var(--wallet-muted)}.wallet-details>summary{display:flex;align-items:center;gap:9px;list-style:none;cursor:pointer;padding:10px 0;color:var(--wallet-muted);font-size:12px;font-weight:650;border-top:1px solid var(--wallet-line);min-height:44px}.wallet-details>summary::-webkit-details-marker{display:none}.wallet-details>summary:focus-visible,.wallet-actions a:focus-visible,.wallet-copy:focus-visible{outline:2px solid #ab2441;outline-offset:3px;border-radius:5px}.wallet-mini-progress{display:flex;gap:3px;flex:1;min-width:0}.wallet-mini-progress i{flex:1;height:5px;background:#d5d6dc;border-radius:8px}.wallet-mini-progress .completed{background:#31b95b}.wallet-mini-progress .in-progress{background:#c43254}.wallet-chevron{width:9px;height:9px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);margin-right:3px}.wallet-details[open] .wallet-chevron{transform:rotate(225deg)}.wallet-details[open] .wallet-mini-progress{opacity:.65}
.wallet-actions,.wallet-tracking{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 12px}.wallet-actions a,.wallet-copy{flex:1;min-width:110px;min-height:42px;display:flex;align-items:center;justify-content:center;text-align:center;font:650 12px system-ui;color:var(--wallet-text);background:var(--wallet-surface);border:1px solid var(--wallet-edge);box-shadow:var(--wallet-shadow);border-radius:12px;text-decoration:none;padding:8px;cursor:pointer}.wallet-tracking .track-shipment{margin:0;flex:1;min-width:110px}.wallet-footer{text-align:center;color:var(--wallet-muted);font-size:12px;margin:24px 50px 0}.wallet-support {
  background: rgba(255, 255, 255, 0.64);
  border: 1px solid rgba(255, 255, 255, 0.88);
  color: #08633f;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.94) inset,
    0 12px 32px rgba(15, 23, 42, 0.1),
    0 0 0 1px rgba(37, 211, 102, 0.14),
    0 12px 28px rgba(37, 211, 102, 0.22);
  backdrop-filter: blur(28px) saturate(1.75);
  -webkit-backdrop-filter: blur(28px) saturate(1.75);
  transition:
    transform 0.28s ease,
    box-shadow 0.28s ease,
    background 0.28s ease;
}

.wallet-support:hover {
  transform: translateY(-1px);
  background: rgba(255, 255, 255, 0.76);
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.96) inset,
    0 16px 36px rgba(15, 23, 42, 0.12),
    0 0 0 1px rgba(37, 211, 102, 0.2),
    0 14px 32px rgba(37, 211, 102, 0.28);
}

.wallet-support-icon {
  display: inline-flex;
  height: 2.5rem;
  width: 2.5rem;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background:
    radial-gradient(120% 80% at 30% 20%, rgba(255, 255, 255, 0.42), transparent 55%),
    linear-gradient(180deg, #2ee06a, #1ebe57);
  color: #fff;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.4) inset,
    0 8px 16px rgba(37, 211, 102, 0.34);
}

@media (min-width: 640px) {
  .wallet-support-icon {
    height: 2rem;
    width: 2rem;
  }
}


.wallet-support{position:fixed;right:16px;bottom:calc(20px + env(safe-area-inset-bottom,0px));z-index:70;display:inline-flex;align-items:center;gap:12px;min-height:64px;border-radius:9999px;padding:14px 20px;text-decoration:none;font-size:16px;font-weight:600;line-height:1.4;max-width:calc(100% - 32px)}
.wallet-support-label{padding-right:2px}.wallet-support-icon{flex:none}.wallet-support svg{width:20px;height:20px}.wallet-support:focus-visible{outline:2px solid #25d366;outline-offset:3px}
@media(min-width:640px){.wallet-support{right:24px;bottom:calc(24px + env(safe-area-inset-bottom,0px));min-height:56px;gap:10px;padding:12px 16px;font-size:15px}.wallet-support svg{width:16px;height:16px}}
@media(prefers-reduced-motion:reduce){.wallet-support{transition:none}.wallet-support:hover{transform:none}}
@media(prefers-reduced-transparency:reduce){.wallet-support{background:#fff;backdrop-filter:none;-webkit-backdrop-filter:none}}

.loading-details{padding:9px 12px;border-radius:12px;background:var(--wallet-surface);color:var(--wallet-muted)}.loading-details::after{content:"";display:block;height:5px;border-radius:5px;margin-top:7px;background:linear-gradient(90deg,#d9d9df,#f0f0f3,#d9d9df);background-size:200% 100%}
@media(prefers-reduced-motion:no-preference){.loading-details::after{animation:wallet-load 1.8s linear infinite}@keyframes wallet-load{to{background-position:-200% 0}}.wallet-actions a,.wallet-copy{transition:transform .15s ease}.wallet-actions a:active,.wallet-copy:active{transform:scale(.98)}}
@media(max-width:600px){main{padding:12px 12px 112px}.portal-brand{margin-bottom:8px}.vip-arrival{max-width:285px}.wallet-overview>div{padding:10px 8px}.shipments .wallet-order{padding:12px}.wallet-order .badge{max-width:46%;text-align:center}.wallet-order .stage-hero{min-height:95px}.wallet-order .progress-panel .shipment-progress li{min-height:48px}.wallet-footer{margin-top:18px}}
@media(prefers-reduced-transparency:reduce){.wallet-overview>div,.shipments .wallet-order,.wallet-actions a,.wallet-copy{backdrop-filter:none;-webkit-backdrop-filter:none}}
/* Compact, centered customer order cards and a readable animated timeline. */
.shipments .wallet-order header{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;padding:3px 0 12px}
/* Quotation rows always reserve the same three columns, even without a photo. */
.shipments article.quote-card ul.quote-products{list-style:none;padding:0;margin:0}.shipments article.quote-card ul.quote-products li{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 0;min-width:0}.quote-card .quote-thumb{width:64px;height:64px;display:grid;place-items:center;overflow:hidden;border-radius:10px;background:#f2f2f4;color:#888;text-decoration:none}.quote-card .quote-thumb img{width:100%;height:100%;object-fit:contain;border-radius:10px}.quote-card .quote-product-info{min-width:0;overflow-wrap:anywhere;text-align:left}.quote-card .quote-product-info strong{display:block;font-size:13px}.quote-card .quote-product-info p,.quote-card .quote-product-info small{display:block;margin:3px 0 0;font-size:11px;line-height:1.35}.quote-card .quote-line-total{white-space:nowrap;text-align:right;font-size:13px;font-variant-numeric:tabular-nums}.shipments article.quote-card ul.quote-products li.quote-empty{display:block;text-align:center;color:#777}.quote-card .quote-details>summary{font-size:13px}.quote-card .quote-details>.totals{margin-top:8px}@media(max-width:380px){.shipments article.quote-card ul.quote-products li{grid-template-columns:50px minmax(0,1fr) auto;gap:7px}.quote-card .quote-thumb{width:50px;height:50px}.quote-card .quote-line-total{font-size:12px}}
.shipments .wallet-order header>div{width:100%;min-width:0}.shipments .wallet-order header .eyebrow{font-size:11px;overflow-wrap:anywhere}.shipments .wallet-order header h2{font-size:clamp(20px,5vw,26px);letter-spacing:-.025em;line-height:1.2}.shipments .wallet-order header .wallet-date{font-size:12px;margin-top:5px}.shipments .wallet-order header .badge{max-width:100%;text-align:center;white-space:normal}
.wallet-overview>div{text-align:center}
.wallet-product-preview{padding:10px 12px;margin:0 0 10px;border:1px solid #e7e7ec;background:#fafafb;border-radius:13px}.wallet-product-caption{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:12px}.wallet-product-caption strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#30323b}.wallet-product-caption span{flex:none;color:#696b74;font-size:11px}.wallet-product-thumbs{display:flex;align-items:center;justify-content:center;gap:7px;flex-wrap:wrap}.wallet-product-thumbs figure{width:clamp(48px,15vw,76px);aspect-ratio:1;margin:0;border:1px solid #e4e5e9;border-radius:11px;overflow:hidden;background:#fff;display:grid;place-items:center}.wallet-product-thumbs img{width:100%;height:100%;border-radius:0;object-fit:contain;background:#fff}.wallet-product-more{display:grid;place-items:center;min-width:34px;height:34px;border-radius:50%;background:#ededf0;font-weight:650;font-size:12px;color:#555863}.wallet-product-loading{font-size:11px;color:#696b74}
.wallet-timeline-scroll{overflow:visible;padding:8px 0 4px;scrollbar-width:none}.wallet-timeline-steps{min-width:0;grid-template-columns:repeat(var(--stage-count),minmax(0,1fr))}.wallet-timeline-steps .wallet-node{padding:0 1px;gap:7px}.wallet-node-label{display:none}.wallet-node-compact{display:block;font-size:clamp(8px,2.4vw,11px);font-weight:650;line-height:1.2;white-space:nowrap;color:#34343a}.wallet-node.pending .wallet-node-compact{color:#70717a}.wallet-stage-caption{text-align:center}
@media(min-width:900px){.shipments.list .wallet-node-label{display:block;overflow-wrap:normal;word-break:normal}.shipments.list .wallet-node-compact{display:none}}
@media(max-width:380px){.wallet-dot{width:19px;height:19px}.wallet-dot svg{width:13px;height:13px}.wallet-node:not(:first-child)::before{top:9px}.wallet-node-compact{font-size:8px}.wallet-product-preview{padding:8px}}
@media(prefers-reduced-motion:no-preference){
  .wallet-node .wallet-dot{animation:wallet-heartbeat 3.2s ease-in-out infinite;animation-delay:calc(var(--node-index,0) * .12s);transform-origin:center}
  .wallet-node.pending .wallet-dot{animation-name:wallet-heartbeat-pending}
  .wallet-node.highlighted .wallet-dot{animation-name:wallet-heartbeat-active}
  .wallet-node.connected::before{animation:wallet-line-breathe 3.2s ease-in-out infinite;animation-delay:calc(var(--node-index,0) * .12s)}
  @keyframes wallet-heartbeat{0%,18%,38%,100%{transform:scale(1)}9%{transform:scale(1.13)}27%{transform:scale(1.07)}}
  @keyframes wallet-heartbeat-pending{0%,18%,38%,100%{transform:scale(1)}9%{transform:scale(1.06)}27%{transform:scale(1.03)}}
  @keyframes wallet-heartbeat-active{0%,18%,38%,100%{transform:scale(1);box-shadow:0 0 0 3px #34c75925,0 0 9px #34c75970}9%{transform:scale(1.18);box-shadow:0 0 0 6px #34c75924,0 0 13px #34c75990}27%{transform:scale(1.09);box-shadow:0 0 0 4px #34c75925,0 0 10px #34c75980}}
  @keyframes wallet-line-breathe{0%,38%,100%{opacity:1}12%,28%{opacity:.78}}
}

.wallet-payment-summary{margin:6px 0 12px}.wallet-payment-summary h2{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.wallet-payment-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.wallet-payment-tab{display:flex;align-items:center;gap:8px;min-height:42px;padding:6px 10px;border:1px solid #e1e2e8;border-radius:12px;text-decoration:none;box-shadow:inset 0 1px 0 #fff,0 2px 5px #22222209;transition:transform .15s ease}.wallet-payment-tab.paid{background:linear-gradient(145deg,#fff,#edf7f0);border-color:#c8e0d1;color:#177743}.wallet-payment-tab.unpaid{background:linear-gradient(145deg,#fff,#fff0f2);border-color:#e9c8ce;color:#b42d36}.wallet-payment-label{display:flex;align-items:center;gap:5px;flex:1;min-width:0;font-size:12px;font-weight:650}.wallet-payment-label svg{width:16px;height:16px;flex:none}.wallet-payment-label .wallet-payment-arrow{display:none}.wallet-payment-tab strong{font-size:16px;line-height:1;font-weight:750;flex:none;font-variant-numeric:tabular-nums}.wallet-payment-tab small{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.wallet-payment-tab[aria-current=true]{border-color:currentColor;box-shadow:inset 0 0 0 1px currentColor}.wallet-payment-tab:focus-visible{outline:2px solid #5c86c6;outline-offset:2px}.wallet-payment-tab:active{transform:scale(.98)}.wallet-invoice-payment.paid strong{color:#177743}.wallet-invoice-payment.unpaid strong{color:#b42d36}@media(prefers-reduced-motion:reduce){.wallet-payment-tab{transition:none}}.wallet-outstanding{margin-top:6px;border:1px solid #e4d7d9;border-radius:12px;background:#fff;padding:8px 10px;display:flex;flex-direction:column;text-align:center;gap:3px}.wallet-outstanding span{font-size:12px;font-weight:600}.wallet-outstanding strong{font-size:18px;color:#b42d36;overflow-wrap:anywhere}.wallet-outstanding small{font-size:11px;color:#62646f}.wallet-invoice-payment{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:9px 12px;margin-bottom:10px;background:#f8f8fa;border-radius:11px;font-size:12px}.wallet-invoice-payment strong{text-align:right;overflow-wrap:anywhere}
/* Compact glass shipment cards: highlight the current milestone once. */
.shipments .wallet-order .wallet-order-details .progress-panel{margin:0 0 10px}
.shipments .wallet-order .wallet-order-details .stage-hero{display:grid;grid-template-columns:clamp(54px,11vw,90px) minmax(0,1fr) 24px;align-items:center;gap:12px;min-height:88px;padding:10px 14px;margin:0 0 10px;border:1px solid #ffffffef;border-radius:19px;background:linear-gradient(145deg,#fff 0%,#f9eff4 60%,#f2e3eb 100%);box-shadow:inset 0 1px 2px #fff,0 3px 10px #78204416}
.shipments .wallet-order .wallet-order-details .hero-art .stage-art{width:min(100%,80px);animation:none;filter:none}
.shipments .wallet-order .wallet-order-details .hero-copy{border-left:2px solid #d9bac7;padding-left:12px}
.shipments .wallet-order .wallet-order-details .hero-kicker{display:inline-block;color:white;background:linear-gradient(145deg,#a52a53,#721132);padding:3px 8px;border-radius:6px;letter-spacing:.055em;font-size:10px;margin-bottom:5px}
.shipments .wallet-order .wallet-order-details .hero-copy strong{color:#721132;font-size:clamp(17px,3.1vw,27px);font-weight:750;letter-spacing:-.025em;line-height:1.15}
.shipments .wallet-order .wallet-order-details .all-done{background:linear-gradient(145deg,#fff,#e5f5e9)}
.shipments .wallet-order .wallet-order-details .all-done .hero-kicker{background:#218446}
.shipments .wallet-order .wallet-order-details .all-done .hero-copy strong{color:#176145}
.wallet-stage-status{display:grid;place-items:center;width:22px;height:22px;border:3px solid #e9bfd1;border-top-color:#a5224e;border-radius:50%;box-sizing:border-box}
.wallet-stage-status.complete{background:#25aa52;border:0;color:#fff}.wallet-stage-status.complete svg{width:15px;height:15px}
@media(prefers-reduced-motion:no-preference){.wallet-stage-status:not(.complete){animation:stage-status-spin 1.8s linear infinite}@keyframes stage-status-spin{to{transform:rotate(360deg)}}}
.shipments .wallet-order .wallet-order-details .shipment-progress{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;padding:0;margin:0;background:none;border:0;box-shadow:none}
.shipments .wallet-order .wallet-order-details .shipment-progress li{display:flex;align-items:center;gap:8px;min-height:54px;min-width:0;padding:6px 10px;border-radius:13px;border:1px solid #fff;background:linear-gradient(155deg,#fffdfd,#f4f4f6);box-shadow:inset 0 1px 1px #fff,0 2px 5px #28233412;font-size:12px;color:#25242c;font-weight:600}
.shipments .wallet-order .wallet-order-details .shipment-progress li.completed{background:linear-gradient(155deg,#ffffff,#f4f6f5);border-color:#fff;color:#25242c}
.shipments .wallet-order .wallet-order-details .shipment-progress li.pending{background:linear-gradient(155deg,#fff,#ededf0);color:#696971}
.shipments .wallet-order .wallet-order-details .shipment-progress li:last-child:nth-child(odd){grid-column:1/-1}
.shipments .wallet-order .wallet-order-details .stage-visual{background:none;box-shadow:none;border-radius:0;flex:0 0 35px;width:35px;height:35px}
.shipments .wallet-order .wallet-order-details .stage-label{flex:1;min-width:0;border-left:1px solid #dcdce1;padding-left:8px;line-height:1.3}
.shipments .wallet-order .wallet-order-details .shipment-progress .progress-icon{margin-left:auto;flex:0 0 17px;width:17px;height:17px}
.shipments .wallet-order .wallet-order-details .shipment-progress .completed .progress-icon{background:linear-gradient(145deg,#49cf70,#15943c);color:#fff;border:0}
.shipments .wallet-order .wallet-tracking{gap:8px;margin:10px 0 8px}
.shipments .wallet-order .wallet-tracking .track-shipment,.shipments .wallet-order .wallet-tracking .wallet-copy{flex:1 1 0;min-width:0;min-height:44px;border-radius:14px}
.shipments .wallet-order .wallet-tracking .wallet-copy{background:linear-gradient(150deg,#fff,#f2f2f5);box-shadow:inset 0 1px 1px #fff,0 3px 8px #25212912}
@media(max-width:600px){.shipments .wallet-order .wallet-order-details .stage-hero{gap:8px;padding:9px 10px;min-height:76px}.shipments .wallet-order .wallet-order-details .hero-copy{padding-left:8px}.shipments .wallet-order .wallet-order-details .shipment-progress li{gap:4px;padding:5px 6px;min-height:53px;font-size:11px}.shipments .wallet-order .wallet-order-details .stage-visual{flex-basis:28px;width:28px;height:28px}.shipments .wallet-order .wallet-order-details .stage-label{padding-left:5px}.shipments .wallet-order .wallet-order-details .shipment-progress .progress-icon{flex-basis:14px;width:14px;height:14px}}
@media(max-width:350px){.shipments .wallet-order .wallet-order-details .shipment-progress{grid-template-columns:1fr}}

/* Always-visible stages and larger order-details control. */
.wallet-stage-overview{margin:0 0 10px;padding:11px 10px;border:1px solid #e5e1e6;border-radius:14px;background:linear-gradient(150deg,#fff,#f5f4f6);box-shadow:inset 0 1px 1px #fff}
.wallet-stage-heading{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:#66636b;margin-bottom:9px}.wallet-stage-heading strong{color:#30242c;font-size:12px}.wallet-stage-segments{display:grid!important;grid-template-columns:repeat(var(--stage-count),minmax(0,1fr));gap:4px;list-style:none!important;padding:0!important;margin:0!important}.wallet-stage-segments li{display:flex!important;flex-direction:column;align-items:center;gap:5px;min-width:0;border:0!important;padding:0!important;text-align:center}.wallet-segment{display:block;width:100%;height:7px;border-radius:99px;background:#dcdce2}.wallet-stage-segments .completed .wallet-segment{background:linear-gradient(180deg,#79e3a9,#239957);box-shadow:0 1px 3px #238e4a25}.wallet-stage-segments .in-progress .wallet-segment{background:linear-gradient(90deg,#8e1744,#e75180,#8e1744);background-size:200% 100%;box-shadow:0 0 6px #e7518055}.wallet-segment-label{font-size:clamp(8px,1.6vw,10px);line-height:1.2;overflow-wrap:anywhere;color:#706b74}.wallet-stage-segments .completed .wallet-segment-label{color:#167443}.wallet-stage-segments .in-progress .wallet-segment-label{color:#8e1744;font-weight:750}.wallet-stage-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.shipments .wallet-order .wallet-order-details>summary{display:flex;align-items:center;gap:9px;min-height:48px;padding:12px 14px;margin:7px 0;border:1px solid #e9c6d3;border-radius:14px;background:linear-gradient(155deg,#fff,#f8e7ee);color:#8e1744;font-size:15px;font-weight:750;box-shadow:inset 0 1px 1px #fff,0 3px 8px #8e174414;cursor:pointer}.wallet-order-prompt{font-size:11px;font-weight:500;color:#79616c;margin-left:auto}.shipments .wallet-order .wallet-order-details>summary .wallet-chevron{margin-left:0;flex:none}.wallet-order-details>summary:focus-visible{outline:2px solid #8e1744;outline-offset:2px}
@media(max-width:420px){.wallet-stage-segments{gap:3px}.wallet-segment-label{font-size:8px}.wallet-order-prompt{display:none}.shipments .wallet-order .wallet-order-details>summary .wallet-chevron{margin-left:auto}}
@media(prefers-reduced-motion:no-preference){.wallet-stage-segments .in-progress .wallet-segment{animation:wallet-segment-flow 2.5s linear infinite}.wallet-order-details:not([open])>summary .wallet-chevron{animation:wallet-detail-cue 2.6s ease-in-out infinite}@keyframes wallet-segment-flow{to{background-position:200% 0}}@keyframes wallet-detail-cue{0%,70%,100%{translate:0 0}82%{translate:0 3px}}}

/* Glass journey buttons: actual milestones only, never simulate completion. */
.wallet-stage-overview{padding:12px 8px;background:linear-gradient(155deg,#fff,#f2f1f6);border-color:#e5e4eb;border-radius:18px;box-shadow:inset 0 1px 2px #fff,0 3px 9px #3423420b}
.wallet-stage-segments{gap:7px}.wallet-stage-segments li{position:relative}.wallet-glass-stage{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:100%;min-height:72px;padding:7px 3px;border:1px solid #e0dfe7;border-radius:13px;background:linear-gradient(155deg,#fff,#ecebf1);box-shadow:inset 0 1px 2px #fff,0 2px 5px #302b4510;color:#64616e;cursor:pointer;font:inherit;transition:transform .15s ease,box-shadow .15s ease}.wallet-glass-stage:active{transform:scale(.97)}.wallet-glass-stage:focus-visible{outline:2px solid #8867dd;outline-offset:2px}.wallet-stage-symbol{display:grid;place-items:center;width:22px;height:22px}.wallet-stage-symbol svg{width:20px;height:20px}.wallet-stage-dot{height:11px;width:11px;border:2px solid currentColor;border-radius:50%}.wallet-stage-segments .completed .wallet-glass-stage{background:linear-gradient(155deg,#fafffc,#dff3e8);border-color:#c8e7d7;color:#23834d}.wallet-stage-segments .in-progress .wallet-glass-stage{background:linear-gradient(145deg,#f6f2ff,#ded2ff);border-color:#a78be8;color:#6442b8;box-shadow:inset 0 1px 2px #fff,0 2px 8px #9b7dd82f}.wallet-stage-segments .photo-stage .wallet-glass-stage{border-color:#bfa8ed}.wallet-stage-segments .photo-stage.pending .wallet-glass-stage{color:#7250bf;background:linear-gradient(150deg,#fff,#f0eaff)}.wallet-segment-label{font-size:11px;white-space:normal;line-height:1.2;font-weight:650}.wallet-stage-media{margin:10px 0;padding:12px;border:1px solid #e4e0ed;border-radius:14px;background:#faf9fd}.wallet-stage-media h3{margin:0 0 6px;font-size:14px}.wallet-stage-media p{font-size:12px;margin:4px 0;color:#69616f}.wallet-stage-media:focus{outline:2px solid #a98ee8}
.wallet-visible-qc{padding:10px 12px;margin:9px 0;background:#fff;border-color:#e9dbe2}
.wallet-visible-qc .qc-gallery{margin:0}
.wallet-visible-qc .shipment-photos{display:flex;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin;gap:7px;margin-top:7px;padding:0 0 4px;scroll-snap-type:x proximity}
.wallet-visible-qc .shipment-photos a{display:block;flex:0 0 86px;aspect-ratio:1;border-radius:10px;overflow:hidden;background:#f3f1f4;scroll-snap-align:start}
.wallet-visible-qc .shipment-photos img{display:block;width:100%;height:100%;object-fit:cover}
@media(max-width:600px){.wallet-visible-qc .shipment-photos a{flex-basis:76px}}.wallet-package-image{display:block;width:min(100%,280px);margin-top:8px}.wallet-package-image img{width:100%;max-height:240px;object-fit:contain;border-radius:12px;background:#fff}
@media(max-width:660px){.wallet-stage-segments{grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}.wallet-glass-stage{min-height:64px}.wallet-segment-label{font-size:10px}}


@font-face{font-family:"Instrument Sans";src:url("/fonts/instrument-sans.ttf") format("truetype");font-style:normal;font-weight:400 700;font-display:swap}
.portal-boc-logo{object-fit:cover!important;object-position:left center}
.private-updates{font-family:"Instrument Sans",system-ui,sans-serif;margin:10px 0 14px;border:1px solid #e6dce4;border-radius:17px;background:linear-gradient(145deg,#fffffff5,#f8f3f8dc);color:#17171b;box-shadow:inset 0 1px 0 #fff,0 4px 14px #3822320d;-webkit-backdrop-filter:blur(16px) saturate(140%);backdrop-filter:blur(16px) saturate(140%)}
.private-updates-panel>summary{display:flex;align-items:center;gap:10px;min-height:58px;padding:9px 12px;margin:0;border:0;box-sizing:border-box;cursor:pointer}
.private-updates-panel>summary:focus-visible{outline:2px solid #a31136;outline-offset:-3px;border-radius:16px}
.private-updates-logo{display:block;flex:none;border-radius:6px;object-fit:contain}
.private-updates-summary-copy{flex:1;min-width:0;border-left:1px solid #e5e5e9;padding-left:10px}
.private-updates-heading{display:block;font-size:13px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
.private-updates-preview{display:block;margin-top:3px;font-size:12px;font-weight:400;line-height:1.3;color:#565963;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.private-updates-panel[open]>summary .private-updates-preview{display:none}
.private-updates-panel>summary .wallet-chevron{flex:none;margin:0 2px 0 0}
.private-updates-content{border-top:1px solid #e5e5e9;padding:0 12px 4px}
.private-update-unread{flex:none;padding:3px 7px;border-radius:999px;background:#fae2eb;color:#a81136;font-size:11px;font-weight:700;line-height:1.2;white-space:nowrap}
.private-update-unread:not([hidden])::after{content:" new"}
.private-update-unread[hidden]{display:none}
.private-update-item{padding:8px 0;overflow-wrap:anywhere}.private-update-item+.private-update-item{border-top:1px solid #eee8ec}
.private-update-meta{font-size:10px;color:#79717a;margin-bottom:5px}.private-update-item h3{font-size:13px;margin:0 0 5px;font-weight:700}.private-update-item p{font-size:13px;line-height:1.5;margin:0;white-space:pre-wrap}.private-update-attachments{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}.private-update-photo{display:block;width:74px;height:74px;border-radius:8px;overflow:hidden;background:#f3f1f4}.private-update-photo img{width:100%;height:100%;object-fit:cover}.private-update-file,.private-update-pages a{font-size:11px;color:#8e1744;padding:7px 9px;border:1px solid #e8d9e0;border-radius:8px;text-decoration:none}.private-update-pages{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}

/* Decorative, header-only money and product rain. No scripts or network assets. */
.portal-rain-header{position:relative;isolation:isolate;display:grid;place-items:center;min-height:clamp(105px,23vw,145px);margin:0 0 14px;overflow:hidden;background:radial-gradient(ellipse at top,#fff0f0a0,transparent 75%)}
.portal-rain-header .portal-brand{position:relative;z-index:1;margin:0}
.portal-rain-layer{position:absolute;inset:0;overflow:hidden;pointer-events:none;user-select:none;mask-image:linear-gradient(to bottom,#000 0%,#000 55%,transparent 100%)}
.portal-rain-particle{position:absolute;top:0;left:var(--x);font-size:var(--s);line-height:1;opacity:0;animation:portal-rain-fall calc(var(--d) * .85) var(--delay) linear infinite}
.portal-rain-particle:nth-child(3n){--drift:-12px;--spin:-42deg;--tilt:-26deg;--peak:.54}.portal-rain-particle:nth-child(3n+1){--drift:14px;--spin:48deg;--tilt:22deg;--peak:.65}
@keyframes portal-rain-fall{0%{transform:perspective(110px) translate3d(0,-30px,0) rotateZ(-25deg) rotateY(-15deg);opacity:0}14%{opacity:var(--peak,.58)}48%{transform:perspective(110px) translate3d(4px,54px,0) rotateZ(8deg) rotateY(var(--tilt,15deg));opacity:var(--peak,.58)}70%{opacity:calc(var(--peak,.58) * .65)}100%{transform:perspective(110px) translate3d(var(--drift,10px),145px,0) rotateZ(var(--spin,35deg)) rotateY(10deg);opacity:0}}
.portal-rain-pause{position:absolute;top:4px;right:4px;width:28px;height:28px;opacity:0;z-index:3;cursor:pointer;margin:0}
.portal-rain-toggle{position:absolute;top:4px;right:4px;z-index:2;width:28px;height:28px;display:grid;place-items:center;border-radius:50%;background:#ffffffb5;color:#6b6468;cursor:pointer}
.portal-rain-toggle span::before{content:"Ⅱ";font-size:13px;font-weight:700}
.portal-rain-pause:checked~.portal-rain-toggle span::before{content:"▶";font-size:11px}
.portal-rain-pause:checked~.portal-rain-layer .portal-rain-particle{animation-play-state:paused}
.portal-rain-pause:focus-visible+.portal-rain-toggle{outline:2px solid #b42333;outline-offset:1px}

.portal-special-layer,.portal-celebration{position:absolute;inset:0;overflow:hidden;pointer-events:none;user-select:none}
.portal-special{position:absolute;top:8px;left:0;width:42px;height:42px;opacity:0;animation-duration:42s;animation-timing-function:linear;animation-iteration-count:infinite;animation-fill-mode:both}
.portal-special svg{width:100%;height:100%;display:block;overflow:visible}
.portal-special-ship{top:56%;animation-name:portal-special-cross;animation-delay:0s}
.portal-special-plane{top:42%;animation-name:portal-special-flight;animation-delay:6s}
.portal-special-drone{top:13%;animation-name:portal-special-drone;animation-delay:12s}
.portal-special-box{left:12%;top:18%;animation-name:portal-special-spot;animation-delay:18s}
.portal-special-globe{left:78%;top:10%;animation-name:portal-special-spot;animation-delay:24s}
.portal-special-parachute{left:17%;top:0;animation-name:portal-special-drop;animation-delay:30s}
.portal-special-crane{left:77%;top:10%;animation-name:portal-special-spot;animation-delay:36s}
.portal-drone-rotor{transform-origin:32px 12px;animation:portal-rotor .25s linear infinite}
.portal-box-products{animation:portal-box-pop 42s 18s linear infinite;transform-origin:32px 35px}
.portal-globe-grid{transform-origin:32px 32px;animation:portal-globe-spin 2s ease-in-out infinite alternate}
.portal-globe-route{animation:portal-route-dash 2s linear infinite}
.portal-crane-load{animation:portal-crane-hoist 2s ease-in-out infinite alternate}
@keyframes portal-special-cross{0%{left:-48px;opacity:0}2%{opacity:.8}9%{opacity:.8}12%{left:100%;opacity:0}100%{left:100%;opacity:0}}
@keyframes portal-special-flight{0%{left:-48px;transform:translateY(20px);opacity:0}2%{opacity:.8}9%{opacity:.8}12%,100%{left:100%;transform:translateY(-75px);opacity:0}}
@keyframes portal-special-drone{0%{left:100%;transform:translateY(0);opacity:0}2%{opacity:.85}6%{transform:translateY(9px)}10%{opacity:.85}13%,100%{left:-48px;transform:translateY(0);opacity:0}}
@keyframes portal-special-spot{0%{opacity:0;transform:scale(.75)}2%,9%{opacity:.8;transform:scale(1)}12%,100%{opacity:0;transform:scale(.9)}}
@keyframes portal-special-drop{0%{transform:translateY(-50px) rotate(-7deg);opacity:0}2%{opacity:.85}6%{transform:translateY(45px) rotate(8deg)}10%{opacity:.85}13%,100%{transform:translateY(145px) rotate(-6deg);opacity:0}}
@keyframes portal-rotor{50%{transform:scaleX(.35)}}
@keyframes portal-box-pop{0%,1%{transform:translateY(16px) scale(.3);opacity:0}4%,9%{transform:translateY(-8px) scale(1);opacity:1}12%,100%{opacity:0}}
@keyframes portal-globe-spin{to{transform:scaleX(.42)}}
@keyframes portal-route-dash{to{stroke-dashoffset:-14}}
@keyframes portal-crane-hoist{to{transform:translateY(-9px)}}
.portal-celebration{z-index:2}
.portal-celebration-particle{position:absolute;left:var(--cx);top:48%;font-size:22px;opacity:0;animation:portal-celebration-burst 2.4s var(--cd) ease-out both;color:var(--cc,#198754);font-weight:800;line-height:1}
@keyframes portal-celebration-burst{0%{opacity:0;transform:translateY(12px) scale(.5)}16%{opacity:1}58%{opacity:.9;transform:translate(var(--dx),-36px) scale(1.1) rotate(-12deg)}100%{opacity:0;transform:translate(var(--dx),55px) scale(.9) rotate(20deg)}}
.portal-rain-pause:checked~.portal-special-layer *,.portal-rain-pause:checked~.portal-celebration *{animation-play-state:paused}
@media(prefers-reduced-motion:reduce){.portal-special-layer,.portal-celebration{display:none}}

@media(max-width:600px){.portal-rain-header{margin-bottom:8px}}
@media(prefers-reduced-motion:reduce){.portal-rain-layer,.portal-rain-pause,.portal-rain-toggle{display:none}.portal-rain-header{min-height:0;background:none}}
` + quoteRequestStyles;

const refreshScript = `let googleWalletBusy = false;
function requestGoogleWallet(action) {
  const url = new URL(location.href);
  url.search = '';
  return fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action}),
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  });
}
requestGoogleWallet('google-wallet-status').then(async response => {
  if (response.ok && (await response.json()).enabled === true) {
    document.documentElement.classList.add('google-wallet-enabled');
  }
}).catch(() => {});
document.addEventListener('click', async event => {
  const button = event.target.closest?.('button[data-add-google-wallet]');
  if (!button || googleWalletBusy) return;
  const feedback = button.parentElement.querySelector('.customer-pass-status');
  googleWalletBusy = true;
  button.disabled = true;
  feedback.textContent = 'Preparing your membership card…';
  try {
    const response = await requestGoogleWallet('add-google-wallet');
    if (!response.ok) throw new Error();
    const result = await response.json();
    const saveUrl = new URL(result.url);
    if (saveUrl.origin !== 'https://pay.google.com' || !saveUrl.pathname.startsWith('/gp/v/save/')) throw new Error();
    location.assign(saveUrl.href);
  } catch {
    feedback.textContent = 'Could not open Google Wallet. Try again.';
  } finally {
    googleWalletBusy = false;
    button.disabled = false;
  }
});
const walletOpen=new Map();document.addEventListener('click',e=>{const button=e.target.closest?.('button[data-stage-open]');if(!button)return;const card=button.closest('.wallet-order');const details=card?.querySelector('.wallet-order-details');const target=button.dataset.stageOpen?document.getElementById(button.dataset.stageOpen):details;if(details&&(!target||target===details||details.contains(target)))details.open=true;if(target){target.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});if(button.dataset.stageOpen)target.focus({preventScroll:true})}});document.addEventListener('toggle',e=>{const el=e.target;if(el instanceof HTMLDetailsElement&&el.matches('.wallet-details'))walletOpen.set(el.dataset.order,el.open)},true);document.addEventListener('click',async e=>{const button=e.target.closest?.('.wallet-copy');if(!button)return;try{await navigator.clipboard.writeText(button.dataset.copy);button.textContent='Copied'}catch{button.textContent=button.dataset.copyLabel?'Select the number above':'Select tracking number above'}setTimeout(()=>{if(button.isConnected)button.textContent=button.dataset.copyLabel||'Copy tracking no.'},2000)});let busy=false,etag='',qcBusy=false;document.addEventListener('click',async e=>{const button=e.target.closest?.('button[data-qc]');if(!button||qcBusy)return;const panel=button.closest('.qc-decision');if(!panel)return;const decision=button.dataset.qc;const reason=(panel.querySelector('textarea')?.value||'').trim();const feedback=panel.querySelector('.qc-feedback');if(decision==='ISSUE'&&!reason){feedback.textContent='Please describe the issue.';return}if(decision==='APPROVED'&&!window.confirm('Approve these QC photos and allow shipment?'))return;qcBusy=true;const buttons=panel.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);feedback.textContent='Submitting…';try{const url=new URL(location.href);url.search='';const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number:panel.dataset.number,revision:panel.dataset.revision,decision,reason}),cache:'no-store',credentials:'same-origin',redirect:'error'});if(!response.ok)throw Error('The decision could not be confirmed. Refresh and check your order.');location.reload()}catch(err){feedback.textContent=err.message||'Please refresh and check your order.';buttons.forEach(b=>b.disabled=false)}finally{qcBusy=false}});async function refreshOrders(){if(busy||qcBusy||googleWalletBusy||document.querySelector('.portal-rfq-dialog[open]')||document.hidden||window.getSelection()?.toString()||document.querySelector('.qc-report[open]'))return;busy=true;try{const url=new URL(location.href);url.searchParams.set('enriched','1');const response=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers:etag?{'If-None-Match':etag}:{}});if(response.status===304)return;if(!response.ok&&response.status!==404)return;const doc=new DOMParser().parseFromString(await response.text(),'text/html');const next=doc.querySelector('main');const current=document.querySelector('main');if(!next||!current||googleWalletBusy||document.querySelector('.portal-rfq-dialog[open]'))return;if(next.innerHTML!==current.innerHTML){const y=window.scrollY;const rain=current.querySelector('.portal-rain-header'),nextRain=next.querySelector('.portal-rain-header');if(rain&&nextRain){rain.dataset.rainState=nextRain.dataset.rainState||'';nextRain.replaceWith(rain)}current.replaceChildren(...Array.from(next.childNodes));for(const el of current.querySelectorAll('.wallet-details')){if(walletOpen.has(el.dataset.order))el.open=walletOpen.get(el.dataset.order)}window.scrollTo(0,y)}delete current.dataset.deferred;etag=response.headers.get('etag')||''}catch{}finally{busy=false;void syncPrivateUpdates();syncPortalRain()}}if(document.querySelector('main[data-deferred]'))setTimeout(refreshOrders,500);setInterval(refreshOrders,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshOrders()});` + quoteRequestScript + `
let privateUpdatesReadThrough='',privateUpdatesAnimatedThrough='',privateUpdatesMarkBusy=false;
async function syncPrivateUpdates(){
  const panel=document.querySelector('.private-updates-panel');
  if(!panel)return;
  const badge=panel.querySelector('.private-update-unread');
  const through=panel.dataset.readThrough||'';
  if(!badge||!through)return;
  if(privateUpdatesReadThrough>=through){badge.hidden=true;badge.dataset.count='0';badge.textContent='0';badge.setAttribute('aria-label','0 unread updates');return;}
  if(document.hidden||Number(badge.dataset.count)<=0)return;
  if(!panel.open){
    if(through>privateUpdatesAnimatedThrough){
      privateUpdatesAnimatedThrough=through;
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
        panel.querySelector('.private-updates-logo')?.animate?.([
          {transform:'scale(1)',filter:'drop-shadow(0 0 0 transparent)'},
          {transform:'scale(1.12)',filter:'drop-shadow(0 0 5px #e3214666)'},
          {transform:'scale(1)',filter:'drop-shadow(0 0 0 transparent)'}
        ],{duration:470,easing:'ease-in-out'});
        badge.animate?.([{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'scale(1)'}],
          {duration:300,easing:'ease-out'});
      }
    }
    return;
  }
  if(privateUpdatesMarkBusy)return;
  privateUpdatesMarkBusy=true;
  try{
    const url=new URL(location.href);url.search='';url.hash='';
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'customer-updates-mark-read',through}),cache:'no-store',credentials:'same-origin',redirect:'error'});
    if(!response.ok)return;
    privateUpdatesReadThrough=through;
    const current=document.querySelector('.private-updates-panel');
    const currentBadge=current?.querySelector('.private-update-unread');
    if(currentBadge&&current.dataset.readThrough<=through){currentBadge.hidden=true;currentBadge.dataset.count='0';currentBadge.textContent='0';currentBadge.setAttribute('aria-label','0 unread updates');}
  }catch{}finally{privateUpdatesMarkBusy=false;}
}
document.addEventListener('toggle',e=>{if(e.target instanceof HTMLDetailsElement&&e.target.matches('.private-updates-panel')&&e.target.open)void syncPrivateUpdates()},true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void syncPrivateUpdates()});
void syncPrivateUpdates();

let portalRainPrevious=null;
const portalRainTiers=['BRONZE','SILVER','GOLD','PLATINUM'];
function syncPortalRain(){
  const header=document.querySelector('.portal-rain-header');
  if(!header)return;
  let state;try{state=JSON.parse(header.dataset.rainState||'null')}catch{return}
  if(!state||!state.ready||!state.scope||!state.orders)return;
  const key='sc-portal-rain-v2:'+state.scope;
  let previous=portalRainPrevious?.scope===state.scope?portalRainPrevious:null;
  if(!previous){try{previous=JSON.parse(localStorage.getItem(key)||'null')}catch{}}
  const events=new Set();
  if(previous?.scope===state.scope&&previous.orders){
    for(const [id,flags] of Object.entries(state.orders)){
      if(!Object.prototype.hasOwnProperty.call(previous.orders,id))continue;
      const added=flags&~previous.orders[id];
      if(added&1)events.add('payment');
      if(added&2)events.add('warehouse');
      if(added&4)events.add('qc');
      if(added&8)events.add('shipped');
    }
    const oldTier=portalRainTiers.indexOf(previous.tier),newTier=portalRainTiers.indexOf(state.tier);
    if(oldTier>=0&&newTier>oldTier)events.add('tier');
  }
  portalRainPrevious=state;
  try{localStorage.setItem(key,JSON.stringify(state))}catch{}
  if(!events.size||document.hidden||header.querySelector('.portal-rain-pause')?.checked||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const layer=header.querySelector('.portal-celebration');
  if(!layer)return;
  const icons={payment:['💵','💸','💵'],warehouse:['📦','📦','📦'],qc:['✓','✓','✓'],shipped:['🚢','✈️','🚚'],tier:['🏆','🎉','💎']};
  const colors={BRONZE:'#a96e43',SILVER:'#8b98aa',GOLD:'#ac812d',PLATINUM:'#65748c'};
  layer.replaceChildren();
  [...events].slice(0,5).forEach((event,index)=>{
    for(let i=0;i<3;i++){
      const el=document.createElement('span');el.className='portal-celebration-particle';el.textContent=icons[event][i];
      el.style.setProperty('--cx',String(12+((index*27+i*31)%76))+'%');
      el.style.setProperty('--cd',String(index*.22+i*.12)+'s');
      el.style.setProperty('--dx',String(i===1?18:-12)+'px');
      if(event==='tier')el.style.setProperty('--cc',colors[state.tier]||'#65748c');
      el.addEventListener('animationend',()=>el.remove(),{once:true});layer.append(el);
    }
  });
}
syncPortalRain();

`;


function portalRainSnapshot(shipments: Shipment[], tier: unknown, token: string, ready: boolean) {
  const orders: Record<string, number> = {};
  if (ready) for (const shipment of shipments) {
    if (!isPaymentInvoice(shipment) || shipment.status === 'CANCELLED' || shipment.status === 'VOID') continue;
    const { stages } = portalProgress(shipment);
    const completed = (value: string) => stages.some(stage => stage.value === value && stage.state === 'completed');
    const flags = (invoiceBalance(shipment)?.paid ? 1 : 0) | (completed('WAREHOUSE_RECEIVED') ? 2 : 0) |
      (completed('QC_COMPLETED') && shipment.qcApprovalState !== 'ISSUE' && shipment.qcApprovalState !== 'PENDING' ? 4 : 0) |
      (walletState(shipment).shipped ? 8 : 0);
    orders[createHash('sha256').update(shipment.number).digest('hex').slice(0, 20)] = flags;
  }
  return escapeHtml(JSON.stringify({ scope: createHash('sha256').update(token).digest('hex').slice(0, 24), ready, tier: isCustomerTier(tier) ? tier : null, orders }));
}
function portalRainSpecials() {
  const svg = (body: string, view = '0 0 64 64') => '<svg viewBox="' + view + '" aria-hidden="true" focusable="false">' + body + '</svg>';
  const item = (kind: string, body: string) => '<span class="portal-special portal-special-' + kind + '">' + body + '</span>';
  const ship = svg('<path d="M4 39h56l-9 13H15Z" fill="#a62235"/><path d="M7 56q7-4 14 0t14 0t14 0t10 0" fill="none" stroke="#7ca8c8" stroke-width="2"/><rect x="9" y="29" width="14" height="10" fill="#f6f7f8" stroke="#8d9299"/><rect x="24" y="29" width="14" height="10" fill="#d83446"/><rect x="39" y="29" width="14" height="10" fill="#e6e8eb" stroke="#8d9299"/><rect x="13" y="20" width="11" height="8" fill="#d83446"/><path d="M48 29V17h9v22H48" fill="#f7f7f7" stroke="#8d9299"/>');
  const plane = svg('<path d="M2 45 34 29" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M2 53 28 40" stroke="#dce9f4" stroke-width="2" stroke-linecap="round"/><path d="m9 34 16-8 5-19 5-3 1 19 16-8q8-3 10 1t-6 8l-16 9 14 13-5 3-21-9-12 7-6-2 8-11-9 3Z" fill="#fff" stroke="#899dab" stroke-width="1.5"/><path d="m14 33 7 4-4 4-5-4Z" fill="#b42333"/>');
  const drone = svg('<path d="M14 16h36M19 16l9 10m17-10-9 10M32 27v9" stroke="#7a8390" stroke-width="2" fill="none"/><g class="portal-drone-rotor" stroke="#9da9b5" stroke-width="2"><path d="M3 12h23M38 12h23"/></g><rect x="24" y="20" width="16" height="10" rx="4" fill="#b42333"/><path d="M32 34v5m-9 0h18v15H23Z" fill="#d9a96d" stroke="#966b41"/><path d="M32 39v15" stroke="#f9e4c6"/>');
  const box = svg('<g class="portal-box-products"><text x="11" y="26" font-size="14">👕</text><text x="29" y="19" font-size="14">📱</text><text x="44" y="28" font-size="13">🎧</text></g><path d="M16 33h32v22H16Z" fill="#d4a36b" stroke="#9d754d"/><path d="M16 33 7 23h19l6 10 6-10h19L48 33" fill="#f1d1a7" stroke="#9d754d"/><path d="M32 33v22" stroke="#a7794a"/>');
  const globe = svg('<circle cx="32" cy="32" r="23" fill="#b9e0f0" stroke="#669eb7" stroke-width="1.5"/><g class="portal-globe-grid" fill="none" stroke="#689cb6"><ellipse cx="32" cy="32" rx="11" ry="23"/><path d="M10 32h44M14 21h36M14 43h36"/><path d="M32 9v46"/></g><path class="portal-globe-route" d="M13 39Q24 6 49 29Q54 39 29 47" fill="none" stroke="#b42333" stroke-width="2" stroke-dasharray="4 3"/><circle cx="13" cy="39" r="3" fill="#b42333"/><circle cx="49" cy="29" r="3" fill="#b42333"/>');
  const parachute = svg('<path d="M5 22Q7 2 32 2t27 20Q49 15 40 22Q32 15 24 22Q15 15 5 22Z" fill="#c72b3e" stroke="#a52030"/><path d="M24 22Q24 7 32 2Q40 7 40 22" fill="#fff"/><path d="m5 22 20 20m34-20L39 42M24 22l5 20m11-20-5 20" fill="none" stroke="#7f8990"/><rect x="22" y="40" width="20" height="20" rx="1" fill="#fff" stroke="#a52030"/><image href="' + sevenColorMark + '" x="24" y="42" width="16" height="16"/>');
  const crane = svg('<path d="M11 58V5h42M6 58h18M11 5l14 9m-14 7 14-7m-14 7 14 9m-14 7 14-7M25 58V5" stroke="#b42333" stroke-width="2.5" fill="none"/><g class="portal-crane-load"><path d="M49 6v29l-15 8m15-8 12 8" stroke="#777d86" fill="none"/><rect x="32" y="42" width="30" height="15" rx="1" fill="#fff" stroke="#a52030"/><path d="M35 44v11m4-11v11m18-11v11" stroke="#d7a5ac"/><image href="' + sevenColorMark + '" x="42" y="43" width="13" height="13"/></g>');
  return '<div class="portal-special-layer" aria-hidden="true">' + item('ship', ship) + item('plane', plane) + item('drone', drone) + item('box', box) + item('globe', globe) + item('parachute', parachute) + item('crane', crane) + '</div><div class="portal-celebration" aria-hidden="true"></div>';
}

function documentBody(content: string, status = 200, options: { deferred?: boolean; ifNoneMatch?: string | null; branded?: boolean } = {}) {
  const nonce = randomBytes(16).toString('base64');
  const live = status === 200;
  // Weak ETag compares the rendered data and design, excluding the per-response CSP nonce.
  const etag = live ? 'W/"' + createHash('sha256').update(content).update(styles).update(refreshScript).update(String(options.deferred ?? false)).update(String(options.branded ?? false)).digest('hex') + '"' : null;
  if (etag && options.ifNoneMatch === etag) return new Response(null, { status: 304, headers: { ...headers, ETag: etag } });
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="theme-color" content="#f3f3f5">' +
    '<title>Customer orders &amp; shipments · ' + (options.branded ? 'Sourcing Center' : 'SoloFlow') + '</title><style>' + styles + '</style><body><main' + (options.deferred ? ' data-deferred="true"' : '') + '>' + content + '</main>' + (live ? '<script nonce="' + nonce + '">' + refreshScript + '</script>' : '') + '</body></html>';
  // The branded forwarding route can stream this already-prepared representation.
  const output = options.branded ? html.replace(/(src="|url\(')(\/(?:icons|uploads)\/)/g, '$1https://soloflow.practicalthings.store$2') : html;
  return new Response(output, { status, headers: live ? { ...headers, ETag: etag!, ...(options.branded ? { 'X-Portal-Representation': 'sourcing-center' } : {}), 'Content-Security-Policy': headers['Content-Security-Policy'] + "; script-src 'nonce-" + nonce + "'; connect-src 'self'" } : headers });
}

export async function POST(request: Request, {params}: {params: Promise<{token:string}>}) {
  const {token}=await params;
  const origin=request.headers.get('origin');
  if(!origin || !['https://sourcing.center','https://www.sourcing.center','https://soloflow.practicalthings.store'].includes(origin) || !/^(?:[A-Za-z0-9_-]{43}|[A-Za-z0-9_-]{22})$/.test(token) || request.headers.get('content-type')?.split(';')[0]!=='application/json') return new Response(null,{status:403,headers});
  try {
    const length=Number(request.headers.get('content-length')||0);
    if(length>8_500_000)return new Response(null,{status:413,headers});
    const raw=await request.text();if(raw.length>8_500_000)return new Response(null,{status:413,headers});
    const parsed=JSON.parse(raw);
    const { action, number, revision, decision, reason } = parsed;
    if (action==='rfq-submit'||action==='rfq-list') {
      const result=await fetch(getServerApiBaseUrl()+'/dropship-portal/quote-requests',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...parsed,token,operation:action==='rfq-submit'?'submit':'list'}),
        cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45_000),
      });
      if(!result.ok){
        const data=await result.json().catch(()=>({}));
        return Response.json({message:result.status===400&&typeof data.message==='string'?data.message:'Could not complete quote request. Please try again.'},{status:result.status===400?400:result.status===404?404:503,headers:{'Cache-Control':'private, no-store'}});
      }
      return Response.json(await result.json(),{headers:{'Cache-Control':'private, no-store'}});
    }
    if(raw.length>6000)return new Response(null,{status:413,headers});
    if(action==='customer-updates-mark-read'){
      if(typeof parsed.through!=='string'||parsed.through.length>30)return Response.json({ok:false},{status:400,headers:{'Cache-Control':'private,no-store'}});
      const result=await fetch(getServerApiBaseUrl()+'/dropship-portal/customer-updates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,operation:'mark-read',through:parsed.through}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
      return Response.json({ok:result.ok},{status:result.ok?200:result.status===404?404:result.status===400?400:503,headers:{'Cache-Control':'private,no-store'}});
    }
    if (action === 'add-google-wallet' || action === 'google-wallet-status') {
      const checking = action === 'google-wallet-status';
      const responseHeaders = { ...headers, 'Content-Type': 'application/json; charset=utf-8' };
      const result = await fetch(getServerApiBaseUrl() + '/dropship-portal/wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, operation: checking ? 'status' : 'save' }),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(checking ? 2500 : 55_000),
      });
      if (!result.ok) return Response.json({ ok: false }, { status: 503, headers: responseHeaders });
      if (checking) {
        const { enabled } = await result.json();
        return Response.json({ enabled: enabled === true }, { headers: responseHeaders });
      }
      const { url } = await result.json();
      const saveUrl = new URL(url);
      if (saveUrl.origin !== 'https://pay.google.com' || !saveUrl.pathname.startsWith('/gp/v/save/')) throw new Error('Invalid Google Wallet URL');
      return Response.json({ url: saveUrl.href }, { headers: responseHeaders });
    }
    const result=await fetch(getServerApiBaseUrl()+'/dropship-portal/qc-decision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,number,revision,decision,reason}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
    return Response.json({ok:result.ok},{status:result.ok?200:result.status===404?404:result.status===400?409:503,headers:{'Cache-Control':'private,no-store'}});
  }catch{return Response.json({ok:false},{status:503,headers:{'Cache-Control':'private,no-store'}})}
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const search = new URL(request.url).searchParams;
  const view = search.get('view') === 'grid' ? 'grid' : 'list';
  const enriched = search.get('enriched') === '1';
  const receipt = search.get('receipt');
  const unavailable = '<h1>Private shipment link unavailable</h1><p>Ask your supplier for a new link.</p>';
  if (!/^(?:[A-Za-z0-9_-]{43}|[A-Za-z0-9_-]{22})$/.test(token)) return documentBody(unavailable, 404);
  if (receipt !== null) {
    if (!receipt.trim() || receipt.length > 250) return new Response(null, { status: 404, headers });
    try { return await paymentReceipt(token, receipt); }
    catch { return new Response(null, { status: 503, headers }); }
  }
  const wise = search.get('payWise'), kem = search.get('payKem');
  if (wise !== null || kem !== null) {
    const number = wise ?? kem!;
    if ((wise !== null && kem !== null) || !number.trim() || number.length > 250) return new Response(null, { status: 404, headers });
    try { return await invoicePayment(token, number, wise !== null ? 'wise' : 'kem'); }
    catch { return new Response(null, { status: 503, headers }); }
  }
  const invoiceNumber = search.get('invoice');
  if (invoiceNumber !== null) {
    if (!invoiceNumber.trim() || invoiceNumber.length > 250) return new Response(null, { status: 404, headers });
    try { return await invoiceDownload(token, invoiceNumber); }
    catch { return new Response(null, { status: 503, headers }); }
  }
  const updateAttachmentId=search.get('updateAttachment');
  if(updateAttachmentId!==null){
    const fileHeaders={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; sandbox"};
    if(!/^[a-z0-9]{20,40}$/.test(updateAttachmentId))return new Response(null,{status:404,headers:fileHeaders});
    try{
      const result=await fetch(getServerApiBaseUrl()+'/dropship-portal/customer-updates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,operation:'attachment',id:updateAttachmentId}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!result.ok)return new Response(null,{status:result.status===404?404:503,headers:fileHeaders});
      const {name,mime,data}=await result.json();
      if(typeof name!=='string'||typeof data!=='string'||data.length>7000000||!['image/jpeg','image/png','application/pdf','video/mp4'].includes(mime)||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return new Response(null,{status:404,headers:fileHeaders});
      const fileName=name.replace(/[^A-Za-z0-9._-]/g,'_').slice(0,120)||'attachment';
      const inline=mime==='image/jpeg'||mime==='image/png';
      return new Response(new Uint8Array(Buffer.from(data,'base64')),{headers:{...fileHeaders,'Content-Type':mime,'Content-Disposition':(inline?'inline':'attachment')+'; filename="'+fileName+'"'}});
    }catch{return new Response(null,{status:503,headers:fileHeaders})}
  }
  const packagePhotoId = search.get('packagePhoto');
  const photoId = packagePhotoId ?? search.get('qcPhoto');
  if (photoId !== null) {
    const photoHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
    if (!/^[a-z0-9]{20,40}$/.test(photoId)) return new Response(null, { status: 404, headers: photoHeaders });
    try {
      const response = await fetch(getServerApiBaseUrl() + (packagePhotoId!==null?'/dropship-portal/package-photo':'/dropship-portal/qc-photo'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, id: photoId }), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return new Response(null, { status: response.status === 404 ? 404 : 503, headers: photoHeaders });
      const { dataUrl } = await response.json();
      if (typeof dataUrl !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) return new Response(null, { status: 404, headers: photoHeaders });
      return new Response(new Uint8Array(Buffer.from(dataUrl.slice('data:image/jpeg;base64,'.length), 'base64')), { headers: { ...photoHeaders, 'Content-Type': 'image/jpeg' } });
    } catch { return new Response(null, { status: 503, headers: photoHeaders }); }
  }
  try {
    type PortalData = { partner: string; customerUpdatesAvailable?: boolean; portalAnnouncement?: string; portalAnnouncementSpeed?: number; portalPaymentsEnabled?: boolean; customerCountry?: string | null; customerTier?: string | null; customerWallet?: PortalWallet | null; shipments: Shipment[]; quotes?: PortalQuote[]; stock?: Stock[]; importedShipments?: ImportedShipment[]; sourceCustomer?: SourceCustomer; hasMore: boolean; imagesDeferred?: boolean };
    const updatePageRaw=search.get('updatesPage')||'1';
    const updatePage=/^\d{1,5}$/.test(updatePageRaw)?Math.max(1,Number(updatePageRaw)):1;
    const projectsPromise: Promise<CustomerProject[]> = process.env.SOURCING_PROJECTS_ENABLED === 'true'
      ? fetch(getServerApiBaseUrl() + '/dropship-portal/projects', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(2500)})
        .then(async r=>r.ok?await r.json() as CustomerProject[]:[]).catch(()=>[])
      : Promise.resolve([]);
    let lightFallback = false;
    const getOrders = (page: number, light = false) => fetch(getServerApiBaseUrl() + '/dropship-portal/shipments?page=' + page + '&status=all&complete=true' + (light ? '&light=1' : ''), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(enriched ? 25_000 : light ? 10_000 : 12_000),
    });
    // Product photos must be present on the first render, even when the browser cannot refresh.
    // A lightweight retry preserves order access during a large-payload or temporary API failure.
    let upstream: Response;
    try {
      upstream = await getOrders(1);
      if (!enriched && !upstream.ok && upstream.status !== 404) {
        lightFallback = true;
        upstream = await getOrders(1, true);
      }
    } catch (error) {
      if (enriched || lightFallback) throw error;
      lightFallback = true;
      upstream = await getOrders(1, true);
    }
    if (upstream.status === 404) return documentBody(unavailable, 404);
    if (!upstream.ok) throw new Error('Shipment service unavailable');
    const data: PortalData = await upstream.json();
    const updatesPromise:Promise<CustomerUpdatesPage|null>=data.customerUpdatesAvailable===true?fetch(getServerApiBaseUrl()+'/dropship-portal/customer-updates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,page:String(updatePage)}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(2500)}).then(async r=>r.ok?await r.json() as CustomerUpdatesPage:null).catch(()=>null):Promise.resolve(null);
    // During rolling releases, the previous API version still paginates.
    for (let page = 2; data.hasMore && page <= 9999; page++) {
      const response = await getOrders(page, lightFallback);
      if (!response.ok) throw new Error('Shipment page unavailable');
      const more: PortalData = await response.json();
      data.shipments.push(...more.shipments);
      data.hasMore = more.hasMore;
      data.imagesDeferred = data.imagesDeferred || more.imagesDeferred;
    }
    if (data.hasMore) throw new Error('Incomplete shipment history');
    // Sort the combined pages as well, regardless of payment or fulfillment status.
    // Keep undated legacy entries last and preserve upstream order for exact ties.
    const dateValue = (date?: string) => {
      const timestamp = date ? Date.parse(date) : NaN;
      return Number.isFinite(timestamp) ? timestamp : Number.MIN_SAFE_INTEGER;
    };
    data.shipments = data.shipments.sort((a, b) =>
      dateValue(b.issueDate) - dateValue(a.issueDate) || dateValue(b.createdAt) - dateValue(a.createdAt));
    const imagesDeferred = lightFallback || data.imagesDeferred === true;
    const deferred = !enriched && (hasStaffIntegration(data.sourceCustomer) || imagesDeferred);
    const live = deferred ? [] : await loadLiveStaffOrders(data.sourceCustomer);
    const history = mergeStaffOrders(data.shipments, data.importedShipments ?? [], live ?? []);
    const photoRows = [...history, ...data.shipments.map((shipment) => ({
      order: shipment.partnerOrderNumber || shipment.number,
      tracking: shipment.internationalTrackingNumber || shipment.localTrackingNumber || '',
    }))];
    const photos: string[][] = [];
    // The photo endpoint permits at most 2,000 order references per request.
    for (let offset = 0; !deferred && offset < photoRows.length; offset += 2000) {
      const batch = photoRows.slice(offset, offset + 2000);
      const groups = await loadShipmentPhotos(data.sourceCustomer, batch);
      photos.push(...batch.map((_, i) => groups[i] ?? []));
    }
    const requestedFilter = search.get('orders') ?? '';
    const filter = ['active','paid','unpaid'].includes(requestedFilter) ? requestedFilter : '';
    const activeOnly = filter === 'active';
    const paymentOnly = filter === 'paid' || filter === 'unpaid';
    const href = (mode: 'list' | 'grid') => '?view=' + mode + (filter ? '&amp;orders=' + filter : '');
    const totalOrders = data.shipments.length + history.length;
    const orderStates = [...data.shipments.map(walletState), ...history.map(historyState)];
    const inProgress = orderStates.filter(state => state.active && !state.shipped).length;
    const shipped = orderStates.filter(state => state.shipped).length;
    const overview = '<section class="wallet-overview" aria-label="Order overview">' + [[totalOrders, 'Total orders'], [inProgress, 'In progress'], [shipped, 'Shipped']].map(([count, label]) => '<div><strong>' + count + '</strong><span>' + label + '</span></div>').join('') + '</section>';
    const orderTabs = '<nav class="wallet-tabs" aria-label="Order filter"><a aria-current="' + activeOnly + '" href="?view=' + view + '&amp;orders=active">Active orders</a><a aria-current="' + !filter + '" href="?view=' + view + '">All orders</a></nav>';
    const visibleHistory = history.map((row, index) => ({ row, photos: photos[index] ?? [] })).filter(entry => !paymentOnly && (!activeOnly || historyState(entry.row).active));
    const customerId = data.sourceCustomer?.number
      ? [data.sourceCustomer.prefix, data.sourceCustomer.number].filter(Boolean).join('-')
      : null;
    const nav = '<nav aria-label="Shipment layout"><a aria-current="' + (view === 'list') + '" href="' + href('list') +
      '">List</a><a aria-current="' + (view === 'grid') + '" href="' + href('grid') + '">Grid</a></nav>';
    const quotations = paymentOnly ? '' : quoteSection((data.quotes ?? []).filter(q=>q.status!=='CONVERTED'), imagesDeferred);
    const archivedQuotations = paymentOnly ? '' : quoteSection((data.quotes ?? []).filter(q=>q.status==='CONVERTED'), imagesDeferred, true);
    const projectCards = paymentOnly ? '' : renderCustomerProjects(await projectsPromise);
    const privateUpdates=renderPrivateUpdates(await updatesPromise,updatePage,view,filter);
    const cards = data.shipments.map((shipment, index) => ({ shipment, photos: photos[history.length + index] ?? [] }))
      .filter(entry => paymentOnly ? invoiceBalance(entry.shipment)?.paid === (filter === 'paid') : !activeOnly || walletState(entry.shipment).active)
      .map((entry, index) => shipmentCard(entry.shipment, entry.photos, imagesDeferred, index, Boolean(data.sourceCustomer), data.portalPaymentsEnabled === true)).join('');
    return documentBody('<div class="portal-rain-header" data-rain-state="' + portalRainSnapshot(data.shipments, data.customerTier, token, !imagesDeferred) + '"><input class="portal-rain-pause" type="checkbox" id="portal-rain-pause" aria-label="Pause header animation"><label class="portal-rain-toggle" for="portal-rain-pause" title="Pause or resume animation"><span aria-hidden="true"></span></label><div class="portal-rain-layer" aria-hidden="true"><span class="portal-rain-particle" style="--x:4%;--s:23px;--d:5.4s;--delay:-1s">💵</span><span class="portal-rain-particle" style="--x:13%;--s:24px;--d:7.2s;--delay:-4.4s">🚢</span><span class="portal-rain-particle" style="--x:21%;--s:25px;--d:5.8s;--delay:-2s">📦</span><span class="portal-rain-particle" style="--x:29%;--s:17px;--d:7s;--delay:-6s">🎧</span><span class="portal-rain-particle" style="--x:8%;--s:20px;--d:7.3s;--delay:-5s">👟</span><span class="portal-rain-particle" style="--x:35%;--s:16px;--d:5s;--delay:-3s">💵</span><span class="portal-rain-particle" style="--x:61%;--s:22px;--d:5.3s;--delay:-1.1s">✈️</span><span class="portal-rain-particle" style="--x:70%;--s:22px;--d:7s;--delay:-4s">🛍️</span><span class="portal-rain-particle" style="--x:79%;--s:24px;--d:5.2s;--delay:-2s">💵</span><span class="portal-rain-particle" style="--x:90%;--s:23px;--d:6s;--delay:-3s">📦</span><span class="portal-rain-particle" style="--x:83%;--s:19px;--d:7.4s;--delay:-6s">⌚</span><span class="portal-rain-particle" style="--x:94%;--s:17px;--d:7.8s;--delay:-3.8s">💎</span><span class="portal-rain-particle" style="--x:51%;--s:16px;--d:6.7s;--delay:-5s">📦</span><span class="portal-rain-particle" style="--x:17%;--s:17px;--d:4.9s;--delay:-3s">💵</span><span class="portal-rain-particle" style="--x:25%;--s:23px;--d:6.1s;--delay:-3.1s"><svg width="1.45em" height=".85em" viewBox="0 0 38 22" style="vertical-align:middle" aria-hidden="true"><rect x="1" y="2" width="36" height="18" rx="1.5" fill="#f7f7f7" stroke="#b42333" stroke-width="1.5"/><path d="M5 5v12M9 5v12M13 5v12M17 5v12M21 5v12M25 5v12M29 5v12M33 5v12" stroke="#b42333" stroke-opacity=".6" stroke-width="1"/><path d="M2 4h34M2 18h34" stroke="#b42333" stroke-width="1"/></svg></span><span class="portal-rain-particle" style="--x:66%;--s:21px;--d:6.8s;--delay:-5.2s"><svg width="1.45em" height=".85em" viewBox="0 0 38 22" style="vertical-align:middle" aria-hidden="true"><rect x="1" y="2" width="36" height="18" rx="1.5" fill="#c62d38" stroke="#8d242d" stroke-width="1.5"/><path d="M5 5v12M9 5v12M13 5v12M17 5v12M21 5v12M25 5v12M29 5v12M33 5v12" stroke="#8d242d" stroke-opacity=".6" stroke-width="1"/><path d="M2 4h34M2 18h34" stroke="#8d242d" stroke-width="1"/></svg></span><span class="portal-rain-particle" style="--x:86%;--s:20px;--d:5.9s;--delay:-1.7s"><svg width="1.45em" height=".85em" viewBox="0 0 38 22" style="vertical-align:middle" aria-hidden="true"><rect x="1" y="2" width="36" height="18" rx="1.5" fill="#f7f7f7" stroke="#8d9299" stroke-width="1.5"/><path d="M5 5v12M9 5v12M13 5v12M17 5v12M21 5v12M25 5v12M29 5v12M33 5v12" stroke="#8d9299" stroke-opacity=".6" stroke-width="1"/><path d="M2 4h34M2 18h34" stroke="#8d9299" stroke-width="1"/></svg></span><span class="portal-rain-particle" style="--x:39%;--s:22px;--d:7.6s;--delay:-4.9s"><svg width="1.65em" height="1em" viewBox="0 0 48 28" style="vertical-align:middle" aria-hidden="true"><rect x="1" y="3" width="31" height="18" rx="2" fill="#fff" stroke="#9da1a7"/><path d="M32 9h9l5 7v5H32Z" fill="#fafafa" stroke="#9da1a7"/><path d="M35 11h5l3 5h-8Z" fill="#a6c4d5"/><path d="M2 20h44v2H2Z" fill="#bd2333"/><circle cx="10" cy="23" r="4" fill="#34363b"/><circle cx="37" cy="23" r="4" fill="#34363b"/><image href="'+sevenColorMark+'" x="10" y="4" width="13" height="13"/></svg></span><span class="portal-rain-particle" style="--x:75%;--s:18px;--d:5.6s;--delay:-2.7s">📱</span><span class="portal-rain-particle" style="--x:11%;--s:19px;--d:6.6s;--delay:-0.7s">👕</span><span class="portal-rain-particle" style="--x:91%;--s:20px;--d:8.1s;--delay:-5.5s">🏭</span><span class="portal-rain-particle" style="--x:58%;--s:21px;--d:8.7s;--delay:-6.9s"><svg width="1.5em" height=".88em" viewBox="0 0 38 22" style="vertical-align:middle" aria-hidden="true"><rect x="1" y="2" width="36" height="18" rx="1.5" fill="#fff" stroke="#b42333" stroke-width="1.5"/><path d="M5 5v12M9 5v12M13 5v12M25 5v12M29 5v12M33 5v12" stroke="#b42333" stroke-opacity=".35"/><rect x="12" y="4" width="14" height="14" rx="1" fill="#fff"/><image href="'+sevenColorMark+'" x="12" y="4" width="14" height="14"/></svg></span></div>' + portalRainSpecials() + '<img class="portal-brand" src="/icons/partner-portal-logo.webp" width="930" height="227" fetchpriority="high" alt="Sourcing Center by Seven Color Trading Co Ltd"></div>' +
      '<div class="top vip-top"><div class="vip-welcome"><h1>Hello, <span class="partner-name"><span class="partner-name-letters">' +
      escapeHtml(data.partner) + '</span>' + customerFlag(data.customerCountry) + '</span></h1>' +
      (customerId ? '<p class="customer-id">Customer ID <strong>' + escapeHtml(customerId) + '</strong></p>' : '') +
      (data.sourceCustomer ? '<div class="dropship-partner-line"><span class="dropship-partner-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10M7.5 5l9 4"/></svg>Dropshipping Partner</span></div>' : '') +
      vipArrival() + tierBadge(data.customerTier) + '</div></div>' + customerWalletCard(data.customerWallet) +
      announcementBanner(data.portalAnnouncement, data.portalAnnouncementSpeed) + privateUpdates + orderTabs + overview + paymentSummary(data.shipments, filter, view) + quotations +
      '<p class="partner wallet-update">' + totalOrders + ' orders · Updates automatically every 30 seconds</p>' +
      (deferred ? '<p class="loading-details" role="status">Loading additional order details and photos… <noscript><a href="?view=' + view + (filter ? '&amp;orders=' + filter : '') + '&amp;enriched=1">Load full details</a></noscript></p>' : '') +
      (live === null ? '<p class="partner">Live staff tracking is temporarily unavailable. Showing saved order history.</p>' : '') +
      '<section aria-label="All shipments" class="shipments ' + view + '">' +
      (cards || (paymentOnly ? '<p class="empty">No '+filter+' invoices to display.</p>' : visibleHistory.length || deferred || live === null ? '' : totalOrders ? '<p class="empty">No active orders.</p>' : quotations || archivedQuotations ? '' : firstOrderCard())) +
      '</section>' +
      importedHistory(visibleHistory.map(entry => entry.row), view, visibleHistory.map(entry => entry.photos)) + projectCards + archivedQuotations + (paymentOnly ? '' : inventory(data.stock ?? [])) +
      '<div class="wallet-tools wallet-bottom-tools" aria-label="Portal controls">' + nav + trackShipmentButton() + '</div><footer class="wallet-footer">Secure private portal</footer><a class="wallet-support" href="https://wa.me/8618059262730" target="_blank" rel="noopener noreferrer" aria-label="Contact Sourcing Center on WhatsApp"><span class="wallet-support-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.435 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"/></svg></span><span class="wallet-support-label">WhatsApp</span></a>', 200, { deferred, ifNoneMatch: request.headers.get('if-none-match'), branded: search.get('brand') === 'sourcing-center' });
  } catch {
    return documentBody('<h1>Shipments are temporarily unavailable</h1><p>Please try again shortly.</p>', 503);
  }
}
