import { NextResponse } from 'next/server';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { getServerApiBaseUrl } from '@/lib/server-api-url';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://dashboard.business.kemapp.io; base-uri 'none'; frame-ancestors 'none'"};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function page(body:string,status=200){return new NextResponse('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pay with Kem · Sourcing Center</title><style>body{background:#f7f7f8;font:16px system-ui,sans-serif;color:#18181b;margin:0;padding:24px}main{max-width:400px;margin:30px auto;background:white;border:1px solid #e4e4e7;border-radius:22px;padding:24px}h1{font-size:23px}small,p{line-height:1.5}strong.amount{display:block;font-size:32px;margin:12px 0}button{background:#111;color:white;border:0;border-radius:12px;width:100%;padding:15px;font-size:16px;font-weight:700}small{color:#52525b}</style></head><body><main><p><b>sourcing.center</b></p>'+body+'</main></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})}
const reasons:Record<string,string>={
  KEM_DRAFT:'This invoice is still a draft. Ask Sourcing Center to issue the invoice before paying.',
  KEM_PAID:'This invoice is marked paid. Do not send another payment.',
  KEM_INACTIVE:'This invoice has been cancelled or voided.',
  KEM_NO_BALANCE:'This invoice has no positive outstanding balance.',
  KEM_CURRENCY:'This invoice currency is not supported by Kem.',
  KEM_AMOUNT_LIMIT:'The invoice balance is outside the supported payment range.',
  KEM_EUR_RATE:'The merchant must configure the EUR exchange rate before checkout.',
  KEM_INVOICE_UNAVAILABLE:'This invoice is not available for payment.'
};
function errorPage(status=400,reason?:string){return page('<h1>Payment unavailable</h1>'+(reason?'<p>'+escape(reason)+'</p>':'')+'<p>Do not pay again if you already sent funds. Contact Sourcing Center to confirm the current balance or use the Wise option on your invoice.</p>',status)}
async function upstreamError(r:Response){
  let code:unknown;
  try{code=(await r.json()).code}catch{/* do not expose raw upstream messages */}
  const reason=typeof code==='string'&&Object.prototype.hasOwnProperty.call(reasons,code)?reasons[code]:undefined;
  return errorPage([400,404,409,503].includes(r.status)?r.status:502,reason);
}
function validToken(token:string){return token.length<=1500&&/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(token)}
function csrfCookieName(token:string){return '__Host-kem-'+createHash('sha256').update(token).digest('hex').slice(0,24)}
function cookieValue(req:Request,name:string){
  return (req.headers.get('cookie')??'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1);
}
function validForm(req:Request,token:string,value:FormDataEntryValue|null){
  const origin=req.headers.get('origin');
  const site=req.headers.get('sec-fetch-site');
  // no-referrer can cause a legitimate browser form POST to carry Origin: null.
  // A per-invoice, host-only cookie plus matching unpredictable form value is required.
  if(origin&&origin!=='null'&&origin!=='https://soloflow.practicalthings.store')return false;
  if(site&&site!=='same-origin'&&site!=='none')return false;
  const cookie=cookieValue(req,csrfCookieName(token));
  if(typeof value!=='string'||!cookie||! /^[a-f0-9]{64}$/.test(value)||! /^[a-f0-9]{64}$/.test(cookie))return false;
  return timingSafeEqual(Buffer.from(value,'hex'),Buffer.from(cookie,'hex'));
}
async function call(token:string,body?:unknown){return fetch(getServerApiBaseUrl()+'/public/invoices/kem/'+encodeURIComponent(token),{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(18000)})}
export async function GET(_req:Request,ctx:{params:Promise<{token:string}>}){
  const {token}=await ctx.params;if(!validToken(token))return errorPage(404);
  try{const r=await call(token);if(!r.ok)return await upstreamError(r);
    const q=await r.json();const csrf=randomBytes(32).toString('hex');const response=page('<h1>Pay with Kem</h1><p>Invoice '+escape(q.invoiceNumber)+'</p><p>Outstanding: '+escape(q.currency)+' '+escape(q.balance)+'</p><strong class="amount">'+escape(q.amount)+' USDT</strong><small>'+escape(q.rate)+'. Kem may show network fees separately. Verify the recipient and amount at checkout. Payments are reconciled manually; do not send twice.</small><form method="post" style="margin-top:20px"><input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="amount" value="'+escape(q.amount)+'"><input type="hidden" name="balance" value="'+escape(q.balance)+'"><input type="hidden" name="currency" value="'+escape(q.currency)+'"><button type="submit">Continue to Kem checkout ↗</button></form>');
    response.cookies.set(csrfCookieName(token),csrf,{httpOnly:true,secure:true,sameSite:'strict',path:'/',maxAge:900});
    return response;
  }catch{return errorPage(503)}
}
export async function POST(req:Request,ctx:{params:Promise<{token:string}>}){
  const {token}=await ctx.params;if(!validToken(token))return errorPage(404);
  try{const f=await req.formData();if(!validForm(req,token,f.get('csrf'))){console.warn('Kem checkout rejected: form verification');return errorPage(403,'Checkout confirmation expired or could not be verified. Reopen the invoice payment link and try again.');}const r=await call(token,{amount:f.get('amount'),balance:f.get('balance'),currency:f.get('currency')});if(!r.ok)return await upstreamError(r);
    const p=await r.json();const u=new URL(p.checkoutUrl);
    if(u.origin!=='https://dashboard.business.kemapp.io'||u.username||u.password||!/^\/pay\/[a-zA-Z0-9_-]+\/?$/.test(u.pathname)||u.hash)return errorPage(502);
    return new NextResponse(null,{status:303,headers:{...headers,Location:u.href}});
  }catch{return errorPage(503)}
}
