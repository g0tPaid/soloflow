import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { fulfillmentRank } from '@flowbooks/shared';
import { shortCodeForHash } from '../customers/dropship-portal-token';
import type { PrismaService } from '../prisma/prisma.service';

const action = 'invoice.whatsapp_warehouse_arrival';
const template = 'soloflow_warehouse_arrival_v1';
const consentAction = 'customer.whatsapp_warehouse_consent';
const phoneDigest = (phone: string) => createHash('sha256').update(phone).digest('hex');
function phoneNumber(v: unknown) { return typeof v === 'string' ? v.replace(/[\s()-]/g, '') : ''; }
function statusOf(log: { metadata: unknown; createdAt: Date } | null) {
  const metadata = log?.metadata as { state?: string } | undefined;
  return { state: metadata?.state || (log ? 'unknown' : 'not_sent'), attemptedAt: log?.createdAt ?? null };
}
async function authorize(prisma: PrismaService, organizationId: string, userId: string) {
  // This dedicated sender belongs to the pinned Sourcing Center organization.
  if (!process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID || organizationId !== process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID) throw new ForbiddenException('WhatsApp is not configured for this organization.');
  const member = await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId, userId } }, select: { role: true } });
  if (member?.role !== 'OWNER' && member?.role !== 'ADMIN') throw new ForbiddenException('Only organization admins can send private dashboard notifications.');
}
export async function warehouseNotificationStatus(prisma: PrismaService, organizationId: string, userId: string, id: string) {
  await authorize(prisma, organizationId, userId);
  const invoice = await prisma.invoice.findFirst({ where: { id, organizationId, vendorId: null }, select: { id: true, status: true, total: true, amountPaid: true, fulfillmentStatus: true, customer: { select: { phone: true, isActive: true, dropshipPortal: { select: { customerId: true } } } } } });
  if (!invoice) throw new NotFoundException('Invoice not found.');
  const log = await prisma.auditLog.findFirst({ where: { organizationId, entityType: 'invoice', entityId: id, action }, orderBy: { createdAt: 'desc' } });
  const phone = phoneNumber(invoice.customer?.phone);
  const eligible = !['CANCELLED','VOID'].includes(invoice.status) && invoice.status === 'PAID' && Number(invoice.amountPaid) >= Number(invoice.total) && fulfillmentRank(invoice.fulfillmentStatus) >= fulfillmentRank('WAREHOUSE_RECEIVED') && !!invoice.customer?.isActive && !!invoice.customer?.dropshipPortal && /^\+[1-9]\d{6,14}$/.test(phone);
  return { ...statusOf(log), phone, eligible };
}
export async function sendWarehouseNotification(prisma: PrismaService, organizationId: string, userId: string, id: string, consent: unknown, expectedPhone: unknown, automatic = false) {
  if (automatic) {
    if (!process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID || organizationId !== process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID) return {state:'not_configured'};
    const member = await prisma.organizationMember.findUnique({ where: { organizationId_userId:{organizationId,userId} }, select:{role:true} });
    if (!member) return {state:'not_authorized'};
  } else await authorize(prisma, organizationId, userId);
  if (!automatic && (consent !== true || typeof expectedPhone !== 'string')) throw new BadRequestException('Confirm the customer phone and consent to receive this WhatsApp update.');
  return deliverWarehouseNotification(prisma,organizationId,userId,id,consent,expectedPhone,automatic);
}

