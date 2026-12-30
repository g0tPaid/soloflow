import { countryForWhatsApp, inboundContacts, onboardContact, mashreqPaymentReplies } from './whatsapp-onboarding';
import type { PrismaService } from './prisma/prisma.service';

describe('WhatsApp inbound onboarding', () => {
  const now = 1796040000000;
  const number = '971501234567';
  function event(overrides: Record<string, unknown> = {}) {
    return { object: 'whatsapp_business_account', entry: [{ id: '2104063216771250', changes: [{
      field: 'messages', value: { metadata: { phone_number_id: '664437216763700' },
        contacts: [{ wa_id: number, profile: { name: '  New Buyer  ' } }],
        messages: [{ from: number, id: 'wamid.example', timestamp: String(now / 1000), type: 'text', ...overrides }],
      },
    }] }] };
  }

  it('reads verified inbound contact details and rejects stale or non-phone identifiers', () => {
    expect(inboundContacts(event(), now)).toEqual([{ number, name: 'New Buyer' }]);
    expect(inboundContacts(event({ from: 'business-scoped-id' }), now)).toEqual([]);
    expect(inboundContacts(event({ timestamp: '1' }), now)).toEqual([]);
    expect(inboundContacts(event({ type: 'system' }), now)).toEqual([]);
    const wrong = event();
    wrong.entry[0].id = 'different';
    expect(inboundContacts(wrong, now)).toEqual([]);
  });

  it('accepts a verified username-only message without inventing a phone number', () => {
    const incoming: any = event();
    const value = incoming.entry[0].changes[0].value;
    value.contacts = [{ user_id: 'US.A12345', profile: { name: 'Buyer', username: 'buyer' } }];
    value.messages[0].from = undefined;
    value.messages[0].from_user_id = 'US.A12345';
    expect(inboundContacts(incoming, now)).toEqual([{ userId: 'US.A12345', username: 'buyer', name: 'Buyer' }]);
    value.contacts[0].user_id = 'US.OTHER';
    expect(inboundContacts(incoming, now)).toEqual([]);
    value.messages[0].from_user_id = 'invalid';
    expect(inboundContacts(incoming, now)).toEqual([]);
  });

  it('onboards a signed ad message even when Meta omits the contact profile', () => {
    const incoming: any = event({ referral: { source_type: 'ad', source_id: '123', headline: 'زجاجات عطور' } });
    const value = incoming.entry[0].changes[0].value;
    delete value.contacts;
    expect(inboundContacts(incoming, now)).toEqual([{
      number, name: 'WhatsApp customer', metaReferral: { type: 'ad', id: '123', headline: 'زجاجات عطور' },
    }]);
    value.contacts = [];
    value.messages[0].from_user_id = 'AE.12345';
    expect(inboundContacts(incoming, now)[0]).toMatchObject({ number, userId: 'AE.12345' });
    delete value.messages[0].from;
    expect(inboundContacts(incoming, now)[0]).toMatchObject({ userId: 'AE.12345', name: 'WhatsApp customer' });
    expect(inboundContacts(incoming, now)[0]).not.toHaveProperty('number');
  });

  it('does not attach an unrelated profile or reject a valid phone for an unusable optional ID', () => {
    const incoming: any = event({ from_user_id: 'invalid' });
    const value = incoming.entry[0].changes[0].value;
    expect(inboundContacts(incoming, now)).toEqual([{ number, name: 'New Buyer' }]);
    value.contacts = [{ user_id: 'AE.OTHER', profile: { name: 'Unrelated' } }];
    expect(inboundContacts(incoming, now)).toEqual([{ number, name: 'WhatsApp customer' }]);
    value.contacts = [{ wa_id: '971509999999', profile: { name: 'Unrelated' } }];
    expect(inboundContacts(incoming, now)).toEqual([]);
  });

  it('creates a portal for a new BSUID with no phone and preserves the scoped identity', async () => {
    const { prisma, tx } = database(false, true);
    const result = await onboardContact(prisma, 'org', { userId: 'US.A12345', username: 'buyer', name: 'Buyer' });
    expect(result?.to).toBe('US.A12345');
    expect(tx.customer.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      phone: null, address: {}, customFields: expect.objectContaining({
        whatsappIdentity: { businessAccountId: '2104063216771250', userId: 'US.A12345', username: 'buyer' }
      })
    }) });
  });

  it('does not disclose an existing BSUID account link', async () => {
    const { prisma, tx } = database(true, true);
    expect(await onboardContact(prisma, 'org', { userId: 'US.A12345', name: 'Buyer' })).toBeNull();
    expect(tx.customer.create).not.toHaveBeenCalled();
  });

  it('infers country for recognized dialing codes, not shared +1', () => {
    expect(countryForWhatsApp(number)).toBe('AE');
    expect(countryForWhatsApp('8613800000000')).toBe('CN');
    expect(countryForWhatsApp('12025550123')).toBeUndefined();
  });

  function database(existing: boolean, enabled?: boolean) {
    const tx = {
      $queryRaw: jest.fn().mockImplementation((parts: TemplateStringsArray) =>
        Promise.resolve(parts.join('').includes('FROM customers') && existing ? [{ id: 'existing', phone: null, customFields: {} }] : [])),
      organization: { findUnique: jest.fn().mockResolvedValue({ settings: { currency: 'USD', branding: { whatsappAutoOnboarding: enabled } } }) },
      customer: { create: jest.fn().mockResolvedValue({ id: 'new' }), update: jest.fn() },
    };
    const prisma = { $transaction: jest.fn().mockImplementation(fn => fn(tx)) } as unknown as PrismaService;
    return { prisma, tx };
  }

  it('records the Facebook or Instagram ad a new customer tapped', async () => {
    const referral = { source_type: 'ad', source_id: '120253088041710639', headline: ' Products for\nYour Online Store ', ctwa_clid: 'private' };
    const [contact] = inboundContacts(event({ referral }), now);
    expect(contact.metaReferral).toEqual({ type: 'ad', id: '120253088041710639', headline: 'Products for Your Online Store' });
    const { prisma, tx } = database(false, true);
    const result = await onboardContact(prisma, 'org', contact);
    expect(result).toEqual({ to: number, name: 'New Buyer', customerId: 'new', url: expect.stringMatching(/^https:/) });
    expect(tx.customer.create.mock.calls[0][0].data.customFields).toMatchObject({ customerTier: 'SILVER', source: 'WHATSAPP', leadStatus: 'NEW',
      leadSource: 'META_ADS', leadSourceBy: 'AUTO', leadAd: { id: '120253088041710639', headline: 'Products for Your Online Store' } });
  });

  it('ignores malformed ad details and leaves other customers unmarked', async () => {
    for (const referral of [undefined, 'x', { source_type: 'ad' }, { source_type: 'ad', source_id: '<script>' }, { source_type: 'other', source_id: '1' }]) {
      expect(inboundContacts(event({ referral }), now)).toEqual([{ number, name: 'New Buyer' }]);
    }
    const { prisma, tx } = database(false, true);
    await onboardContact(prisma, 'org', { number, name: 'New Buyer' });
    expect(tx.customer.create.mock.calls[0][0].data.customFields).not.toHaveProperty('leadSource');
  });

  it('creates an ordinary Silver lead and secure private link only for a new customer', async () => {
    const { prisma, tx } = database(false, true);
    const result = await onboardContact(prisma, 'org', { number, name: 'New Buyer' });
    expect(result).toEqual({ to: number, name: 'New Buyer', customerId: 'new', url: expect.stringMatching(/^https:\/\/sourcing\.center\/c\/[A-Za-z0-9_-]{22}$/) });
    expect(tx.customer.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      organizationId: 'org', phone: '+' + number, isDropshipper: false,
      address: { country: 'AE' }, customFields: expect.objectContaining({ customerTier: 'SILVER', leadStatus: 'NEW' }),
      dropshipPortal: { create: { tokenHash: expect.any(String), linkNonce: expect.any(String) } },
    }) });
  });

  it('defaults to enabled when the preference is unset', async () => {
    const { prisma, tx } = database(false);
    expect(await onboardContact(prisma, 'org', { number, name: 'Buyer' })).not.toBeNull();
    expect(tx.customer.create).toHaveBeenCalledTimes(1);
  });

  it.each([[true, true], [false, false]])('does not create or disclose a link for existing=%s, enabled=%s', async (existing, enabled) => {
    const { prisma, tx } = database(existing, enabled);
    expect(await onboardContact(prisma, 'org', { number, name: 'Buyer' })).toBeNull();
    expect(tx.customer.create).not.toHaveBeenCalled();
  });
  it('only returns RMB instructions for verified unpaid invoices and warns on currency mismatch', async () => {
    const vars = { PORTAL_BOC_HOLDER: 'Test company', PORTAL_BOC_ACCOUNT: 'test-account', PORTAL_BOC_SWIFT: 'TESTSWIFT', PORTAL_BOC_USD_HOLDER: '', PORTAL_BOC_USD_ACCOUNT: 'disabled-usd-account', PORTAL_BOC_USD_SWIFT: '' };
    const previous = Object.fromEntries(Object.keys(vars).map(key => [key, process.env[key]]));
    Object.assign(process.env, vars);
    try {
      const invoice = { number: 'INV-TEST', status: 'SENT', currency: 'CNY',
        total: { greaterThan: () => true }, amountPaid: 0,
        customer: { organizationId: 'cmrem7stc0002o30ltqmas7oh', phone: '+' + number, alternatePhone: null } };
      const findUnique = jest.fn().mockResolvedValue(invoice);
      const prisma = { invoice: { findUnique } } as unknown as PrismaService;
      const request = event({ text: { body: 'Please send me the Bank of China details for invoice INV-TEST' } });
      expect((await mashreqPaymentReplies(prisma, request, now))[0].text).toContain('Account number: test-account');
      findUnique.mockResolvedValue({ ...invoice, currency: 'USD' });
      const usdReply = (await mashreqPaymentReplies(prisma, request, now))[0].text;
      expect(usdReply).toContain('Account number: test-account');
      expect(usdReply).toContain('confirm the exact RMB amount');
      expect(usdReply).not.toContain('disabled-usd-account');
      findUnique.mockResolvedValue({ ...invoice, customer: { ...invoice.customer, phone: '+8613800000000' } });
      expect((await mashreqPaymentReplies(prisma, request, now))[0].text).not.toContain('test-account');
      findUnique.mockResolvedValue({ ...invoice, status: 'PAID' });
      expect((await mashreqPaymentReplies(prisma, request, now))[0].text).not.toContain('test-account');
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

});
