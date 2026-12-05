import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {NotFoundException,ServiceUnavailableException,BadRequestException,ForbiddenException} from '@nestjs/common';
import type {PrismaService} from './prisma/prisma.service';
import {shortCodeForHash} from './customers/dropship-portal-token';
import {fulfillmentRank, CUSTOMER_TIERS, CUSTOMER_TIER_LABELS, customerTierFromFields, type CustomerTier} from '@flowbooks/shared';

const B='customer.telegram_binding', C='customer.telegram_challenge', D='invoice.telegram_notification';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const org=()=>process.env.TELEGRAM_ORGANIZATION_ID;
const token=()=>process.env.TELEGRAM_BOT_TOKEN;
const meta=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
export function telegramEnabled(){
  return process.env.TELEGRAM_ENABLED==='true'&&!!org()&&/^\d+:[A-Za-z0-9_-]{20,}$/.test(token()||'')&&/^[A-Za-z0-9_-]{32,256}$/.test(process.env.TELEGRAM_WEBHOOK_SECRET||'');
}
export function validTelegramSecret(value:unknown){
  if(!telegramEnabled()||typeof value!=='string')return false;
  const a=Buffer.from(value),b=Buffer.from(process.env.TELEGRAM_WEBHOOK_SECRET!);
  return a.length===b.length&&timingSafeEqual(a,b);
}
export function parseTelegramCommand(update:unknown){
  const m=meta(meta(update).message),chat=meta(m.chat),from=meta(m.from);
  if(chat.type!=='private'||typeof chat.id!=='number'||!Number.isSafeInteger(chat.id)||chat.id<=0||from.id!==chat.id||from.is_bot===true||typeof m.text!=='string')return null;
  const match=/^\/start ([A-Za-z0-9_-]{43})$/.exec(m.text.trim());
  const command=match?'link':m.text.trim()==='/stop'?'stop':m.text.trim()==='/start'?'help':null;
  return command?{command,chatId:String(chat.id),challenge:match?.[1]}:null;
}
class TelegramRejected extends Error {
  constructor(readonly code:number){super('Telegram rejected the request');}
}
async function telegram(method:string,body:Record<string,unknown>|FormData){
  try{
    const r=await fetch('https://api.telegram.org/bot'+token()+'/'+method,{method:'POST',...(body instanceof FormData?{body}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(8000)});
    const data=await r.json();
    if(data.ok===false&&Number.isInteger(data.error_code))throw new TelegramRejected(data.error_code);
    if(!r.ok||data.ok!==true)throw Error();
    return data.result;
  }catch(error){if(error instanceof TelegramRejected)throw error;throw Error('Telegram request not confirmed');}
}
const message=(chatId:string,text:string,buttons?:{text:string;url:string}[][])=>telegram('sendMessage',{chat_id:chatId,text,protect_content:true,link_preview_options:{is_disabled:true},...(buttons?{reply_markup:{inline_keyboard:buttons}}:{})});
export async function configureTelegramWebhook(){
  if(!telegramEnabled())return;
  try{
    const bot=await telegram('getMe',{});
    if(bot?.username?.toLowerCase()!=='sourcingcenterbot')throw Error();
    await telegram('setWebhook',{url:'https://api-production-acd5.up.railway.app/api/v1/telegram/webhook',secret_token:process.env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:['message']});
    console.log('Telegram webhook registered');
  }catch{console.warn('Telegram webhook setup failed');}
}
const lockSql="SELECT pg_advisory_xact_lock(hashtextextended($1,0))::text AS locked";
export async function telegramPortal(prisma:PrismaService,tokenHash:string,operation:unknown){
  if(!telegramEnabled())throw new ServiceUnavailableException('Telegram not enabled yet');
  if(!['status','connect','disconnect'].includes(String(operation)))throw new BadRequestException();
  const organizationId=org()!;
  return prisma.$transaction(async tx=>{
    await tx.$queryRawUnsafe(lockSql,organizationId+':telegram-bindings');
    const p=await tx.dropshipPortal.findFirst({where:{tokenHash,customer:{organizationId,isActive:true}},select:{customerId:true}});
    if(!p)throw new NotFoundException();
    const where={organizationId,entityType:'customer',entityId:p.customerId,action:B};
    const current=await tx.auditLog.findFirst({where});
    const bound=meta(current?.metadata);
    const connected=bound.active===true&&bound.portalHash===tokenHash;
    if(operation==='status')return {connected};
    const challenges={...where,action:C};
    if(operation==='disconnect'){
      if(current)await tx.auditLog.update({where:{id:current.id},data:{metadata:{active:false}}});
      await tx.auditLog.deleteMany({where:challenges});return {connected:false};
    }
    if(connected)return {connected:true};
    const challenge=randomBytes(32).toString('base64url');
    await tx.auditLog.deleteMany({where:challenges});
    await tx.auditLog.create({data:{...challenges,metadata:{digest:hash(challenge),portalHash:tokenHash,expiresAt:Date.now()+600000}}});
    return {connected:false,url:'https://t.me/SourcingCenterbot?start='+challenge};
  });
}
export async function handleTelegramUpdate(prisma:PrismaService,update:unknown){
  if(!telegramEnabled())return;
  const parsed=parseTelegramCommand(update);if(!parsed)return;
  const organizationId=org()!,{chatId,command,challenge}=parsed;
  const updateId=meta(update).update_id;
  if(typeof updateId!=='number'||!Number.isSafeInteger(updateId)||updateId<0)return;
  if(command==='help'){await message(chatId,'Welcome to Sourcing Center. Open your private dashboard and select Connect Telegram for invoice updates, shipping updates and QC photos. Use /stop to disconnect.');return;}
  const result=await prisma.$transaction(async tx=>{
    await tx.$queryRawUnsafe(lockSql,organizationId+':telegram-bindings');
    const replayWhere={organizationId,entityType:'telegram_update',entityId:String(updateId),action:'telegram.processed'};
    if(await tx.auditLog.findFirst({where:replayWhere}))return 'duplicate';
    await tx.auditLog.create({data:{...replayWhere,metadata:{}}});
    const chat=await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',action:B,AND:[{metadata:{path:['chatId'],equals:chatId}},{metadata:{path:['active'],equals:true}}]}});
    if(command==='stop'){
      if(chat){await tx.auditLog.update({where:{id:chat.id},data:{metadata:{active:false}}});await tx.auditLog.deleteMany({where:{organizationId,entityType:'customer',entityId:chat.entityId,action:C}});}
      return 'disconnected';
    }
    if(!challenge)return 'invalid';
    const row=await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',action:C,metadata:{path:['digest'],equals:hash(challenge)}}});
    const data=meta(row?.metadata);
    if(!row?.entityId||typeof data.expiresAt!=='number'||data.expiresAt<Date.now()||typeof data.portalHash!=='string')return 'invalid';
    const p=await tx.dropshipPortal.findFirst({where:{customerId:row.entityId,tokenHash:data.portalHash,customer:{organizationId,isActive:true}},select:{customerId:true}});
    if(!p)return 'invalid';
    if(chat&&chat.entityId!==p.customerId)return 'chat_in_use';
    const where={organizationId,entityType:'customer',entityId:p.customerId,action:B};
    const old=await tx.auditLog.findFirst({where}),prior=meta(old?.metadata);
    if(prior.active===true&&prior.portalHash===data.portalHash&&prior.chatId!==chatId)return 'already_connected';
    const metadata={active:true,chatId,portalHash:data.portalHash,consentAt:new Date().toISOString()};
    if(old)await tx.auditLog.update({where:{id:old.id},data:{metadata}});else await tx.auditLog.create({data:{...where,metadata}});
    await tx.auditLog.delete({where:{id:row.id}});return 'connected';
  });
  if(result==='duplicate')return;
  await message(chatId,result==='connected'?'Telegram connected. You will receive new invoices, order updates and QC photos. Use /stop at any time to disconnect.':result==='disconnected'?'Telegram notifications disconnected.':result==='chat_in_use'?'This chat is connected to another account. Use /stop first.':result==='already_connected'?'Disconnect from your private dashboard before linking another chat.':'This link is invalid or expired. Open your private dashboard to connect again.');
}
export async function telegramInvoiceStatus(prisma:PrismaService,organizationId:string,userId:string,id:string){
  const member=await prisma.organizationMember.findUnique({where:{organizationId_userId:{organizationId,userId}},select:{role:true}});
  if(member?.role!=='OWNER'&&member?.role!=='ADMIN')throw new ForbiddenException();
  if(!telegramEnabled()||organizationId!==org())return {state:'not_configured',eligible:false};
  const invoice=await prisma.invoice.findFirst({where:{id,organizationId,vendorId:null},select:{status:true,total:true,amountPaid:true,customer:{select:{id:true,isActive:true,dropshipPortal:{select:{tokenHash:true}}}}}});
  if(!invoice)throw new NotFoundException();
  const c=invoice.customer;
  if(!c?.isActive||!c.dropshipPortal)return {state:'no_private_link',eligible:false};
  const binding=await prisma.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:c.id,action:B}}),b=meta(binding?.metadata);
  if(b.active!==true||b.portalHash!==c.dropshipPortal.tokenHash||typeof b.chatId!=='string'||!/^\d{1,16}$/.test(b.chatId))return {state:'not_connected',eligible:false};
  const log=await prisma.auditLog.findFirst({where:{organizationId,entityType:'invoice',entityId:id,action:D,metadata:{path:['eventKey'],equals:'invoice'}},orderBy:{createdAt:'desc'}});
  const data=meta(log?.metadata),state=typeof data.state==='string'?data.state:'not_sent';
  const eligible=!['DRAFT','VOID','CANCELLED','PAID'].includes(invoice.status)&&Number(invoice.total)>Number(invoice.amountPaid)&&['not_sent','rejected','skipped'].includes(state);
  return {state,eligible,...(typeof data.errorCode==='number'?{errorCode:data.errorCode}:{})};
}
export async function sendTelegramInvoiceManually(prisma:PrismaService,organizationId:string,userId:string,id:string){
  const status=await telegramInvoiceStatus(prisma,organizationId,userId,id);
  if(!status.eligible)return status;
  await notifyTelegramInvoice(prisma,organizationId,id,'invoice',true);
  return telegramInvoiceStatus(prisma,organizationId,userId,id);
}
type Event='invoice'|'warehouse'|'qc'|'shipped_local'|'shipped_international'|'paid';
export async function notifyTelegramInvoice(prisma:PrismaService,organizationId:string,invoiceId:string,event:Event,manual=false){
  if(!telegramEnabled()||organizationId!==org())return;
  try{
    const claimed=await prisma.$transaction(async tx=>{
      await tx.$queryRawUnsafe(lockSql,organizationId+':telegram-invoice:'+invoiceId);
      const inv=await tx.invoice.findFirst({where:{id:invoiceId,organizationId,vendorId:null},select:{number:true,status:true,total:true,amountPaid:true,currency:true,fulfillmentStatus:true,qcApprovalState:true,qcApprovalRevision:true,customer:{select:{id:true,isActive:true,dropshipPortal:{select:{tokenHash:true}}}},qcPhotos:{select:{id:true},orderBy:{position:'asc'},take:25}}});
      const c=inv?.customer,portalHash=c?.dropshipPortal?.tokenHash;
      if(!inv||!c?.isActive||!portalHash||['DRAFT','VOID','CANCELLED'].includes(inv.status))return null;
      const binding=await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:c.id,action:B}}),b=meta(binding?.metadata);
      if(!binding||b.active!==true||b.portalHash!==portalHash||typeof b.chatId!=='string'||!/^\d{1,16}$/.test(b.chatId))return null;
      const balance=Math.round((Number(inv.total)-Number(inv.amountPaid))*100)/100;
      if(!Number.isFinite(balance)||event==='invoice'&&balance<=0||event!=='invoice'&&(inv.status!=='PAID'||balance>0))return null;
      if(event==='warehouse'&&fulfillmentRank(inv.fulfillmentStatus)<fulfillmentRank('WAREHOUSE_RECEIVED'))return null;
      if(event==='qc'&&(inv.fulfillmentStatus!=='QC_COMPLETED'||!inv.qcPhotos.length))return null;
      if(event==='shipped_local'&&inv.fulfillmentStatus!=='SHIPPED_TO_CHINA_CENTER')return null;
      if(event==='shipped_international'&&inv.fulfillmentStatus!=='SHIPPED_INTERNATIONAL')return null;
      const eventKey=event==='qc'?'qc:'+hash(inv.qcPhotos.map(p=>p.id).join(',')+':'+(inv.qcApprovalRevision||'')):event;
      const where={organizationId,entityType:'invoice',entityId:invoiceId,action:D};
      const previous=await tx.auditLog.findFirst({where:{...where,metadata:{path:['eventKey'],equals:eventKey}}});
      if(previous&&(!manual||!['rejected','skipped'].includes(String(meta(previous.metadata).state))))return null;
      const log=previous?await tx.auditLog.update({where:{id:previous.id},data:{metadata:{state:'pending',eventKey}}}):await tx.auditLog.create({data:{...where,metadata:{state:'pending',eventKey}}});
      return {inv,portalHash,customerId:c.id,chatId:b.chatId,bindingId:binding.id,logId:log.id,eventKey,balance};
    });
    if(!claimed)return;
    let state='unknown',photosSent=0,errorCode:number|undefined,attempted=false;
    const {inv,chatId,portalHash}=claimed;
    const dashboard='https://sourcing.center/c/'+shortCodeForHash(portalHash),suffix=encodeURIComponent(inv.number);
    const current=async()=>{
      const binding=await prisma.auditLog.findUnique({where:{id:claimed.bindingId},select:{metadata:true}}),b=meta(binding?.metadata);
      if(b.active!==true||b.chatId!==chatId||b.portalHash!==portalHash)return false;
      const latest=await prisma.invoice.findFirst({where:{id:invoiceId,organizationId,customerId:claimed.customerId,vendorId:null,status:{notIn:['DRAFT','VOID','CANCELLED']},customer:{isActive:true,dropshipPortal:{tokenHash:portalHash}}},select:{status:true,total:true,amountPaid:true,fulfillmentStatus:true,qcApprovalRevision:true}});
      if(!latest)return false;
      const balance=Math.round((Number(latest.total)-Number(latest.amountPaid))*100)/100;
      if(event==='invoice')return latest.status!=='PAID'&&balance===claimed.balance&&balance>0;
      if(latest.status!=='PAID'||balance>0)return false;
      if(event==='qc')return latest.fulfillmentStatus==='QC_COMPLETED'&&latest.qcApprovalRevision===inv.qcApprovalRevision;
      if(event==='shipped_local')return latest.fulfillmentStatus==='SHIPPED_TO_CHINA_CENTER';
      if(event==='shipped_international')return latest.fulfillmentStatus==='SHIPPED_INTERNATIONAL';
      if(event==='warehouse')return fulfillmentRank(latest.fulfillmentStatus)>=fulfillmentRank('WAREHOUSE_RECEIVED');
      return true;
    };
    try{
      if(!await current())throw Error('state_changed');
      const text=event==='invoice'?'Your invoice is ready.\nInvoice: '+inv.number+'\nAmount due: '+inv.currency+' '+claimed.balance.toFixed(2):event==='paid'?'Payment recorded for invoice '+inv.number+'.':event==='warehouse'?'Your products arrived at our warehouse.\nInvoice: '+inv.number:event==='shipped_local'?'Your order has shipped to our China center.\nInvoice: '+inv.number:event==='shipped_international'?'Your order has shipped internationally.\nInvoice: '+inv.number:'Quality check completed.\nInvoice: '+inv.number+'\n'+inv.qcPhotos.length+' QC photos available.'+(inv.qcApprovalState==='PENDING'?'\nPlease review and approve in your dashboard.':'');
      const buttons=[[{text:'Open dashboard',url:dashboard}]];
      if(event==='invoice'){
        const pay=[{text:'Pay with Wise',url:dashboard+'?payWise='+suffix}];
        if(['USD','AED','EUR','USDT'].includes(inv.currency))pay.push({text:'Pay with KEM',url:dashboard+'?payKem='+suffix});
        buttons.push(pay,[{text:'Download invoice',url:dashboard+'?invoice='+suffix}]);
      }
      attempted=true;
      await message(chatId,'Sourcing Center\n\n'+text,buttons);
      if(event==='qc'){
        const ids=inv.qcPhotos.map(p=>p.id);
        for(let offset=0;offset<ids.length;offset+=10){
          if(!await current())throw Error();
          const batch=ids.slice(offset,offset+10);
          const rows=await prisma.invoiceQcPhoto.findMany({where:{id:{in:batch},invoiceId,invoice:{organizationId,customerId:claimed.customerId,status:'PAID',fulfillmentStatus:'QC_COMPLETED',qcApprovalRevision:inv.qcApprovalRevision,customer:{isActive:true,dropshipPortal:{tokenHash:portalHash}}}},select:{dataUrl:true},orderBy:{position:'asc'}});
          if(rows.length!==batch.length)throw Error();
          const form=new FormData();form.set('chat_id',chatId);form.set('protect_content','true');
          const media=rows.map((p,i)=>{
            if(p.dataUrl.length>550000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(p.dataUrl))throw Error();
            const bytes=Buffer.from(p.dataUrl.split(',')[1],'base64'),file=rows.length===1?'photo':'photo'+i;
            form.set(file,new Blob([new Uint8Array(bytes)],{type:'image/jpeg'}),file+'.jpg');return {type:'photo',media:'attach://'+file};
          });
          if(media.length===1)await telegram('sendPhoto',form);else{form.set('media',JSON.stringify(media));await telegram('sendMediaGroup',form);}
          photosSent+=media.length;
        }
      }
      state='accepted';
    }catch(error){state=!attempted?'skipped':photosSent?'partial_or_unknown':event==='invoice'&&error instanceof TelegramRejected?'rejected':'unknown';if(error instanceof TelegramRejected)errorCode=error.code;}
    await prisma.auditLog.update({where:{id:claimed.logId},data:{metadata:{state,eventKey:claimed.eventKey,photosSent,...(errorCode===undefined?{}:{errorCode})}}});
  }catch{console.warn('Telegram invoice notification not confirmed. Invoice data unchanged.');}
}


