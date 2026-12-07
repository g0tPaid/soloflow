import express, { type Request, type Response, type Express } from 'express';
import helmet from 'helmet';
import { createHmac } from 'node:crypto';
import type { BrowserAuthorization, AuthorizationRequest } from './browser-authorization';
import { approvedClient, type CustomerOAuthGrants, type OAuthClientPair } from './customer-oauth-grants';
import type { CustomerOrderReader } from './customer-order-reader';

const scope = 'orders:read';
const cookie = '__Host-sc-chatgpt';
const text = (v: unknown) => typeof v === 'string' ? v : '';
const escapes: Record<string,string> = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const safe = (v: string) => v.replace(/[&<>"']/g, c => escapes[c] ?? c);
const versions = ['2025-11-25','2025-06-18','2025-03-26'];
type Config = { origin: string; clientId: string; redirectUri: string; resource: string; profileSecret: string; demoEnabled?: boolean; additionalClient?: OAuthClientPair; domainChallengeToken?: string };
type Dependencies = { browser: BrowserAuthorization; grants: CustomerOAuthGrants; orders: {list: (...args: Parameters<CustomerOrderReader['list']>)=>Promise<object>; get: (...args: Parameters<CustomerOrderReader['get']>)=>Promise<object>};
  validateClient: (clientId: string, redirectUri: string) => Promise<void> };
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
function html(body: string, step: 'link'|'verify'|'error'|'handoff' = 'link') {
  const first = step === 'verify' || step === 'handoff' ? 'step done' : 'step active';
  const second = step === 'verify' ? 'step active' : step === 'handoff' ? 'step done' : 'step';
  const loadingScript = body.includes('data-loading-form') || body.includes('data-oauth-handoff') ? '<script src="/assets/authorization.js" defer></script>' : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Sourcing Center | Connect to ChatGPT</title><link rel="stylesheet" href="/assets/authorization.css">${loadingScript}</head><body><div class="shell"><header class="top"><a class="brand" href="https://sourcing.center/" rel="noreferrer"><img src="https://sourcing.center/_next/image?q=75&amp;url=%2Fseven-color-mark-clear.png&amp;w=128" alt="Seven Color" width="46" height="46"><div><span class="wordmark">sourcing<b>.</b>center</span><small>by Seven Color Trading Co Ltd · China</small></div></a><span class="secure"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg> Secure connection</span></header><main class="layout"><section class="intro"><div class="eyebrow">Sourcing Center × ChatGPT</div><h1>Your orders.<br><span>One conversation.</span></h1><p>Connect your customer account to check your Sourcing Center orders directly in ChatGPT, without switching between apps.</p><ul class="features"><li><span class="feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 9 5v8l-9 5-9-5V8l9-5Z M3 8l9 5 9-5 M12 13v8"/></svg></span> View your own order history</li><li><span class="feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span> Check warehouse and order progress</li><li><span class="feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h12v12H3z M15 10h4l3 4v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg></span> Find shipment tracking details</li></ul></section><section class="panel" aria-label="Connect your account"><div class="steps" aria-label="Connection progress"><span class="${first}"><span class="step-num">1</span> Link account</span><span class="step-line"></span><span class="${second}"><span class="step-num">2</span> Verify &amp; connect</span></div>${body}<div class="notice"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><div><strong>Read-only access.</strong> ChatGPT can retrieve your order information. It cannot modify orders, make payments or access another customer’s account.</div></div><p class="support">Need help? <a href="https://sourcing.center/" rel="noreferrer">Visit Sourcing Center</a></p></section></main><footer class="footer"><span>© Seven Color Trading Co Ltd · China</span><nav aria-label="Legal links"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a></nav></footer></div></body></html>`;
}
const authorizationCss = ":root{color-scheme:light;--ink:#181b22;--muted:#656a75;--red:#e31b3d;--border:#e6e8ed;font-family:Inter,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 12% 10%,#fce9ec 0,transparent 42%),radial-gradient(ellipse at 90% 85%,#e8edf4 0,transparent 45%),#f7f8fa;color:var(--ink);-webkit-font-smoothing:antialiased}a{color:inherit;text-decoration:none}a:hover{text-decoration:underline}.shell{max-width:1080px;margin:auto;padding:32px 28px 18px}.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 0 34px}.brand{display:flex;align-items:center;gap:12px}.brand img{width:46px;height:46px;object-fit:contain}.wordmark{display:block;font-size:24px;font-weight:750;letter-spacing:-1.2px;line-height:1.1}.wordmark b{color:var(--red)}.brand small{font-size:10px;letter-spacing:.02em;color:var(--muted)}.secure{display:flex;align-items:center;gap:6px;color:#536159;font-size:12px;font-weight:600;white-space:nowrap}.secure svg{width:15px;height:15px}.layout{display:grid;grid-template-columns:1fr 1.04fr;align-items:start;gap:34px}.intro{padding:35px 12px 20px 0}.eyebrow{font-size:11px;font-weight:750;text-transform:uppercase;letter-spacing:1.7px;color:#a90e2b}.intro h1{font-size:clamp(35px,4.1vw,52px);line-height:1.06;letter-spacing:-2px;margin:18px 0}.intro h1 span{color:var(--red)}.intro>p{font-size:16px;line-height:1.7;color:var(--muted);max-width:430px}.features{list-style:none;margin:28px 0;padding:0;display:grid;gap:17px}.features li{display:flex;align-items:center;gap:12px;font-size:14px;font-weight:600}.feature-icon{display:grid;place-items:center;width:34px;height:34px;border:1px solid #f2cfd6;background:#fff6f7;border-radius:10px;color:#bb1531;flex-shrink:0}.feature-icon svg{width:19px;height:19px}.panel{background:rgba(255,255,255,.94);border:1px solid #fff;border-radius:24px;padding:32px;box-shadow:0 18px 60px #26344b14,0 0 0 1px #dce1e9}.steps{display:flex;align-items:center;gap:10px;font-size:11px;font-weight:650;color:#777e89;margin:0 0 24px}.step{display:flex;align-items:center;gap:6px}.step-num{width:23px;height:23px;display:grid;place-items:center;border:1px solid #dfe3e8;border-radius:50%;font-size:11px}.step.active{color:#b91130}.active .step-num{background:#e31b3d;border-color:#e31b3d;color:#fff}.step.done .step-num{background:#eff6f1;color:#25643e;border-color:#d2e5d8}.step-line{flex:1;height:1px;background:#e6e8ed;max-width:40px}.panel h2{font-size:25px;line-height:1.2;letter-spacing:-.8px;margin:0 0 9px}.panel p{font-size:14px;line-height:1.65;color:var(--muted);margin:0 0 21px}.panel form{margin:0}.panel label{display:block;font-size:13px;font-weight:650;color:#272b33}.panel input:not([type=hidden]){display:block;width:100%;font:inherit;font-weight:400;font-size:16px;border:1px solid #d9dde5;border-radius:11px;background:#fff;padding:14px;margin:8px 0 17px;min-height:52px;color:var(--ink);outline:none}.panel input:focus{border-color:var(--red);box-shadow:0 0 0 3px #e31b3d18}.panel button,.back{display:block;width:100%;border:0;border-radius:11px;background:var(--red);color:#fff;font:inherit;font-size:14px;font-weight:700;padding:15px 16px;text-align:center;cursor:pointer;min-height:48px;transition:background .15s}.panel button:hover,.back:hover{background:#bf1431;text-decoration:none}.panel button:focus-visible,.back:focus-visible,a:focus-visible{outline:3px solid #8a1531;outline-offset:3px}.notice{display:flex;gap:10px;align-items:flex-start;background:#f5f7f9;border:1px solid #e8ebef;border-radius:12px;padding:13px;margin-top:20px;color:#575e68;font-size:12px;line-height:1.55}.notice svg{width:16px;height:16px;flex:none;margin-top:2px;color:#526879}.notice strong{color:#343b44}.panel .hint{font-size:12px;margin:-7px 0 19px}.permissions{margin:0 0 20px;padding:14px 15px;border:1px solid #e6e8ed;background:#fbfcfd;border-radius:12px;font-size:13px;line-height:1.6}.permissions strong{display:block;margin-bottom:4px}.permissions span{display:block;color:var(--muted)}.error{color:#a51630!important}.footer{margin-top:38px;border-top:1px solid #dfe3e9;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:18px 0;color:#6c727c;font-size:11px}.footer a{font-weight:600}.otp{letter-spacing:.25em}.panel .support{margin:20px 0 0;text-align:center;font-size:12px}.support a{color:#b91130;font-weight:650}@media(max-width:740px){.shell{padding:20px 16px}.top{padding-bottom:16px}.brand img{width:37px;height:37px}.wordmark{font-size:20px}.brand small{font-size:9px}.secure{font-size:10px}.layout{grid-template-columns:1fr;gap:16px}.intro{padding:15px 4px 0}.intro h1{font-size:34px;letter-spacing:-1.2px;margin:10px 0}.intro>p{font-size:14px;margin:0}.features{display:none}.panel{padding:23px 19px;border-radius:19px}.footer{margin-top:25px}.steps{margin-bottom:20px}}@media(prefers-reduced-motion:reduce){*{transition:none!important}}";


const authorizationLoadingCss = ".panel button:disabled{opacity:.82;cursor:wait}.button-spinner{display:inline-block;width:15px;height:15px;margin-right:9px;border:2px solid rgba(255,255,255,.45);border-top-color:#fff;border-radius:50%;vertical-align:-2px;animation:button-spin .7s linear infinite}@keyframes button-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.button-spinner{animation:none;border-top-color:rgba(255,255,255,.75)}}";
const authorizationJs = "document.addEventListener('DOMContentLoaded',()=>{document.querySelectorAll('form[data-loading-form]').forEach(form=>{form.addEventListener('submit',()=>{const button=form.querySelector('button[type=submit]');if(!button||button.disabled)return;button.disabled=true;button.setAttribute('aria-busy','true');const spinner=document.createElement('span');spinner.className='button-spinner';spinner.setAttribute('aria-hidden','true');const status=document.createElement('span');status.setAttribute('role','status');status.textContent=button.dataset.loadingLabel||'Authorizing…';button.replaceChildren(spinner,status);});});const handoff=document.querySelector('[data-oauth-handoff]');if(handoff){const link=handoff.querySelector('[data-continue]');const status=handoff.querySelector('[data-handoff-status]');if(link){if(status)status.textContent='Authorization complete. Opening ChatGPT…';window.setTimeout(()=>{window.location.replace(link.href);},900);}}});";

const legalCss = ".legal-shell{max-width:960px}.legal-panel{padding:clamp(24px,5vw,54px);max-width:850px;margin:0 auto}.legal-panel h1{font-size:clamp(32px,5vw,46px);letter-spacing:-1.5px;line-height:1.1;margin:12px 0 16px}.legal-panel section{border-top:1px solid #e6e8ed;padding:22px 0 5px}.legal-panel section h2{font-size:20px;letter-spacing:-.4px}.legal-panel p{font-size:15px;line-height:1.8}.legal-panel a{color:#b91130;text-decoration:underline;text-underline-offset:3px}.legal-nav{display:flex;gap:16px;flex-wrap:wrap;margin:18px 0}.legal-date{font-size:12px!important;color:#656a75}.legal-panel .eyebrow{margin-top:4px}";
const legalContent = {"privacy":"<section><h2>1. Who operates this integration</h2><p>Sourcing Center is operated by Xiamen Ajmal Seven Color Trading Co Ltd (Seven Color Trading Co Ltd), Huli Avenue, Huli District, Xiamen, Fujian, China. This notice covers the Sourcing Center integration with ChatGPT, not all of our sourcing or logistics services.</p></section><section><h2>2. Information we process</h2><p>When you connect, we verify your private dashboard credential against its stored digest and use the email already associated with your customer account to send a one-time verification code. We process internal account identifiers, authorization and session records, and technical security and request logs. The order tools retrieve order numbers, issue dates, recorded invoice and fulfillment status, shipping method, carrier, tracking number, last fulfillment event and update dates. The profile tool returns a pseudonymous account identifier. A separately configured reviewer demo uses fictional orders and its own login credential; it does not access production customer records.</p></section><section><h2>3. How and why we use information</h2><p>We use this information to verify identity and consent, provide requested order information, maintain account isolation, prevent abuse and unauthorized access, and troubleshoot or secure the integration. We do not use the integration to change orders, take payments or send marketing messages. You can choose not to connect and continue using the existing Sourcing Center dashboard.</p></section><section><h2>4. Information shared with providers</h2><p>When you ask for order information, the applicable tool response is sent to OpenAI for use in ChatGPT. OpenAI processes conversations and connected app data under its own applicable policies and settings. Resend processes the recipient email and verification message to deliver the code. Railway hosts the service and its database and session infrastructure. Information may be processed outside your country, including in the countries where our service providers operate. We do not sell personal information through this integration.</p></section><section><h2>5. Security and retention</h2><p>The integration uses HTTPS, read-only database credentials, customer-scoped authorization and expiring sessions. Verification codes expire after five minutes; initial browser sessions expire after ten minutes; authorization codes expire after two minutes. Access tokens expire after up to 15 minutes, and a refresh-token family expires after up to 30 days. Operational logs and underlying customer and order records may be retained separately as needed for business, security and applicable legal requirements. ChatGPT conversation retention is managed separately by OpenAI.</p></section><section><h2>6. Disconnecting and your choices</h2><p>You can disconnect Sourcing Center in ChatGPT settings. Contact us to request revocation of Sourcing Center authorization or to ask about access, correction, deletion, restriction, objection or other rights available under applicable law. Disconnecting does not automatically delete historical conversations or underlying business records. Requests may require verification of your identity and may be subject to lawful retention obligations.</p></section><section><h2>7. Contact and updates</h2><p>For privacy inquiries or support, email info@sevencolor.online or use our contact page. We may update this notice as the integration changes; the date on this page identifies the current version.</p></section>","terms":"<section><h2>1. About this service</h2><p>These terms apply to the Sourcing Center integration with ChatGPT, operated by Xiamen Ajmal Seven Color Trading Co Ltd (Seven Color Trading Co Ltd). The integration lets authorized customers retrieve their own recorded order history, order status and shipment information. It does not create, modify or cancel orders, make payments, or provide live carrier tracking.</p></section><section><h2>2. Account eligibility and authorization</h2><p>You must be authorized to access the Sourcing Center customer account you connect and comply with applicable law and ChatGPT's terms. Keep your dashboard link and verification codes confidential. Enter them only on our secure authorization page; never paste them into a chat. By completing authorization, you permit the integration to retrieve your order information for use in ChatGPT. Access may be limited during testing. The separate reviewer demo uses fictional records and a dedicated password, without customer email verification.</p></section><section><h2>3. Acceptable use</h2><p>Do not attempt to access someone else's account or orders, bypass authentication or rate limits, interfere with the service, or use it unlawfully. We may restrict or suspend integration access where necessary to protect customers, address security risks or comply with applicable law.</p></section><section><h2>4. Accuracy and order information</h2><p>Order information reflects the latest records available to the integration and may be incomplete or delayed. AI-generated summaries may contain mistakes. Verify important shipment or order details in your private dashboard or with our support team. The integration does not change your underlying purchase, sourcing, shipping or payment agreements.</p></section><section><h2>5. Availability and responsibility</h2><p>The integration is provided as an optional convenience and may be unavailable during maintenance, provider outages or security incidents. We do not guarantee uninterrupted service or delivery estimates. Nothing in these terms excludes liability or limits rights that cannot lawfully be excluded or limited, including mandatory consumer protections.</p></section><section><h2>6. Privacy and disconnecting</h2><p>Our integration privacy policy explains the data processed and your choices. You may stop using the integration or disconnect it in ChatGPT settings at any time. Contact support for help with revocation. Disconnecting does not cancel existing orders or alter your obligations under separate business agreements.</p></section><section><h2>7. Changes and contact</h2><p>We may update these terms to reflect changes to the integration or applicable requirements. The date on this page identifies the current version. For questions, contact info@sevencolor.online or use the Sourcing Center contact page.</p></section>"};
function legalPage(kind: 'privacy'|'terms'|'support') {
  const title = kind==='privacy'?'Privacy policy':kind==='terms'?'Terms of service':'Customer support';
  const body=kind==='support'?'<p>Need help connecting your account or checking an order? Contact our team using the details below. Never send a private dashboard link or verification code in a public chat.</p><section><h2>Contact Sourcing Center</h2><p><a href="mailto:info@sevencolor.online">info@sevencolor.online</a></p><p><a href="https://sourcing.center/contact" rel="noreferrer">Official contact page</a></p></section>':legalContent[kind];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Sourcing Center × ChatGPT</title><link rel="stylesheet" href="/assets/authorization.css"></head><body><div class="shell legal-shell"><header class="top"><a class="brand" href="https://sourcing.center/" rel="noreferrer"><img src="https://sourcing.center/_next/image?q=75&amp;url=%2Fseven-color-mark-clear.png&amp;w=128" alt="Seven Color" width="46" height="46"><div><span class="wordmark">sourcing<b>.</b>center</span><small>by Seven Color Trading Co Ltd · China</small></div></a></header><main class="panel legal-panel"><div class="eyebrow">Sourcing Center × ChatGPT</div><h1>${title}</h1><p class="legal-date">Last updated: December 7, 2026</p><nav class="legal-nav" aria-label="Legal and support"><a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a><a href="/support">Support</a></nav>${body}<section><h2>Useful links</h2><p><a href="https://sourcing.center/contact" rel="noreferrer">Contact us</a> · <a href="https://openai.com/policies/privacy-policy/" rel="noreferrer">OpenAI privacy policy</a></p></section></main><footer class="footer"><span>© Seven Color Trading Co Ltd · China</span><a href="https://sourcing.center/" rel="noreferrer">sourcing.center</a></footer></div></body></html>`;
}

function oauthHandoff(url: string, demo: boolean) {
  const title = demo ? 'Reviewer demo approved' : 'Account authorization approved';
  const message = demo
    ? 'Your fictional reviewer account is authorized. Continue to ChatGPT to finish connecting.'
    : 'Your Sourcing Center account is authorized. Continue to ChatGPT to finish connecting.';
  return html('<div data-oauth-handoff><h2>'+title+'</h2><p>'+message+'</p><div class="permissions"><strong>Read-only connection</strong><span>ChatGPT can retrieve order information only. Your orders and payments cannot be changed.</span></div><a class="back" data-continue target="_top" rel="noreferrer" href="'+safe(url)+'">Continue to ChatGPT</a><p class="hint" role="status" data-handoff-status>Opening ChatGPT automatically. If it does not open, select Continue to ChatGPT.</p></div>','handoff');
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
  app.use(helmet({referrerPolicy:{policy:'strict-origin'},contentSecurityPolicy:{directives:{defaultSrc:["'self'"],styleSrc:["'self'"],imgSrc:["'self'","https://sourcing.center"],scriptSrc:["'self'"],formAction:["'self'","https://chatgpt.com"],frameAncestors:["'none'"],baseUri:["'none'"]}}}));
  app.get('/assets/authorization.css',(_req,res)=>{res.type('text/css').set('Cache-Control','public, max-age=300').send(authorizationCss+legalCss+authorizationLoadingCss);});
  app.get('/assets/authorization.js',(_req,res)=>{res.type('application/javascript').set('Cache-Control','public, max-age=300').set('X-Content-Type-Options','nosniff').send(authorizationJs);});
  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ extended: false, limit: '8kb' }));
  app.use((_req, res, next) => { res.setHeader('Cache-Control','no-store'); res.setHeader('Referrer-Policy','strict-origin'); next(); });
  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
    void fn(req,res).catch(() => { if (!res.headersSent) res.status(400).type('html').send(html('<h2>Connection unsuccessful</h2><p class="error">We couldn’t complete your request. Return to ChatGPT and start the connection again, or contact Sourcing Center for help.</p>','error')); });
  };
  app.get('/privacy',(_req,res)=>{res.type('html').send(legalPage('privacy'));});
  app.get('/terms',(_req,res)=>{res.type('html').send(legalPage('terms'));});
  app.get('/support',(_req,res)=>{res.type('html').send(legalPage('support'));});
  app.get('/health', (_req,res) => { res.json({ status: 'ok' }); });
  app.get('/.well-known/openai-apps-challenge', (_req, res) => {
    if (!config.domainChallengeToken) { res.sendStatus(404); return; }
    res.type('text/plain').set('Cache-Control', 'no-store').send(config.domainChallengeToken);
  });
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
      // This MCP server exposes one protected resource. OpenAI's current connector
      // authorization request omits RFC 8707's optional resource parameter, so bind
      // an omitted value to this server while still rejecting an explicit mismatch.
      resource: text(req.query.resource) || config.resource, challenge: text(req.query.code_challenge), state: text(req.query.state) };
    if (!approvedClient(config, input.clientId, input.redirectUri) || input.resource !== config.resource ||
      text(req.query.response_type) !== 'code' || text(req.query.code_challenge_method) !== 'S256' ||
      text(req.query.scope) !== scope || !/^[A-Za-z0-9_-]{43}$/.test(input.challenge) || !input.state || input.state.length > 2048) throw Error();
    await deps.validateClient(input.clientId, input.redirectUri);
    const flow = await deps.browser.begin(input);
    res.cookie(cookie,flow.browser,{ secure:true,httpOnly:true,sameSite:'lax',path:'/',maxAge:600000 });
    res.type('html').send(html('<h2>Connect your account</h2><p>Enter the private dashboard link you received from Sourcing Center. We’ll send a verification code to the email on your account.</p><form action="/authorize/verify" method="post">'+hidden(flow.id)+'<label>Private dashboard link or code<input name="credential" type="password" required maxlength="2048" autocomplete="off" placeholder="Paste your private link or code"></label><p class="hint">Enter your link only on this secure page, never in a chat.</p><button type="submit">Send verification code</button></form>'+(config.demoEnabled?'<div class="permissions"><strong>Reviewer demo</strong><span>Fictional orders only. No access to real customer information.</span></div><form action="/authorize/demo" method="post" data-loading-form>'+hidden(flow.id)+'<label>Reviewer username<input name="username" autocomplete="username" required maxlength="80"></label><label>Reviewer password<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label><button type="submit" data-loading-label="Authorizing…">Authorize demo access</button></form>':'')));
  }));
  app.post('/authorize/demo',wrap(async(req,res)=>{
    if(!config.demoEnabled){console.warn('ChatGPT reviewer demo rejected: demo is disabled.');throw Error();}
    if(req.get('origin')!==config.origin){console.warn('ChatGPT reviewer demo rejected: origin mismatch.');throw Error();}
    const result=await deps.browser.approveDemo(text(req.body?.flow),readCookie(req),text(req.body?.username),text(req.body?.password));
    const redirect=new URL(result.request.redirectUri);
    redirect.searchParams.set('code',result.code);redirect.searchParams.set('state',result.request.state);redirect.searchParams.set('iss',config.origin);
    res.clearCookie(cookie,{secure:true,httpOnly:true,sameSite:'lax',path:'/'});
    console.info('ChatGPT reviewer demo: authorization response issued; redirect host='+redirect.host+' path='+redirect.pathname+'; code/state/iss present.');
    res.status(200).type('html').send(oauthHandoff(redirect.toString(),true));
  }));
  app.post('/authorize/verify',wrap(async (req,res) => {
    if (req.get('origin') !== config.origin) {console.warn('ChatGPT verification: origin validation failed ('+(req.get('origin') === 'null' ? 'null' : !req.get('origin') ? 'missing' : 'mismatch')+').');throw Error();}
    const id = text(req.body?.flow), raw = text(req.body?.credential);
    if (!raw || raw.length > 2048) throw Error();
    const parsedCredential=credential(raw.trim());
    if(!parsedCredential){console.warn('ChatGPT verification: private dashboard link format rejected.');throw Error();}
    if(!readCookie(req)){console.warn('ChatGPT verification: browser cookie absent.');throw Error();}
    await deps.browser.requestCode(id, readCookie(req), parsedCredential);
    res.type('html').send(html('<h2>Verify &amp; connect</h2><p>A six-digit code was sent to the email address on your customer account. The code expires in five minutes.</p><form action="/authorize/approve" method="post">'+hidden(id)+'<label>Verification code<input class="otp" name="otp" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" maxlength="6" placeholder="000000"></label><div class="permissions"><strong>By connecting, you allow ChatGPT to:</strong><span>View your order status, order history and shipment tracking.</span></div><button type="submit">Authorize read-only access</button></form>','verify'));
  }));
  app.post('/authorize/approve',wrap(async (req,res) => {
    if (req.get('origin') !== config.origin) throw Error();
    const result = await deps.browser.approve(text(req.body?.flow),readCookie(req),text(req.body?.otp));
    const redirect = new URL(result.request.redirectUri);
    redirect.searchParams.set('code',result.code); redirect.searchParams.set('state',result.request.state); redirect.searchParams.set('iss',config.origin);
    res.clearCookie(cookie,{secure:true,httpOnly:true,sameSite:'lax',path:'/'});
    res.status(200).type('html').send(oauthHandoff(redirect.toString(),false));
  }));
  app.post('/token',async (req,res) => {
    const b = req.body ?? {}, grantType = text(b.grant_type);
    console.info('ChatGPT OAuth token endpoint: request received; grant='+ (grantType==='authorization_code'?'authorization_code':grantType==='refresh_token'?'refresh_token':'other') + '.');
    try {
      await deps.browser.limit('token-global','all',300,60);
      // This server exposes one resource; default an omitted token resource to it.
      const clientId = text(b.client_id), resource = text(b.resource) || config.resource;
      if (!approvedClient(config, clientId) || resource !== config.resource || req.get('authorization') || b.client_secret || b.client_assertion) {
        res.status(400).json({error:'invalid_client'}); return;
      }
      if (b.grant_type === 'authorization_code') {
        res.json(await deps.grants.exchange({code:text(b.code),verifier:text(b.code_verifier),redirectUri:text(b.redirect_uri),clientId,resource}));
      } else if (b.grant_type === 'refresh_token' && (!b.scope || b.scope === scope)) {
        res.json(await deps.grants.refresh({refreshToken:text(b.refresh_token),clientId,resource}));
      } else res.status(400).json({error:'unsupported_grant_type'});
    } catch {
      console.warn('ChatGPT OAuth token endpoint: authorization grant rejected.');
      res.status(400).json({error:'invalid_grant'});
    }
  });
  app.post('/revoke',async (req,res) => {
    try {
      const clientId = text(req.body?.client_id);
      if (!approvedClient(config, clientId)) { res.status(400).json({error:'invalid_client'}); return; }
      await deps.grants.revoke(text(req.body?.token), clientId); res.sendStatus(200);
    } catch { res.status(503).json({error:'temporarily_unavailable'}); }
  });
  app.get('/mcp',(_req,res) => {res.sendStatus(405);});
  app.delete('/mcp',(_req,res) => {res.sendStatus(405);});
  app.post('/mcp',async (req,res) => {
    const message = req.body;
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || Array.isArray(message)) { console.warn('MCP request rejected: invalid JSON-RPC envelope.'); res.status(400).json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}}); return; }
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
