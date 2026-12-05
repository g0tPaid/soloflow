import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CUSTOMER_TIERS, customerTierFromFields, type CustomerTier } from '@flowbooks/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { shortCodeForHash } from './dropship-portal-token';

export const membershipEventAction='customer.membership_upgrade';
export const membershipConsentAction='customer.whatsapp_membership_consent';
const deliveryAction='customer.whatsapp_membership_upgrade';
export const membershipPhone=(value:unknown)=>typeof value==='string'?value.replace(/[\s()-]/g,''):'';
export const membershipPhoneDigest=(phone:string)=>createHash('sha256').update(phone).digest('hex');
const validPhone=(phone:string)=>/^\+[1-9]\d{6,14}$/.test(phone);
const configured=(organizationId:string)=>!!process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID&&organizationId===process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID;
const meta=(value:unknown)=>value&&typeof value==='object'?value as Record<string,unknown>:{};
const validUpgrade=(from:unknown,to:unknown)=>CUSTOMER_TIERS.includes(from as CustomerTier)&&CUSTOMER_TIERS.includes(to as CustomerTier)&&CUSTOMER_TIERS.indexOf(to as CustomerTier)>CUSTOMER_TIERS.indexOf(from as CustomerTier);

export async function authorizeMembershipWhatsApp(prisma:PrismaService,organizationId:string,userId:string){
  if(!configured(organizationId))throw new ForbiddenException('WhatsApp is not configured for this organization.');
  const member=await prisma.organizationMember.findUnique({where:{organizationId_userId:{organizationId,userId}},select:{role:true}});
  if(member?.role!=='OWNER'&&member?.role!=='ADMIN')throw new ForbiddenException('Only organization admins can manage membership WhatsApp notifications.');
}

export async function sendMembershipWhatsApp(prisma:PrismaService,organizationId:string,id:string,options:{eventKey?:string;userId?:string;consent?:unknown;expectedPhone?:unknown}){
  const manual=!!options.userId;
  if(manual){
    await authorizeMembershipWhatsApp(prisma,organizationId,options.userId!);
    if(options.consent!==true||typeof options.expectedPhone!=='string')throw new BadRequestException('Confirm the customer phone and membership WhatsApp opt-in.');
  }else if(!configured(organizationId))return {state:'not_configured'};
  const url=process.env.WHATSAPP_WELCOME_API_URL,key=process.env.WHATSAPP_WELCOME_API_KEY;
  if(!url||!key)return {state:'not_configured'};
  const claim=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId+':whatsapp-membership:'+id},0))::text AS locked`;
    const c=await tx.customer.findFirst({where:{id,organizationId,isActive:true},select:{name:true,phone:true,customFields:true,dropshipPortal:{select:{tokenHash:true}}}});
    if(!c)throw new NotFoundException('Active customer not found.');
    const phone=membershipPhone(c.phone),tier=customerTierFromFields(c.customFields),portalHash=c.dropshipPortal?.tokenHash;
    if(!validPhone(phone)||!portalHash)return {skip:'missing_phone_or_link'} as const;
    if(manual&&phone!==membershipPhone(options.expectedPhone))throw new BadRequestException('Customer phone changed. Refresh and confirm again.');
    const matches=await tx.$queryRaw<{id:string}[]>`SELECT id FROM customers WHERE "organizationId" = ${organizationId} AND "isActive" AND regexp_replace(coalesce(phone,''),'[^0-9]','','g') IN (${phone.slice(1)},${'00'+phone.slice(1)}) LIMIT 2`;
    if(matches.length!==1||matches[0].id!==id)return {skip:'ambiguous_phone'} as const;
    const eventWhere={organizationId,entityType:'customer',entityId:id};
    const event=await tx.auditLog.findFirst({where:{...eventWhere,action:membershipEventAction},orderBy:{createdAt:'desc'}})
      ?? (manual?await tx.auditLog.findFirst({where:{...eventWhere,action:'customer.telegram_tier_upgrade'},orderBy:{createdAt:'desc'}}):null);
    const data=meta(event?.metadata),eventKey=data.eventKey,from=data.from,to=data.to;
    if(typeof eventKey!=='string'||!validUpgrade(from,to)||to!==tier||(!manual&&eventKey!==options.eventKey))return {skip:'no_upgrade'} as const;
    const digest=membershipPhoneDigest(phone);
    const consentLog=await tx.auditLog.findFirst({where:{...eventWhere,action:membershipConsentAction},orderBy:{createdAt:'desc'}});
    const previousConsent=meta(consentLog?.metadata);
    if(manual&&(previousConsent.granted!==true||previousConsent.phoneDigest!==digest)){
      await tx.auditLog.create({data:{...eventWhere,action:membershipConsentAction,userId:options.userId,metadata:{phoneDigest:digest,granted:true}}});
    }else if(!manual&&(previousConsent.granted!==true||previousConsent.phoneDigest!==digest))return {skip:'consent_required'} as const;
    const where={...eventWhere,action:deliveryAction};
    const previous=await tx.auditLog.findFirst({where:{...where,metadata:{path:['eventKey'],equals:eventKey}},orderBy:{createdAt:'desc'}});
    const previousState=meta(previous?.metadata).state;
    if(previous&&(!manual||previousState==='pending'||previousState==='unknown'||(previousState==='accepted'&&Date.now()-previous.createdAt.getTime()<30000)))return {skip:'already_attempted'} as const;
    const log=await tx.auditLog.create({data:{...where,userId:options.userId,metadata:{eventKey,from:from as CustomerTier,to:tier,state:'pending',manual}}});
    return {logId:log.id,eventKey,from:from as CustomerTier,to:tier,phone,digest,portalHash,name:c.name.replace(/\s+/g,' ').trim().slice(0,150)||'Customer'} as const;
  });
  if('skip' in claim)return {state:claim.skip};
  let state='skipped',messageId:string|undefined;
  try{
    const customer=await prisma.customer.findFirst({where:{id,organizationId,isActive:true,dropshipPortal:{tokenHash:claim.portalHash}},select:{phone:true,customFields:true}});
    const consent=await prisma.auditLog.findFirst({where:{organizationId,entityType:'customer',entityId:id,action:membershipConsentAction},orderBy:{createdAt:'desc'}});
    const permission=meta(consent?.metadata);
    if(customer&&membershipPhone(customer.phone)===claim.phone&&customerTierFromFields(customer.customFields)===claim.to&&permission.granted===true&&permission.phoneDigest===claim.digest){
      state='unknown';
      const response=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(45000),body:JSON.stringify({type:'membership_upgrade',to:claim.phone.slice(1),name:claim.name,from:claim.from,tier:claim.to,code:shortCodeForHash(claim.portalHash)})});
      const data=await response.json() as {accepted?:boolean;message_id?:string;state?:string};
      if(response.ok&&data.accepted===true&&typeof data.message_id==='string'&&data.message_id){state='accepted';messageId=data.message_id.slice(0,250);}
      else if(response.status===409&&['template_not_ready','media_not_ready'].includes(data.state??''))state=data.state!;
      else if(response.status===422&&data.state==='rejected')state='rejected';
    }
  }catch{/* Uncertain delivery is never retried automatically. */}
  await prisma.auditLog.update({where:{id:claim.logId},data:{metadata:{eventKey:claim.eventKey,from:claim.from,to:claim.to,state,manual,...(messageId?{messageId}:{})}}});
  return {state};
}