/** Notify only an opted-in customer after a committed upward tier transition. */
export async function notifyTelegramTierUpgrade(prisma:PrismaService,organizationId:string,customerId:string,from:CustomerTier,to:CustomerTier,eventKey:string){
  if(!telegramEnabled()||organizationId!==org()||CUSTOMER_TIERS.indexOf(to)<=CUSTOMER_TIERS.indexOf(from))return;
  const action='customer.telegram_tier_upgrade';
  try{
    const claimed=await prisma.$transaction(async tx=>{
      await tx.$queryRawUnsafe(lockSql,organizationId+':telegram-tier:'+customerId);
      const customer=await tx.customer.findFirst({where:{id:customerId,organizationId,isActive:true},select:{customFields:true,dropshipPortal:{select:{tokenHash:true}}}});
      const portalHash=customer?.dropshipPortal?.tokenHash;
      if(!customer||!portalHash||customerTierFromFields(customer.customFields)!==to)return null;
      const binding=await tx.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:customerId,action:B}});
      const b=meta(binding?.metadata);
      if(!binding||b.active!==true||b.portalHash!==portalHash||typeof b.chatId!=='string'||!/^\d{1,16}$/.test(b.chatId))return null;
      const where={organizationId,entityType:'customer',entityId:customerId,action};
      if(await tx.auditLog.findFirst({where:{...where,metadata:{path:['eventKey'],equals:eventKey}}}))return null;
      const log=await tx.auditLog.create({data:{...where,metadata:{eventKey,from,to,state:'pending'}}});
      return {logId:log.id,bindingId:binding.id,chatId:b.chatId,portalHash};
    });
    if(!claimed)return;
    let state='skipped';
    try{
      const binding=await prisma.auditLog.findUnique({where:{id:claimed.bindingId},select:{metadata:true}}),b=meta(binding?.metadata);
      const customer=await prisma.customer.findFirst({where:{id:customerId,organizationId,isActive:true,dropshipPortal:{tokenHash:claimed.portalHash}},select:{customFields:true}});
      if(b.active===true&&b.chatId===claimed.chatId&&b.portalHash===claimed.portalHash&&customer&&customerTierFromFields(customer.customFields)===to){
        state='unknown';
        await message(claimed.chatId,'Sourcing Center\n\nCongratulations! Your membership has been upgraded from '+CUSTOMER_TIER_LABELS[from]+' to '+CUSTOMER_TIER_LABELS[to]+'. Thank you for being a valued member.',[[{text:'View membership',url:'https://sourcing.center/c/'+shortCodeForHash(claimed.portalHash)}]]);
        state='accepted';
      }
    }catch(error){if(error instanceof TelegramRejected)state='rejected';}
    await prisma.auditLog.update({where:{id:claimed.logId},data:{metadata:{eventKey,from,to,state}}});
  }catch{console.warn('Telegram membership notification not confirmed. Customer data unchanged.');}
}
