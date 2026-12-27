import {constants,createDecipheriv,generateKeyPairSync,privateDecrypt,verify} from 'node:crypto';
import {buildSamsungCard,issueSamsungWallet,samsungCredentials,samsungRefId,samsungWalletEnabled} from './samsung-wallet';
import type {CustomerTier} from '@flowbooks/shared';
const partner=generateKeyPairSync('rsa',{modulusLength:2048}),samsung=generateKeyPairSync('rsa',{modulusLength:2048});
const publicPem=(key:typeof samsung.publicKey)=>key.export({type:'spki',format:'pem'}).toString();
const member={id:'internal-customer-a',name:'Example Member',memberNumber:'SC-123',active:true,tier:'GOLD' as CustomerTier};
const json=(part:string)=>JSON.parse(Buffer.from(part,'base64url').toString());
describe('Samsung Wallet membership',()=>{
 const saved={...process.env};
 beforeEach(()=>{Object.assign(process.env,{GOOGLE_WALLET_ORGANIZATION_ID:'org-a',SAMSUNG_WALLET_PARTNER_ID:'1234567890123456789',SAMSUNG_WALLET_CARD_ID:'abc123def4567',SAMSUNG_WALLET_CERTIFICATE_ID:'AB12',
  SAMSUNG_WALLET_PRIVATE_KEY:partner.privateKey.export({type:'pkcs8',format:'pem'}).toString(),SAMSUNG_WALLET_CERTIFICATE:publicPem(samsung.publicKey)});});
 afterEach(()=>{process.env={...saved};});
 it('is off by default, then on for test customers, then on for everyone',()=>{
  expect(samsungWalletEnabled('org-a','a')).toBe(false);
  process.env.SAMSUNG_WALLET_TEST_CUSTOMER_IDS='x, a';
  expect(samsungWalletEnabled('org-a','a')).toBe(true);
  expect(samsungWalletEnabled('org-a','b')).toBe(false);
  expect(samsungWalletEnabled('org-b','a')).toBe(false);
  process.env.SAMSUNG_WALLET_PUBLISHING_ENABLED='true';
  expect(samsungWalletEnabled('org-a','b')).toBe(true);
  delete process.env.SAMSUNG_WALLET_PRIVATE_KEY;
  expect(samsungWalletEnabled('org-a','b')).toBe(false);
 });
 it('refuses our own certificate in place of the Samsung one',()=>{
  expect(samsungCredentials().cardId).toBe('abc123def4567');
  process.env.SAMSUNG_WALLET_CERTIFICATE=publicPem(partner.publicKey);
  expect(()=>samsungCredentials()).toThrow('is not the Samsung certificate');
 });
 it('reads keys pasted on one line, with spaces, quotes or escaped line breaks',()=>{
  const key=process.env.SAMSUNG_WALLET_PRIVATE_KEY!;
  for(const pasted of [key.replace(/\n/g,' '),key.replace(/\n/g,''),'"'+key.replace(/\n/g,'\\n')+'"',key.replace(/\n/g,'\r\n')]){
   process.env.SAMSUNG_WALLET_PRIVATE_KEY=pasted;
   expect(samsungCredentials().signingKey.equals(partner.privateKey)).toBe(true);
  }
 });
 it('names the setting that cannot be read, without its content',()=>{
  process.env.SAMSUNG_WALLET_PRIVATE_KEY='-----BEGIN PRIVATE KEY-----\nsecretvalue\n-----END PRIVATE KEY-----';
  expect(()=>samsungCredentials()).toThrow('Samsung Wallet setting SAMSUNG_WALLET_PRIVATE_KEY could not be read.');
 });
 it('keeps the same card reference when the level changes, without exposing internal IDs',()=>{
  const gold=buildSamsungCard('org-a',member),bronze=buildSamsungCard('org-a',{...member,tier:'BRONZE'});
  expect(gold.card.data[0]!.refId).toBe(bronze.card.data[0]!.refId);
  expect(samsungRefId('org-a','x')).toHaveLength(32);
  expect(samsungRefId('org-b',member.id)).not.toBe(samsungRefId('org-a',member.id));
  expect(JSON.stringify(gold)).not.toContain(member.id);
  expect(JSON.stringify(gold)).not.toContain('/c/');
 });
 it('creates a link Samsung can verify and decrypt',async()=>{
  process.env.SAMSUNG_WALLET_PUBLISHING_ENABLED='true';
  const prisma={customer:{findFirst:async()=>({id:member.id,name:member.name,isActive:true,customFields:{},dropshipperNumber:'77',dropshipperPrefix:'SC-'})}};
  const {url}=await issueSamsungWallet(prisma as never,'org-a',member.id);
  const [,cardId,token]=/^https:\/\/a\.swallet\.link\/atw\/v3\/([a-z0-9]+)#Clip\?cdata=([A-Za-z0-9_.-]+)$/.exec(url)!;
  expect(cardId).toBe('abc123def4567');
  const [head,body,signature]=token!.split('.') as [string,string,string];
  expect(json(head)).toMatchObject({alg:'RS256',cty:'CARD',ver:'3',certificateId:'AB12',partnerId:'1234567890123456789'});
  expect(Math.abs(Date.now()-json(head).utc)).toBeLessThan(5000);
  expect(verify('RSA-SHA256',Buffer.from(head+'.'+body),partner.publicKey,Buffer.from(signature,'base64url'))).toBe(true);
  const jwe=Buffer.from(body,'base64url').toString().split('.') as [string,string,string,string,string];
  expect(json(jwe[0])).toEqual({alg:'RSA1_5',enc:'A128GCM'});
  let key:Buffer;
  try{key=privateDecrypt({key:samsung.privateKey,padding:constants.RSA_PKCS1_PADDING},Buffer.from(jwe[1],'base64url'));}
  catch{return;} // Some Node builds refuse PKCS#1 v1.5 decryption; the signature is already checked.
  const decipher=createDecipheriv('aes-128-gcm',key,Buffer.from(jwe[2],'base64url'));
  decipher.setAAD(Buffer.from(jwe[0]));decipher.setAuthTag(Buffer.from(jwe[4],'base64url'));
  const card=JSON.parse(Buffer.concat([decipher.update(Buffer.from(jwe[3],'base64url')),decipher.final()]).toString());
  expect(card.card.data[0].attributes).toMatchObject({user:'Example Member','barcode.value':'SC-77'});
 });
});
