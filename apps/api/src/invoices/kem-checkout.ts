import { BadRequestException, ConflictException, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service';
import { verifyPublicInvoiceToken } from './public-invoice-token';
import { portalInvoiceClaims, verifyPortalInvoiceToken } from '../customers/portal-invoice-token';
import type { Prisma } from '@flowbooks/database';

const ACTION='invoice.kem_checkout';
const logger=new Logger('KemCheckout');
function rejectQuote(code:string):never{
  // Only a fixed diagnostic code is logged: no tokens, amounts, or customer data.
  logger.warn('Checkout quote rejected: '+code);
  throw new BadRequestException({code,message:'Payment unavailable'});
}
const API='https://api-business.kemapp.io/v1/payments';
type Quote={invoiceNumber:string;currency:string;balance:string;amount:string;rate:string};
type Attempt={state:string;paymentId?:string;amount:string;currency:string;balance:string;reference:string};
type KemPayment={id:string;status:string;mode:string;amount:string;currency:string;merchant_reference:string;checkout_url:string;checkout_expires_at?:string;confirmation_pending?:boolean};
export function kemAmount(currency:string,balance:number,eurPerUsd?:number): {amount:string;rate:string}|null {
  if(!Number.isFinite(balance)||balance<=0||balance>10000000)return null;
  const divisor=currency==='AED'?3.6725:currency==='USD'||currency==='USDT'?1:currency==='EUR'?(eurPerUsd??0):0;
  if(!Number.isFinite(divisor)||divisor<=0)return null;
  const amount=(Math.round(balance/divisor*1000000)/1000000).toFixed(6);
  return Number.isFinite(Number(amount))&&Number(amount)>0&&Number(amount)<=10000000?{amount,rate:currency==='AED'?'1 USDT = 3.6725 AED (merchant fixed rate)':currency==='USD'?'1 USDT = 1 USD (merchant fixed rate)':currency==='EUR'?'1 USDT = '+divisor+' EUR (merchant configured USD rate; 1 USDT = 1 USD)':'USDT invoice'}:null;
}
type CheckoutClaims={invoiceId:string;organizationId:string;invoiceWhere:Prisma.InvoiceWhereInput};
async function claimsFor(prisma:PrismaService,token:string):Promise<CheckoutClaims>{
  const organizationId=process.env.KEM_ORGANIZATION_ID;
  let c:CheckoutClaims|null=null;
  if(token.startsWith('p1_')){
    const portal=portalInvoiceClaims(token);
    if(portal&&organizationId){
      const record=await prisma.invoice.findFirst({
        where:{id:portal.id,organizationId,vendorId:null,customer:{isActive:true}},
        select:{id:true,customerId:true,customer:{select:{dropshipPortal:{select:{tokenHash:true}}}}},
      });
      const tokenHash=record?.customer?.dropshipPortal?.tokenHash;
      if(record?.customerId&&tokenHash&&verifyPortalInvoiceToken(token,tokenHash)){
        c={invoiceId:record.id,organizationId,invoiceWhere:{id:record.id,organizationId,vendorId:null,customerId:record.customerId,customer:{isActive:true,dropshipPortal:{tokenHash}}}};
      }
    }
  }else{
    const signed=verifyPublicInvoiceToken(token);
    if(signed&&signed.organizationId===organizationId){
      c={...signed,invoiceWhere:{id:signed.invoiceId,organizationId:signed.organizationId}};
    }
  }
  if(!c)throw new NotFoundException('Payment link unavailable.');
  if(!process.env.KEM_API_SECRET?.startsWith('sk_live_'))throw new ServiceUnavailableException('Kem checkout is not configured.');
  return c;
}
type Bill={number:string;currency:string;status:string;total:unknown;amountPaid:unknown;customerId:string|null;vendorId:string|null};
async function quoteFor(db:Pick<PrismaService,'organizationSettings'>,organizationId:string,inv:Bill|null):Promise<Quote> {
  if(!inv||!inv.customerId||inv.vendorId)rejectQuote('KEM_INVOICE_UNAVAILABLE');
  if(inv.status==='DRAFT')rejectQuote('KEM_DRAFT');
  if(inv.status==='PAID')rejectQuote('KEM_PAID');
  if(['VOID','CANCELLED'].includes(inv.status))rejectQuote('KEM_INACTIVE');
  if(!['SENT','VIEWED','PARTIAL','OVERDUE'].includes(inv.status))rejectQuote('KEM_INVOICE_UNAVAILABLE');
  const balance=Math.round((Number(inv.total)-Number(inv.amountPaid))*100)/100;
  const currency=inv.currency.trim().toUpperCase();
  if(!Number.isFinite(balance)||balance<=0)rejectQuote('KEM_NO_BALANCE');
  if(!['USD','AED','EUR','USDT'].includes(currency))rejectQuote('KEM_CURRENCY');
  if(balance>10000000)rejectQuote('KEM_AMOUNT_LIMIT');
  let eurPerUsd:number|undefined;
  if(currency==='EUR'){
    const settings=await db.organizationSettings.findUnique({where:{organizationId},select:{fxRates:true}});
    const rates=settings?.fxRates;
    if(rates&&typeof rates==='object'&&!Array.isArray(rates)&&typeof rates.EUR==='number'&&Number.isFinite(rates.EUR)&&rates.EUR>0)eurPerUsd=rates.EUR;
    if(eurPerUsd===undefined)throw new ServiceUnavailableException({code:'KEM_EUR_RATE',message:'EUR exchange rate unavailable'});
  }
  const converted=kemAmount(currency,balance,eurPerUsd);
  if(!converted)rejectQuote('KEM_AMOUNT_LIMIT');
  return {invoiceNumber:inv.number,currency,balance:balance.toFixed(2),...converted};
}
export async function getKemQuote(prisma:PrismaService,token:string){
  const c=await claimsFor(prisma,token);
  return quoteFor(prisma,c.organizationId,await prisma.invoice.findFirst({where:c.invoiceWhere}));
}
export function safeKemUrl(value:unknown):string|null {
  if(typeof value!=='string')return null;
  try{const u=new URL(value);return u.origin==='https://dashboard.business.kemapp.io'&&!u.username&&!u.password&&/^\/pay\/[a-zA-Z0-9_-]+\/?$/.test(u.pathname)&&!u.hash?u.href:null;}catch{return null;}
}
async function kemRequest(method:'GET'|'POST',id?:string,body?:Record<string,unknown>,key?:string):Promise<KemPayment>{
  let response:Response;
  try{
    response=await fetch(API+(id?'/'+encodeURIComponent(id):''),{method,headers:{Authorization:'Bearer '+process.env.KEM_API_SECRET,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
  }catch{throw new ServiceUnavailableException('Kem is temporarily unavailable. Contact Sourcing Center before retrying.');}
  if(!response.ok)throw new ServiceUnavailableException('Kem could not verify or create the payment. Contact Sourcing Center.');
  const p=await response.json() as KemPayment;
  if(!p||typeof p.id!=='string'||!/^pay_[a-zA-Z0-9_-]+$/.test(p.id)||p.mode!=='live'||p.currency!=='USDT'||typeof p.amount!=='string')throw new ServiceUnavailableException('Kem returned an unverified payment.');
  return p;
}
function sameQuote(a:Attempt,q:Quote){return a.amount===q.amount&&a.currency===q.currency&&a.balance===q.balance}
function verifyPayment(p:KemPayment,a:Attempt){if(p.merchant_reference!==a.reference||Number(p.amount)!==Number(a.amount)||(a.paymentId&&p.id!==a.paymentId))throw new ServiceUnavailableException('Payment details could not be verified. Contact Sourcing Center.');}
function activeUrl(p:KemPayment){
  const url=safeKemUrl(p.checkout_url);
  if(p.status!=='pending'||p.confirmation_pending||!url||!p.checkout_expires_at||Date.parse(p.checkout_expires_at)<=Date.now())throw new ConflictException('A payment is already awaiting confirmation or its checkout has closed. Contact Sourcing Center before paying again.');
  return url;
}
export async function createKemCheckout(prisma:PrismaService,token:string,expected:unknown){
  const c=await claimsFor(prisma,token);
  const q=await quoteFor(prisma,c.organizationId,await prisma.invoice.findFirst({where:c.invoiceWhere}));
  if(!expected||typeof expected!=='object'||(expected as Quote).amount!==q.amount||(expected as Quote).balance!==q.balance||(expected as Quote).currency!==q.currency)throw new ConflictException('The balance changed. Reopen the invoice payment link.');
  const where={organizationId:c.organizationId,entityId:c.invoiceId,entityType:'invoice',action:ACTION};
  const prior=await prisma.auditLog.findFirst({where,orderBy:{createdAt:'desc'}});
  if(prior){
    const a=prior.metadata as unknown as Attempt;
    if(!a.paymentId)throw new ConflictException('A previous payment request needs merchant review. Please contact Sourcing Center.');
    const p=await kemRequest('GET',a.paymentId);
    verifyPayment(p,a);
    if(!['failed','expired'].includes(p.status)||p.confirmation_pending){
      if(!sameQuote(a,q))throw new ConflictException('An existing Kem payment has a different balance. Contact Sourcing Center before paying.');
      if(p.status==='succeeded')throw new ConflictException('Kem has already received this payment. Please wait for Sourcing Center to reconcile it.');
      return {checkoutUrl:activeUrl(p)};
    }
  }
  const attempt=await prisma.$transaction(async tx=>{
    await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text AS locked',c.organizationId+':kem:'+c.invoiceId);
    const latest=await tx.auditLog.findFirst({where,orderBy:{createdAt:'desc'}});
    if((latest?.id??null)!==(prior?.id??null))throw new ConflictException('Another checkout request is in progress. Reopen the payment link.');
    const current=await quoteFor(tx,c.organizationId,await tx.invoice.findFirst({where:c.invoiceWhere}));
    if(current.amount!==q.amount||current.balance!==q.balance||current.currency!==q.currency)throw new ConflictException('The balance changed. Reopen the payment link.');
    const a:Attempt={state:'creating',amount:q.amount,currency:q.currency,balance:q.balance,reference:'soloflow-'+randomUUID()};
    const log=await tx.auditLog.create({data:{...where,metadata:{...a}}});
    return {id:log.id,a};
  });
  // Durable claim prevents duplicate creation after timeouts. Unknown outcomes require reconciliation.
  const p=await kemRequest('POST',undefined,{amount:attempt.a.amount,currency:'USDT',merchant_reference:attempt.a.reference,description:('Sourcing Center invoice '+q.invoiceNumber).slice(0,150),metadata:{invoice_id:c.invoiceId,invoice_currency:q.currency,invoice_balance:q.balance}},attempt.a.reference);
  verifyPayment(p,attempt.a);
  await prisma.auditLog.update({where:{id:attempt.id},data:{metadata:{...attempt.a,state:p.status,paymentId:p.id}}});
  return {checkoutUrl:activeUrl(p)};
}
