import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './route';
import { fulfillmentStatusLabel } from '@flowbooks/shared';

const token = 'x'.repeat(43);
const path = 'https://soloflow.example/api/v1/partner-shipments/' + token;
const params = { params: Promise.resolve({ token }) };

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('private partner shipment view', () => {
  it('shows the customer cabinet when the upgraded API advertises it',async()=>{
    const id='a'.repeat(25);
    const upstream=vi.fn().mockImplementation(async(url:string)=>Response.json(url.includes('/customer-files')?[{id,name:'Reference.pdf',folder:'Documents',contentType:'application/pdf',sizeBytes:'128',source:'STAFF',createdAt:'2026-12-20',unread:true}]:{partner:'Buyer',hasMore:false,shipments:[],customerCabinetAvailable:true}));
    vi.stubGlobal('fetch',upstream);
    const html=await (await GET(new Request(path),params)).text();
    expect(html).toContain('Reference.pdf');
    expect(html).toContain('?cabinet=1');
    const page=await GET(new Request(path+'?cabinet=1'),params);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Send files to Sourcing Center');
  });
  it('does not forward a cabinet upload from a different origin',async()=>{
    const upstream=vi.fn();vi.stubGlobal('fetch',upstream);
    const req=new Request(path,{method:'POST',headers:{origin:'https://evil.example','Content-Type':'application/json'},body:JSON.stringify({action:'cabinet-upload',name:'ref.pdf',data:'JVBERi0='})});
    expect((await POST(req,params)).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('renders the customer-only update feed with escaped text, newest entry, and attachment links',async()=>{
    const data={partner:'Buyer',hasMore:false,shipments:[],customerUpdatesAvailable:true,portalAnnouncement:'General news',portalAnnouncementSpeed:5};
    const updates={updates:[
      {id:'update-a',title:'Order progress',message:'Production started <script>alert(1)</script>',pinned:true,createdAt:'2026-12-10T10:00:00Z',attachments:[{id:'a'.repeat(25),name:'Report.pdf',mime:'application/pdf'}]},
      {id:'update-b',title:'Earlier update',message:'Sample received',pinned:false,createdAt:'2026-12-09T10:00:00Z',attachments:[]}
    ],hasMore:false};
    const upstream=vi.fn().mockImplementation(async(url:string)=>Response.json(url.includes('/customer-updates')?updates:data));
    vi.stubGlobal('fetch',upstream);
    const html=await (await GET(new Request(path),params)).text();
    expect(html).toContain('Updates from Sourcing.center Customer Relations');
    const panel=html.match(/<details class="wallet-details private-updates-panel"[^>]*>/)?.[0];
    expect(panel).toBe('<details class="wallet-details private-updates-panel" data-order="customer-private-updates-panel">');
    expect(html).toContain('<span class="private-updates-heading">Updates from Sourcing.center Customer Relations</span>');
    const older=await (await GET(new Request(path+'?updatesPage=2'),params)).text();
    expect(older).toContain('<details class="wallet-details private-updates-panel" data-order="customer-private-updates-panel" open>');
    expect(html).toContain('Production started &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('class="private-updates-preview"');
    expect(html).toContain('href="?updateAttachment='+'a'.repeat(25)+'"');
    expect(html.indexOf('class="private-updates"')).toBeGreaterThan(html.indexOf('class="sc-announcement"'));
    expect(html.indexOf('class="private-updates"')).toBeLessThan(html.indexOf('aria-label="Order overview"'));
    const request=upstream.mock.calls.find(([url])=>url.includes('/customer-updates'));
    expect(JSON.parse((request as unknown as [string,RequestInit])[1].body as string)).toEqual({token,page:'1'});
  });
  it('renders unread counts on the collapsed customer updates heading and hides zero',async()=>{
    const readThrough='2026-12-09T00:00:00.000Z';
    const data={partner:'Buyer',hasMore:false,shipments:[],customerUpdatesAvailable:true};
    const updates={updates:[{id:'update-a',title:'Order progress',message:'Production started',pinned:false,createdAt:readThrough,attachments:[]}],hasMore:false,unreadCount:2,readThrough};
    vi.stubGlobal('fetch',vi.fn().mockImplementation(async(url:string)=>Response.json(url.includes('/customer-updates')?updates:data)));
    const html=await (await GET(new Request(path),params)).text();
    expect(html).toContain('data-read-through="'+readThrough+'"');
    expect(html).toContain('class="private-update-unread" data-count="2" role="status" aria-live="polite" aria-label="2 unread updates">2</span>');
    expect(html).toContain("action:'customer-updates-mark-read'");
    updates.unreadCount=0;
    expect(await (await GET(new Request(path),params)).text()).toContain('aria-label="0 unread updates" hidden>0</span>');
    updates.unreadCount=102;
    expect(await (await GET(new Request(path),params)).text()).toContain('aria-label="102 unread updates">99+</span>');
  });
  it('forwards mark-read only through an authorized portal request',async()=>{
    const through='2026-12-09T00:00:00.000Z';
    const upstream=vi.fn().mockImplementation(async()=>Response.json({ok:true}));
    vi.stubGlobal('fetch',upstream);
    const req=(origin:string)=>new Request(path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({action:'customer-updates-mark-read',through})});
    expect((await POST(req('https://evil.example'),params)).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    expect((await POST(req('https://sourcing.center'),params)).status).toBe(200);
    expect(JSON.parse((upstream.mock.calls[0] as unknown as [string,RequestInit])[1].body as string)).toEqual({token,operation:'mark-read',through});
  });
  it('does not expose an attachment rejected by the private customer API',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockImplementation(async()=>new Response(null,{status:404})));
    const response=await GET(new Request(path+'?updateAttachment='+'b'.repeat(25)),params);
    expect(response.status).toBe(404);
  });

  it('shows escaped announcement below the customer card only when supplied', async () => {
    const payload = {partner:'Buyer',hasMore:false,shipments:[],portalAnnouncement:'New offers • <script>alert(1)</script>',portalAnnouncementSpeed:5};
    vi.stubGlobal('fetch',vi.fn().mockImplementation(async()=>Response.json(payload)));
    const html=await (await GET(new Request(path),params)).text();
    expect(html).toContain('class="sc-announcement"');
    expect(html).toContain('New offers • &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html.indexOf('class="sc-announcement"')).toBeGreaterThan(html.indexOf('class="top vip-top"'));
    expect(html.indexOf('class="sc-announcement"')).toBeLessThan(html.indexOf('aria-label="Order overview"'));
    expect(html).toContain('prefers-reduced-motion:reduce');
    const duration = (page: string) => Number(page.match(/style="--sc-announcement-duration:([\d.]+)s"/)?.[1]);
    payload.portalAnnouncementSpeed=10;
    const fast = await (await GET(new Request(path),params)).text();
    expect(duration(fast)).toBeLessThan(duration(html));
    payload.portalAnnouncementSpeed=1;
    const slow = await (await GET(new Request(path),params)).text();
    expect(duration(slow)).toBeGreaterThan(duration(html));
    payload.portalAnnouncementSpeed=99;
    expect(duration(await (await GET(new Request(path),params)).text())).toBe(duration(html));
    payload.portalAnnouncement='  ';
    expect(await (await GET(new Request(path),params)).text()).not.toContain('class="sc-announcement"');
  });

  it('shows branded payment actions beside download only for eligible outstanding invoices', async () => {
    vi.stubEnv('PORTAL_BOC_HOLDER','Test company');
    vi.stubEnv('PORTAL_BOC_ACCOUNT','test-private-account');
    vi.stubEnv('PORTAL_BOC_SWIFT','TESTSWIFT');
    const invoice = (number: string, status: string, currency = 'USD') => ({number,status,currency,total:'25',amountPaid:status==='PAID'?'25':'0',subtotal:'25',shipping:'0',discount:'0',taxAmount:'0',items:[]});
    const payload = {partner:'Buyer',hasMore:false,portalPaymentsEnabled:true,shipments:[invoice('INV-DUE','SENT'),invoice('INV-PAID','PAID'),invoice('INV-DRAFT','DRAFT'),invoice('INV-CNY','SENT','CNY')]};
    vi.stubGlobal('fetch',vi.fn().mockImplementation(async()=>Response.json(payload)));
    const html=await (await GET(new Request(path),params)).text();
    expect(html).toContain('href="?invoice=INV-DUE"');
    expect(html).toContain('href="?payWise=INV-DUE"');
    expect(html).toContain('href="?payKem=INV-DUE"');
    expect(html).toContain('class="wallet-wise-art" role="img" aria-label="Wise"');
    expect(html).toContain('class="wallet-kem-art"');
    expect(html).not.toContain('/api/pdf/kem-logo');
    expect(html).not.toContain('Pay%20with%20Wise%20Button.png');
    expect(html).toContain("background:url('data:image/png;base64,iVBORw0KGgo");
    expect(html).toContain('href="?payWise=INV-CNY"');
    for (const n of ['INV-DUE','INV-CNY']) expect(html).toContain(encodeURIComponent('Please send me the Bank of China details for invoice '+n));
    for (const n of ['INV-PAID','INV-DRAFT']) expect(html).not.toContain(encodeURIComponent('Please send me the Bank of China details for invoice '+n));
    expect(html).toContain('<span>Bank of China (RMB)</span>');
    expect(html).not.toContain('test-private-account');
    expect(html).not.toContain('href="?payKem=INV-CNY"');
    for(const n of ['INV-PAID','INV-DRAFT']) {
      expect(html).not.toContain('href="?payWise='+n+'"');
      expect(html).not.toContain('href="?payKem='+n+'"');
    }
    const draft = html.match(/<article class="wallet-order">[\s\S]*?href="\?invoice=INV-DRAFT"[\s\S]*?<\/article>/)?.[0] ?? '';
    expect(draft).toContain('Payment will be available once your invoice is issued.');
    expect(draft).toContain('wallet-wise-button wallet-payment-disabled');
    expect(draft).toContain('wallet-kem-button wallet-payment-disabled');
    payload.portalPaymentsEnabled=false;
    const other=await (await GET(new Request(path),params)).text();
    expect(other).not.toContain('href="?payWise=');
    expect(other).not.toContain('href="?payKem=');
  });
  it('checks customer-scoped invoice data before redirecting to Wise or KEM', async () => {
    const org={id:'cmrem7stc0002o30ltqmas7oh'};
    const invoice={number:'INV-DUE',organizationId:org.id,status:'SENT',currency:'EUR',total:'25',amountPaid:'5'};
    const officialToken='p1_abc.'+'a'.repeat(43);
    const upstream=vi.fn().mockImplementation(async()=>Response.json({invoice,org,officialToken}));
    vi.stubGlobal('fetch',upstream);
    const wise=await GET(new Request(path+'?payWise=INV-DUE'),params);
    expect(wise.status).toBe(303);
    expect(wise.headers.get('location')).toBe('https://wise.com/pay/me/ajmala214');
    const kem=await GET(new Request(path+'?payKem=INV-DUE'),params);
    expect(kem.status).toBe(303);
    expect(kem.headers.get('location')).toBe('https://soloflow.practicalthings.store/api/pdf/public-invoice/'+officialToken+'/kem');
    expect(JSON.parse(upstream.mock.calls[0][1].body)).toEqual({token,number:'INV-DUE'});
    invoice.status='PAID';
    expect((await GET(new Request(path+'?payKem=INV-DUE'),params)).status).toBe(404);
    invoice.status='SENT';
    invoice.organizationId='other-merchant';
    org.id='other-merchant';
    expect((await GET(new Request(path+'?payWise=INV-DUE'),params)).status).toBe(404);
  });

  it('filters paid and unpaid invoices and totals only outstanding amounts by currency', async () => {
    const invoice = (number: string, status: string, total: string, amountPaid: string, currency = 'USD') => ({
      number, status, currency, total, amountPaid, subtotal: total, shipping: '0', discount: '0', taxAmount: '0', items: [],
    });
    const payload = { partner: 'Buyer', hasMore: false, shipments: [
      invoice('INV-FULL', 'PAID', '50', '50'), invoice('INV-PART', 'PARTIAL', '120.25', '20.25'),
      invoice('INV-DUE', 'SENT', '35.10', '0'), invoice('INV-EUR', 'OVERDUE', '40', '10', 'EUR'),
      invoice('INV-DRAFT', 'DRAFT', '900', '0'), invoice('INV-EMPTY-DRAFT', 'DRAFT', '0', '0'), invoice('INV-VOID', 'VOID', '500', '0'),
      invoice('INV-CANCELLED', 'CANCELLED', '600', '0'),
    ] };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(payload)));
    const unpaid = await (await GET(new Request(path + '?orders=unpaid'), params)).text();
    expect(unpaid).toContain('Total outstanding · 4 unpaid invoices');
    expect(unpaid).toMatch(/USD\s1,035\.10/);
    expect(unpaid).toMatch(/EUR\s30\.00/);
    expect(unpaid).toContain('Partially paid');
    expect(unpaid).toContain('INV-PART');
    expect(unpaid).not.toContain('INV-FULL');
    expect(unpaid).toContain('INV-DRAFT');
    expect(unpaid).not.toContain('INV-EMPTY-DRAFT');
    expect(unpaid.indexOf('aria-label="Order overview"')).toBeLessThan(unpaid.indexOf('aria-label="Invoice payments"'));
    expect(unpaid).not.toContain('INV-VOID');
    expect(unpaid).not.toContain('INV-CANCELLED');
    const paid = await (await GET(new Request(path + '?orders=paid'), params)).text();
    expect(paid).toContain('INV-FULL');
    expect(paid).not.toContain('INV-PART');
    expect(paid).not.toContain('INV-DUE');
    expect(paid).not.toContain('Total outstanding ·');
    expect(paid).toContain('<strong>1</strong><small>Paid invoices</small>');
    expect(paid).toContain('<strong>4</strong><small>Unpaid invoices</small>');
  });

  it('shows invoice downloads for both paid and unpaid orders and receipt only for paid', async () => {
    const invoice = (number: string, status: string) => ({ number, status, currency: 'USD', total: '25', amountPaid: status === 'PAID' ? '25' : '0', subtotal: '25', shipping: '0', discount: '0', taxAmount: '0', items: [] });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, shipments: [invoice('INV-PAID', 'PAID'), invoice('INV-DUE', 'SENT')] })));
    const html = await (await GET(new Request(path), params)).text();
    expect(html).toContain('href="?invoice=INV-PAID"');
    expect(html).toContain('href="?invoice=INV-DUE"');
    expect(html).toContain('href="?receipt=INV-PAID"');
    expect(html).not.toContain('href="?receipt=INV-DUE"');
    for (const number of ['INV-PAID', 'INV-DUE']) {
      const link = html.indexOf('href="?invoice=' + number + '"');
      const start = html.lastIndexOf('<article class="wallet-order">', link);
      const end = html.indexOf('</article>', link);
      const card = html.slice(start, end);
      expect(card.indexOf('</details>')).toBeLessThan(card.indexOf('href="?invoice=' + number + '"'));
      expect(card.indexOf('<dl class="totals">')).toBeLessThan(card.indexOf('href="?invoice=' + number + '"'));
      expect(card).toContain('data-order="invoice:' + number + '"');
      expect(card).toContain('data-order="' + number + '"');
      expect(card.indexOf('<span>Invoice details</span>')).toBeLessThan(card.indexOf('<dl class="totals">'));
      expect(card.indexOf('href="?invoice=' + number + '"')).toBeLessThan(card.indexOf('<span>Order details</span>'));
      expect(card).toContain('aria-label="Order stage summary"');
      expect(card).not.toContain('aria-label="Order products"');
      expect(card.indexOf('aria-label="Order stage summary"')).toBeLessThan(card.indexOf('<span>Invoice details</span>'));
      expect(card).toContain('class="wallet-stage-segments"');
      expect(card).toContain('class="wallet-order-prompt"');
      expect(card).not.toContain('aria-label="Order tracking timeline"');
      expect(card.indexOf('<span>Order details</span>')).toBeLessThan(card.indexOf('aria-label="Order progress"'));
    }
  });

  it('renders glass stage buttons with QC and package links on paid shipped orders', async () => {
    const photoId='a'.repeat(25);
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({partner:'Buyer',hasMore:false,shipments:[{
      number:'INV-SHIP',status:'PAID',fulfillmentStatus:'SHIPPED_INTERNATIONAL',shippingMethod:'AIR',currency:'USD',total:'25',amountPaid:'25',subtotal:'25',shipping:'0',discount:'0',taxAmount:'0',shipmentWeightKg:'8.4',items:[],qcPhotos:[{id:'b'.repeat(25)}],packagePhoto:{id:photoId}
    }]})));
    const html=await (await GET(new Request(path),params)).text();
    expect(html).toContain('class="wallet-glass-stage"');
    expect(html).toContain('data-stage-open="wallet-qc-0"');
    expect(html).toContain('data-stage-open="wallet-package-0"');
    expect(html).toContain('href="?packagePhoto='+photoId+'"');
    expect(html).toContain('Package weight: 8.4 kg');
    expect(html).not.toContain('wallet-photo-pulse');
    expect(html).not.toContain('aria-label="Order products"');
  });

  it('rejects unavailable invoice downloads without rendering a PDF', async () => {
    const upstream = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request(path + '?invoice=INV-OTHER'), params);
    expect(response.status).toBe(404);
    expect(upstream).toHaveBeenCalledWith(expect.stringContaining('/dropship-portal/invoice-download'), expect.objectContaining({ body: JSON.stringify({ token, number: 'INV-OTHER' }), cache: 'no-store' }));
  });

  it('retains recorded shipment checkpoints on issued invoices independently of payment', async () => {
    const invoice = (status: string, amountPaid: string) => ({ number: 'INV-1', status, currency: 'USD', total: '25', amountPaid, subtotal: '25', shipping: '0', discount: '0', taxAmount: '0', fulfillmentStatus: 'QC_COMPLETED', items: [] });
    for (const status of ['SENT', 'VIEWED', 'PARTIAL', 'OVERDUE']) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, shipments: [{...invoice(status, '0'), fulfillmentStatus: 'LOCAL_ORDERING_COMPLETED', shippingMethod: 'AIR'}] })));
      const html = await (await GET(new Request(path), params)).text();
      expect(html).toContain('Local ordering completed');
      expect(html).toContain('Awaiting warehouse arrival');
      expect(html).toContain('1 of 8 completed');
      expect(html).toContain('Awaiting payment');
      expect(html).not.toContain('Payment completed');
      expect(html).not.toContain('href="?receipt=INV-1"');
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, shipments: [invoice('DRAFT', '0')] })));
    const draft = await (await GET(new Request(path), params)).text();
    expect(draft).toContain('<span class="badge awaiting">Awaiting payment</span>');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, shipments: [invoice('PAID','25')] })));
    const paid = await (await GET(new Request(path), params)).text();
    expect(paid).not.toContain('<strong>Awaiting payment</strong>');
    expect(paid).toContain('Payment completed');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, portalPaymentsEnabled: true, shipments: [{...invoice('PARTIAL','10'),fulfillmentStatus:'SHIPPED_INTERNATIONAL',shippingMethod:'AIR'}] })));
    const partial = await (await GET(new Request(path), params)).text();
    expect(partial).toContain('Awaiting reception');
    expect(partial).toContain('5 of 8 completed');
    expect(partial).toContain('International shipment dispatched');
    expect(partial).toContain('Partially paid');
    expect(partial).toMatch(/USD\s15\.00 due/);
    expect(partial).not.toContain('Payment completed');
    expect(partial).not.toContain('href="?receipt=INV-1"');
    expect(partial).toContain('href="?payWise=INV-1"');
  });

  it('never advances a new unpaid invoice just because its calculated balance is zero', async () => {
    const make = (status: string, total: string, amountPaid: string) => ({ number: 'INV-NEW', status, currency: 'USD', total, amountPaid, subtotal: total, shipping: '0', discount: '0', taxAmount: '0', fulfillmentStatus: 'QC_COMPLETED', items: [] });
    for (const record of [make('DRAFT','0','0'), {...make('SENT','0','0'), fulfillmentStatus: null}, make('DRAFT','25','25'), {...make('SENT','25','25'), fulfillmentStatus: null}, make('PAID','25','0')]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, shipments: [record] })));
      const html = await (await GET(new Request(path), params)).text();
      expect(html).toContain('<span class="badge awaiting">Awaiting payment</span>');
      expect(html).not.toContain('href="?receipt=INV-NEW"');
    }
  });

  it('shows saved and issued quotes separately from orders and escapes quote content', async () => {
    const quote = { number: 'QUO-123', status: 'SENT', issueDate: '2026-11-29T00:00:00Z', validUntil: null,
      currency: 'USD', subtotal: '10', shipping: '5', discount: '0', taxAmount: '0', total: '15',
      items: [{ name: '<Product>', description: 'Blue', quantity: '2', unitPrice: '5', amount: '10', imageUrl: 'https://example.com/quote-photo.jpg' }, { name: 'No photo', description: 'Red', quantity: '1', unitPrice: '0', amount: '0', imageUrl: 'javascript:alert(1)' }] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      partner: 'Buyer', hasMore: false, shipments: [], quotes: [quote, { ...quote, number: 'QUO-DRAFT', status: 'DRAFT' }],
    })));
    const response = await GET(new Request(path), params);
    const html = await response.text();
    expect(response.status).toBe(200);
    for (const value of ['Quotations (2)', 'QUO-123', 'QUO-DRAFT', 'Draft quotation', 'Awaiting response', 'Quoted on 2026-11-29', 'USD', '15.00', '&lt;Product&gt;', '0 orders']) expect(html).toContain(value);
    expect(html).not.toContain('Awaiting your first order');
    expect(html).not.toContain('<Product>');
    expect(html).toContain('src="https://example.com/quote-photo.jpg"');
    expect(html).toContain('class="quote-thumb quote-placeholder');
    expect(html).toContain('class="quote-product-info"');
    expect(html).toContain('class="quote-line-total"');
    expect(html).toContain('data-order="quote:QUO-123" open');
    expect(html).not.toContain('javascript:alert(1)');
  });

  it('shows the selected layout, shipment details and charges with HTML escaping', async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({
      partner: '<script>alert(1)</script>',
      hasMore: false,
      stock: [{ name: 'Warehouse product', sku: 'WH', imageUrl: null, allocated: '20', shipped: '6', remaining: '14' }],
      shipments: [{
        shipmentWeightKg: '1.25', number: 'INV-100', partnerOrderNumber: 'ORDER-200', shippedAt: '2026-11-17T00:00:00Z',
        endRecipientName: 'Pat Example', endRecipientAddress: 'Unit 4', shipmentCarrier: 'Carrier',
        shippingToCountry: 'US', fulfillmentStatus: 'SHIPPED_INTERNATIONAL', internationalTrackingNumber: 'TRACK-300',
        currency: 'USD', subtotal: '14', shipping: '6', total: '20', discount: '0', taxAmount: '0',
        items: [{ name: 'Product', imageUrl: 'https://example.com/product.png', quantity: '2', unitPrice: '7', amount: '14' }],
      }],
    }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request(path + '?view=grid&page=2'), params);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
    expect(html).toContain('class="shipments grid"');
    expect(html).not.toContain('aria-label="Shipment layout"');
    expect(html).not.toContain('>List</a>');
    expect(html).not.toContain('>Grid</a>');
    expect(html).toContain('aria-label="Order filter"');
    expect(html).toContain('aria-label="Portal controls"><a class="track-shipment"');
    expect(html).not.toContain('aria-label="Shipment pages"');
    for (const text of ['ORDER-200', 'Pat Example', 'TRACK-300', '1.25 kg', 'Warehouse product', 'In stock', 'product.png', '14.00', '6.00', '20.00']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain(token);
    expect(html).not.toContain('Pay with Wise');
    expect(html).not.toContain('wise.com/pay');
    expect(upstream).toHaveBeenCalledWith(expect.stringContaining('/dropship-portal/shipments?page=1&status=all&complete=true'),
      expect.objectContaining({ method: 'POST', cache: 'no-store', body: JSON.stringify({ token }) }));
  });

  it('greets the partner and includes awaiting orders in the shipment feed', async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({
      partner: 'Javier Example',
      sourceCustomer: { id: 'partner', prefix: 'SPAIN', number: '0042' },
      hasMore: false,
      shipments: [{
        number: 'INV-100', status: 'SENT', awaiting: true, partnerOrderNumber: '1007', fulfillmentStatus: null,
        currency: 'USD', subtotal: '14', shipping: '6', total: '20', discount: '0', taxAmount: '0',
        items: [{ name: 'Chair', description: 'Color: <Blue>', imageUrl: 'https://example.com/chair.png',
          quantity: '1', unitPrice: '14', amount: '14' }],
      }],
    }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request(path), params);
    const html = await response.text();
    for (const label of ['Hello, <span class="partner-name"><span class="partner-name-letters">Javier Example', 'SPAIN-0042', 'partner-portal-logo.webp', 'All shipments', 'Awaiting payment', 'Order 1007', 'Color: &lt;Blue&gt;', 'chair.png']) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain('Awaiting shipment');
    expect(upstream).toHaveBeenCalledWith(expect.stringContaining('page=1&status=all'), expect.anything());
  });

  it('shows payment completed and local ordering in progress for a paid order', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      partner: 'Partner', customerCountry: 'UAE', hasMore: false, shipments: [{
        number: 'INV-PAID', status: 'PAID', awaiting: true, fulfillmentStatus: null,
        currency: 'USD', subtotal: '0', amountPaid: '0', shipping: '0', total: '0', discount: '0', taxAmount: '0', items: [],
      }],
    })));
    const html = await (await GET(new Request(path), params)).text();
    expect(html).toContain('Payment completed');
    expect(html).toContain('aria-label="United Arab Emirates" title="United Arab Emirates">🇦🇪');
    expect(html).toContain('class="ios-check"');
    expect(html).toContain('Local ordering in progress');
    expect(html).not.toContain('Stage 2 of 8');
    expect(html).not.toContain('aria-label="Order tracking timeline"');
    expect(html).not.toContain('class="wallet-node completed');
    expect(html).not.toContain('class="progress-percent"');
    expect(html).toContain('CURRENT STAGE');
    expect(html).toContain('background-image:url(\'data:image/webp;base64,UklGR');
    expect(html).not.toContain("url('/icons/order-progress-3d.webp')");
    expect(html).toContain('<div class="hero-art"><span class="stage-art" data-stage="LOCAL_ORDERING_COMPLETED"');
    expect(html).toContain('class="stage-hero" aria-current="step"');
    expect(html).toContain('class="wallet-stage-status"');
    expect(html.match(/data-stage="LOCAL_ORDERING_COMPLETED"/g)).toHaveLength(1);
    for (const stage of ['AWAITING_PAYMENT', 'LOCAL_ORDERING_COMPLETED', 'WAREHOUSE_RECEIVED', 'QC_COMPLETED', 'SHIPPED_TO_CHINA_CENTER', 'SHIPPED_INTERNATIONAL', 'CUSTOMER_RECEIVED', 'ORDER_COMPLETED']) {
      expect(html).toContain('class="stage-art" data-stage="' + stage + '"');
    }
    expect(html).not.toContain('Awaiting payment');
  });

  it('renders the German flag for existing customer country names', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Partner', customerCountry: 'GERMANY', hasMore: false, shipments: [] })));
    const html = await (await GET(new Request(path), params)).text();
    expect(html).toContain('aria-label="Germany" title="Germany">🇩🇪');
  });

  it.each(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'])('renders the %s tier below the customer name', async (tier) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Partner', customerTier: tier, hasMore: false, shipments: [] })));
    const html = await (await GET(new Request(path), params)).text();
    expect(html).toMatch(new RegExp('</h1>.*?class="vip-arrival".*?<div class="customer-tier-line"><span class="customer-tier tier-'+tier.toLowerCase()+'"', 's'));
    expect(html).toContain(tier[0]+tier.slice(1).toLowerCase()+' Tier Customer');
  });

  it('shows the My Wallet welcome gift card for every customer tier', async () => {
    const payload: {
      partner: string;
      customerTier: string;
      customerWallet?: {
        balance: string;
        currency: string;
        welcomeGift: { amount: string; currency: string; description: string; createdAt: string };
      };
      hasMore: boolean;
      shipments: never[];
    } = {
      partner: 'New Buyer',
      customerTier: 'SILVER',
      customerWallet: {
        balance: '5.00',
        currency: 'USD',
        welcomeGift: {
          amount: '5.00',
          currency: 'USD',
          description: 'Sourcing Center welcome gift',
          createdAt: '2026-12-07T10:00:00.000Z',
        },
      },
      hasMore: false,
      shipments: [],
    };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(payload)));

    for (const tier of ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM']) {
      payload.customerTier = tier;
      const html = await (await GET(new Request(path), params)).text();
      expect(html).toContain('class="customer-wallet" aria-label="My Wallet"');
      expect(html).toContain('My Wallet');
      expect(html).toContain('Welcome Gift');
      expect(html).toContain('Available balance');
      expect(html).toContain('5.00');
      expect(html).not.toContain('Added Funds');
      expect(html.indexOf('class="customer-wallet"')).toBeGreaterThan(html.indexOf('class="top vip-top"'));
      expect(html.indexOf('class="customer-wallet"')).toBeLessThan(html.indexOf('class="sc-announcement"') === -1 ? html.indexOf('aria-label="Order overview"') : html.indexOf('class="sc-announcement"'));
    }

    delete payload.customerWallet;
    const olderCustomerHtml = await (await GET(new Request(path), params)).text();
    expect(olderCustomerHtml).not.toContain('class="customer-wallet"');
  });

  it('shows the reduced wallet balance, wallet transaction, and separate invoice payment sources', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      partner: 'Buyer', customerTier: 'SILVER', hasMore: false,
      customerWallet: { balance: '2.00', currency: 'USD', welcomeGift: { amount: '5.00', currency: 'USD' },
        history: [{ type: 'INVOICE_PAYMENT', amount: '3.00', currency: 'USD', description: 'Payment for invoice INV-SPLIT', createdAt: '2026-12-07T11:00:00.000Z' }] },
      shipments: [{ number: 'INV-SPLIT', status: 'PARTIAL', currency: 'USD', total: '100', amountPaid: '25', subtotal: '100', shipping: '0', discount: '0', taxAmount: '0', items: [],
        payments: [{ amount: '3.00', method: 'WALLET', paidAt: '2026-12-07' }, { amount: '22.00', method: 'BANK', paidAt: '2026-12-07' }] }],
    })));
    const html = await (await GET(new Request(path), params)).text();
    expect(html).toContain('Wallet transaction history');
    expect(html).toContain('Payment for invoice INV-SPLIT');
    expect(html).toMatch(/−USD\s3\.00/);
    expect(html).toMatch(/USD\s2\.00/);
    expect(html).toContain('From wallet');
    expect(html).toContain('Bank transfer');
    expect(html).toMatch(/USD\s22\.00/);
    expect(html).toMatch(/USD\s75\.00/);
  });

  it('shows the Dropshipping Partner badge only for actual dropship customers, including without a customer number', async () => {
    for (const sourceCustomer of [undefined, { id: 'partner', number: null, prefix: null, sourcingEnabled: false }]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', sourceCustomer, hasMore: false, shipments: [] })));
      const html = await (await GET(new Request(path), params)).text();
      expect(html.includes('>Dropshipping Partner</span>')).toBe(Boolean(sourceCustomer));
      expect(html).toContain('Silver Tier Customer');
    }
  });

  it('defaults an unassigned customer to Silver and renders the decorative VIP arrival', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'New Customer', hasMore: false, shipments: [] })));
    const html = await (await GET(new Request(path), params)).text();
    expect(html).toContain('Silver Tier Customer');
    expect(html).toContain('class="vip-arrival" aria-hidden="true"');
    expect(html).toContain('id="vip-photographer"');
    expect(html).toContain('Awaiting your first order');
  });

  it('renders all orders, actual early stages and inactive status without pagination', async () => {
    const shipments = Array.from({ length: 45 }, (_, index) => ({
      number: 'INV-' + index, partnerOrderNumber: 'ORDER-' + index,
      status: index === 44 ? 'CANCELLED' : index === 0 ? 'PAID' : 'SENT', awaiting: index !== 0,
      fulfillmentStatus: index === 0 ? 'QC_COMPLETED' : null,
      currency: 'USD', subtotal: '25', shipping: '0', total: '25', amountPaid: index === 0 ? '25' : '0', discount: '0', taxAmount: '0', items: [],
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Partner', hasMore: false, shipments })));
    const response = await GET(new Request(path), params);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('45 orders');
    expect(html).toContain('ORDER-44');
    expect(html).toContain(fulfillmentStatusLabel('QC_COMPLETED'));
    expect(html).toContain('Cancelled');
    expect(html).not.toContain('aria-label="Shipment pages"');
    expect(response.headers.get('content-security-policy')).toContain("connect-src 'self'");
    expect(html).toContain('setInterval(refreshOrders,30000)');
  });

  it('displays draft invoices as awaiting payment and includes them in the order count', async () => {
    const make = (number: string, status: string) => ({ number, status, currency: 'USD', subtotal: '0', shipping: '0', total: '0', discount: '0', taxAmount: '0', items: [] });
    const upstream = vi.fn().mockResolvedValueOnce(Response.json({ partner: 'Buyer', hasMore: false, shipments: [make('DRAFT-001', 'DRAFT'), make('ISSUED-001', 'SENT')] }))
      .mockResolvedValueOnce(Response.json({ partner: 'Buyer', hasMore: false, shipments: [make('DRAFT-001', 'DRAFT')] }));
    vi.stubGlobal('fetch', upstream);
    const mixed = await (await GET(new Request(path), params)).text();
    expect(mixed).toContain('2 orders');
    expect(mixed).toContain('ISSUED-001');
    expect(mixed).toContain('DRAFT-001');
    expect(mixed).toContain('Awaiting payment');
    const draftOnly = await (await GET(new Request(path), params)).text();
    expect(draftOnly).toContain('1 orders');
    expect(draftOnly).not.toContain('Awaiting your first order');
    expect(draftOnly).toContain('DRAFT-001');
    expect(draftOnly).toContain('Awaiting payment');
  });

  it.each(['list', 'grid'])('sorts all orders newest first across pages in %s view, including awaiting payment', async (view) => {
    const make = (number: string, status: string, issueDate: string, createdAt: string) => ({
      number, status, issueDate, createdAt, fulfillmentStatus: null, awaiting: true,
      currency: 'USD', subtotal: '0', shipping: '0', total: '0', discount: '0', taxAmount: '0', items: [],
    });
    const old = make('ORDER-OLDEST', 'PAID', '2026-11-25', '2026-11-25T15:00:00Z');
    const sameDay = make('ORDER-SAME-DAY', 'PAID', '2026-11-28', '2026-11-28T08:00:00Z');
    const latest = make('ORDER-NEWEST', 'SENT', '2026-11-28', '2026-11-28T12:00:00Z');
    const draft = make('ORDER-DRAFT', 'DRAFT', '2026-11-29', '2026-11-29T12:00:00Z');
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ partner: 'Buyer', hasMore: true, shipments: [old, sameDay] }))
      .mockResolvedValueOnce(Response.json({ partner: 'Buyer', hasMore: false, shipments: [draft, latest] })));
    const html = await (await GET(new Request(path + '?view=' + view), params)).text();
    expect(html).toContain('4 orders');
    expect(html).toContain('Awaiting payment');
    expect(html).toContain('ORDER-DRAFT');
    expect(html.indexOf('ORDER-DRAFT')).toBeLessThan(html.indexOf('ORDER-NEWEST'));
    expect(html).toContain('ORDER-NEWEST');
    expect(html).toContain('ORDER-SAME-DAY');
    expect(html).toContain('ORDER-OLDEST');
    expect(html.indexOf('ORDER-NEWEST')).toBeLessThan(html.indexOf('ORDER-SAME-DAY'));
    expect(html.indexOf('ORDER-SAME-DAY')).toBeLessThan(html.indexOf('ORDER-OLDEST'));
  });

  it('collects all pages from the previous API during a rolling deployment', async () => {
    const make = (number: string) => ({ number, partnerOrderNumber: number, currency: 'USD', subtotal: '0', shipping: '0', total: '0', discount: '0', taxAmount: '0', items: [] });
    const upstream = vi.fn()
      .mockResolvedValueOnce(Response.json({ partner: 'Partner', hasMore: true, shipments: [make('FIRST')] }))
      .mockResolvedValueOnce(Response.json({ partner: 'Partner', hasMore: false, shipments: [make('LAST')] }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request(path), params);
    const html = await response.text();
    expect(html).toContain('FIRST');
    expect(html).toContain('LAST');
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('combines imported history and live staff orders without duplicates and shows current statuses', async () => {
    vi.stubEnv('PARTNER_SHIPMENT_PHOTO_KEY', 'test-only-key');
    const row = (order: string, tracking: string, status = 'Unknown') => ({
      order, tracking, status, recipient: 'Example', carrier: 'DHL', origin: 'China', destination: 'US', postcode: '',
    });
    const upstream = vi.fn()
      .mockResolvedValueOnce(Response.json({
        partner: 'Partner', hasMore: false, shipments: [],
        sourceCustomer: { id: 'partner', number: '0042', prefix: 'A', sourcingEnabled: true },
        importedShipments: [row('#100', 'WAITING'), row('#101', 'TRACK101')],
      }))
      .mockResolvedValueOnce(Response.json({ shipments: [row('100', 'TRACK100', 'In Transit'), row('102', 'TRACK102', 'Delivered')] }))
      .mockResolvedValueOnce(Response.json({ photos: [[], [], []] }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request(path + '?enriched=1'), params);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('3 orders');
    expect(html).toContain('In Transit');
    expect(html).toContain('Delivered');
    expect(html).toContain('Order 102');
    expect(html).toContain('Order #101');
    expect(html).not.toMatch(/>\s*WAITING\s*</);
    expect(upstream).toHaveBeenNthCalledWith(2, 'https://sourcing.center/api/partner-shipment-orders',
      expect.objectContaining({ body: JSON.stringify({ number: '0042', prefix: 'A' }), cache: 'no-store' }));
  });

  it('renders embedded product photos in their invoice rows immediately while deferring external tracking', async () => {
    vi.stubEnv('PARTNER_SHIPMENT_PHOTO_KEY', 'test-only-key');
    const inlinePhoto = 'data:image/png;base64,' + 'A'.repeat(240_000);
    const payload = { partner: 'Partner', hasMore: false,
      sourceCustomer: { id: 'partner', number: '0042', prefix: 'A', sourcingEnabled: true },
      shipments: [{ number: 'INV-FIRST', status: 'PAID', currency: 'USD', subtotal: '10', shipping: '0',
        total: '10', amountPaid: '10', discount: '0', taxAmount: '0', items: [{ name: 'Chair', imageUrl: inlinePhoto, quantity: '1', unitPrice: '10', amount: '10' }] }] };
    const upstream = vi.fn().mockResolvedValueOnce(Response.json(payload))
      .mockResolvedValueOnce(Response.json(payload))
      .mockResolvedValueOnce(Response.json({ shipments: [] }))
      .mockResolvedValueOnce(Response.json({ photos: [[]] }));
    vi.stubGlobal('fetch', upstream);
    const first = await GET(new Request(path), params);
    const html = await first.text();
    expect(html).toContain('INV-FIRST');
    expect(html).toContain('data-deferred="true"');
    expect(html).toContain('Loading additional order details and photos');
    expect(html).toContain('src="' + inlinePhoto + '"');
    expect(html.match(/data:image\/png;base64,A{240000}/g)).toHaveLength(1);
    expect(html).toContain('alt="Chair" width="48"');
    expect(upstream.mock.calls[0][0]).not.toContain('&light=1');
    expect(upstream).toHaveBeenCalledTimes(1);
    const full = await GET(new Request(path + '?enriched=1'), params);
    const fullHtml = await full.text();
    expect(fullHtml).toContain(inlinePhoto);
    expect(fullHtml).toContain('alt="Chair" width="48"');
    expect(upstream).toHaveBeenCalledTimes(4);
  });

  it('retries with the lightweight API payload only when full image retrieval fails', async () => {
    const payload = { partner: 'Buyer', hasMore: false, imagesDeferred: true, shipments: [{ number: 'INV-1', currency: 'USD', subtotal: '0', shipping: '0', total: '0', discount: '0', taxAmount: '0', items: [{ name: 'Product', imageUrl: null, quantity: '1', unitPrice: '0', amount: '0' }] }] };
    const upstream = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(Response.json(payload)).mockResolvedValueOnce(Response.json({ ...payload, imagesDeferred: false }));
    vi.stubGlobal('fetch', upstream);
    const first = await GET(new Request(path), params);
    expect(await first.text()).toContain('data-deferred="true"');
    expect(upstream.mock.calls[0][0]).not.toContain('&light=1');
    expect(upstream.mock.calls[1][0]).toContain('&light=1');
    await GET(new Request(path + '?enriched=1'), params);
    expect(upstream.mock.calls[2][0]).not.toContain('&light=1');
  });

  it('renders embedded quotation photos without waiting for automatic refresh', async () => {
    const imageUrl = 'data:image/jpeg;base64,AAAA';
    const quote = { number: 'QUO-IMAGE', status: 'DRAFT', issueDate: '2026-12-01T00:00:00Z', validUntil: null, currency: 'EUR', subtotal: '10', shipping: '0', discount: '0', taxAmount: '0', total: '10', items: [{ name: 'Bag', description: 'Bag', quantity: '1', unitPrice: '10', amount: '10', imageUrl }] };
    const upstream = vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, shipments: [], quotes: [quote] }));
    vi.stubGlobal('fetch', upstream);
    const html = await (await GET(new Request(path), params)).text();
    expect(html).toContain('src="' + imageUrl + '" alt="Bag"');
    expect(upstream.mock.calls[0][0]).not.toContain('&light=1');
    expect(html).not.toContain('data-deferred="true"');
  });

  it('avoids re-sending unchanged HTML but rechecks the private token on each refresh', async () => {
    const payload = { partner: 'Partner', hasMore: false, shipments: [] };
    const upstream = vi.fn().mockResolvedValueOnce(Response.json(payload))
      .mockResolvedValueOnce(Response.json(payload))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', upstream);
    const full = await GET(new Request(path + '?enriched=1'), params);
    const etag = full.headers.get('etag')!;
    expect(etag).toMatch(/^W\/"[a-f0-9]{64}"$/);
    const req = new Request(path + '?enriched=1', { headers: { 'If-None-Match': etag } });
    const unchanged = await GET(req, params);
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe('');
    expect(unchanged.headers.get('cache-control')).toBe('private, no-store');
    const revoked = await GET(req, params);
    expect(revoked.status).toBe(404);
    expect(upstream).toHaveBeenCalledTimes(3);
  });
  it('renders regular customer invoices without reaching the external dropshipper history or photo endpoints', async () => {
    vi.stubEnv('PARTNER_SHIPMENT_PHOTO_KEY', 'test-only-key');
    const upstream = vi.fn().mockResolvedValue(Response.json({
      partner: 'Regular Buyer', hasMore: false, stock: [], importedShipments: [],
      shipments: [{ number: 'INV-REG-1', issueDate: '2026-11-27T00:00:00Z', shippedAt: '2026-11-28T00:00:00Z', shipmentUpdatedAt: '2026-11-29T00:00:00Z', status: 'PAID',
        fulfillmentStatus: 'SHIPPED_INTERNATIONAL', currency: 'USD', subtotal: '10', amountPaid: '10', shipping: '0',
        total: '10', discount: '0', taxAmount: '0', items: [] }],
    }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request(path), params);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('Regular Buyer');
    expect(html).toContain('class="shipments list"');
    expect(html).not.toContain('aria-label="Shipment layout"');
    expect(html).toContain('aria-label="Portal controls"><a class="track-shipment"');
    expect(html).toContain('INV-REG-1');
    expect(html).toContain('2026-11-27');
    expect(html.match(/Invoice date/g)).toHaveLength(1);
    expect(html).not.toContain('Last shipment update');
    expect(html).not.toContain('Shipped on');
    expect(html).toContain('Updates automatically every 30 seconds');
    expect(html).not.toContain('Your stock');
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('welcomes a new customer with a pending journey rather than a fabricated order', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'New Buyer', customerCountry: 'US', customerTier: 'GOLD', hasMore: false, shipments: [] })));
    const html = await (await GET(new Request(path + '?view=grid'), params)).text();
    expect(html).toContain('Awaiting your first order');
    expect(html).toContain('class="first-order"');
    expect(html).toContain('0 of 8 completed');
    expect(html).toContain('aria-valuemax="8" aria-valuenow="0"');
    expect(html.match(/<li class="pending">/g)).toHaveLength(8);
    expect(html).toContain('Gold Tier Customer');
    expect(html).toContain('https://wa.me/8618059262730');
    expect(html).not.toContain('No orders yet.');
    expect(html).not.toContain('class="ios-check"');
    expect(html).not.toContain('Invoice date');
  });

  it('replaces first-order onboarding with the actual invoice on refresh', async () => {
    const initial = { partner: 'New Buyer', hasMore: false, shipments: [] };
    const invoice = { number: 'INV-FIRST', status: 'SENT', currency: 'USD', subtotal: '10', shipping: '0', total: '10', discount: '0', taxAmount: '0', items: [] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(initial)).mockResolvedValueOnce(Response.json({ ...initial, shipments: [invoice] })));
    const first = await GET(new Request(path), params);
    expect(await first.text()).toContain('Awaiting your first order');
    const next = await GET(new Request(path + '?enriched=1', { headers: { 'If-None-Match': first.headers.get('etag')! } }), params);
    expect(next.status).toBe(200);
    const html = await next.text();
    expect(html).toContain('INV-FIRST');
    expect(html).toContain('Awaiting payment');
    expect(html).not.toContain('Awaiting your first order');
  });

  it('does not show first-order onboarding while external history is loading or unavailable', async () => {
    vi.stubEnv('PARTNER_SHIPMENT_PHOTO_KEY', 'test-only-key');
    const payload = { partner: 'Partner', hasMore: false, shipments: [], sourceCustomer: { id: 'partner', number: '0042', prefix: 'A', sourcingEnabled: true } };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(payload)).mockResolvedValueOnce(Response.json(payload)).mockResolvedValueOnce(new Response(null, { status: 503 })));
    const deferred = await (await GET(new Request(path), params)).text();
    expect(deferred).toContain('Loading additional order details');
    expect(deferred).not.toContain('Awaiting your first order');
    const unavailable = await (await GET(new Request(path + '?enriched=1'), params)).text();
    expect(unavailable).not.toContain('Awaiting your first order');
  });

  it('returns 404 for a revoked link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    const response = await GET(new Request(path), params);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('Private shipment link unavailable');
  });
});

describe('Sourcing Center ChatGPT connection card', () => {
  it('shows the published plugin link immediately after the wallet in the branded portal', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      partner: 'Buyer', hasMore: false, shipments: [],
      customerWallet: { balance: '5', currency: 'USD' },
    })));
    const html = await (await GET(new Request(path + '?brand=sourcing-center'), params)).text();
    const wallet = html.indexOf('<section class="customer-wallet"');
    const card = html.indexOf('<section class="sc-chatgpt-card"');
    const tabs = html.indexOf('<nav class="wallet-tabs"');
    expect(wallet).toBeGreaterThan(-1);
    expect(card).toBeGreaterThan(wallet);
    expect(tabs).toBeGreaterThan(card);
    expect(html).toContain('href="https://chatgpt.com/plugins/plugin_asdk_app_6b16481190388191a9ca467f6af267b7"');
    expect(html).toContain('Connect to ChatGPT');
    expect(html).not.toContain('plugin_asdk_app_6b16481190388191a9ca467f6af267b7?');
  });
  it('keeps the card out of unbranded portals', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ partner: 'Buyer', hasMore: false, shipments: [] })));
    const html = await (await GET(new Request(path), params)).text();
    expect(html).not.toContain('<section class="sc-chatgpt-card"');
  });
});
