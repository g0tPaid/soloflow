'use strict';
// The template's approved example is the artwork source, not a generated substitute.
const membershipTiers=['BRONZE','SILVER','GOLD','PLATINUM'];
const membershipLabel=t=>t[0]+t.slice(1).toLowerCase();
function templateFor(from,tier){
  if(from==='BRONZE'&&tier==='SILVER')return {name:'soloflow_membership_silver_v1',fixed:true};
  if(tier==='GOLD'&&['BRONZE','SILVER'].includes(from))return {name:'soloflow_membership_upgrade_v1',fixed:false};
  if(from==='GOLD'&&tier==='PLATINUM')return {name:'soloflow_membership_platinum_v1',fixed:true};
  return null;
}
async function membershipSchema(E,auth,from,tier,fetcher=fetch){
  const expected=templateFor(from,tier);
  if(!expected)return null;
  const q=new URLSearchParams({name:expected.name,fields:'name,language,status,category,parameter_format,components',limit:'20'});
  const r=await fetcher('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates?'+q,{headers:auth,signal:AbortSignal.timeout(6000)});
  const j=await r.json();
  if(!r.ok||!Array.isArray(j.data)){console.warn('MEMBERSHIP_SCHEMA_LOOKUP '+JSON.stringify({tier,http:r.status,errorCode:j.error?.code}));return null;}
  for(const t of j.data){
    if(t.name!==expected.name||!['en','en_US','en_GB'].includes(t.language)||t.status!=='APPROVED'||(t.parameter_format&&t.parameter_format!=='POSITIONAL')||!Array.isArray(t.components))continue;
    const body=t.components.find(c=>c.type==='BODY'),header=t.components.find(c=>c.type==='HEADER'),buttons=t.components.find(c=>c.type==='BUTTONS')?.buttons;
    const text=typeof body?.text==='string'?body.text.replace(/[*_]/g,'').replace(/\s+/g,' '):'';
    const vars=[...new Set(text.match(/\{\{\d+\}\}/g)||[])];
    const bodyOk=expected.fixed?vars.join(',')==='{{1}}'&&text.toLowerCase().includes('from '+from.toLowerCase()+' to '+tier.toLowerCase()):vars.join(',')==='{{1}},{{2}},{{3}}'&&/from\s+\{\{2\}\}\s+to\s+\{\{3\}\}/i.test(text);
    if(!/congratulat/i.test(text)||!/membership/i.test(text)||!bodyOk||buttons?.length!==1||buttons[0].type!=='URL'||!['https://sourcing.center/c/{{1}}','https://sourcing.center/c/%7B%7B1%7D%7D{{1}}'].includes(buttons[0].url)||header?.format!=='IMAGE')continue;
    if(t.components.some(c=>!['BODY','HEADER','FOOTER','BUTTONS'].includes(c.type)))continue;
    return {name:t.name,language:t.language,image:true,fixed:expected.fixed,sampleUrl:header.example?.header_handle?.[0]};
  }
  console.warn('MEMBERSHIP_SCHEMA_MISMATCH '+JSON.stringify({tier,expected:expected.name,templates:j.data.map(t=>({name:t.name,status:t.status,language:t.language,parameterFormat:t.parameter_format,components:t.components?.map(c=>({type:c.type,format:c.format,variables:c.text?.match(/\{\{\d+\}\}/g),buttons:c.buttons?.map(b=>({type:b.type,urlMatches:['https://sourcing.center/c/{{1}}','https://sourcing.center/c/%7B%7B1%7D%7D{{1}}'].includes(b.url)})),hasSample:!!c.example?.header_handle?.[0]}))}))}));
  return null;
}
function safeSampleUrl(value){
  if(typeof value!=='string')return null;
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
    const host=u.hostname.toLowerCase();
    if(!(host==='scontent.whatsapp.net'||host.endsWith('.whatsapp.net')||host.endsWith('.fbcdn.net')))return null;
    return u.href;
  }catch{return null;}
}
async function membershipSampleBytes(schema,fetcher=fetch){
  const url=safeSampleUrl(schema.sampleUrl);
  if(!url)throw Error('Approved template sample image unavailable');
  // No bearer credentials are forwarded to CDN. No redirects or arbitrary URLs.
  const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
  const type=r.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const max=5*1024*1024;
  if(!r.ok||!['image/png','image/jpeg'].includes(type)||!r.body||Number(r.headers.get('content-length'))>max)throw Error('Approved sample image unavailable');
  const reader=r.body.getReader(),parts=[];let size=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error('Image too large');parts.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});}
  const bytes=Buffer.concat(parts);
  if(type==='image/png'&&!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid PNG');
  if(type==='image/jpeg'&&!bytes.subarray(0,3).equals(Buffer.from([255,216,255])))throw Error('Invalid JPEG');
  return {bytes,type};
}
async function membershipMedia(E,tier,schema,auth,fetcher=fetch){
  const configured=E['WHATSAPP_MEMBERSHIP_'+tier+'_IMAGE_URL'];
  if(configured&&/^https:\/\//i.test(configured))return {link:configured};
  const {bytes,type}=await membershipSampleBytes(schema,fetcher);
  const form=new FormData();
  form.append('messaging_product','whatsapp');form.append('type',type);
  form.append('file',new Blob([bytes],{type}),'membership-'+tier.toLowerCase()+(type==='image/png'?'.png':'.jpg'));
  const r=await fetcher('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/media',{method:'POST',headers:auth,body:form,signal:AbortSignal.timeout(12000)});
  const j=await r.json();
  if(!r.ok||typeof j.id!=='string'||!j.id)throw Error('Approved membership image upload not confirmed');
  return {id:j.id};
}
module.exports={membershipSchema,membershipMedia,membershipLabel,membershipTiers,membershipSampleBytes,templateFor,safeSampleUrl};
