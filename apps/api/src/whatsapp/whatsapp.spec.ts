import { Prisma } from '@flowbooks/database';
import { normalizeWhatsAppNumber } from './phone';
import { defaultConfig, normalizeConfig, validateConfigInput, WHATSAPP_TRIGGERS } from './whatsapp.types';
import { HttpWhatsAppTransport, MockWhatsAppTransport, createTransportFromEnv, UnconfiguredWhatsAppTransport } from './transport';
import { WhatsAppAutomationService, retryDelayMs, MAX_ATTEMPTS } from './whatsapp-automation.service';
import { InvoicesService } from '../invoices/invoices.service';
import { CustomersService } from '../customers/customers.service';
import { newPortalLink, shortCodeForHash } from '../customers/dropship-portal-token';

type Row = Record<string, any>;

/** Minimal in-memory Prisma double covering what the automation service uses. */
function fakePrisma(customer: Row | null) {
  const outbox: Row[] = [];
  const state = { config: undefined as unknown, portal: undefined as Row | undefined };
  const matches = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => {
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) return v.in.includes(row[k]);
      if ('lte' in v) return row[k] != null && row[k] <= v.lte;
      if ('lt' in v) return row[k] != null && row[k] < v.lt;
      return true;
    }
    return row[k] === v;
  });
  const prisma = {
    whatsAppSettings: {
      findUnique: async () => (state.config === undefined ? null : { config: state.config }),
      upsert: async ({ create }: Row) => { state.config = create.config; },
    },
    customer: { findFirst: async () => customer },
    dropshipPortal: {
      findUnique: async () => state.portal ?? null,
      create: async ({ data }: Row) => { state.portal = data; },
    },
    whatsAppOutbox: {
      create: async ({ data }: Row) => {
        if (outbox.some((r) => r.organizationId === data.organizationId && r.dedupeKey === data.dedupeKey)) {
          throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 't' });
        }
        const row = { id: 'ob' + (outbox.length + 1), attempts: 0, nextAttemptAt: null, lockedAt: null, lastError: null, ...data };
        outbox.push(row); return { id: row.id };
      },
      findUnique: async ({ where }: Row) => outbox.find((r) => r.id === where.id) ?? null,
      findFirst: async ({ where }: Row) => outbox.find((r) => matches(r, where)) ?? null,
      findMany: async ({ where }: Row) => outbox.filter((r) => matches(r, where)),
      updateMany: async ({ where, data }: Row) => {
        const hit = outbox.filter((r) => matches(r, where));
        for (const r of hit) for (const [k, v] of Object.entries(data)) {
          r[k] = v && typeof v === 'object' && 'increment' in (v as Row) ? r[k] + (v as Row).increment : v;
        }
        return { count: hit.length };
      },
    },
  };
  return { prisma, outbox, state };
}

const customer = {
  id: 'cus_1', name: 'Amira Khan', phone: '+971 50 123 4567', isActive: true, organizationId: 'org',
  customFields: { whatsappOptIn: true }, dropshipperNumber: null, dropshipperPrefix: null,
};
const enableAll = () => ({ enabled: Object.fromEntries(WHATSAPP_TRIGGERS.map((t) => [t, true])) });

function setup(c: Row | null = customer, transport = new MockWhatsAppTransport()) {
  const f = fakePrisma(c);
  const service = new WhatsAppAutomationService(f.prisma as never, transport);
  jest.spyOn((service as any).logger, 'log').mockImplementation(() => undefined);
  jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
  return { ...f, service, transport };
}

describe('phone normalization', () => {
  it.each([
    ['+971 50 123 4567', '971501234567'],
    ['00971501234567', '971501234567'],
    ['+1 (415) 555-2671', '14155552671'],
  ])('accepts %s', (input, out) => expect(normalizeWhatsAppNumber(input)).toBe(out));
  it.each(['0501234567', '501234567', '+0123456789', '+123', '+12345678901234567', 'abc', '', null, undefined])('rejects %s', (v) =>
    expect(normalizeWhatsAppNumber(v as never)).toBeNull());
});

