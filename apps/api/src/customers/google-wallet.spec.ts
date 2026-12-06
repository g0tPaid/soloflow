import {generateKeyPairSync,verify} from 'node:crypto';
import {buildWalletPass, walletMemberId, walletObjectId, signWalletJwt, walletPublishingEnabled, walletDemo} from './google-wallet';
import type {CustomerTier} from '@flowbooks/shared';
const issuer='3388000000001234567';
const member={id:'internal-customer-a',name:'Example Member',memberNumber:'SC-123',active:true,tier:'BRONZE' as CustomerTier};
describe('Google Wallet membership',()=>{
 const saved={...process.env};
 afterEach(()=>{process.env={...saved};jest.restoreAllMocks();});
 it('preserves an opaque object ID when a membership is upgraded',()=>{
  const bronze=buildWalletPass(issuer,'org-a',member);
  const gold=buildWalletPass(issuer,'org-a',{...member,tier:'GOLD'});
  expect(bronze.id).toBe(gold.id);
  expect(bronze.classId).toBe(gold.classId);
  expect(bronze.hexBackgroundColor).not.toBe(gold.hexBackgroundColor);
  expect(gold.header.defaultValue.value).toBe('GOLD MEMBER');
  expect(JSON.stringify(gold)).not.toContain(member.id);
  expect(JSON.stringify(gold)).not.toContain('/c/');
  expect(walletObjectId(issuer,'org-b',member.id)).not.toBe(bronze.id);
  expect(walletObjectId(issuer,'org-a',member.id,true)).not.toBe(bronze.id);
  expect(walletMemberId('org-a',member.id)).toMatch(/^SC-[A-F0-9]{12}$/);
 });
 it('only references brand artwork when the deployment flag is enabled',()=>{
  delete process.env.GOOGLE_WALLET_ARTWORK_READY;
  expect(buildWalletPass(issuer,'org-a',member)).not.toHaveProperty('heroImage');
  process.env.GOOGLE_WALLET_ARTWORK_READY='true';
  for(const tier of ['BRONZE','SILVER','GOLD','PLATINUM'] as const){
   const pass=buildWalletPass(issuer,'org-a',{...member,tier});
   expect(pass.heroImage?.sourceUri.uri).toBe('https://sourcing.center/wallet-membership/'+tier.toLowerCase()+'.png');
   expect(pass.wideLogo?.sourceUri.uri).toBe('https://sourcing.center/wallet-membership/wordmark.png');
  }
 });
 it('does not publish by default and rejects another organization',()=>{
  process.env.GOOGLE_WALLET_ORGANIZATION_ID='org-a';
  delete process.env.GOOGLE_WALLET_PUBLISHING_ENABLED;
  expect(walletPublishingEnabled('org-a')).toBe(false);
  process.env.GOOGLE_WALLET_PUBLISHING_ENABLED='true';
  expect(walletPublishingEnabled('org-a')).toBe(true);
  expect(walletPublishingEnabled('org-b')).toBe(false);
 });
 it('signs RS256 JWTs verifiable with the corresponding public key',()=>{
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const key=privateKey.export({format:'pem',type:'pkcs8'}).toString();
  const claims={iss:'test@example.org',aud:'google',typ:'savetowallet'};
  const jwt=signWalletJwt(claims,key);
  const [head,payload,sig]=jwt.split('.');
  expect(JSON.parse(Buffer.from(payload,'base64url').toString())).toEqual(claims);
  expect(verify('RSA-SHA256',Buffer.from(head+'.'+payload),publicKey,Buffer.from(sig,'base64url'))).toBe(true);
 });
 it('uses synthetic data, authorized endpoints, and ID-only save claims',async()=>{
  process.env.GOOGLE_WALLET_ORGANIZATION_ID='org-a';
  process.env.GOOGLE_WALLET_ISSUER_ID=issuer;
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  process.env.GOOGLE_WALLET_CREDENTIALS_JSON=JSON.stringify({type:'service_account',client_email:'wallet@test-project.iam.gserviceaccount.com',private_key:privateKey.export({format:'pem',type:'pkcs8'}).toString()});
  const mock=jest.spyOn(global,'fetch').mockResolvedValueOnce(new Response(JSON.stringify({access_token:'mock-token'}),{status:200})).mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(new Response(null,{status:200})).mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(new Response(null,{status:200}));
  const r=await walletDemo('org-a','admin-a','SILVER');
  const jwt=r.url.split('/').pop()!;
  const claims=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString());
  expect(r.test).toBe(true);
  expect(claims.payload.genericObjects[0]).toEqual({id:walletObjectId(issuer,'org-a','demo:admin-a:SILVER',true)});
  const sent=JSON.parse(String(mock.mock.calls[4][1]?.body));
  expect(sent.textModulesData[0].body).toBe('Alex Morgan');
  expect(sent.id).toContain('.sc_demo_');
  expect(JSON.stringify(claims)).not.toContain('Alex Morgan');
  expect(JSON.stringify(claims)).not.toContain('mock-token');
  await expect(walletDemo('org-b','admin-a','SILVER')).rejects.toThrow('not configured');
  expect(mock).toHaveBeenCalledTimes(5);
 });
});
