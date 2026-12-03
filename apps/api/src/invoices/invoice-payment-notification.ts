import { createHash } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service';
import { shortCodeForHash } from '../customers/dropship-portal-token';

const action = 'invoice.whatsapp_payment_request';
const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
const normalizePhone = (value: string | null | undefined) => (value || '').replace(/[\s()-]/g, '');

export async function sendInvoicePaymentNotification(prisma: PrismaService, organizationId: string, invoiceId: string, consentPhone?: string) {
  // This is an opt-in utility notification, isolated to the configured organization.
  const url = process.env.WHATSAPP_WELCOME_API_URL;
  const key = process.env.WHATSAPP_WELCOME_API_KEY;
  if (process.env.WHATSAPP_INVOICE_PAYMENT_ENABLED !== 'true' || !consentPhone ||
      organizationId !== process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID || !url || !key) return { state: 'disabled' };
  const claimed = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':invoice-payment:' + invoiceId}, 0))::text AS locked`;
    const invoice = await tx.invoice.findFirst({
      where: { id: invoiceId, organizationId, vendorId: null },
      select: { number: true, status: true, total: true, amountPaid: true, currency: true,
        customer: { select: { id: true, name: true, phone: true, isActive: true, dropshipPortal: { select: { tokenHash: true } } } } },
    });
    const customer = invoice?.customer;
    const phone = normalizePhone(customer?.phone);
    if (!invoice || invoice.status !== 'SENT' || !customer?.isActive || !customer.dropshipPortal ||
        !/^\+[1-9]\d{6,14}$/.test(phone) || normalizePhone(consentPhone) !== phone) return null;
    const balance = Math.round((Number(invoice.total) - Number(invoice.amountPaid)) * 100) / 100;
    if (!Number.isFinite(balance) || balance <= 0 || !['USD', 'AED', 'EUR', 'USDT'].includes(invoice.currency)) return null;
    const matches = await tx.$queryRaw<{id:string}[]>`SELECT id FROM customers WHERE "organizationId" = ${organizationId} AND "isActive" AND regexp_replace(coalesce(phone,''),'[^0-9]','','g') IN (${phone.slice(1)},${'00'+phone.slice(1)}) LIMIT 2`;
    if (matches.length !== 1 || matches[0].id !== customer.id) return null;
    const previous = await tx.auditLog.findFirst({ where: { organizationId, entityType:'invoice', entityId:invoiceId, action } });
    if (previous) return null;
    const number = clean(invoice.number), name = clean(customer.name) || 'Customer';
    if (!number || number !== invoice.number) return null;
    const code = shortCodeForHash(customer.dropshipPortal.tokenHash);
    const log = await tx.auditLog.create({ data: { organizationId, entityType:'invoice', entityId:invoiceId, action, metadata:{state:'pending', consent:'staff_confirmed_invoice_whatsapp',phoneDigest:createHash('sha256').update(phone).digest('hex')} } });
    return { logId: log.id, to:phone.slice(1), name, number, amount:invoice.currency+' '+balance.toFixed(2), code };
  });
  if (!claimed) return { state: 'not_eligible_or_already_attempted' };
  let state = 'unknown';
  let messageId: string | undefined;
  try {
    const response = await fetch(url, { method:'POST', headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'}, redirect:'error', signal:AbortSignal.timeout(30000),
      body:JSON.stringify({ type:'invoice_payment', to:claimed.to, name:claimed.name, number:claimed.number, amount:claimed.amount, code:claimed.code }) });
    const result = await response.json() as {accepted?:boolean;message_id?:string;state?:string};
    if (response.ok && result.accepted===true && typeof result.message_id==='string' && result.message_id) {
      state='accepted'; messageId=result.message_id.slice(0,250);
    } else if (response.status===409 && result.state==='template_not_ready') state='template_not_ready';
    else if (response.status===422 && result.state==='rejected') state='rejected';
  } catch { /* Never retry an ambiguous WhatsApp send automatically. */ }
  await prisma.auditLog.update({where:{id:claimed.logId},data:{metadata:{state,consent:'staff_confirmed_invoice_whatsapp',...(messageId?{messageId}:{})}}});
  return { state };
}