describe('settings', () => {
  it('has every trigger OFF by default', () => {
    expect(Object.values(defaultConfig().enabled).every((v) => v === false)).toBe(true);
    expect(normalizeConfig(undefined).enabled.customer_welcome).toBe(false);
  });
  it('validates template names, language and parameters', () => {
    expect(validateConfigInput({ templates: { shipped: { name: 'Bad Name' } } })).toMatch(/Template name/);
    expect(validateConfigInput({ templates: { shipped: { language: 'english' } } })).toMatch(/Language/);
    expect(validateConfigInput({ templates: { shipped: { params: ['secret_field'] } } })).toMatch(/Parameters/);
    expect(validateConfigInput({ templates: { shipped: { name: 'my_tpl', language: 'en_US', params: ['customer_name'] } }, enabled: { shipped: true } })).toBeNull();
  });
  it('merges partial saves without turning other toggles on', async () => {
    const { service } = setup();
    const saved = await service.saveConfig('org', { enabled: { shipped: true }, templates: { shipped: { name: 'custom_ship' } } });
    expect(saved.enabled.shipped).toBe(true);
    expect(saved.enabled.invoice_created).toBe(false);
    expect(saved.templates.shipped.name).toBe('custom_ship');
    expect(saved.templates.shipped.language).toBe('en');
  });
});

describe('enqueue gating', () => {
  const ctx = { dedupeKey: 'k1', customerId: 'cus_1' };
  it('queues nothing while the trigger is OFF', async () => {
    const { service, outbox } = setup();
    expect(await service.enqueue('org', 'customer_welcome', ctx)).toBeNull();
    expect(outbox).toHaveLength(0);
  });
  it('requires explicit opt-in and an international number', async () => {
    for (const c of [{ ...customer, customFields: {} }, { ...customer, customFields: { whatsappOptIn: 'yes' } }, { ...customer, phone: '0501234567' }, { ...customer, phone: null }, { ...customer, isActive: false }].map((x) => (x.isActive ? x : null))) {
      const { service, outbox } = setup(c);
      await service.saveConfig('org', enableAll());
      expect(await service.enqueue('org', 'customer_welcome', ctx)).toBeNull();
      expect(outbox).toHaveLength(0);
    }
    for (const bad of [{ customFields: {} }, { phone: '0501234567' }]) {
      const { service, outbox } = setup({ ...customer, ...bad });
      await service.saveConfig('org', enableAll());
      expect(await service.enqueue('org', 'customer_welcome', ctx)).toBeNull();
      expect(outbox).toHaveLength(0);
    }
  });
  it('queues one pending-confirmation row, deduplicated, never sending by itself', async () => {
    const { service, outbox, transport } = setup();
    await service.saveConfig('org', enableAll());
    expect(await service.enqueue('org', 'customer_welcome', ctx)).toBe('ob1');
    expect(await service.enqueue('org', 'customer_welcome', ctx)).toBeNull();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ status: 'PENDING_CONFIRMATION', recipient: '971501234567', templateName: 'soloflow_customer_welcome' });
    await service.tick();
    expect(transport.sent).toHaveLength(0);
  });
  it('uses prefix+number as the ID for dropshippers and the customer id otherwise', async () => {
    const a = setup({ ...customer, dropshipperNumber: '0008', dropshipperPrefix: 'AJ' });
    await a.service.saveConfig('org', enableAll());
    await a.service.enqueue('org', 'customer_welcome', { customerId: 'cus_1', dedupeKey: 'x' });
    expect(a.outbox[0].context.customer_id).toBe('AJ0008');
    const b = setup();
    await b.service.saveConfig('org', enableAll());
    await b.service.enqueue('org', 'customer_welcome', { customerId: 'cus_1', dedupeKey: 'x' });
    expect(b.outbox[0].context.customer_id).toBe('cus_1');
  });
});

