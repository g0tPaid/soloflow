import { createHash } from 'node:crypto';
import type Redis from 'ioredis';
import type { CustomerLinkIdentity } from './customer-link-identity';
import { CustomerOAuthGrants } from './customer-oauth-grants';

describe('CustomerOAuthGrants', () => {
  const settings = { clientId: 'test-client', redirectUri: 'https://client.example/callback', resource: 'https://mcp.example/mcp' };
  const linked = { organizationId: 'org-a', customerId: 'customer-a', portalHash: 'a'.repeat(64) };
  const verifier = 'v'.repeat(64);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const data = new Map<string, string>();
  const revalidate = jest.fn();
  const redis = {
    get: async (key: string) => data.get(key) ?? null,
    set: async (key: string, value: string) => { if (data.has(key)) return null; data.set(key, value); return 'OK'; },
    ttl: async (key: string) => data.has(key) ? 30 * 24 * 60 * 60 : -2,
    del: async (...keys: string[]) => keys.reduce((n, key) => n + Number(data.delete(key)), 0),
    eval: async (_script: string, keys: number, ...args: string[]) => {
      const [key, second, raw, family] = args;
      if (keys === 1) return data.get(key) === second ? Number(data.delete(key)) : 0;
      if (data.get(key) !== raw) return 0;
      data.set(second, family); data.delete(key); return 1;
    },
  } as unknown as Redis;
  const service = new CustomerOAuthGrants(redis, { revalidate } as unknown as CustomerLinkIdentity, settings);
  const issue = () => service.issueCodeAfterConsent({ ...settings, linked, challenge, challengeMethod: 'S256', scope: 'orders:read' });
  beforeEach(() => { data.clear(); revalidate.mockReset().mockResolvedValue({ organizationId: 'org-a', customerId: 'customer-a' }); });

  it('requires PKCE and consumes the authorization code only once', async () => {
    const code = await issue();
    await expect(service.exchange({ ...settings, code, verifier: 'x'.repeat(64) })).rejects.toThrow('Invalid');
    const grant = await service.exchange({ ...settings, code, verifier });
    expect(grant.scope).toBe('orders:read');
    expect(grant.expires_in).toBe(900);
    await expect(service.exchange({ ...settings, code, verifier })).rejects.toThrow('Invalid');
    await expect(service.verifyAccess(grant.access_token)).resolves.toEqual({ organizationId: 'org-a', customerId: 'customer-a' });
    expect([...data.keys()].every(key => !key.includes(grant.access_token))).toBe(true);
  });
  it('rejects wrong redirect and resource', async () => {
    const code = await issue();
    await expect(service.exchange({ ...settings, redirectUri: 'https://other.example', code, verifier })).rejects.toThrow('Invalid');
    await expect(service.exchange({ ...settings, resource: 'https://other.example', code, verifier })).rejects.toThrow('Invalid');
  });
  it('rotates refresh tokens and revokes a family on replay', async () => {
    const grant = await service.exchange({ ...settings, code: await issue(), verifier });
    const renewed = await service.refresh({ ...settings, refreshToken: grant.refresh_token });
    expect(renewed.refresh_token).not.toBe(grant.refresh_token);
    await expect(service.verifyAccess(renewed.access_token)).resolves.toEqual({ organizationId: 'org-a', customerId: 'customer-a' });
    await expect(service.refresh({ ...settings, refreshToken: grant.refresh_token })).rejects.toThrow('Invalid');
    await expect(service.verifyAccess(renewed.access_token)).rejects.toThrow('Invalid');
  });
  it('revalidates customer authorization and supports token revocation', async () => {
    const grant = await service.exchange({ ...settings, code: await issue(), verifier });
    revalidate.mockRejectedValueOnce(new Error('Revoked customer link'));
    await expect(service.verifyAccess(grant.access_token)).rejects.toThrow('Revoked customer link');
    await service.revoke(grant.access_token);
    await expect(service.verifyAccess(grant.access_token)).rejects.toThrow('Invalid');
  });
});
