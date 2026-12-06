import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {randomBytes} from 'node:crypto';
import {PrismaService} from '../prisma/prisma.service';
import {RedisService} from '../redis/redis.service';
import {membershipPhoneDigest} from '../customers/whatsapp-membership';
import {digest,seal,open,meetingStart,validMeetUrl} from './google-calendar-crypto';
const callback='https://soloflow.practicalthings.store/api/v1/google-calendar/callback';
const scope='https://www.googleapis.com/auth/calendar.events.owned';
const key=(organizationId:string,userId:string)=>({organizationId_userId:{organizationId,userId}});
const context=(org:string,user:string)=>JSON.stringify([org,user]);
type State={org:string;user:string;customer:string;verifier:string;proof:string};
type Event={id?:string;hangoutLink?:string;conferenceData?:{createRequest?:{status?:{statusCode?:string}};entryPoints?:{entryPointType:string;uri:string}[]}};
@Injectable()
export class GoogleCalendarService{
 constructor(private readonly prisma:PrismaService,private readonly redis:RedisService){}
 private config(){
  const id=process.env.GOOGLE_CLIENT_ID,secret=process.env.GOOGLE_CLIENT_SECRET,redirect=process.env.GOOGLE_REDIRECT_URI;
  if(!id||!secret||redirect!==callback)throw new ServiceUnavailableException('Google Calendar credentials or redirect URI are not configured.');
  return {id,secret,redirect};
 }
 private async admin(org:string,user:string){
  const member=await this.prisma.organizationMember.findUnique({where:key(org,user),select:{role:true,user:{select:{suspendedAt:true}}}});
  if(!member||member.user.suspendedAt||!['OWNER','ADMIN'].includes(member.role))throw new ForbiddenException('Only organization administrators can manage Google meetings.');
 }
 private async customer(org:string,id:string){
  const c=await this.prisma.customer.findFirst({where:{id,organizationId:org,isActive:true},select:{id:true,name:true}});
  if(!c)throw new NotFoundException('Active customer not found.');
  return c;
 }
 async status(org:string,user:string,id:string){
  await this.admin(org,user);await this.customer(org,id);
  let configured=true;try{this.config();}catch{configured=false;}
  const connected=!!(await this.prisma.googleCalendarConnection.findUnique({where:key(org,user),select:{userId:true}}));
  const meetings=await this.prisma.customerMeeting.findMany({where:{organizationId:org,customerId:id,hostUserId:user},orderBy:{startsAt:'desc'},take:50,select:{id:true,startsAt:true,endsAt:true,timeZone:true,status:true,meetUrl:true}});
  return {configured,connected,meetings:await Promise.all(meetings.map(async m=>({...m,whatsappStatus:await this.meetingWhatsAppStatus(org,m.id)})))};
 }
 async begin(org:string,user:string,id:string){
  await this.admin(org,user);await this.customer(org,id);const c=this.config();
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url'),proof=randomBytes(32).toString('base64url');
  const payload:State={org,user,customer:id,verifier,proof:digest(proof)};
  try{await this.redis.getClient().set('google-oauth:'+digest(state),JSON.stringify(payload),'EX',600,'NX');}catch{throw new ServiceUnavailableException('Google connection temporarily unavailable. Try again.');}
  const params=new URLSearchParams({client_id:c.id,redirect_uri:c.redirect,response_type:'code',scope,access_type:'offline',prompt:'consent',state,code_challenge:digest(verifier),code_challenge_method:'S256'});
  return {url:'https://accounts.google.com/o/oauth2/v2/auth?'+params,proof};
 }
 async finish(state:string,code:string,proof:string){
  if(!/^[A-Za-z0-9_-]{43}$/.test(state)||!code||code.length>4096||!proof)throw new BadRequestException('Invalid or expired Google connection. Start again in SoloFlow.');
  const redisKey='google-oauth:'+digest(state);
  const raw=await this.redis.getClient().get(redisKey);
  if(!raw)throw new BadRequestException('Google connection expired. Start again.');
  const p=JSON.parse(raw) as State;
  if(p.proof!==digest(proof))throw new ForbiddenException('Start the Google connection in this browser.');
  if(await this.redis.getClient().del(redisKey)!==1)throw new BadRequestException('Google connection already used.');
  await this.admin(p.org,p.user);await this.customer(p.org,p.customer);
  const c=this.config();
  const tokens=await this.token(new URLSearchParams({client_id:c.id,client_secret:c.secret,redirect_uri:c.redirect,code,code_verifier:p.verifier,grant_type:'authorization_code'}));
  if(!tokens.refresh_token||!tokens.scope?.split(' ').includes(scope))throw new BadRequestException('Google did not grant offline Calendar access. Reconnect and allow Calendar access.');
  const encryptedRefreshToken=seal(tokens.refresh_token,c.secret,context(p.org,p.user));
  await this.prisma.googleCalendarConnection.upsert({where:key(p.org,p.user),create:{organizationId:p.org,userId:p.user,encryptedRefreshToken},update:{encryptedRefreshToken}});
  return '/customers/'+encodeURIComponent(p.customer)+'?googleCalendar=connected';
 }
 private async token(params:URLSearchParams){
  const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:params,redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw new BadRequestException('Google authorization failed or expired. Connect Google Calendar again.');
  return await res.json() as {access_token?:string;refresh_token?:string;scope?:string};
 }
 private async access(org:string,user:string){
  const c=this.config(),connection=await this.prisma.googleCalendarConnection.findUnique({where:key(org,user)});
  if(!connection)throw new BadRequestException('Connect Google Calendar first.');
  let refresh:string;try{refresh=open(connection.encryptedRefreshToken,c.secret,context(org,user));}catch{throw new BadRequestException('Google connection must be renewed.');}
  const token=await this.token(new URLSearchParams({client_id:c.id,client_secret:c.secret,refresh_token:refresh,grant_type:'refresh_token'}));
  if(!token.access_token)throw new BadRequestException('Google did not issue an access token.');
  return token.access_token;
 }
 async disconnect(org:string,user:string){
  await this.admin(org,user);
  await this.prisma.googleCalendarConnection.deleteMany({where:{organizationId:org,userId:user}});
  return {connected:false};
 }
 async create(org:string,user:string,id:string,body:unknown){
  await this.admin(org,user);const customer=await this.customer(org,id);
  const b=body&&typeof body==='object'?body as Record<string,unknown>:{};
  if(typeof b.requestId!=='string'||!/^m[a-f0-9]{32}$/.test(b.requestId)||typeof b.localStart!=='string'||typeof b.timeZone!=='string'||typeof b.duration!=='number'||![15,30,45,60,90,120].includes(b.duration))throw new BadRequestException('Choose a valid date, time zone and duration.');
  let startsAt:Date;try{startsAt=meetingStart(b.localStart,b.timeZone);}catch(e){throw new BadRequestException(e instanceof Error?e.message:'Invalid meeting time');}
  if(startsAt.getTime()<Date.now()+60000)throw new BadRequestException('Choose a future meeting time.');
  const endsAt=new Date(startsAt.getTime()+b.duration*60000);
  const access=await this.access(org,user);
  const eventId=b.requestId;
  const row=await this.prisma.customerMeeting.upsert({where:{id:eventId},create:{id:eventId,organizationId:org,customerId:id,hostUserId:user,startsAt,endsAt,timeZone:b.timeZone},update:{}});
  if(row.organizationId!==org||row.customerId!==id||row.hostUserId!==user||row.startsAt.getTime()!==startsAt.getTime()||row.endsAt.getTime()!==endsAt.getTime()||row.timeZone!==b.timeZone)throw new ConflictException('Meeting request already used. Refresh the page.');
  if(b.notifyWhatsApp===true)await this.allowWhatsApp(org,user,eventId,id);
  if(row.meetUrl)return this.withWhatsApp(org,user,id,row);
  const base='https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const headers={Authorization:'Bearer '+access,'Content-Type':'application/json'};
  const res=await fetch(base+'?conferenceDataVersion=1&sendUpdates=none',{method:'POST',headers,body:JSON.stringify({id:eventId,summary:'Sourcing Center meeting — '+customer.name.slice(0,160),start:{dateTime:startsAt.toISOString(),timeZone:b.timeZone},end:{dateTime:endsAt.toISOString(),timeZone:b.timeZone},conferenceData:{createRequest:{requestId:eventId,conferenceSolutionKey:{type:'hangoutsMeet'}}},visibility:'private'}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(res.status===409)return this.readEvent(org,user,id,eventId,access);
  if(!res.ok)throw new BadRequestException('Google Calendar could not create this meeting. Reconnect or retry the same meeting.');
  return this.withWhatsApp(org,user,id,await this.saveEvent(eventId,await res.json() as Event));
 }

 private async meetingWhatsAppStatus(org:string,id:string){
  const audit=await this.prisma.auditLog.findFirst({where:{organizationId:org,entityType:'customer_meeting',entityId:id,action:'meeting.whatsapp_delivery'},orderBy:{createdAt:'desc'}});
  return (audit?.metadata as {state?:string}|null)?.state??'not_sent';
 }
 private async allowWhatsApp(org:string,user:string,meetingId:string,customerId:string){
  if(org!==process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID)throw new BadRequestException('WhatsApp is not configured for this organization.');
  const c=await this.prisma.customer.findFirst({where:{id:customerId,organizationId:org,isActive:true},select:{phone:true}});
  const phone=(c?.phone??'').replace(/[\s()-]/g,'');
  if(!/^\+[1-9]\d{6,14}$/.test(phone))throw new BadRequestException('Save a valid international customer phone before sending a WhatsApp notification.');
  await this.prisma.auditLog.create({data:{organizationId:org,userId:user,entityType:'customer_meeting',entityId:meetingId,action:'meeting.whatsapp_consent',metadata:{phoneDigest:membershipPhoneDigest(phone),customerId}}});
 }
 private async notifyWhatsApp(org:string,user:string,customerId:string,id:string){
  const url=process.env.WHATSAPP_WELCOME_API_URL,key=process.env.WHATSAPP_WELCOME_API_KEY;
  if(org!==process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID||!url||!key)return 'not_configured';
  const claim=await this.prisma.$transaction(async tx=>{
   await tx.$queryRaw` SELECT pg_advisory_xact_lock(hashtextextended(${org+':meeting-whatsapp:'+id},0))::text AS locked`;
   const m=await tx.customerMeeting.findFirst({where:{id,organizationId:org,customerId,hostUserId:user}});
   if(!m?.meetUrl||!validMeetUrl(m.meetUrl)||m.startsAt.getTime()<=Date.now())return {skip:'not_ready'} as const;
   const c=await tx.customer.findFirst({where:{id:customerId,organizationId:org,isActive:true},select:{phone:true,name:true}});
   const phone=(c?.phone??'').replace(/[\s()-]/g,'');
   if(!c||!/^\+[1-9]\d{6,14}$/.test(phone))return {skip:'missing_phone'} as const;
   const matches=await tx.$queryRaw<{id:string}[]>` SELECT id FROM customers WHERE "organizationId" = ${org} AND "isActive" AND regexp_replace(coalesce(phone,''),'[^0-9]','','g') IN (${phone.slice(1)},${'00'+phone.slice(1)}) LIMIT 2`;
   if(matches.length!==1||matches[0].id!==customerId)return {skip:'ambiguous_phone'} as const;
   const where={organizationId:org,entityType:'customer_meeting',entityId:id};
   const consent=await tx.auditLog.findFirst({where:{...where,action:'meeting.whatsapp_consent'},orderBy:{createdAt:'desc'}});
   if((consent?.metadata as {phoneDigest?:string}|null)?.phoneDigest!==membershipPhoneDigest(phone))return {skip:'consent_required'} as const;
   const previous=await tx.auditLog.findFirst({where:{...where,action:'meeting.whatsapp_delivery'},orderBy:{createdAt:'desc'}});
   const state=(previous?.metadata as {state?:string}|null)?.state;
   if(previous&&state&&!['template_not_ready','media_not_ready','rejected'].includes(state))return {skip:state} as const;
   const log=await tx.auditLog.create({data:{...where,userId:user,action:'meeting.whatsapp_delivery',metadata:{state:'pending'}}});
   return {logId:log.id,phone,name:c.name.replace(/\s+/g,' ').trim().slice(0,150)||'Customer',meeting:m} as const;
  });
  if('skip' in claim)return claim.skip;
  let state='unknown',messageId:string|undefined;
  try{
   const m=claim.meeting;
   const date=new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:m.timeZone}).format(m.startsAt);
   const time=new Intl.DateTimeFormat('en-GB',{hour:'numeric',minute:'2-digit',timeZone:m.timeZone,timeZoneName:'short'}).format(m.startsAt)+' ('+m.timeZone+')';
   const response=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(55000),body:JSON.stringify({type:'meeting_scheduled',to:claim.phone.slice(1),name:claim.name,date,time,meetUrl:m.meetUrl})});
   const data=await response.json() as {accepted?:boolean;message_id?:string;state?:string};
   if(response.ok&&data.accepted===true&&data.message_id){state='accepted';messageId=data.message_id.slice(0,250);}
   else if(response.status===409&&['template_not_ready','media_not_ready'].includes(data.state??''))state=data.state!;
   else if(response.status===422&&data.state==='rejected')state='rejected';
  }catch{/* Uncertain delivery must not be automatically retried. */}
  await this.prisma.auditLog.update({where:{id:claim.logId},data:{metadata:{state,...(messageId?{messageId}:{})}}});
  return state;
 }
 async sendWhatsApp(org:string,user:string,customerId:string,id:string,consent:unknown){
  await this.admin(org,user);await this.customer(org,customerId);
  if(consent!==true)throw new BadRequestException('Confirm the customer agreed to receive meeting details on WhatsApp.');
  const meeting=await this.prisma.customerMeeting.findFirst({where:{id,organizationId:org,customerId,hostUserId:user}});
  if(!meeting?.meetUrl||meeting.startsAt.getTime()<=Date.now())throw new BadRequestException('A future meeting with a valid Meet link is required.');
  await this.allowWhatsApp(org,user,id,customerId);
  return {whatsappStatus:await this.notifyWhatsApp(org,user,customerId,id)};
 }
 private async withWhatsApp<T extends {id:string;meetUrl:string|null}>(org:string,user:string,customerId:string,meeting:T){
  let whatsappStatus='not_sent';
  if(meeting.meetUrl){try{whatsappStatus=await this.notifyWhatsApp(org,user,customerId,meeting.id)??'not_sent';}catch{whatsappStatus='unknown';}}
  return {...meeting,whatsappStatus};
 }

 private async saveEvent(id:string,event:Event){
  if(event.id!==id)throw new ServiceUnavailableException('Google event response could not be verified.');
  const link=event.hangoutLink??event.conferenceData?.entryPoints?.find(e=>e.entryPointType==='video')?.uri;
  const status=validMeetUrl(link)?'READY':event.conferenceData?.createRequest?.status?.statusCode==='failure'?'FAILED':'PENDING';
  return this.prisma.customerMeeting.update({where:{id},data:{status,meetUrl:validMeetUrl(link)?link:null},select:{id:true,startsAt:true,endsAt:true,timeZone:true,status:true,meetUrl:true}});
 }
 async refresh(org:string,user:string,id:string,eventId:string){
  await this.admin(org,user);await this.customer(org,id);
  return this.readEvent(org,user,id,eventId,await this.access(org,user));
 }
 private async readEvent(org:string,user:string,id:string,eventId:string,access:string){
  const row=await this.prisma.customerMeeting.findFirst({where:{id:eventId,organizationId:org,customerId:id,hostUserId:user}});
  if(!row)throw new NotFoundException('Meeting not found.');
  const res=await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events/'+encodeURIComponent(eventId),{headers:{Authorization:'Bearer '+access},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw new BadRequestException('Google event could not be retrieved. Retry the original meeting request if creation failed.');
  return this.withWhatsApp(org,user,id,await this.saveEvent(eventId,await res.json() as Event));
 }
}
