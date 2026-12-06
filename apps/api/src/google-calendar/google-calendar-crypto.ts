import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
export const digest=(value:string)=>createHash('sha256').update(value).digest('base64url');
const key=(secret:string)=>createHash('sha256').update('soloflow-google-calendar-v1\0'+secret).digest();
export function seal(value:string,secret:string,context:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(secret),iv);
 cipher.setAAD(Buffer.from(context));
 const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return [iv,cipher.getAuthTag(),encrypted].map(v=>v.toString('base64url')).join('.');
}
export function open(value:string,secret:string,context:string){
 const [iv,tag,encrypted]=value.split('.').map(v=>Buffer.from(v,'base64url'));
 const cipher=createDecipheriv('aes-256-gcm',key(secret),iv);
 cipher.setAAD(Buffer.from(context));cipher.setAuthTag(tag);
 return Buffer.concat([cipher.update(encrypted),cipher.final()]).toString('utf8');
}
export function meetingStart(local:string,zone:string):Date{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)||zone.length>80)throw Error('Invalid date or time zone');
 const target=new Date(local+'Z');
 if(!Number.isFinite(target.getTime())||target.toISOString().slice(0,16)!==local)throw Error('Invalid date');
 const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const matches:Date[]=[];
 for(let offset=-14*60;offset<=14*60;offset+=15){
  const d=new Date(target.getTime()+offset*60000);
  if(fmt.format(d).replace(' ','T')===local)matches.push(d);
 }
 if(matches.length!==1)throw Error('Choose an unambiguous local time (daylight saving transition)');
 return matches[0];
}
export function validMeetUrl(value:unknown):value is string{
 return typeof value==='string'&&/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(value);
}