describe('sending', () => {
  async function queued(t = new MockWhatsAppTransport()) {
    const s = setup(customer, t);
    await s.service.saveConfig('org', enableAll());
    await s.service.enqueue('org', 'customer_welcome', { customerId: 'cus_1', dedupeKey: 'k' });
    return s;
  }

  it('sends only after manual confirmation, with the template payload and the stable private link', async () => {
    const s = await queued();
    const link = newPortalLink();
    s.state.portal = { linkNonce: link.linkNonce, tokenHash: link.tokenHash };
    const res = await s.service.confirm('org', 'ob1');
    expect(res.status).toBe('SENT');
    expect(s.transport.sent).toHaveLength(1);
    const sent = s.transport.sent[0];
    expect(sent).toMatchObject({ to: '971501234567', type: 'template', name: 'soloflow_customer_welcome', language: 'en' });
    expect(JSON.stringify(sent.components)).toContain('https://sourcing.center/c/' + shortCodeForHash(link.tokenHash));
    expect(JSON.stringify(sent.components)).toContain('Amira Khan');
    // The link is resolved at send time and is not persisted in the outbox.
    expect(JSON.stringify(s.outbox)).not.toContain('sourcing.center');
    // confirming again never re-sends
    await s.service.confirm('org', 'ob1');
    expect(s.transport.sent).toHaveLength(1);
  });

  it('generates a link once for a customer without one, then reuses it', async () => {
    const s = await queued();
    const a = await s.service.resolveLink('org', 'cus_1');
    const b = await s.service.resolveLink('org', 'cus_1');
    expect(a).toMatch(/^https:\/\/sourcing\.center\/c\/[A-Za-z0-9_-]{22}$/);
    expect(b).toBe(a);
  });

  it('refuses to replace a legacy link whose token cannot be rebuilt', async () => {
    const s = await queued();
    s.state.portal = { linkNonce: null, tokenHash: 'abc' };
    expect(await s.service.resolveLink('org', 'cus_1')).toBeNull();
    await s.service.confirm('org', 'ob1');
    expect(s.outbox[0]).toMatchObject({ status: 'FAILED', lastError: 'private_link_unavailable' });
    expect(s.transport.sent).toHaveLength(0);
  });

  it('marks ambiguous network errors AMBIGUOUS and never auto-retries them', async () => {
    const t = new MockWhatsAppTransport();
    t.next = [{ outcome: 'ambiguous', code: 'timeout' }];
    const s = await queued(t);
    await s.service.confirm('org', 'ob1');
    expect(s.outbox[0].status).toBe('AMBIGUOUS');
    await s.service.tick(new Date(Date.now() + 7 * 86_400_000));
    expect(t.sent).toHaveLength(1);
    await expect(s.service.retry('org', 'ob1', false)).rejects.toThrow(/may have been delivered/);
    expect(t.sent).toHaveLength(1);
    await s.service.retry('org', 'ob1', true);
    expect(t.sent).toHaveLength(2);
    expect(s.outbox[0].status).toBe('SENT');
  });

  it('retries provably-unsent failures with backoff, then fails after the limit', async () => {
    const t = new MockWhatsAppTransport();
    t.next = Array.from({ length: MAX_ATTEMPTS }, () => ({ outcome: 'not_sent' as const, code: 'ECONNREFUSED' }));
    const s = await queued(t);
    await s.service.confirm('org', 'ob1');
    expect(s.outbox[0]).toMatchObject({ status: 'QUEUED', attempts: 1 });
    await s.service.tick(); // not due yet
    expect(t.sent).toHaveLength(1);
    let now = Date.now();
    for (let i = 2; i <= MAX_ATTEMPTS; i++) {
      now += 7 * 3_600_000;
      await s.service.tick(new Date(now));
    }
    expect(t.sent).toHaveLength(MAX_ATTEMPTS);
    expect(s.outbox[0]).toMatchObject({ status: 'FAILED', attempts: MAX_ATTEMPTS });
  });

  it('succeeds on a later retry exactly once', async () => {
    const t = new MockWhatsAppTransport();
    t.next = [{ outcome: 'not_sent', code: 'http_429' }];
    const s = await queued(t);
    await s.service.confirm('org', 'ob1');
    await s.service.tick(new Date(Date.now() + 3_600_000));
    await s.service.tick(new Date(Date.now() + 7_200_000));
    expect(s.outbox[0].status).toBe('SENT');
    expect(t.sent).toHaveLength(2);
  });

  it('does not retry definitive rejections', async () => {
    const t = new MockWhatsAppTransport();
    t.next = [{ outcome: 'rejected', code: 'http_400' }];
    const s = await queued(t);
    await s.service.confirm('org', 'ob1');
    expect(s.outbox[0].status).toBe('FAILED');
    await s.service.tick(new Date(Date.now() + 86_400_000));
    expect(t.sent).toHaveLength(1);
  });

  it('turns a crashed SENDING row into AMBIGUOUS instead of resending', async () => {
    const s = await queued();
    Object.assign(s.outbox[0], { status: 'SENDING', lockedAt: new Date(Date.now() - 3_600_000) });
    await s.service.tick();
    expect(s.outbox[0].status).toBe('AMBIGUOUS');
    expect(s.transport.sent).toHaveLength(0);
  });

  it('keeps messages queued without consuming attempts when no transport is configured', async () => {
    const f = fakePrisma(customer);
    const service = new WhatsAppAutomationService(f.prisma as never, new UnconfiguredWhatsAppTransport());
    await service.saveConfig('org', enableAll());
    await service.enqueue('org', 'warehouse_arrival', { customerId: 'cus_1', dedupeKey: 'w' });
    await service.confirm('org', 'ob1');
    expect(f.outbox[0]).toMatchObject({ status: 'QUEUED', attempts: 0, lastError: 'not_configured' });
  });

  it('backoff grows and is capped', () => {
    expect(retryDelayMs(1, 0)).toBe(30_000);
    expect(retryDelayMs(2, 0)).toBe(120_000);
    expect(retryDelayMs(20, 0)).toBe(6 * 3_600_000);
  });
});

