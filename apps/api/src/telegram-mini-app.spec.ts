import { createHmac } from 'node:crypto';
import { verifiedTelegramUser } from './telegram-mini-app';

const token = '123456:local-test-token-only';
const now = 1760000000000;
function signed(id: number, authDate = Math.floor(now / 1000)) {
  const params = new URLSearchParams({ auth_date: String(authDate), query_id: 'test-query', user: JSON.stringify({ id, first_name: 'Test' }), signature: 'test-signature' });
  const check = Array.from(params.entries()).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([key,value]) => key+'='+value).join('\n');
  const secret = createHmac('sha256','WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256',secret).update(check).digest('hex'));
  return params;
}

describe('Telegram Mini App identity', () => {
  it('accepts signed fresh data including large Telegram ids', () => {
    expect(verifiedTelegramUser(signed(4500000000000).toString(), token, now)).toBe('4500000000000');
  });
  it('rejects modified identity and wrong bot token', () => {
    const data = signed(42);
    data.set('user', JSON.stringify({id: 43}));
    expect(verifiedTelegramUser(data.toString(),token,now)).toBeNull();
    expect(verifiedTelegramUser(signed(42).toString(),'wrong-token',now)).toBeNull();
  });
  it('rejects stale and future sessions', () => {
    expect(verifiedTelegramUser(signed(42,now/1000-301).toString(),token,now)).toBeNull();
    expect(verifiedTelegramUser(signed(42,now/1000+31).toString(),token,now)).toBeNull();
  });
  it('rejects duplicate fields, malformed data and invalid ids', () => {
    const data = signed(42);
    data.append('user',data.get('user')!);
    expect(verifiedTelegramUser(data.toString(),token,now)).toBeNull();
    expect(verifiedTelegramUser('not-valid',token,now)).toBeNull();
    expect(verifiedTelegramUser(signed(-1).toString(),token,now)).toBeNull();
  });
});
