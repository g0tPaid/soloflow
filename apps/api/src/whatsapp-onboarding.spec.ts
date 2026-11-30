import { countryForWhatsApp, inboundContacts, onboardContact } from './whatsapp-onboarding';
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

  it('infers country for recognized dialing codes, not shared +1', () => {
    expect(countryForWhatsApp(number)).toBe('AE');
    expect(countryForWhatsApp('8613800000000')).toBe('CN');
    expect(countryForWhatsApp('12025550123')).toBeUndefined();
  });

  function database(existing: boolean, enabled?: boolean) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(existing ? [{ id: 'existing' }] : []),
      organization: { findUnique: jest.fn().mockResolvedValue({ settings: { currency: 'USD', branding: { whatsappAutoOnboarding: enabled } } }) },
      customer: { create: jest.fn().mockResolvedValue({ id: 'new' }) },
    };
    const prisma = { $transaction: jest.fn().mockImplementation(fn => fn(tx)) } as unknown as PrismaService;
    return { prisma, tx };
  }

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
});
