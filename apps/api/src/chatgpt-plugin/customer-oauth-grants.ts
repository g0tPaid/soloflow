import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type Redis from 'ioredis';
import type { LinkedCustomer, CustomerLinkIdentity } from './customer-link-identity';

const SCOPE = 'orders:read';
const CODE_TTL = 120;
const ACCESS_TTL = 900;
const REFRESH_TTL = 30 * 24 * 60 * 60;
const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
const safeEqual = (a: string, b: string) => {
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
};
type Grant = {
  linked: LinkedCustomer; clientId: string; redirectUri: string; resource: string; challenge: string;
};
type Access = { linked: LinkedCustomer; clientId: string; resource: string; scope: typeof SCOPE; family: string };
export type OAuthClientPair = { clientId: string; redirectUri: string };
export type OAuthClientSettings = OAuthClientPair & { additionalClient?: OAuthClientPair };
type Settings = OAuthClientSettings & { resource: string };

export function approvedClient(settings: OAuthClientSettings, clientId: string, redirectUri?: string) {
  return [settings, settings.additionalClient].some(pair => !!pair && pair.clientId === clientId &&
    (redirectUri === undefined || pair.redirectUri === redirectUri));
}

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
      approvedClient(this.settings, clientId, redirectUri) && resource === this.settings.resource;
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
    const family = random();
    if (await this.redis.set(this.key('family', family), 'active', 'EX', REFRESH_TTL, 'NX') !== 'OK') throw new InvalidGrantError();
    return this.mint({ linked: grant.linked, clientId: grant.clientId, resource: grant.resource, scope: SCOPE, family });
  }

  private async mint(access: Access) {
    const accessToken = random(), refreshToken = random();
    const remaining = await this.redis.ttl(this.key('family', access.family));
    if (remaining <= 0) throw new InvalidGrantError();
    const ttl = Math.min(ACCESS_TTL, remaining);
    const saved = await this.redis.set(this.key('access', accessToken), JSON.stringify(access), 'EX', ttl, 'NX');
    if (saved !== 'OK') throw new InvalidGrantError();
    if (await this.redis.set(this.key('refresh', refreshToken), JSON.stringify(access), 'EX', remaining, 'NX') !== 'OK') {
      await this.redis.del(this.key('access', accessToken)); throw new InvalidGrantError();
    }
    return { access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', expires_in: ttl, scope: SCOPE };
  }

  async refresh(input: { refreshToken: string; clientId: string; resource: string }) {
    if (!approvedClient(this.settings, input.clientId) || input.resource !== this.settings.resource ||
        !/^[A-Za-z0-9_-]{43}$/.test(input.refreshToken)) throw new InvalidGrantError();
    const key = this.key('refresh', input.refreshToken);
    const raw = await this.redis.get(key);
    if (!raw) {
      // A spent token is retained as a replay marker for the lifetime of its family.
      const family = await this.redis.get(this.key('spent', input.refreshToken));
      if (family) await this.redis.del(this.key('family', family));
      throw new InvalidGrantError();
    }
    const access = JSON.parse(raw) as Access;
    if (access.clientId !== input.clientId || access.resource !== input.resource ||
        access.scope !== SCOPE || !access.family) throw new InvalidGrantError();
    await this.identity.revalidate(access.linked);
    const remaining = await this.redis.ttl(this.key('family', access.family));
    if (remaining <= 0) throw new InvalidGrantError();
    const consumed = await this.redis.eval(
      "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]); redis.call('DEL',KEYS[1]); return 1 end return 0",
      2, key, this.key('spent', input.refreshToken), raw, access.family, String(remaining));
    if (consumed !== 1) { await this.redis.del(this.key('family', access.family)); throw new InvalidGrantError(); }
    return this.mint(access);
  }

  async verifyAccess(token: string) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new InvalidGrantError();
    const raw = await this.redis.get(this.key('access', token));
    if (!raw) throw new InvalidGrantError();
    const access = JSON.parse(raw) as Access;
    if (!this.settings.resource || !this.settings.clientId ||
        !approvedClient(this.settings, access.clientId) || access.resource !== this.settings.resource ||
        access.scope !== SCOPE || !access.family ||
        await this.redis.get(this.key('family', access.family)) !== 'active') throw new InvalidGrantError();
    return this.identity.revalidate(access.linked);
  }

  async revoke(token: string, clientId?: string) {
    if (typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)) {
      const raw = await this.redis.get(this.key('access', token)) ?? await this.redis.get(this.key('refresh', token));
      if (raw) {
        const access = JSON.parse(raw) as Access;
        if (clientId !== undefined && access.clientId !== clientId) return;
        if (access.family) await this.redis.del(this.key('family', access.family));
      }
      await this.redis.del(this.key('access', token), this.key('refresh', token));
    }
  }
}
