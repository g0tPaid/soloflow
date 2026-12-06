import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type Redis from 'ioredis';
import type { LinkedCustomer, CustomerLinkIdentity } from './customer-link-identity';

const SCOPE = 'orders:read';
const CODE_TTL = 120;
const ACCESS_TTL = 900;
const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
const safeEqual = (a: string, b: string) => {
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
};
type Grant = {
  linked: LinkedCustomer; clientId: string; redirectUri: string; resource: string; challenge: string;
};
type Access = { linked: LinkedCustomer; clientId: string; resource: string; scope: typeof SCOPE };
type Settings = { clientId: string; redirectUri: string; resource: string };

export class InvalidGrantError extends Error {
  constructor() { super('Invalid or expired authorization grant.'); }
}

// Internal grant primitive; no HTTP/OAuth server endpoints are registered here.
// Consent, client registration, browser CSRF defenses, rate limits and discovery
// must be implemented before this can be invoked by public traffic.
export class CustomerOAuthGrants {
  constructor(private readonly redis: Redis, private readonly identity: CustomerLinkIdentity, private readonly settings: Settings) {}

  private key(kind: string, value: string) { return 'sc:chatgpt:oauth:v1:' + kind + ':' + digest(value); }

  private validClient(clientId: string, redirectUri: string, resource: string) {
    return !!this.settings.clientId && !!this.settings.redirectUri && !!this.settings.resource &&
      clientId === this.settings.clientId && redirectUri === this.settings.redirectUri && resource === this.settings.resource;
  }

  async issueCodeAfterConsent(input: Grant & { scope: string; challengeMethod: string }) {
    if (!this.validClient(input.clientId, input.redirectUri, input.resource) ||
        input.scope !== SCOPE || input.challengeMethod !== 'S256' ||
        !/^[A-Za-z0-9_-]{43}$/.test(input.challenge)) throw new InvalidGrantError();
    await this.identity.revalidate(input.linked);
    const code = random();
    const record: Grant = { linked: input.linked, clientId: input.clientId, redirectUri: input.redirectUri,
      resource: input.resource, challenge: input.challenge };
    const result = await this.redis.set(this.key('code', code), JSON.stringify(record), 'EX', CODE_TTL, 'NX');
    if (result !== 'OK') throw new InvalidGrantError();
    return code;
  }

  async exchange(input: { code: string; verifier: string; clientId: string; redirectUri: string; resource: string }) {
    if (!this.validClient(input.clientId, input.redirectUri, input.resource) ||
        !/^[A-Za-z0-9_-]{43}$/.test(input.code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(input.verifier)) throw new InvalidGrantError();
    const key = this.key('code', input.code);
    const raw = await this.redis.get(key);
    if (!raw) throw new InvalidGrantError();
    const grant = JSON.parse(raw) as Grant;
    if (grant.clientId !== input.clientId || grant.redirectUri !== input.redirectUri ||
        grant.resource !== input.resource || !safeEqual(grant.challenge, digest(input.verifier))) throw new InvalidGrantError();
    await this.identity.revalidate(grant.linked);
    // Atomic compare-and-delete prevents replay and concurrent exchanges.
    const consumed = await this.redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
      1, key, raw,
    );
    if (consumed !== 1) throw new InvalidGrantError();
    const accessToken = random();
    const access: Access = { linked: grant.linked, clientId: grant.clientId, resource: grant.resource, scope: SCOPE };
    const saved = await this.redis.set(this.key('access', accessToken), JSON.stringify(access), 'EX', ACCESS_TTL, 'NX');
    if (saved !== 'OK') throw new InvalidGrantError();
    return { access_token: accessToken, token_type: 'Bearer', expires_in: ACCESS_TTL, scope: SCOPE };
  }

  async verifyAccess(token: string) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new InvalidGrantError();
    const raw = await this.redis.get(this.key('access', token));
    if (!raw) throw new InvalidGrantError();
    const access = JSON.parse(raw) as Access;
    if (!this.settings.resource || !this.settings.clientId ||
        access.clientId !== this.settings.clientId || access.resource !== this.settings.resource ||
        access.scope !== SCOPE) throw new InvalidGrantError();
    return this.identity.revalidate(access.linked);
  }

  async revoke(token: string) {
    if (typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)) {
      await this.redis.del(this.key('access', token));
    }
  }
}