async function deliverWarehouseNotification(prisma: PrismaService, organizationId: string, userId: string|null, id: string, consent: unknown, expectedPhone: unknown, automatic: boolean, recovery?: {requestId:string; number:string; customerName:string}) {
  const url = process.env.WHATSAPP_WELCOME_API_URL;
  const key = process.env.WHATSAPP_WELCOME_API_KEY;
  if (!url || !key) throw new ServiceUnavailableException('WhatsApp gateway is not configured.');
  const claimed = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':warehouse-notification:' + id}, 0))::text AS locked`;
    const invoice = await tx.invoice.findFirst({ where: { id, organizationId, vendorId: null }, select: { id: true, number: true, status: true, total: true, amountPaid: true, fulfillmentStatus: true, customer: { select: { id: true, name: true, phone: true, isActive: true, dropshipPortal: { select: { tokenHash: true } } } } } });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    if (invoice.status !== 'PAID' || Number(invoice.amountPaid) < Number(invoice.total) || fulfillmentRank(invoice.fulfillmentStatus) < fulfillmentRank('WAREHOUSE_RECEIVED')) throw new BadRequestException('Confirm payment and mark Reached warehouse first.');
    const c = invoice.customer;
    const phone = phoneNumber(c?.phone);
    if (!c?.isActive || !c.dropshipPortal || !/^\+[1-9]\d{6,14}$/.test(phone) || ((consent===true || recovery) && phone !== phoneNumber(expectedPhone))) throw new BadRequestException('Verify the active customer, current phone and private link before sending.');
    if (recovery) {
      if (invoice.number!==recovery.number || c.name.trim()!==recovery.customerName || fulfillmentRank(invoice.fulfillmentStatus)>fulfillmentRank('QC_COMPLETED')) throw new BadRequestException('Recovery invoice no longer matches the authorized arrival.');
      const matches=await tx.$queryRaw<{id:string}[]>`SELECT id FROM customers WHERE "organizationId" = ${organizationId} AND "isActive" AND regexp_replace(coalesce(phone,''),'[^0-9]','','g') IN (${phone.slice(1)},${'00'+phone.slice(1)}) LIMIT 2`;
      if(matches.length!==1||matches[0].id!==c.id)throw new BadRequestException('Recovery recipient is ambiguous.');
      const done=await tx.auditLog.findFirst({where:{organizationId,entityType:'invoice',entityId:id,action:'invoice.whatsapp_warehouse_recovery',metadata:{path:['requestId'],equals:recovery.requestId}}});
      if(done)return {skip:true as const};
      await tx.auditLog.create({data:{organizationId,action:'invoice.whatsapp_warehouse_recovery',entityType:'invoice',entityId:id,metadata:{requestId:recovery.requestId,source:'operator_confirmed_consent'}}});
    }
    const optIn = await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:c.id,action:consentAction},orderBy:{createdAt:'desc'}});
    const priorConsent = optIn?.metadata as {phoneDigest?:string;granted?:boolean}|undefined;
    if (consent===true && priorConsent?.phoneDigest!==phoneDigest(phone) || consent===true && priorConsent?.granted!==true) {
      await tx.auditLog.create({data:{organizationId,userId,action:consentAction,entityType:'customer',entityId:c.id,metadata:{phoneDigest:phoneDigest(phone),granted:true,...(recovery?{source:'operator_confirmed_consent'}:{})}}});
    } else if (automatic && (priorConsent?.phoneDigest!==phoneDigest(phone)||priorConsent?.granted!==true)) return null;
    const previous = await tx.auditLog.findFirst({ where: { organizationId, entityType: 'invoice', entityId: id, action }, orderBy: { createdAt: 'desc' } });
    const previousStatus = statusOf(previous).state;
    if (previous && !['rejected','template_not_ready'].includes(previousStatus)) {
      if(recovery||automatic)return {skip:true as const};
      throw new BadRequestException('A notification was already accepted or attempted. Check WhatsApp before taking further action.');
    }
    const log = await tx.auditLog.create({ data: { organizationId, userId, action, entityType: 'invoice', entityId: id, metadata: { state: 'pending' } } });
    return { logId: log.id, to: phone.slice(1), name: c.name.replace(/\s+/g,' ').trim().slice(0,150) || 'Customer', number: invoice.number.replace(/\s+/g,' ').trim().slice(0,150), code: shortCodeForHash(c.dropshipPortal.tokenHash) };
  });
  if (!claimed) return {state:'consent_required'};
  if ('skip' in claimed && claimed.skip) return {state:'already_attempted'};
  let state = 'unknown';
  let messageId: string | undefined;
  try {
    const response = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(30000), body: JSON.stringify({ type: 'warehouse_arrival', to: claimed.to, name: claimed.name, number: claimed.number, code: claimed.code, template }) });
    const result = await response.json() as { accepted?: boolean; message_id?: string; state?: string };
    if (response.ok && result.accepted === true && typeof result.message_id === 'string' && result.message_id) { state = 'accepted'; messageId = result.message_id.slice(0,250); }
    else if (result.state === 'template_not_ready' && response.status === 409) state = 'template_not_ready';
    else if (result.state === 'rejected' && response.status === 422) state = 'rejected';
  } catch { /* Ambiguous delivery: do not retry. */ }
  await prisma.auditLog.update({ where: { id: claimed.logId }, data: { metadata: { state, ...(messageId ? { messageId } : {}) } } });
  return { state };
}

/** Scoped, one-time operator-authorized recovery for an already reached warehouse invoice.
 * No bulk consent backfill; do not send if identity, stage, or payment changed.
 * The request marker and send claim are committed together before contacting Meta.
 */
export async function recoverConfirmedWarehouseNotification(prisma: PrismaService) {
  const raw=process.env.WHATSAPP_WAREHOUSE_CONFIRMED_RECOVERY;
  const organizationId=process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID;
  if(!raw||!organizationId)return;
  try {
    const request=JSON.parse(raw) as {requestId:string;number:string;customerName:string};
    if(!/^[a-zA-Z0-9_-]{8,80}$/.test(request.requestId)||typeof request.number!=='string'||!request.number.trim()||typeof request.customerName!=='string'||!request.customerName.trim())throw new Error('Invalid recovery setting');
    // Record operator-confirmed consent independently of current fulfillment
    // stage, so a later genuine warehouse transition can still send.
    const found=await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':warehouse-consent-recovery:' + request.requestId}, 0))::text AS locked`;
      const invoice=await tx.invoice.findFirst({where:{organizationId,number:request.number,vendorId:null,customer:{isActive:true,name:request.customerName}},select:{id:true,status:true,total:true,amountPaid:true,fulfillmentStatus:true,customer:{select:{id:true,phone:true,dropshipPortal:{select:{tokenHash:true}}}}}});
      if(!invoice?.customer)return {state:'invoice_or_customer_not_found'} as const;
      const c=invoice.customer;
      const phone=phoneNumber(c.phone);
      if(!/^\+[1-9]\d{6,14}$/.test(phone))return {state:'invalid_international_phone'} as const;
      if(!c.dropshipPortal)return {state:'private_link_missing'} as const;
      const matches=await tx.$queryRaw<{id:string}[]>`SELECT id FROM customers WHERE "organizationId" = ${organizationId} AND "isActive" AND regexp_replace(coalesce(phone,''),'[^0-9]','','g') IN (${phone.slice(1)},${'00'+phone.slice(1)}) LIMIT 2`;
      if(matches.length!==1||matches[0].id!==c.id)return {state:'ambiguous_customer_phone'} as const;
      const previous=await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:c.id,action:consentAction},orderBy:{createdAt:'desc'}});
      const prior=previous?.metadata as {phoneDigest?:string;granted?:boolean}|undefined;
      const alreadyRecorded=await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:c.id,action:consentAction,metadata:{path:['requestId'],equals:request.requestId}}});
      // A previous consent confirmation must never be reapplied after withdrawal
      // or a phone number change.
      if(alreadyRecorded&&(prior?.phoneDigest!==phoneDigest(phone)||prior?.granted!==true))return {state:'consent_changed'} as const;
      if(!alreadyRecorded) await tx.auditLog.create({data:{organizationId,action:consentAction,entityType:'customer',entityId:c.id,metadata:{phoneDigest:phoneDigest(phone),granted:true,requestId:request.requestId,source:'operator_confirmed_consent'}}});
      const eligible=invoice.status==='PAID'&&Number(invoice.amountPaid)>=Number(invoice.total)&&fulfillmentRank(invoice.fulfillmentStatus)>=fulfillmentRank('WAREHOUSE_RECEIVED')&&fulfillmentRank(invoice.fulfillmentStatus)<=fulfillmentRank('QC_COMPLETED');
      return {state:'consent_recorded',id:invoice.id,eligible,phone} as const;
    });
    console.log('Warehouse confirmed recovery: '+found.state);
    if(found.state!=='consent_recorded'||!found.eligible)return;
    const result=await deliverWarehouseNotification(prisma,organizationId,null,found.id,false,found.phone,true,request);
    console.log('Warehouse confirmed recovery send: '+result.state);
  }catch(error){
    // Only allowlisted diagnostic messages/codes, no customer details or secrets.
    const message=error instanceof Error?error.message:'';
    const safe=['Confirm payment and mark Reached warehouse first.','Verify the active customer, current phone and private link before sending.','Recovery invoice no longer matches the authorized arrival.','Recovery recipient is ambiguous.','WhatsApp gateway is not configured.'];
    const code=(error as {code?:unknown})?.code;
    console.warn('Warehouse confirmed recovery: '+(safe.includes(message)?message:typeof code==='string'&&/^P\d{4}$/.test(code)?code:'unexpected_error'));
  }
}
