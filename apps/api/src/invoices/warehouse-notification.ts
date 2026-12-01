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
    if (!c?.isActive || !c.dropshipPortal || !/^\+[1-9]\d{6,14}$/.test(phone) || (consent===true && phone !== phoneNumber(expectedPhone))) throw new BadRequestException('Verify the active customer, current phone and private link before sending.');
    const optIn = await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:c.id,action:consentAction},orderBy:{createdAt:'desc'}});
    const priorConsent = optIn?.metadata as {phoneDigest?:string;granted?:boolean}|undefined;
    if (consent===true && priorConsent?.phoneDigest!==phoneDigest(phone) || consent===true && priorConsent?.granted!==true) {
      await tx.auditLog.create({data:{organizationId,userId,action:consentAction,entityType:'customer',entityId:c.id,metadata:{phoneDigest:phoneDigest(phone),granted:true}}});
    } else if (automatic && (priorConsent?.phoneDigest!==phoneDigest(phone)||priorConsent?.granted!==true)) return null;
    const previous = await tx.auditLog.findFirst({ where: { organizationId, entityType: 'invoice', entityId: id, action }, orderBy: { createdAt: 'desc' } });
    const previousStatus = statusOf(previous).state;
    if (previous && !['rejected','template_not_ready'].includes(previousStatus)) throw new BadRequestException('A notification was already accepted or attempted. Check WhatsApp before taking further action.');
    const log = await tx.auditLog.create({ data: { organizationId, userId, action, entityType: 'invoice', entityId: id, metadata: { state: 'pending' } } });
    return { logId: log.id, to: phone.slice(1), name: c.name.replace(/\s+/g,' ').trim().slice(0,150) || 'Customer', number: invoice.number.replace(/\s+/g,' ').trim().slice(0,150), code: shortCodeForHash(c.dropshipPortal.tokenHash) };
  });
  if (!claimed) return {state:'consent_required'};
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
