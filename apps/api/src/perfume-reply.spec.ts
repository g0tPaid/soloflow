import { createHmac } from 'node:crypto';
import { perfumePageUrl, perfumeReplies } from './perfume-reply';
import { registerWhatsAppOnboarding } from './whatsapp-onboarding';

describe('Perfume ad reply', () => {
  const now = 1796040000000;
  const event = (message: Record<string, unknown>, account = '2104063216771250') => ({
    object: 'whatsapp_business_account',
    entry: [{ id: account, changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: '664437216763700' },
      messages: [{ from: '971501234567', id: 'wamid.one', timestamp: String(now / 1000), type: 'text', ...message }],
    } }] }],
  });
  const text = (body: string) => event({ text: { body } });

  it('answers the ready-made message with the Arabic page', () => {
    for (const body of ['السلام عليكم، أريد زجاجات عطور', 'اريد زجاجات عطور', ' السلام عليكم أريد  زجاجات عطور. ']) {
      const replies = perfumeReplies(text(body), now);
      expect(replies).toHaveLength(1);
      expect(replies[0]).toMatchObject({ id: 'wamid.one', to: '971501234567' });
      expect(replies[0].text).toContain(perfumePageUrl);
      expect(replies[0].text.length).toBeLessThanOrEqual(1000);
    }
  });

  it('answers a tap on the perfume ad even when the buyer changed the message', () => {
    const referral = { source_type: 'ad', source_id: '123', headline: 'زجاجات عطور ابتداءً من 1 درهم' };
    expect(perfumeReplies(event({ text: { body: 'hi' }, referral }), now)).toHaveLength(1);
    expect(perfumeReplies(event({ text: { body: 'hi' }, referral: { ...referral, headline: 'Sell online' } }), now)).toEqual([]);
  });

  it('stays quiet for orders sent from the page and for other chats', () => {
    for (const body of [
      'السلام عليكم، وصلت إليكم من صفحة العطور في sourcing.center\nأريد:\n- زجاجات بخاخ فاخرة (Fancy spray bottles)',
      'متى تصل زجاجات عطور الطلب السابق؟', 'hello', 'menu',
      'Please send me the Mashreq bank details for invoice INV-1',
    ]) expect(perfumeReplies(text(body), now)).toEqual([]);
  });

  it('ignores old messages, other accounts and repeated messages in one delivery', () => {
    const body = 'أريد زجاجات عطور';
    expect(perfumeReplies(event({ text: { body }, timestamp: '1' }), now)).toEqual([]);
    expect(perfumeReplies(event({ text: { body } }, 'other'), now)).toEqual([]);
    const twice = text(body);
    twice.entry[0].changes[0].value.messages.push({ ...twice.entry[0].changes[0].value.messages[0], id: 'wamid.two' });
    expect(perfumeReplies(twice, now)).toHaveLength(1);
  });

  it('saves a perfume lead without the English welcome, and leaves other welcomes alone', async () => {
    const previous = { ...process.env };
    process.env.WHATSAPP_WELCOME_API_KEY = 'test-key';
    process.env.WHATSAPP_AUTO_ONBOARDING = 'true';
    process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID = 'org';
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const welcome = { to: '971501234567', name: 'Buyer', customerId: 'c1', url: 'https://sourcing.center/c/x' };
    const prisma = {
      organizationSettings: { findMany: jest.fn().mockResolvedValue([{ organizationId: 'org' }]) },
      $transaction: jest.fn().mockResolvedValue(welcome),
    };
    let handler: any;
    registerWhatsAppOnboarding({
      get: () => prisma,
      use: (path: string, _raw: unknown, fn: unknown) => { if (path.endsWith('/onboarding')) handler = fn; },
    } as any);
    const deliver = async (body: string) => {
      const payload: any = text(body);
      const value = payload.entry[0].changes[0].value;
      value.contacts = [{ wa_id: '971501234567', profile: { name: 'Buyer' } }];
      value.messages[0].timestamp = String(Math.floor(Date.now() / 1000));
      const buffer = Buffer.from(JSON.stringify(payload));
      const signature = 'sha256=' + createHmac('sha256', 'test-key').update('soloflow-onboarding-v1:').update(buffer).digest('hex');
      const json = jest.fn();
      await handler({ method: 'POST', body: buffer, get: () => signature }, { set: jest.fn(), json, sendStatus: jest.fn() });
      return json.mock.calls[0][0];
    };
    try {
      const perfume = await deliver('السلام عليكم، أريد زجاجات عطور');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(perfume.replies).toEqual([]);
      expect(perfume.paymentReplies).toHaveLength(1);
      const other = await deliver('hello');
      expect(other.replies).toEqual([welcome]);
      expect(other.paymentReplies).toEqual([]);
    } finally {
      process.env = previous;
      log.mockRestore();
    }
  });
});
