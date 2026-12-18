import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@flowbooks/database';
import Redis from 'ioredis';
import { BrowserAuthorization } from './browser-authorization';
import { CustomerLinkIdentity } from './customer-link-identity';
import { CustomerOAuthGrants } from './customer-oauth-grants';
import { CustomerOrderReader } from './customer-order-reader';
import { ReviewerDemo, demoNamespace, isDemo, demoList, demoGet } from './reviewer-demo';
import { createMcpApp } from './mcp-app';

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('Missing configuration: '+name);
  return value;
}

let startupStage = 'configuration';
function stage(name: string) { startupStage = name; console.log('ChatGPT preflight stage: '+name); }
function safeErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return 'UNKNOWN';
  const e=error as {code?:unknown;errorCode?:unknown};
  const code=e.code??e.errorCode;
  if(typeof code==='string' && /^(P[0-9]{4}|[0-9A-Z]{5}|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ERR_INVALID_URL|WRONGPASS|NOAUTH)$/.test(code))return code;
  return 'UNKNOWN';
}

async function preflight(prisma: PrismaClient, redis: Redis, organizationId: string, testEmail?: string) {
  stage('database role verification');
  const roles = await prisma.$queryRaw<Array<{role: string; safe: boolean}>>`
    SELECT current_user::text AS role,
      (NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication
       AND NOT rolbypassrls AND current_setting('default_transaction_read_only') = 'on') AS safe
    FROM pg_roles WHERE rolname = current_user
  `;
  if (roles.length !== 1 || roles[0].role !== 'sc_chatgpt_reader' || !roles[0].safe)
    throw new Error('Restricted database login check failed.');
  stage('database permission verification');
  const unsafe = await prisma.$queryRaw<Array<{unsafe: boolean}>>`
    SELECT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
      AND (
        has_any_column_privilege(c.oid, 'INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(c.oid, 'DELETE,TRUNCATE,TRIGGER')
        OR (c.relname NOT IN ('customers','dropship_portals','invoices','invoice_fulfillment_events')
            AND has_any_column_privilege(c.oid,'SELECT'))
      )
    ) OR has_schema_privilege('public','CREATE') AS unsafe
  `;
  if (unsafe.length !== 1 || unsafe[0].unsafe) throw new Error('Unexpected database permissions.');
  stage('restricted customer query');
  const matches = await prisma.customer.findMany({where:{organizationId,isActive:true,...(testEmail?{email:{equals:testEmail,mode:'insensitive' as const},dropshipPortal:{isNot:null}}:{})},select:{id:true},take:2});
  if(testEmail && matches.length!==1) throw new Error('Test account must match exactly one active customer with a private portal.');
  const customer=matches[0];
  stage('restricted portal query');
  await prisma.dropshipPortal.findFirst({where:{customer:{organizationId,isActive:true}},select:{customerId:true,tokenHash:true}});
  if (!customer) throw new Error('No active customer for configured organization.');
  stage('restricted order query');
  await new CustomerOrderReader(prisma,organizationId).list({organizationId,customerId:customer.id});
  console.log('ChatGPT preflight: restricted PostgreSQL access and order query passed.');
  stage('isolated Redis session test');
  const key = 'sc:chatgpt:preflight:'+randomBytes(16).toString('hex');
  try {
    if (await redis.set(key,'ok','EX',30,'NX') !== 'OK' || await redis.get(key) !== 'ok' ||
        await redis.ttl(key) <= 0) throw new Error('Session storage check failed.');
  } finally { await redis.del(key); }
  console.log('ChatGPT preflight: Redis authenticated read/write and TTL passed.');
}

