import express, { type Request, type Response, type Express } from 'express';
import helmet from 'helmet';
import { createHmac } from 'node:crypto';
import type { BrowserAuthorization, AuthorizationRequest } from './browser-authorization';
import type { CustomerOAuthGrants } from './customer-oauth-grants';
import type { CustomerOrderReader } from './customer-order-reader';

const scope = 'orders:read';
const cookie = '__Host-sc-chatgpt';
const text = (v: unknown) => typeof v === 'string' ? v : '';
const escapes: Record<string,string> = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const safe = (v: string) => v.replace(/[&<>"']/g, c => escapes[c] ?? c);
const versions = ['2025-11-25','2025-06-18','2025-03-26'];
type Config = { origin: string; clientId: string; redirectUri: string; resource: string; profileSecret: string };
type Dependencies = { browser: BrowserAuthorization; grants: CustomerOAuthGrants; orders: CustomerOrderReader;
  validateClient: () => Promise<void> };
const schemes = [{ type: 'oauth2', scopes: [scope] }];
const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true };
const tool = (name: string, title: string, description: string, inputSchema: object, meta = {}) => ({
  name, title, description, inputSchema, annotations, securitySchemes: schemes,
  _meta: { securitySchemes: schemes, ...meta },
});
const empty = { type: 'object', properties: {}, additionalProperties: false };
const tools = [
  tool('list_my_orders', 'My Sourcing Center orders', 'Use when the customer asks where their orders are or wants their order history. Returns only the authenticated customer’s orders. Never ask for a portal credential in chat.',
    { type: 'object', properties: { offset: { type: 'integer', minimum: 0, maximum: 10000, description: 'Pagination offset from the preceding result.' } }, additionalProperties: false }),
  tool('get_my_order_status', 'Check my order status', 'Use when the customer asks about a specific Sourcing Center order. The order number is not proof of ownership; the connected account determines access.',
    { type: 'object', properties: { order_number: { type: 'string', minLength: 1, maxLength: 128 } }, required: ['order_number'], additionalProperties: false }),
  { ...tool('get_profile', 'Connected customer account', 'Identify the authenticated account using an opaque identifier.', empty, { 'openai/profile': true }),
    outputSchema: { type: 'object', properties: { id: { type: 'string', minLength: 1 } }, required: ['id'], additionalProperties: false } },
];
function html(body: string) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sourcing Center | Connect to ChatGPT</title></head><body><main><h1>Sourcing Center</h1><h2>Connect your customer account</h2>'+body+'</main></body></html>';
}
function hidden(id: string) { return '<input type="hidden" name="flow" value="'+safe(id)+'">'; }
function readCookie(req: Request) {
  return (req.headers.cookie ?? '').split(';').map(x => x.trim()).find(x => x.startsWith(cookie+'='))?.slice(cookie.length+1) ?? '';
}
function credential(value: string) {
  // Accept only the opaque credential, or the final path segment of a first-party HTTPS link.
  if (/^[A-Za-z0-9_-]{22}$|^[A-Za-z0-9_-]{43}$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'sourcing.center' || url.username || url.password || url.port) return '';
    const segment = url.pathname.split('/').filter(Boolean).pop() ?? '';
    return /^[A-Za-z0-9_-]{22}$|^[A-Za-z0-9_-]{43}$/.test(segment) ? segment : '';
  } catch { return ''; }
}

