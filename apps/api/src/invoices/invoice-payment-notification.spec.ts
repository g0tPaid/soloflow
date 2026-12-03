import { sendInvoicePaymentNotification } from './invoice-payment-notification';
import type { PrismaService } from '../prisma/prisma.service';

describe('invoice WhatsApp payment notification', () => {
  const env = { ...process.env };
  const originalFetch = global.fetch;
  const customer = { id:'customer-1', name:'Example Customer', phone:'+971501234567', isActive:true, dropshipPortal:{tokenHash:'a'.repeat(64)} };
  function fixture(status='SENT', prior:unknown=null) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{locked:''}]).mockResolvedValueOnce([{id:customer.id}]),
      invoice: { findFirst:jest.fn().mockResolvedValue({number:'INV-123',status,total:125,amountPaid:0,currency:'USD',customer}) },
      auditLog:{findFirst:jest.fn().mockResolvedValue(prior),create:jest.fn().mockResolvedValue({id:'log-1'})}
    };
    const auditLog = { update:jest.fn().mockResolvedValue({}) };
    const prisma = {$transaction:jest.fn((fn)=>fn(tx)),auditLog};
    return {prisma:prisma as unknown as PrismaService,tx,auditLog};
  }
  beforeEach(()=>{
    process.env.WHATSAPP_INVOICE_PAYMENT_ENABLED='true';
    process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID='org-1';
    process.env.WHATSAPP_WELCOME_API_URL='https://example.test/send';
    process.env.WHATSAPP_WELCOME_API_KEY='test-key';
    global.fetch=jest.fn().mockResolvedValue({ok:true,status:200,json:async()=>({accepted:true,message_id:'message-1'})});
  });
  afterEach(()=>{process.env={...env};global.fetch=originalFetch;});
  it('sends the current unpaid amount and records acceptance only after consent',async()=>{
    const {prisma,auditLog}=fixture();
    expect(await sendInvoicePaymentNotification(prisma,'org-1','inv-1',customer.phone)).toEqual({state:'accepted'});
    const call=(global.fetch as jest.Mock).mock.calls[0];
    expect(JSON.parse(call[1].body)).toMatchObject({type:'invoice_payment',to:'971501234567',number:'INV-123',amount:'USD 125.00'});
    expect(auditLog.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'log-1'},data:{metadata:expect.objectContaining({state:'accepted',messageId:'message-1'})}}));
  });
  it('skips no consent, other organizations, paid invoices, phone mismatches and duplicate attempts',async()=>{
    const cases = [
      {f:fixture(),org:'org-1',phone:undefined},
      {f:fixture(),org:'org-2',phone:customer.phone},
      {f:fixture('PAID'),org:'org-1',phone:customer.phone},
      {f:fixture(),org:'org-1',phone:'+971501234568'},
      {f:fixture('SENT',{id:'existing'}),org:'org-1',phone:customer.phone},
    ];
    for(const c of cases)await sendInvoicePaymentNotification(c.f.prisma,c.org,'inv-1',c.phone);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
