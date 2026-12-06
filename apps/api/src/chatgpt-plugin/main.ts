import { createServer } from 'node:http';
import { PrismaClient } from '@flowbooks/database';
import Redis from 'ioredis';
import { BrowserAuthorization } from './browser-authorization';
import { CustomerLinkIdentity } from './customer-link-identity';
import { CustomerOAuthGrants } from './customer-oauth-grants';
import { CustomerOrderReader } from './customer-order-reader';
import { createMcpApp } from './mcp-app';

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('Missing configuration: '+name);
  return value;
}

async function main() {
  if (process.env.SOURCING_CHATGPT_ENABLED !== 'true') {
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
  const prisma = new PrismaClient({ datasourceUrl: required('SOURCING_CHATGPT_DATABASE_URL') });
  const redis = new Redis(required('SOURCING_CHATGPT_REDIS_URL'), {
    enableOfflineQueue:false, maxRetriesPerRequest:1, connectTimeout:5000, commandTimeout:5000, lazyConnect:true,
  });
  redis.on('error',()=>{console.error('ChatGPT session store unavailable.');});
  await redis.connect();
  await prisma.$connect();
  await redis.ping();
  const identity = new CustomerLinkIdentity(prisma,organizationId);
  const grants = new CustomerOAuthGrants(redis,identity,{clientId,redirectUri,resource});
  const browser = new BrowserAuthorization(redis,prisma,identity,grants,otpSecret,async (email,code)=>{
    const response = await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+resendKey,'Content-Type':'application/json'},
      body:JSON.stringify({from:sender,to:[email],subject:'Sourcing Center: your ChatGPT verification code',
        text:'Your Sourcing Center verification code is '+code+'. It expires in five minutes. Enter it only on the Sourcing Center authorization page. If you did not request this code, ignore this email.'}),
      redirect:'error',signal:AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('Verification email failed.');
  });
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
  const app=createMcpApp({origin,clientId,redirectUri,resource,profileSecret},{browser,grants,orders:new CustomerOrderReader(prisma,organizationId),validateClient});
  const server=app.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Sourcing Center MCP service listening.'));
  const stop=()=>{server.close(()=>{void Promise.allSettled([prisma.$disconnect(),redis.quit()]).then(()=>process.exit(0));});};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
void main().catch(()=>{console.error('Sourcing Center MCP startup failed. Check service configuration.');process.exit(1);});