export function createMcpApp(config: Config, deps: Dependencies): Express {
  const app = express();
  const metadata = config.origin+'/.well-known/oauth-protected-resource/mcp';
  const challenge = 'Bearer resource_metadata="'+metadata+'", scope="'+scope+'", error="invalid_token", error_description="Connect your Sourcing Center account to continue"';
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ extended: false, limit: '8kb' }));
  app.use((_req, res, next) => { res.setHeader('Cache-Control','no-store'); res.setHeader('Referrer-Policy','no-referrer'); next(); });
  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
    void fn(req,res).catch(() => { if (!res.headersSent) res.status(400).type('html').send(html('<p>Unable to complete the request. Start again or contact Sourcing Center support.</p>')); });
  };
  app.get('/health', (_req,res) => { res.json({ status: 'ok' }); });
  const resourceMetadata = (_req: Request,res: Response) => { res.json({ resource: config.resource, authorization_servers: [config.origin], scopes_supported: [scope], bearer_methods_supported: ['header'] }); };
  app.get('/.well-known/oauth-protected-resource',resourceMetadata);
  app.get('/.well-known/oauth-protected-resource/mcp',resourceMetadata);
  app.get('/.well-known/oauth-authorization-server',(_req,res) => { res.json({
    issuer: config.origin, authorization_endpoint: config.origin+'/authorize', token_endpoint: config.origin+'/token',
    revocation_endpoint: config.origin+'/revoke', response_types_supported: ['code'], grant_types_supported: ['authorization_code','refresh_token'],
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'], scopes_supported: [scope],
    authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: true,
  }); });
  app.get('/authorize',wrap(async (req,res) => {
    await deps.browser.limit('authorize-global','all',300,60);
    const input: AuthorizationRequest = { clientId: text(req.query.client_id), redirectUri: text(req.query.redirect_uri),
      resource: text(req.query.resource), challenge: text(req.query.code_challenge), state: text(req.query.state) };
    if (input.clientId !== config.clientId || input.redirectUri !== config.redirectUri || input.resource !== config.resource ||
      text(req.query.response_type) !== 'code' || text(req.query.code_challenge_method) !== 'S256' ||
      text(req.query.scope) !== scope || !/^[A-Za-z0-9_-]{43}$/.test(input.challenge) || !input.state || input.state.length > 2048) throw Error();
    await deps.validateClient();
    const flow = await deps.browser.begin(input);
    res.cookie(cookie,flow.browser,{ secure:true,httpOnly:true,sameSite:'lax',path:'/',maxAge:600000 });
    res.type('html').send(html('<p>Allow ChatGPT to read your order status and tracking information. It cannot change orders or make payments.</p><form action="/authorize/verify" method="post">'+hidden(flow.id)+'<label>Private dashboard link or code <input name="credential" type="password" required maxlength="2048" autocomplete="off"></label><p><button type="submit">Send verification code</button></p></form><p>Use this secure page only. Never paste your private link into a chat.</p>'));
  }));
  app.post('/authorize/verify',wrap(async (req,res) => {
    if (req.get('origin') !== config.origin) throw Error();
    const id = text(req.body?.flow), raw = text(req.body?.credential);
    if (!raw || raw.length > 2048) throw Error();
    await deps.browser.requestCode(id, readCookie(req), credential(raw.trim()));
    res.type('html').send(html('<p>A verification code was sent to the email address on your customer account.</p><form action="/authorize/approve" method="post">'+hidden(id)+'<label>Verification code <input name="otp" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" maxlength="6"></label><p>By authorizing, you agree that ChatGPT can retrieve your order status and shipment tracking.</p><button type="submit">Authorize read-only access</button></form>'));
  }));
  app.post('/authorize/approve',wrap(async (req,res) => {
    if (req.get('origin') !== config.origin) throw Error();
    const result = await deps.browser.approve(text(req.body?.flow),readCookie(req),text(req.body?.otp));
    const redirect = new URL(result.request.redirectUri);
    redirect.searchParams.set('code',result.code); redirect.searchParams.set('state',result.request.state); redirect.searchParams.set('iss',config.origin);
    res.clearCookie(cookie,{secure:true,httpOnly:true,sameSite:'lax',path:'/'});
    res.redirect(303,redirect.toString());
  }));
  app.post('/token',async (req,res) => {
    try {
      await deps.browser.limit('token-global','all',300,60);
      const b = req.body ?? {}, clientId = text(b.client_id), resource = text(b.resource);
      if (clientId !== config.clientId || resource !== config.resource || req.get('authorization') || b.client_secret || b.client_assertion) {
        res.status(400).json({error:'invalid_client'}); return;
      }
      if (b.grant_type === 'authorization_code') {
        res.json(await deps.grants.exchange({code:text(b.code),verifier:text(b.code_verifier),redirectUri:text(b.redirect_uri),clientId,resource}));
      } else if (b.grant_type === 'refresh_token' && (!b.scope || b.scope === scope)) {
        res.json(await deps.grants.refresh({refreshToken:text(b.refresh_token),clientId,resource}));
      } else res.status(400).json({error:'unsupported_grant_type'});
    } catch { res.status(400).json({error:'invalid_grant'}); }
  });
  app.post('/revoke',async (req,res) => {
    try {
      if (text(req.body?.client_id) !== config.clientId) { res.status(400).json({error:'invalid_client'}); return; }
      await deps.grants.revoke(text(req.body?.token)); res.sendStatus(200);
    } catch { res.status(503).json({error:'temporarily_unavailable'}); }
  });
  app.get('/mcp',(_req,res) => {res.sendStatus(405);});
  app.delete('/mcp',(_req,res) => {res.sendStatus(405);});
  app.post('/mcp',async (req,res) => {
    const message = req.body;
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || Array.isArray(message)) { res.status(400).json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}}); return; }
    const id = message.id;
    if (id === undefined) { res.sendStatus(202); return; }
    if (typeof id !== 'number' && typeof id !== 'string') {res.sendStatus(400);return;}
    const result = (value: unknown) => res.json({jsonrpc:'2.0',id,result:value});
    const error = (code: number, message: string) => res.json({jsonrpc:'2.0',id,error:{code,message}});
    if (message.method === 'initialize') {
      const version = versions.includes(message.params?.protocolVersion) ? message.params.protocolVersion : versions[0];
      result({protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:'sourcing-center',version:'0.1.0'},
        instructions:'Read-only order tracking for the connected Sourcing Center customer. Never ask users for private links or verification codes in chat. Do not infer delivery estimates or claim live carrier tracking.'}); return;
    }
    if (message.method === 'ping') {result({});return;}
    if (message.method === 'tools/list') {result({tools});return;}
    if (message.method !== 'tools/call') {error(-32601,'Method not found');return;}
    let subject;
    try {
      const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('authorization') ?? '')?.[1] ?? '';
      subject = await deps.grants.verifyAccess(bearer);
    } catch {
      result({isError:true,content:[{type:'text',text:'Connect your Sourcing Center account to continue.'}],_meta:{'mcp/www_authenticate':[challenge]}});return;
    }
    try {
      await deps.browser.limit('mcp-customer',subject.customerId,60,60);
      const name = message.params?.name, args = message.params?.arguments ?? {};
      if (!args || typeof args !== 'object' || Array.isArray(args)) {error(-32602,'Invalid arguments');return;}
      let data: object;
      if (name === 'list_my_orders' && Object.keys(args).every(k=>k==='offset')) data = await deps.orders.list(subject,args.offset ?? 0);
      else if (name === 'get_my_order_status' && Object.keys(args).length === 1 && typeof args.order_number === 'string') data = await deps.orders.get(subject,args.order_number);
      else if (name === 'get_profile' && Object.keys(args).length === 0) data = {id:createHmac('sha256',config.profileSecret).update(subject.organizationId+':'+subject.customerId).digest('base64url')};
      else {error(-32602,'Unknown tool or invalid arguments');return;}
      result({structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}]});
    } catch {result({isError:true,content:[{type:'text',text:'Order not available or request could not be completed. Please check your order number and try again.'}]});}
  });
  return app;
}
