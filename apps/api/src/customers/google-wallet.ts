import { createHash, createPrivateKey, sign } from 'node:crypto';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { CUSTOMER_TIERS, customerTierFromFields, type CustomerTier } from '@flowbooks/shared';
import type { PrismaService } from '../prisma/prisma.service';

const origin='https://sourcing.center';
const api='https://walletobjects.googleapis.com/walletobjects/v1';
const tokenUrl='https://oauth2.googleapis.com/token';
const scope='https://www.googleapis.com/auth/wallet_object.issuer';
const colors:Record<CustomerTier,string>={BRONZE:'#75462E',SILVER:'#C7CBD0',GOLD:'#D1B16C',PLATINUM:'#25272B'};
type Credentials={issuer:string;email:string;key:string};
export type WalletMember={id:string;name:string;memberNumber:string;tier:CustomerTier;active:boolean};
export function walletOrganization(org:string){
 const configured=process.env.GOOGLE_WALLET_ORGANIZATION_ID||process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID;
 return !!configured&&org===configured;
}
export function walletPublishingEnabled(org:string){return walletOrganization(org)&&process.env.GOOGLE_WALLET_PUBLISHING_ENABLED==='true';}
function config():Credentials{
 try{
  const issuer=process.env.GOOGLE_WALLET_ISSUER_ID?.trim()||'';
  const json=JSON.parse(process.env.GOOGLE_WALLET_CREDENTIALS_JSON||'{}');
  if(!/^\d{10,30}$/.test(issuer)||json.type!=='service_account'||typeof json.client_email!=='string'||!/@[a-z0-9.-]+\.iam\.gserviceaccount\.com$/i.test(json.client_email)||typeof json.private_key!=='string')throw Error();
  const key=createPrivateKey(json.private_key);
  if(key.asymmetricKeyType!=='rsa')throw Error();
  return {issuer,email:json.client_email,key:json.private_key};
 }catch{throw new ServiceUnavailableException('Google Wallet credentials are not configured correctly.');}
}
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const localized=(value:string)=>({defaultValue:{language:'en-US',value}});
const picture=(uri:string,alt:string)=>({sourceUri:{uri},contentDescription:localized(alt)});
export function walletMemberId(org:string,id:string){return 'SC-'+digest(JSON.stringify([org,id])).slice(0,12).toUpperCase();}
export function walletObjectId(issuer:string,org:string,id:string,test=false){return issuer+'.sc_'+(test?'demo_':'member_')+digest(JSON.stringify([org,id])).slice(0,40);}
function classId(issuer:string,test:boolean){return issuer+(test?'.sc_membership_demo_v1':'.sc_membership_v1');}
export function buildWalletPass(issuer:string,org:string,member:WalletMember,test=false){
 const artwork=process.env.GOOGLE_WALLET_ARTWORK_READY==='true';
 return {id:walletObjectId(issuer,org,member.id,test),classId:classId(issuer,test),genericType:'GENERIC_LOYALTY_CARD',state:member.active?'ACTIVE':'INACTIVE',
  cardTitle:localized(test?'Sourcing Center · Demo':'Sourcing Center'),header:localized(member.tier+' MEMBER'),subheader:localized('Membership'),
  hexBackgroundColor:colors[member.tier],
  logo:picture(origin+'/seven-color-mark-clear.png','Sourcing Center logo'),
  ...(artwork?{wideLogo:picture(origin+'/wallet-membership/wordmark.png','sourcing.center by Seven Color Trading Co Ltd'),heroImage:picture(origin+'/wallet-membership/'+member.tier.toLowerCase()+'.png',member.tier+' membership pattern')}:{}),
  textModulesData:[{id:'member_name',header:'MEMBER NAME',body:member.name.trim().slice(0,150)},{id:'member_number',header:'MEMBER ID',body:member.memberNumber.slice(0,100)}],
  linksModuleData:{uris:[{id:'website',uri:origin,description:'Sourcing Center'}]}};
}
export function signWalletJwt(claims:Record<string,unknown>,key:string){
 const head=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url');
 const body=Buffer.from(JSON.stringify(claims)).toString('base64url');
 const input=head+'.'+body;
 return input+'.'+sign('RSA-SHA256',Buffer.from(input),key).toString('base64url');
}
async function access(c:Credentials){
 const iat=Math.floor(Date.now()/1000);
 const assertion=signWalletJwt({iss:c.email,scope,aud:tokenUrl,iat,exp:iat+600},c.key);
 const response=await fetch(tokenUrl,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),redirect:'error',signal:AbortSignal.timeout(10000)});
 const data=await response.json() as {access_token?:string};
 if(!response.ok||!data.access_token)throw new ServiceUnavailableException('Google Wallet authorization failed (HTTP '+response.status+').');
 return data.access_token;
}
async function request(token:string,path:string,method='GET',body?:unknown){
 return fetch(api+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
}
async function ensureClass(token:string,id:string){
 const path='/genericClass/'+encodeURIComponent(id);
 const found=await request(token,path);
 if(found.ok)return;
 if(found.status!==404)throw new ServiceUnavailableException('Google Wallet class lookup failed (HTTP '+found.status+').');
 const created=await request(token,'/genericClass','POST',{id,multipleDevicesAndHoldersAllowedStatus:'ONE_USER_ALL_DEVICES',classTemplateInfo:{cardTemplateOverride:{cardRowTemplateInfos:[{twoItems:{startItem:{firstValue:{fields:[{fieldPath:"object.textModulesData['member_name']"}]}},endItem:{firstValue:{fields:[{fieldPath:"object.textModulesData['member_number']"}]}}}}]}}});
 if(!created.ok&&created.status!==409)throw new ServiceUnavailableException('Google Wallet class creation failed (HTTP '+created.status+').');
}
async function upsert(token:string,pass:ReturnType<typeof buildWalletPass>,existingOnly=false){
 const path='/genericObject/'+encodeURIComponent(pass.id);
 const found=await request(token,path);
 if(found.status===404){
  if(existingOnly)return false;
  const created=await request(token,'/genericObject','POST',pass);
  if(created.ok)return true;
  if(created.status!==409)throw new ServiceUnavailableException('Google Wallet pass creation failed (HTTP '+created.status+').');
 }else if(!found.ok)throw new ServiceUnavailableException('Google Wallet pass lookup failed (HTTP '+found.status+').');
 const {id: _id,classId: _classId,...updates}=pass;
 const updated=await request(token,path,'PATCH',updates);
 if(!updated.ok)throw new ServiceUnavailableException('Google Wallet update failed (HTTP '+updated.status+').');
 return true;
}
async function issue(org:string,member:WalletMember,test:boolean){
 const c=config(),token=await access(c);
 const pass=buildWalletPass(c.issuer,org,member,test);
 await ensureClass(token,pass.classId);
 await upsert(token,pass);
 const jwt=signWalletJwt({iss:c.email,aud:'google',typ:'savetowallet',iat:Math.floor(Date.now()/1000),origins:['sourcing.center','soloflow.practicalthings.store'],payload:{genericObjects:[{id:pass.id}]}},c.key);
 return {url:'https://pay.google.com/gp/v/save/'+jwt,test};
}
export async function walletDemo(org:string,user:string,tier:unknown){
 if(!walletOrganization(org))throw new BadRequestException('Google Wallet is not configured for this organization.');
 if(typeof tier!=='string'||!CUSTOMER_TIERS.includes(tier as CustomerTier))throw new BadRequestException('Choose a membership tier.');
 return issue(org,{id:'demo:'+user+':'+tier,name:'Alex Morgan',memberNumber:'SC-DEMO-'+tier,tier:tier as CustomerTier,active:true},true);
}
export async function walletMember(prisma:PrismaService,org:string,id:string){
 const customer=await prisma.customer.findFirst({where:{organizationId:org,id},select:{id:true,name:true,isActive:true,customFields:true,dropshipperNumber:true,dropshipperPrefix:true}});
 if(!customer)return null;
 return {id:customer.id,name:customer.name,memberNumber:customer.dropshipperNumber?((customer.dropshipperPrefix??'')+customer.dropshipperNumber):walletMemberId(org,customer.id),tier:customerTierFromFields(customer.customFields),active:customer.isActive};
}
export async function issueMemberWallet(prisma:PrismaService,org:string,id:string){
 if(!walletPublishingEnabled(org))throw new ServiceUnavailableException('Google Wallet membership cards are not available yet.');
 const member=await walletMember(prisma,org,id);
 if(!member?.active)throw new BadRequestException('Active membership required.');
 return issue(org,member,false);
}
// Never create passes or disclose credentials during customer edits. Sync only previously issued objects.
export async function syncMemberWallet(prisma:PrismaService,org:string,id:string){
 if(!walletPublishingEnabled(org))return;
 const member=await walletMember(prisma,org,id);
 if(!member)return;
 const c=config(),token=await access(c);
 await upsert(token,buildWalletPass(c.issuer,org,member),true);
}
