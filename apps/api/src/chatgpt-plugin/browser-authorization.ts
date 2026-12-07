import { createHash, randomBytes, randomInt, createHmac, timingSafeEqual } from 'node:crypto';
import type Redis from 'ioredis';
import type { PrismaClient } from '@flowbooks/database';
import type { CustomerLinkIdentity, LinkedCustomer } from './customer-link-identity';
import type { ReviewerDemo } from './reviewer-demo';
import type { CustomerOAuthGrants } from './customer-oauth-grants';

export type AuthorizationRequest = {
  clientId: string; redirectUri: string; resource: string; challenge: string; state: string;
};
type BrowserGrant = { request: AuthorizationRequest; browserHash: string; linked?: LinkedCustomer; otpHash?: string; emailHash?: string };
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const key = (kind: string, value: string) => 'sc:chatgpt:browser:v1:' + kind + ':' + hash(value);
const invalid = () => new Error('Unable to verify your account. Start again or contact Sourcing Center support.');
function equal(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class BrowserAuthorization {
  constructor(private readonly redis: Redis, private readonly prisma: Pick<PrismaClient, 'customer'>,
    private readonly identity: CustomerLinkIdentity, private readonly grants: CustomerOAuthGrants,
    private readonly secret: string, private readonly sendCode: (email: string, code: string) => Promise<void>, private readonly demo?: ReviewerDemo) {
    if (secret.length < 32) throw new Error('Account linking requires a dedicated secret.');
  }

  async limit(kind: string, identifier: string, max: number, ttl: number) {
    const count = Number(await this.redis.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
      1, key(kind, identifier), String(ttl)));
    if (!Number.isSafeInteger(count) || count > max) throw invalid();
  }

  async begin(request: AuthorizationRequest) {
    const id = random(), browser = random();
    const record: BrowserGrant = { request, browserHash: hash(browser) };
    if (await this.redis.set(key('flow', id), JSON.stringify(record), 'EX', 600, 'NX') !== 'OK') throw invalid();
    return { id, browser };
  }

  private async load(id: string, browser: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(browser)) throw invalid();
    const k = key('flow', id), raw = await this.redis.get(k);
    if (!raw) throw invalid();
    const record = JSON.parse(raw) as BrowserGrant;
    if (!equal(record.browserHash, hash(browser))) throw invalid();
    return { k, raw, record };
  }

  private async email(link: LinkedCustomer) {
    await this.identity.revalidate(link);
    const customer = await this.prisma.customer.findFirst({
      where: { id: link.customerId, organizationId: link.organizationId, isActive: true,
        dropshipPortal: { tokenHash: link.portalHash } },
      select: { email: true },
    });
    const email = customer?.email?.trim();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid();
    return email;
  }

  private otpDigest(id: string, otp: string) {
    return createHmac('sha256', this.secret).update(id + ':' + otp).digest('hex');
  }

  async requestCode(id: string, browser: string, credential: string) {
    const { k, raw, record } = await this.load(id, browser).catch(()=>{console.warn('ChatGPT verification: browser session missing, expired or mismatched.');throw invalid();});
    if (record.linked) throw invalid();
    await this.limit('start-attempts', id, 3, 600);
    let linked: LinkedCustomer;
    try { linked = await this.identity.verifyPortalCredential(credential); }
    catch { console.warn('ChatGPT verification: dashboard credential rejected or account not eligible.'); throw invalid(); }
    let email: string;
    try { email = await this.email(linked); }
    catch { console.warn('ChatGPT verification: saved customer email unavailable or account not eligible.'); throw invalid(); }
    await this.limit('customer-email', linked.customerId, 3, 3600);
    const otp = String(randomInt(0, 1000000)).padStart(6, '0');
    const next = JSON.stringify({ ...record, linked, otpHash: this.otpDigest(id, otp), emailHash: hash(email) });
    const updated = await this.redis.eval(
      "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'EX',300); return 1 end return 0",
      1, k, raw, next);
    if (updated !== 1) throw invalid();
    try { await this.sendCode(email, otp); console.info('ChatGPT verification: email accepted by delivery provider.'); } catch { console.warn('ChatGPT verification: email provider rejected request.'); await this.redis.del(k); throw invalid(); }
  }

  async approveDemo(id:string,browser:string,username:string,password:string) {
    if(!this.demo){console.warn('ChatGPT reviewer demo failed: demo credentials are not configured.');throw invalid();}
    let loaded: Awaited<ReturnType<BrowserAuthorization['load']>>;
    try { loaded=await this.load(id,browser); }
    catch { console.warn('ChatGPT reviewer demo failed: browser flow expired or cookie did not match.');throw invalid(); }
    const {k,raw,record}=loaded;
    if(record.linked){console.warn('ChatGPT reviewer demo failed: browser flow was already linked.');throw invalid();}
    try {
      await this.limit('demo-attempts',id,5,600);
      await this.limit('demo-global','all',60,600);
    } catch { console.warn('ChatGPT reviewer demo failed: rate limit or session store check.');throw invalid(); }
    let linked: LinkedCustomer;
    try { linked=this.demo.authenticate(username,password); }
    catch { console.warn('ChatGPT reviewer demo failed: reviewer username or password rejected.');throw invalid(); }
    let removed: unknown;
    try {
      removed=await this.redis.eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",1,k,raw);
    } catch { console.warn('ChatGPT reviewer demo failed: could not consume browser flow.');throw invalid(); }
    if(removed!==1){console.warn('ChatGPT reviewer demo failed: browser flow was already used or changed.');throw invalid();}
    let code: string;
    try { code=await this.grants.issueCodeAfterConsent({...record.request,linked,scope:'orders:read',challengeMethod:'S256'}); }
    catch { console.warn('ChatGPT reviewer demo failed: OAuth authorization code could not be issued.');throw invalid();}
    return {code,request:record.request};
  }

  async approve(id: string, browser: string, otp: string) {
    const { k, raw, record } = await this.load(id, browser);
    await this.limit('otp-attempts', id, 5, 600);
    if (!record.linked || !record.otpHash || !record.emailHash || !/^\d{6}$/.test(otp) ||
        !equal(record.otpHash, this.otpDigest(id, otp))) throw invalid();
    const email = await this.email(record.linked);
    if (!equal(record.emailHash, hash(email))) throw invalid();
    const removed = await this.redis.eval(
      "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",
      1, k, raw);
    if (removed !== 1) throw invalid();
    const code = await this.grants.issueCodeAfterConsent({ ...record.request, linked: record.linked,
      scope: 'orders:read', challengeMethod: 'S256' });
    return { code, request: record.request };
  }
}