describe('HTTP transport', () => {
  const req = { to: '971501234567', type: 'template' as const, name: 'n', language: 'en', components: [] };
  const make = (impl: typeof fetch) => new HttpWhatsAppTransport('https://wa.example.test/send', 'KEY123', impl, 50);

  it('posts the documented JSON with a bearer token and no redirects', async () => {
    const fetchMock = jest.fn(async () => new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }));
    const r = await make(fetchMock as never).send(req);
    expect(r).toMatchObject({ outcome: 'sent', providerMessageId: 'wamid.1' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://wa.example.test/send');
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { Authorization: 'Bearer KEY123', 'Content-Type': 'application/json' } });
    expect(JSON.parse(init.body as string)).toEqual(req);
  });
  it.each([[429, 'not_sent'], [400, 'rejected'], [401, 'rejected'], [302, 'ambiguous'], [500, 'ambiguous'], [502, 'ambiguous']] as const)('status %s -> %s', async (status, outcome) => {
    const r = await make((async () => new Response('x', { status })) as never).send(req);
    expect(r.outcome).toBe(outcome);
  });
  it('treats connection refused as not sent and timeouts/resets as ambiguous', async () => {
    const refused = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    expect((await make((async () => { throw refused; }) as never).send(req)).outcome).toBe('not_sent');
    const reset = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
    expect((await make((async () => { throw reset; }) as never).send(req)).outcome).toBe('ambiguous');
    const hang = ((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal!.addEventListener('abort', () => rej(new Error('aborted'))))) as never;
    expect(await make(hang).send(req)).toMatchObject({ outcome: 'ambiguous', code: 'timeout' });
  });
  it('never reports the key or body in results', async () => {
    const r = await make((async () => new Response('KEY123 971501234567', { status: 400 })) as never).send(req);
    expect(JSON.stringify(r)).not.toMatch(/KEY123|9715/);
  });
  it('uses the mock transport outside production, even with credentials set', () => {
    expect(createTransportFromEnv({ NODE_ENV: 'development', WHATSAPP_API_URL: 'https://x.test/send', WHATSAPP_INTERNAL_API_KEY: 'k' } as never)).toBeInstanceOf(MockWhatsAppTransport);
    expect(createTransportFromEnv({ NODE_ENV: 'test' } as never)).toBeInstanceOf(MockWhatsAppTransport);
  });
  it('requires https URL and key in production', () => {
    const env = (o: object) => ({ NODE_ENV: 'production', ...o }) as never;
    expect(createTransportFromEnv(env({}))).toBeInstanceOf(UnconfiguredWhatsAppTransport);
    expect(createTransportFromEnv(env({ WHATSAPP_API_URL: 'http://x.test/send', WHATSAPP_INTERNAL_API_KEY: 'k' }))).toBeInstanceOf(UnconfiguredWhatsAppTransport);
    expect(createTransportFromEnv(env({ WHATSAPP_API_URL: 'https://x.test/send', WHATSAPP_INTERNAL_API_KEY: 'k' }))).toBeInstanceOf(HttpWhatsAppTransport);
  });
});