async function main() {
  const enabled = process.env.SOURCING_CHATGPT_ENABLED === 'true';
  const checkOnly = process.env.SOURCING_CHATGPT_PREFLIGHT === 'true' && !enabled;
  if (!enabled && !checkOnly) {
    // Disabled mode opens no database or session-store connection and serves
    // no OAuth or MCP routes. Allows infrastructure and TLS verification.
    const server = createServer((req, res) => {
      const healthy = req.method === 'GET' && req.url === '/health';
      res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(healthy ? { status: 'ok', mode: 'disabled' } : { error: 'service_unavailable' }));
    });
    server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
    return;
  }
  const testEmail = enabled ? required('SOURCING_CHATGPT_TEST_EMAIL').toLowerCase() : undefined;
  if(testEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) throw new Error('Invalid test email configuration.');
  const origin = required('SOURCING_CHATGPT_PUBLIC_ORIGIN');
  const parsed = new URL(origin);
  if (parsed.protocol !== 'https:' || parsed.origin !== origin ||
      !parsed.hostname.endsWith('.sourcing.center')) throw new Error('A dedicated HTTPS Sourcing Center subdomain is required.');
  const clientId = 'https://chatgpt.com/oauth/client.json';
  const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const resource = origin+'/mcp';
  const organizationId = required('SOURCING_CHATGPT_ORGANIZATION_ID');
  const otpSecret = required('SOURCING_CHATGPT_OTP_SECRET');
  const profileSecret = required('SOURCING_CHATGPT_PROFILE_SECRET');
  if (otpSecret.length < 32 || profileSecret.length < 32 || otpSecret === profileSecret) throw new Error('Independent secrets of at least 32 characters are required.');
  const resendKey = required('SOURCING_CHATGPT_RESEND_API_KEY');
  const sender = required('SOURCING_CHATGPT_EMAIL_FROM');
  // Never use the application's PrismaService: it performs schema reconciliation.
  // Supply a separate database role restricted to the required SELECT operations.
  stage('database URL validation');
  const databaseUrl=required('SOURCING_CHATGPT_DATABASE_URL');
  let parsedDb: URL;
  try { parsedDb=new URL(databaseUrl); } catch { throw new Error('Malformed database URL.'); }
  if (!['postgresql:','postgres:'].includes(parsedDb.protocol) || parsedDb.username!=='sc_chatgpt_reader' || !parsedDb.password || !parsedDb.hostname.endsWith('.railway.internal') || databaseUrl.includes('${{')) throw new Error('Invalid restricted database URL or unresolved Railway reference.');
  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  stage('Redis URL validation');
  const redisUrl=required('SOURCING_CHATGPT_REDIS_URL');
  let parsedRedis: URL;
  try { parsedRedis=new URL(redisUrl); } catch { throw new Error('Malformed Redis URL.'); }
  if (!['redis:','rediss:'].includes(parsedRedis.protocol) || !parsedRedis.password || !parsedRedis.hostname.endsWith('.railway.internal') || redisUrl.includes('${{')) throw new Error('Invalid Redis URL or unresolved Railway reference.');
  const redis = new Redis(redisUrl, {
    enableOfflineQueue:false, maxRetriesPerRequest:1, connectTimeout:5000, commandTimeout:5000, lazyConnect:true,
  });
  redis.on('error',()=>{console.error('ChatGPT session store unavailable.');});
  stage('Redis connection');
  await redis.connect();
  await redis.ping();
  stage('restricted PostgreSQL connection');
  await prisma.$connect();
  await preflight(prisma,redis,organizationId,testEmail);
  if (checkOnly) {
    await Promise.all([prisma.$disconnect(),redis.quit()]);
    createServer((req,res)=>{
      const healthy=req.method==='GET' && req.url==='/health';
      res.writeHead(healthy?200:503,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(healthy?{status:'ok',mode:'preflight-passed'}:{error:'service_unavailable'}));
    }).listen(Number(process.env.PORT||3000),'0.0.0.0');
    console.log('ChatGPT preflight passed. Customer authorization remains disabled.');
    return;
  }
  // Test mode only: exactly one existing customer, checked on every authorization
  // and token use. Never modify a customer record or log account identifiers.
  const demoPassword=process.env.SOURCING_CHATGPT_REVIEWER_PASSWORD;
  const demo=demoPassword?new ReviewerDemo(demoPassword,profileSecret):undefined;
  const allowedEmail=testEmail!;
  const allowedCustomer=await prisma.customer.findFirst({where:{organizationId,isActive:true,email:{equals:allowedEmail,mode:'insensitive'},dropshipPortal:{isNot:null}},select:{id:true}});
  if(!allowedCustomer) throw new Error('Test account unavailable.');
  const allowedCustomerId=allowedCustomer.id;
  class TestIdentity extends CustomerLinkIdentity {
    override async revalidate(link: Parameters<CustomerLinkIdentity['revalidate']>[0]) {
      if(demoNamespace(link)){if(!demo)throw Error('Demo disabled.');return demo.revalidate(link);}
      const subject=await super.revalidate(link);
      if(subject.customerId!==allowedCustomerId) throw new Error('Account unavailable.');
      const current=await prisma.customer.findFirst({where:{id:allowedCustomerId,organizationId,isActive:true,email:{equals:allowedEmail,mode:'insensitive'}},select:{id:true}});
      if(!current) throw new Error('Account unavailable.');
      return subject;
    }
    override async verifyPortalCredential(credential: unknown) {
      const link=await super.verifyPortalCredential(credential);
      await this.revalidate(link);
      return link;
    }
  }
  const identity = new TestIdentity(prisma,organizationId);
  const grants = new CustomerOAuthGrants(redis,identity,{clientId,redirectUri,resource});
  const browser = new BrowserAuthorization(redis,prisma,identity,grants,otpSecret,async (email,code)=>{
    const response = await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+resendKey,'Content-Type':'application/json'},
      body:JSON.stringify({from:sender,to:[email],subject:'Sourcing Center: your ChatGPT verification code',
        text:'Your Sourcing Center verification code is '+code+'. It expires in five minutes. Enter it only on the Sourcing Center authorization page. If you did not request this code, ignore this email.'}),
      redirect:'error',signal:AbortSignal.timeout(10000),
    });
    if (!response.ok) { console.warn('ChatGPT email delivery HTTP status: '+response.status); throw new Error('Verification email failed.'); }
  },demo);
  let verifiedUntil = 0;
  const validateClient = async () => {
    if (Date.now()<verifiedUntil) return;
    const response=await fetch(clientId,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
    if (!response.ok) throw new Error('Client metadata unavailable.');
    const raw=await response.text();
    if(raw.length>65536) throw new Error('Invalid client metadata.');
    const doc=JSON.parse(raw);
    const methods=Array.isArray(doc.token_endpoint_auth_methods_supported)?doc.token_endpoint_auth_methods_supported:[doc.token_endpoint_auth_method];
    if(doc.client_id!==clientId || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.includes(redirectUri) || !methods.includes('none')) throw new Error('Unrecognized OAuth client.');
    verifiedUntil=Date.now()+300000;
  };
  const liveOrders=new CustomerOrderReader(prisma,organizationId);
  const orders={
    list:async(subject:Parameters<CustomerOrderReader['list']>[0],offset?:number)=>{
      if(demoNamespace(subject)){if(!demo||!isDemo(subject))throw Error('Invalid demo subject.');return demoList(subject,offset);}
      if(subject.organizationId!==organizationId||subject.customerId!==allowedCustomerId)throw Error('Account unavailable.');
      return liveOrders.list(subject,offset);
    },
    get:async(subject:Parameters<CustomerOrderReader['get']>[0],number:string)=>{
      if(demoNamespace(subject)){if(!demo||!isDemo(subject))throw Error('Invalid demo subject.');return demoGet(subject,number);}
      if(subject.organizationId!==organizationId||subject.customerId!==allowedCustomerId)throw Error('Account unavailable.');
      return liveOrders.get(subject,number);
    }
  };
  const app=createMcpApp({origin,clientId,redirectUri,resource,profileSecret,demoEnabled:!!demo},{browser,grants,orders,validateClient});
  const server=app.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Sourcing Center MCP service listening.'));
  const stop=()=>{server.close(()=>{void Promise.allSettled([prisma.$disconnect(),redis.quit()]).then(()=>process.exit(0));});};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
void main().catch((error: unknown)=>{
  const allowed = ['Malformed database URL.','Invalid restricted database URL or unresolved Railway reference.','Malformed Redis URL.','Invalid Redis URL or unresolved Railway reference.','Independent secrets of at least 32 characters are required.','Restricted database login check failed.','Unexpected database permissions.','No active customer for configured organization.','Session storage check failed.','Test account must match exactly one active customer with a private portal.','Invalid test email configuration.','Test account unavailable.'];
  const detail=error instanceof Error && allowed.includes(error.message)?error.message:'Check database, Redis and service configuration.';
  console.error('Sourcing Center MCP startup failed. Stage: '+startupStage+'; code: '+safeErrorCode(error)+'; '+detail);process.exit(1);
});
