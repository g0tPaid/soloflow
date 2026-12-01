import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '@flowbooks/database';
import { shortCodeForHash } from '../customers/dropship-portal-token';
import type { PrismaService } from '../prisma/prisma.service';

const action = 'invoice.whatsapp_qc_approval';
const template = 'soloflow_qc_approval_v1';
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
export async function qcNotificationStatus(prisma: PrismaService, organizationId: string, userId: string, id: string) {
  await authorize(prisma, organizationId, userId);
  const invoice = await prisma.invoice.findFirst({ where: { id, organizationId, vendorId: null }, select: { id: true, status: true, total: true, amountPaid: true, fulfillmentStatus: true, qcApprovalState: true, qcApprovalRevision: true, _count: { select: { qcPhotos: true } }, customer: { select: { phone: true, isActive: true, dropshipPortal: { select: { customerId: true } } } } } });
  if (!invoice) throw new NotFoundException('Invoice not found.');
  const log = await prisma.auditLog.findFirst({ where: { organizationId, entityType: 'invoice', entityId: id, action, metadata: { path: ['revision'], equals: invoice.qcApprovalRevision ?? '' } }, orderBy: { createdAt: 'desc' } });
  const phone = phoneNumber(invoice.customer?.phone);
  const eligible = !['CANCELLED','VOID'].includes(invoice.status) && invoice.status === 'PAID' && Number(invoice.amountPaid) >= Number(invoice.total) && invoice.fulfillmentStatus === 'QC_COMPLETED' && invoice.qcApprovalState === 'PENDING' && !!invoice.qcApprovalRevision && invoice._count.qcPhotos > 0 && !!invoice.customer?.isActive && !!invoice.customer?.dropshipPortal && /^\+[1-9]\d{6,14}$/.test(phone);
  return { ...statusOf(log), phone, eligible };
}
export async function sendQcNotification(prisma: PrismaService, organizationId: string, userId: string, id: string, consent: unknown, expectedPhone: unknown) {
  await authorize(prisma, organizationId, userId);
  if (consent !== true || typeof expectedPhone !== 'string') throw new BadRequestException('Confirm the customer phone and consent to receive this WhatsApp update.');
  const url = process.env.WHATSAPP_WELCOME_API_URL;
  const key = process.env.WHATSAPP_WELCOME_API_KEY;
  if (!url || !key) throw new ServiceUnavailableException('WhatsApp gateway is not configured.');
  const claimed = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':qc-notification:' + id}, 0))::text AS locked`;
    const invoice = await tx.invoice.findFirst({ where: { id, organizationId, vendorId: null }, select: { id: true, number: true, status: true, total: true, amountPaid: true, fulfillmentStatus: true, qcApprovalState: true, qcApprovalRevision: true, _count: { select: { qcPhotos: true } }, customer: { select: { id: true, name: true, phone: true, isActive: true, dropshipPortal: { select: { tokenHash: true } } } } } });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    if (invoice.status !== 'PAID' || Number(invoice.amountPaid) < Number(invoice.total) || invoice.fulfillmentStatus !== 'QC_COMPLETED' || invoice.qcApprovalState !== 'PENDING' || !invoice.qcApprovalRevision || invoice._count.qcPhotos < 1) throw new BadRequestException('Confirm payment, upload QC photos and request customer approval first.');
    const c = invoice.customer;
    const phone = phoneNumber(c?.phone);
    if (!c?.isActive || !c.dropshipPortal || !/^\+[1-9]\d{6,14}$/.test(phone) || phone !== phoneNumber(expectedPhone)) throw new BadRequestException('Verify the active customer, current phone and private link before sending.');
    const previous = await tx.auditLog.findFirst({ where: { organizationId, entityType: 'invoice', entityId: id, action, metadata: { path: ['revision'], equals: invoice.qcApprovalRevision ?? '' } }, orderBy: { createdAt: 'desc' } });
    const previousStatus = statusOf(previous).state;
    if (previous && !['rejected','template_not_ready'].includes(previousStatus)) throw new BadRequestException('A notification was already accepted or attempted. Check WhatsApp before taking further action.');
    const log = await tx.auditLog.create({ data: { organizationId, userId, action, entityType: 'invoice', entityId: id, metadata: { state: 'pending', revision: invoice.qcApprovalRevision, customerId: c.id, phoneDigest: digest(phone), portalDigest: digest(c.dropshipPortal.tokenHash) } } });
    return { revision: invoice.qcApprovalRevision, customerId:c.id, phoneDigest:digest(phone), portalDigest:digest(c.dropshipPortal.tokenHash), count: invoice._count.qcPhotos, logId: log.id, to: phone.slice(1), name: c.name.replace(/\s+/g,' ').trim().slice(0,150) || 'Customer', number: invoice.number.replace(/\s+/g,' ').trim().slice(0,150), code: shortCodeForHash(c.dropshipPortal.tokenHash) };
  });
  let state = 'unknown';
  let messageId: string | undefined;
  try {
    const response = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(30000), body: JSON.stringify({ type: 'qc_approval', count: claimed.count, actionId: claimed.logId, to: claimed.to, name: claimed.name, number: claimed.number, code: claimed.code, template }) });
    const result = await response.json() as { accepted?: boolean; message_id?: string; state?: string };
    if (response.ok && result.accepted === true && typeof result.message_id === 'string' && result.message_id) { state = 'accepted'; messageId = result.message_id.slice(0,250); }
    else if (result.state === 'template_not_ready' && response.status === 409) state = 'template_not_ready';
    else if (result.state === 'rejected' && response.status === 422) state = 'rejected';
  } catch { /* Ambiguous delivery: do not retry. */ }
  await prisma.auditLog.update({ where: { id: claimed.logId }, data: { metadata: { state, revision: claimed.revision, customerId: claimed.customerId, phoneDigest: claimed.phoneDigest, portalDigest: claimed.portalDigest, ...(messageId ? { messageId } : {}) } } });
  return { state };
}

function digest(v: string) { return createHash('sha256').update(v).digest('hex'); }
type Meta = { state?: string; revision?: string; customerId?: string; phoneDigest?: string; portalDigest?: string; messageId?: string };
function meta(v: unknown): Meta { return v && typeof v === 'object' && !Array.isArray(v) ? v as Meta : {}; }
const issuePlaceholder = 'Issue reported via WhatsApp. Customer asked to reply to the QC request with details.';
/** Only called from the signed, business-phone-scoped WhatsApp webhook. */
export async function processQcReplies(prisma: PrismaService, organizationId: string, event: any) {
  const replies: {to:string;text:string}[] = [];
  for (const entry of Array.isArray(event?.entry) ? event.entry : []) {
    if(entry?.id !== '2104063216771250') continue;
    for(const change of Array.isArray(entry.changes) ? entry.changes : []) {
      if(change?.field !== 'messages' || change.value?.metadata?.phone_number_id !== '664437216763700') continue;
      for(const m of Array.isArray(change.value?.messages) ? change.value.messages : []) {
        const age=Date.now()/1000-Number(m?.timestamp);
        if(typeof m?.from !== 'string'||!/^[1-9]\d{6,14}$/.test(m.from)||typeof m.id !== 'string'||!Number.isFinite(age)||age< -300||age>23*3600) continue;
        const payload=m.type==='button'?m.button?.payload:m.type==='interactive'&&m.interactive?.type==='button_reply'?m.interactive.button_reply?.id:null;
        const choice=typeof payload==='string'?/^qc:([ai]):([a-z0-9]{20,40})$/.exec(payload):null;
        const context=typeof m.context?.id==='string'&&m.context.id.length<=250?m.context.id:null;
        const reason=m.type==='text'&&typeof m.text?.body==='string'?m.text.body.trim().slice(0,1000):'';
        if(!choice&&(!context||!reason))continue;
        const phone='+'+m.from;
        const response=await prisma.$transaction(async tx=>{
          const log=choice?await tx.auditLog.findFirst({where:{id:choice[2],organizationId,action,entityType:'invoice'}}):await tx.auditLog.findFirst({where:{organizationId,action,entityType:'invoice',metadata:{path:['messageId'],equals:context!}},orderBy:{createdAt:'desc'}});
          const data=meta(log?.metadata);
          if(!log?.entityId||data.state!=='accepted'||!data.revision||!data.customerId||data.phoneDigest!==digest(phone)||!data.messageId||context!==data.messageId) return null;
          const invoice=await tx.invoice.findFirst({where:{id:log.entityId,organizationId,customerId:data.customerId,vendorId:null},select:{id:true,number:true,status:true,total:true,amountPaid:true,fulfillmentStatus:true,qcApprovalRevision:true,customer:{select:{phone:true,isActive:true,dropshipPortal:{select:{tokenHash:true}}}}}});
          const c=invoice?.customer;
          if(!invoice||invoice.status!=='PAID'||Number(invoice.amountPaid)<Number(invoice.total)||invoice.fulfillmentStatus!=='QC_COMPLETED'||invoice.qcApprovalRevision!==data.revision||!c?.isActive||phoneNumber(c.phone)!==phone||!c.dropshipPortal||digest(c.dropshipPortal.tokenHash)!==data.portalDigest)return null;
          const where: Prisma.InvoiceWhereInput={id:invoice.id,organizationId,customerId:data.customerId,vendorId:null,status:'PAID',fulfillmentStatus:'QC_COMPLETED',qcApprovalRevision:data.revision,amountPaid:{gte:tx.invoice.fields.total},customer:{isActive:true,phone:c.phone,dropshipPortal:{tokenHash:c.dropshipPortal.tokenHash}},qcPhotos:{some:{}}};
          if(choice){
            const approve=choice[1]==='a';
            const result=await tx.invoice.updateMany({where:{...where,qcApprovalState:'PENDING'},data:{qcApprovalState:approve?'APPROVED':'ISSUE',qcApprovalReason:approve?null:issuePlaceholder,qcApprovalDecidedAt:new Date()}});
            if(!result.count)return null;
            return approve?'Thank you. Your QC approval has been recorded. Our team will prepare your order for shipment.':'Your order is on hold. Please reply directly to the original QC request message with details of the issue.';
          }
          const result=await tx.invoice.updateMany({where:{...where,qcApprovalState:'ISSUE',qcApprovalReason:issuePlaceholder},data:{qcApprovalReason:reason}});
          return result.count?'Thank you. Your issue details have been recorded for our team. Shipment remains on hold.':null;
        });
        if(response)replies.push({to:m.from,text:response});
      }
    }
  }
  return replies;
}