describe('triggers wired into existing flows', () => {
  const wa = () => ({ enqueue: jest.fn(async (..._a: any[]) => 'id') });
  const inv = (over: Row = {}) => ({
    id: 'inv1', number: 'INV-1', customerId: 'cus_1', vendorId: null, status: 'SENT', currency: 'USD', total: 100, amountPaid: 0,
    fulfillmentStatus: null, shippingMethod: 'AIR', shipmentCarrier: 'DHL', localTrackingNumber: null, internationalTrackingNumber: null, ...over,
  });
  const svc = (w: ReturnType<typeof wa>) => new InvoicesService({} as never, {} as never, w as never);
  const notify = (s: InvoicesService, b: Row | null, a: Row) => (s as any).notifyInvoiceChange('org', b, a);
  const triggers = (w: ReturnType<typeof wa>) => w.enqueue.mock.calls.map((c: any[]) => c[1]);

  it('invoice created: sends for non-drafts only, once per invoice', async () => {
    const w = wa();
    await notify(svc(w), null, inv({ status: 'DRAFT' }));
    expect(w.enqueue).not.toHaveBeenCalled();
    await notify(svc(w), null, inv());
    expect(triggers(w)).toEqual(['invoice_created']);
    await notify(svc(w), inv({ status: 'SENT' }), inv({ status: 'SENT' })); // plain edit
    expect(w.enqueue).toHaveBeenCalledTimes(1);
    await notify(svc(w), inv({ status: 'DRAFT' }), inv({ status: 'SENT' })); // draft finalized
    expect(w.enqueue.mock.calls[1][2].dedupeKey).toBe(w.enqueue.mock.calls[0][2].dedupeKey);
  });
  it('skips vendor expense records and cancelled invoices', async () => {
    const w = wa();
    await notify(svc(w), null, inv({ vendorId: 'v', customerId: null }));
    await notify(svc(w), null, inv({ status: 'CANCELLED' }));
    expect(w.enqueue).not.toHaveBeenCalled();
  });
  it('fulfillment transitions map to warehouse, QC, shipped and tracking', async () => {
    const w = wa();
    const s = svc(w);
    await notify(s, inv({ fulfillmentStatus: 'LOCAL_ORDERING_COMPLETED' }), inv({ fulfillmentStatus: 'WAREHOUSE_RECEIVED' }));
    await notify(s, inv({ fulfillmentStatus: 'WAREHOUSE_RECEIVED' }), inv({ fulfillmentStatus: 'QC_COMPLETED' }));
    await notify(s, inv({ fulfillmentStatus: 'QC_COMPLETED' }), inv({ fulfillmentStatus: 'SHIPPED_INTERNATIONAL', internationalTrackingNumber: 'TRK1' }));
    await notify(s, inv({ fulfillmentStatus: 'SHIPPED_INTERNATIONAL', internationalTrackingNumber: 'TRK1' }), inv({ fulfillmentStatus: 'SHIPPED_INTERNATIONAL', internationalTrackingNumber: 'TRK2' }));
    expect(triggers(w)).toEqual(['warehouse_arrival', 'qc_completed', 'shipped', 'tracking_added', 'tracking_added']);
    const last = w.enqueue.mock.calls[4][2];
    expect(last.dedupeKey).toBe('invoice:inv1:tracking:intl:TRK2');
    expect(last.context.tracking_number).toBe('TRK2');
  });
  it('does not fire when the fulfillment status is unchanged', async () => {
    const w = wa();
    await notify(svc(w), inv({ fulfillmentStatus: 'QC_COMPLETED' }), inv({ fulfillmentStatus: 'QC_COMPLETED' }));
    expect(w.enqueue).not.toHaveBeenCalled();
  });
  it('payment receipt only when a payment completes the invoice', async () => {
    const full = { ...inv({ status: 'PAID', amountPaid: 100 }), items: [], payments: [] };
    const run = async (previous: string, next: Row, paymentId: string | undefined) => {
      const w = wa();
      const prisma = {
        invoice: { findFirst: jest.fn(async () => ({ ...inv({ status: previous }), items: [], payments: [], customFields: {} })) },
        $transaction: jest.fn(async (fn: any) => fn({ payment: { create: async () => ({ id: paymentId }) }, invoice: { update: async () => next } })),
      };
      const s = new InvoicesService(prisma as never, { syncInvoiceSaleStock: jest.fn() } as never, w as never);
      (s as any).syncSaleStock = jest.fn();
      await s.recordPayment('org', 'inv1', { amount: 100, method: 'CASH' } as never);
      return w;
    };
    const paid = await run('SENT', full, 'pay1');
    expect(paid.enqueue).toHaveBeenCalledWith('org', 'payment_received', expect.objectContaining({ dedupeKey: 'invoice:inv1:paid:pay1' }));
    const partial = await run('SENT', { ...full, status: 'PARTIAL' }, 'pay1');
    expect(partial.enqueue).not.toHaveBeenCalled();
  });
  it('customer create queues a welcome; update and failed create do not', async () => {
    const w = wa();
    const created = { id: 'c1' };
    const prisma = { customer: { create: jest.fn(async () => created), findFirst: jest.fn(async () => ({ id: 'c1' })) }, $transaction: jest.fn(async (fn: any) => fn({
      $queryRaw: async () => [{ isDropshipper: false, dropshipperNumber: null, customFields: {} }],
      customer: { update: async () => created }, dropshipPortal: { deleteMany: jest.fn(), upsert: jest.fn() },
    })) };
    const s = new CustomersService(prisma as never, w as never);
    await s.create('org', { name: 'A', phone: '+971501234567', whatsappOptIn: true });
    expect(w.enqueue).toHaveBeenCalledWith('org', 'customer_welcome', { customerId: 'c1', dedupeKey: 'customer:c1:welcome' });
    expect(prisma.customer.create.mock.calls[0] as any).toBeTruthy();
    expect((prisma.customer.create.mock.calls[0] as any)[0].data.customFields).toMatchObject({ whatsappOptIn: true });
    await s.update('org', 'c1', { name: 'B', whatsappOptIn: true });
    expect(w.enqueue).toHaveBeenCalledTimes(1);
    prisma.customer.create.mockRejectedValueOnce(new Error('boom'));
    await expect(s.create('org', { name: 'C' })).rejects.toThrow('boom');
    expect(w.enqueue).toHaveBeenCalledTimes(1);
  });
  it('customer create without opt-in stores no consent flag', async () => {
    const prisma = { customer: { create: jest.fn(async () => ({ id: 'c2' })) } };
    await new CustomersService(prisma as never).create('org', { name: 'A', phone: '+971501234567' });
    expect((prisma.customer.create.mock.calls[0] as any)[0].data.customFields.whatsappOptIn).toBeUndefined();
  });
});
