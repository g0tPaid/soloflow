import { parseTelegramCommand, validTelegramSecret, telegramEnabled, telegramPortal, notifyTelegramInvoice, notifyTelegramTierUpgrade } from './telegram-notifications';
import type { PrismaService } from './prisma/prisma.service';

describe('Telegram private portal integration',()=>{
  const before={...process.env}, originalFetch=global.fetch;
  beforeEach(()=>{
    process.env.TELEGRAM_ENABLED='true';process.env.TELEGRAM_ORGANIZATION_ID='org1';
    process.env.TELEGRAM_BOT_TOKEN='123456:'+ 'x'.repeat(32);
    process.env.TELEGRAM_WEBHOOK_SECRET='y'.repeat(48);
    global.fetch=jest.fn();
  });
  afterEach(()=>{process.env={...before};global.fetch=originalFetch;});
  it('accepts only authenticated webhook secrets and valid private chat commands',()=>{
    expect(telegramEnabled()).toBe(true);
    expect(validTelegramSecret('y'.repeat(48))).toBe(true);
    expect(validTelegramSecret('wrong')).toBe(false);
    const challenge='a'.repeat(43);
    const update={message:{text:'/start '+challenge,chat:{type:'private',id:123456789},from:{id:123456789,is_bot:false}}};
    expect(parseTelegramCommand(update)).toEqual({command:'link',chatId:'123456789',challenge});
    expect(parseTelegramCommand({message:{...update.message,chat:{type:'group',id:123456789}}})).toBeNull();
    expect(parseTelegramCommand({message:{...update.message,from:{id:42}}})).toBeNull();
    expect(parseTelegramCommand({message:{...update.message,text:'/start '+ 'z'.repeat(22)}})).toBeNull();
  });
  it('creates an expiring one-time challenge without putting the private portal bearer in the bot URL',async()=>{
    const portalHash='a'.repeat(64);
    const tx={$queryRawUnsafe:jest.fn(),dropshipPortal:{findFirst:jest.fn().mockResolvedValue({customerId:'c1'})},auditLog:{findFirst:jest.fn().mockResolvedValue(null),deleteMany:jest.fn(),create:jest.fn()}};
    const prisma={$transaction:jest.fn(fn=>fn(tx))} as unknown as PrismaService;
    const result=await telegramPortal(prisma,portalHash,'connect');
    expect(result).toMatchObject({connected:false,url:expect.stringMatching(/^https:\/\/t\.me\/SourcingCenterbot\?start=[A-Za-z0-9_-]{43}$/)});
    const url=(result as {url:string}).url;
    expect(url).not.toContain(portalHash);
    const written=tx.auditLog.create.mock.calls[0][0].data.metadata;
    expect(written.digest).not.toBe(url.split('start=')[1]);
    expect(written.expiresAt).toBeGreaterThan(Date.now());
    expect(tx.auditLog.deleteMany).toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('skips other organizations, unconnected customers and draft invoices',async()=>{
    const tx={$queryRawUnsafe:jest.fn(),invoice:{findFirst:jest.fn().mockResolvedValue({status:'DRAFT',customer:{id:'c1',isActive:true,dropshipPortal:{tokenHash:'a'.repeat(64)}}})},auditLog:{findFirst:jest.fn(),create:jest.fn()}};
    const prisma={$transaction:jest.fn(fn=>fn(tx))} as unknown as PrismaService;
    await notifyTelegramInvoice(prisma,'other','invoice1','invoice');
    await notifyTelegramInvoice(prisma,'org1','invoice1','invoice');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('sends the invoice and both payment buttons to the linked private chat and records acceptance',async()=>{
    const portalHash='a'.repeat(64),metadata={active:true,chatId:'123456789',portalHash};
    const inv={number:'INV-123',status:'SENT',total:25,amountPaid:0,currency:'USD',customer:{id:'c1',isActive:true,dropshipPortal:{tokenHash:portalHash}},qcPhotos:[]};
    const tx={$queryRawUnsafe:jest.fn(),invoice:{findFirst:jest.fn().mockResolvedValue(inv)},auditLog:{findFirst:jest.fn().mockResolvedValueOnce({id:'binding',metadata}).mockResolvedValueOnce(null),create:jest.fn().mockResolvedValue({id:'delivery'})}};
    const auditLog={findUnique:jest.fn().mockResolvedValue({metadata}),update:jest.fn()};
    const prisma={$transaction:jest.fn(fn=>fn(tx)),auditLog,invoice:{findFirst:jest.fn().mockResolvedValue(inv)}} as unknown as PrismaService;
    (global.fetch as jest.Mock).mockResolvedValue({ok:true,json:async()=>({ok:true,result:{message_id:7}})});
    await notifyTelegramInvoice(prisma,'org1','invoice1','invoice');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const body=JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.chat_id).toBe('123456789');
    expect(body.text).toContain('INV-123');
    expect(body.reply_markup.inline_keyboard[1].map((b:{text:string})=>b.text)).toEqual(['Pay with Wise','Pay with KEM']);
    expect(auditLog.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'delivery'},data:{metadata:expect.objectContaining({state:'accepted'})}}));
  });
  it('sends a single congratulatory message for an actual upgrade to a connected customer',async()=>{
    const portalHash='a'.repeat(64),metadata={active:true,chatId:'123456789',portalHash};
    const customer={customFields:{customerTier:'GOLD'},dropshipPortal:{tokenHash:portalHash}};
    const tx={$queryRawUnsafe:jest.fn(),customer:{findFirst:jest.fn().mockResolvedValue(customer)},auditLog:{findFirst:jest.fn().mockResolvedValueOnce({id:'binding',metadata}).mockResolvedValueOnce(null).mockResolvedValueOnce({id:'binding',metadata}).mockResolvedValueOnce({id:'delivery'}),create:jest.fn().mockResolvedValue({id:'delivery'})}};
    const auditLog={findUnique:jest.fn().mockResolvedValue({metadata}),update:jest.fn()};
    const prisma={$transaction:jest.fn(fn=>fn(tx)),auditLog,customer:{findFirst:jest.fn().mockResolvedValue(customer)}} as unknown as PrismaService;
    (global.fetch as jest.Mock).mockResolvedValue({ok:true,json:async()=>({ok:true,result:{message_id:8}})});
    await notifyTelegramTierUpgrade(prisma,'org1','c1','SILVER','GOLD','event1');
    await notifyTelegramTierUpgrade(prisma,'org1','c1','SILVER','GOLD','event1');
    await notifyTelegramTierUpgrade(prisma,'org1','c1','GOLD','SILVER','event2');
    await notifyTelegramTierUpgrade(prisma,'org1','c1','GOLD','GOLD','event3');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const body=JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.text).toContain('Gold Tier');
    expect(body.reply_markup.inline_keyboard[0][0].text).toBe('View membership');
    expect(auditLog.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'delivery'},data:{metadata:expect.objectContaining({state:'accepted'})}}));
  });
});