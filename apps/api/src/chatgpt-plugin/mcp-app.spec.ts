import { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createMcpApp } from './mcp-app';
import type { BrowserAuthorization } from './browser-authorization';
import type { CustomerOAuthGrants } from './customer-oauth-grants';
import type { CustomerOrderReader } from './customer-order-reader';

describe('Sourcing Center MCP HTTP transport', () => {
  const config = { domainChallengeToken:'example-verification-token', additionalClient: { clientId:'https://chatgpt.com/oauth/review-test/client.json', redirectUri:'https://chatgpt.com/connector/oauth/review-test' }, origin:'https://chatgpt.sourcing.center', clientId:'https://chatgpt.com/oauth/client.json',
    redirectUri:'https://chatgpt.com/connector_platform_oauth_redirect',resource:'https://chatgpt.sourcing.center/mcp',profileSecret:'test-secret',demoEnabled:true };
  const subject = { organizationId:'org-a', customerId:'customer-a' };
  const verifyAccess = jest.fn(), list = jest.fn(), get = jest.fn(), limit = jest.fn(), begin = jest.fn(), requestCode = jest.fn(), approveDemo = jest.fn();
  const approve = jest.fn(), exchange = jest.fn(), refresh = jest.fn(), revoke = jest.fn(), validateClient = jest.fn();
  const deps = { browser:{limit,begin,requestCode,approve,approveDemo} as unknown as BrowserAuthorization,
    grants:{verifyAccess,exchange,refresh,revoke} as unknown as CustomerOAuthGrants,
    orders:{list,get} as unknown as CustomerOrderReader,validateClient };
  let server: Server, base: string;
  beforeAll(async () => {
    server=createMcpApp(config,deps).listen(0,'127.0.0.1');
    await new Promise<void>(resolve=>server.once('listening',resolve));
    base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  });
  afterAll(async () => {await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));});
  beforeEach(()=>{jest.resetAllMocks(); verifyAccess.mockRejectedValue(new Error('Invalid'));});
  const call=async(method:string,params?:object,token?:string)=>{
    const response=await fetch(base+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    return response.json();
  };
  it('serves the configured domain verification token as plain text', async () => {
    const response = await fetch(base+'/.well-known/openai-apps-challenge');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toBe(config.domainChallengeToken);
  });
  it('accepts OpenAI authorization requests that omit the optional resource parameter', async () => {
    begin.mockResolvedValue({id:'test-flow',browser:'test-cookie'});
    const pair = config.additionalClient;
    const query = new URLSearchParams({client_id:pair.clientId,redirect_uri:pair.redirectUri,
      response_type:'code',code_challenge_method:'S256',code_challenge:'x'.repeat(43),scope:'orders:read',state:'state'});
    const response = await fetch(base+'/authorize?'+query);
    expect(response.status).toBe(200);
    expect(validateClient).toHaveBeenCalledWith(pair.clientId,pair.redirectUri);
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({...pair,resource:config.resource}));
  });
  it('binds token requests that omit resource to this server’s single protected resource', async () => {
    exchange.mockResolvedValue({access_token:'a'.repeat(43),refresh_token:'r'.repeat(43),token_type:'Bearer',expires_in:900,scope:'orders:read'});
    const response = await fetch(base+'/token',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({grant_type:'authorization_code',client_id:config.additionalClient.clientId,
        redirect_uri:config.additionalClient.redirectUri,code:'c'.repeat(43),code_verifier:'v'.repeat(43)})});
    expect(response.status).toBe(200);
    expect(exchange).toHaveBeenCalledWith(expect.objectContaining({clientId:config.additionalClient.clientId,
      redirectUri:config.additionalClient.redirectUri,resource:config.resource}));
  });
  it('accepts the explicitly configured review callback with its matching client', async () => {
    begin.mockResolvedValue({id:'test-flow',browser:'test-cookie'});
    const pair = config.additionalClient;
    const query = new URLSearchParams({client_id:pair.clientId,redirect_uri:pair.redirectUri,resource:config.resource,
      response_type:'code',code_challenge_method:'S256',code_challenge:'x'.repeat(43),scope:'orders:read',state:'state'});
    const response = await fetch(base+'/authorize?'+query);
    expect(response.status).toBe(200);
    expect(validateClient).toHaveBeenCalledWith(pair.clientId,pair.redirectUri);
    expect(begin).toHaveBeenCalledWith(expect.objectContaining(pair));
  });
  it('shows a visible ChatGPT handoff link after successful reviewer demo approval',async()=>{
    approveDemo.mockResolvedValue({code:'c'.repeat(43),request:{redirectUri:config.additionalClient.redirectUri,state:'state-value'}});
    const response=await fetch(base+'/authorize/demo',{method:'POST',redirect:'manual',
      headers:{Origin:config.origin,Cookie:'__Host-sc-chatgpt='+'b'.repeat(43),'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({flow:'f'.repeat(43),username:'sc-reviewer',password:'not-a-real-password'}).toString()});
    expect(response.status).toBe(200);
    const page=await response.text();
    const target=new URL(config.additionalClient.redirectUri);
    target.searchParams.set('code','c'.repeat(43));target.searchParams.set('state','state-value');target.searchParams.set('iss',config.origin);
    expect(page).toContain('Reviewer demo approved');
    expect(page).toContain('data-oauth-handoff');
    expect(page).toContain('data-continue');
    expect(page).toContain(target.toString().replace(/&/g,'&amp;'));
    expect(page).toContain('Continue to ChatGPT');
    expect(page).toContain('/assets/authorization.js');
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
  it('shows an accessible loading state and serves its same-origin assets for reviewer demo submission',async()=>{
    begin.mockResolvedValue({id:'test-flow',browser:'test-cookie'});
    const pair=config.additionalClient;
    const query=new URLSearchParams({client_id:pair.clientId,redirect_uri:pair.redirectUri,
      response_type:'code',code_challenge_method:'S256',code_challenge:'x'.repeat(43),scope:'orders:read',state:'state'});
    const response=await fetch(base+'/authorize?'+query);
    const page=await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(page).toContain('<script src="/assets/authorization.js" defer></script>');
    expect(page).toContain('data-loading-form');
    expect(page).toContain('data-loading-label="Authorizing…"');
    const script=await fetch(base+'/assets/authorization.js');
    expect(script.status).toBe(200);
    expect(script.headers.get('content-type')).toContain('javascript');
    const scriptText=await script.text();
    expect(scriptText).toContain("button.setAttribute('aria-busy','true')");
    expect(scriptText).toContain("window.location.replace(link.href)");
    const css=await fetch(base+'/assets/authorization.css');
    expect(await css.text()).toContain('.button-spinner');
  });
  it('publishes matching resource and authorization discovery metadata',async()=>{
    const resource=await (await fetch(base+'/.well-known/oauth-protected-resource/mcp')).json();
    const authorization=await (await fetch(base+'/.well-known/oauth-authorization-server')).json();
    expect(resource.resource).toBe(config.resource);
    expect(resource.authorization_servers).toEqual([authorization.issuer]);
    expect(authorization.code_challenge_methods_supported).toEqual(['S256']);
  });
  it('discovers only read-only tools and challenges unauthorized calls',async()=>{
    const listing=await call('tools/list');
    expect(listing.result.tools).toHaveLength(3);
    expect(listing.result.tools.every((t:{annotations:{readOnlyHint:boolean}})=>t.annotations.readOnlyHint)).toBe(true);
    const response=await call('tools/call',{name:'list_my_orders',arguments:{}});
    expect(response.result.isError).toBe(true);
    expect(response.result._meta['mcp/www_authenticate'][0]).toContain(config.origin);
    expect(list).not.toHaveBeenCalled();
  });
  it('derives customer identity from validated credentials only',async()=>{
    verifyAccess.mockResolvedValue(subject);
    list.mockResolvedValue({orders:[{number:'1'}],nextOffset:null});
    const result=await call('tools/call',{name:'list_my_orders',arguments:{}},'x'.repeat(43));
    expect(result.result.structuredContent.orders).toEqual([{number:'1'}]);
    expect(list).toHaveBeenCalledWith(subject,0);
    list.mockClear();
    const rejected=await call('tools/call',{name:'list_my_orders',arguments:{customerId:'other'}},'x'.repeat(43));
    expect(rejected.error.code).toBe(-32602);
    expect(list).not.toHaveBeenCalled();
  });
  it('rejects invalid authorization redirects and cross-origin browser submissions',async()=>{
    const query=new URLSearchParams({client_id:config.clientId,redirect_uri:'https://attacker.example',resource:config.resource,
      response_type:'code',code_challenge_method:'S256',code_challenge:'x'.repeat(43),scope:'orders:read',state:'state'});
    const rejected=await fetch(base+'/authorize?'+query);
    expect(rejected.status).toBe(400);
    expect(begin).not.toHaveBeenCalled();
    const cross=await fetch(base+'/authorize/verify',{method:'POST',headers:{Origin:'https://attacker.example','Content-Type':'application/x-www-form-urlencoded'},body:'flow=example&credential=secret'});
    expect(cross.status).toBe(400);
    expect(requestCode).not.toHaveBeenCalled();
  });
});

describe('Isolated reviewer fixtures',()=>{
  const {ReviewerDemo,demoList,demoGet,demoNamespace}=require('./reviewer-demo') as typeof import('./reviewer-demo');
  const password='x'.repeat(64);
  const demo=new ReviewerDemo(password,'test-profile-secret');
  const link=demo.authenticate('sc-reviewer',password);
  const subject=demo.revalidate(link);
  it('rejects incorrect credentials and rotated demo grants',()=>{
    expect(()=>demo.authenticate('sc-reviewer','wrong')).toThrow();
    expect(()=>demo.authenticate('other',password)).toThrow();
    expect(()=>new ReviewerDemo('y'.repeat(64),'test-profile-secret').revalidate(link)).toThrow();
    expect(()=>demo.revalidate({...link,customerId:'real-customer'})).toThrow();
  });
  it('serves five fictional orders and never accepts real subjects or order numbers',()=>{
    expect(demoList(subject).orders).toHaveLength(5);
    expect(demoList(subject).orders.every(o=>o.demo && o.number.startsWith('DEMO-'))).toBe(true);
    expect(demoGet(subject,'DEMO-1001').internationalTrackingNumber).toBe('DEMO-TRACK-1001');
    expect(()=>demoGet(subject,'INV-1001')).toThrow();
    expect(()=>demoList({organizationId:'real-org',customerId:'real-customer'})).toThrow();
    expect(demoNamespace({...subject,customerId:'real-customer'})).toBe(true);
  });
});
