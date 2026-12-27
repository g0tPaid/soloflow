import { constants, createCipheriv, createHash, createPrivateKey, createPublicKey, publicEncrypt, randomBytes, sign, type KeyObject } from 'node:crypto';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { CustomerTier } from '@flowbooks/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { walletMember, walletOrganization, type WalletMember } from './google-wallet';

const origin='https://sourcing.center';
const colors:Record<CustomerTier,{background:string;font:'dark'|'light'}>={
 BRONZE:{background:'#75462E',font:'light'},SILVER:{background:'#C7CBD0',font:'dark'},
 GOLD:{background:'#D1B16C',font:'dark'},PLATINUM:{background:'#25272B',font:'light'},
};
export type SamsungCredentials={partnerId:string;cardId:string;certificateId:string;signingKey:KeyObject;samsungKey:KeyObject};

/** On for everyone once Samsung approves the card; before that, only for the listed test customers. */
export function samsungWalletEnabled(org:string,customerId:string){
 if(!walletOrganization(org)||!process.env.SAMSUNG_WALLET_PRIVATE_KEY||!process.env.SAMSUNG_WALLET_CERTIFICATE)return false;
 if(process.env.SAMSUNG_WALLET_PUBLISHING_ENABLED==='true')return true;
 return (process.env.SAMSUNG_WALLET_TEST_CUSTOMER_IDS||'').split(',').map(id=>id.trim()).includes(customerId);
}
/** Rebuilds a PEM block whose line breaks or quotes were changed when it was pasted into a settings page. */
export function pem(value?:string){
 const match=/-----BEGIN ([A-Z ]+)-----([\s\S]+?)-----END \1-----/.exec((value||'').replace(/\\r|\\n/g,'\n'));
 if(!match)throw Error();
 const lines=match[2]!.replace(/\s+/g,'').match(/.{1,64}/g)||[];
 return '-----BEGIN '+match[1]+'-----\n'+lines.join('\n')+'\n-----END '+match[1]+'-----\n';
}
function readKey(name:string,read:(value:string)=>KeyObject){
 try{
  const key=read(pem(process.env[name]));
  if(key.asymmetricKeyType!=='rsa')throw Error();
  return key;
 }catch{throw new ServiceUnavailableException('Samsung Wallet setting '+name+' could not be read.');}
}
export function samsungCredentials():SamsungCredentials{
 const partnerId=process.env.SAMSUNG_WALLET_PARTNER_ID?.trim()||'',cardId=process.env.SAMSUNG_WALLET_CARD_ID?.trim()||'',certificateId=process.env.SAMSUNG_WALLET_CERTIFICATE_ID?.trim()||'';
 if(!/^\d{10,20}$/.test(partnerId)||!/^[a-z0-9]{8,32}$/i.test(cardId)||!/^[a-z0-9]{4,64}$/i.test(certificateId))throw new ServiceUnavailableException('Samsung Wallet IDs are not configured correctly.');
 const signingKey=readKey('SAMSUNG_WALLET_PRIVATE_KEY',createPrivateKey),samsungKey=readKey('SAMSUNG_WALLET_CERTIFICATE',createPublicKey);
 // Samsung emails two certificates. Ours would encrypt cards that only we can read.
 if(createPublicKey(signingKey).equals(samsungKey))throw new ServiceUnavailableException('Samsung Wallet setting SAMSUNG_WALLET_CERTIFICATE is not the Samsung certificate.');
 return {partnerId,cardId,certificateId,signingKey,samsungKey};
}
/** Stable per customer, so adding the card again updates it instead of creating a second one. */
export function samsungRefId(org:string,id:string){return 'sc'+createHash('sha256').update(JSON.stringify(['samsung',org,id])).digest('hex').slice(0,30);}
export function buildSamsungCard(org:string,member:WalletMember,now=Date.now()){
 const color=colors[member.tier];
 return {card:{type:'loyalty',subType:'others',data:[{refId:samsungRefId(org,member.id),createdAt:now,updatedAt:now,language:'en',attributes:{
  title:'Sourcing Center',providerName:'Seven Color Trading Co Ltd',
  user:Array.from(member.name.trim()).slice(0,32).join(''),level:member.tier,
  logoImage:origin+'/seven-color-badge.png',bgColor:color.background,fontColor:color.font,
  'barcode.value':member.memberNumber.slice(0,64),'barcode.serialType':'QRCODE','barcode.ptFormat':'QRCODESERIAL','barcode.ptSubFormat':'QR_CODE',
  appLinkLogo:origin+'/seven-color-badge.png',appLinkName:'Sourcing Center',appLinkData:origin,
 }}]}};
}
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');
/** Samsung "cdata": the card encrypted for Samsung (JWE), then signed by us (JWS). Valid for about 30 seconds. */
export function samsungCardToken(card:unknown,c:SamsungCredentials,now=Date.now()){
 const jweHeader=encode({alg:'RSA1_5',enc:'A128GCM'}),contentKey=randomBytes(16),iv=randomBytes(12);
 const cipher=createCipheriv('aes-128-gcm',contentKey,iv);
 cipher.setAAD(Buffer.from(jweHeader,'ascii'));
 const encrypted=Buffer.concat([cipher.update(JSON.stringify(card),'utf8'),cipher.final()]);
 const wrappedKey=publicEncrypt({key:c.samsungKey,padding:constants.RSA_PKCS1_PADDING},contentKey);
 const jwe=[jweHeader,...[wrappedKey,iv,encrypted,cipher.getAuthTag()].map(part=>part.toString('base64url'))].join('.');
 const input=encode({alg:'RS256',cty:'CARD',ver:'3',certificateId:c.certificateId,partnerId:c.partnerId,utc:now})+'.'+Buffer.from(jwe).toString('base64url');
 return input+'.'+sign('RSA-SHA256',Buffer.from(input),c.signingKey).toString('base64url');
}
export async function issueSamsungWallet(prisma:PrismaService,org:string,id:string){
 if(!samsungWalletEnabled(org,id))throw new ServiceUnavailableException('Samsung Wallet membership cards are not available yet.');
 const member=await walletMember(prisma,org,id);
 if(!member?.active)throw new BadRequestException('Active membership required.');
 const c=samsungCredentials();
 return {url:'https://a.swallet.link/atw/v3/'+c.cardId+'#Clip?cdata='+samsungCardToken(buildSamsungCard(org,member),c)};
}
