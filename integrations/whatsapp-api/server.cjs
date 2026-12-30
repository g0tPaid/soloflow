const { sendProjectMinutes } = require('./project-meeting-minutes.cjs');
const http=require('node:http'),crypto=require('node:crypto');const E=process.env;console.log('GATEWAY_BOOT build=menu-new-contacts-v1 menuFlag='+(E.WHATSAPP_SERVICE_MENU||'unset'));(async()=>{try{const q=new URLSearchParams({name:"soloflow_customer_welcome_v2",fields:"name,language,status,parameter_format,components",limit:"20"});const res=await fetch("https://graph.facebook.com/v25.0/"+E.WHATSAPP_WABA_ID+"/message_templates?"+q,{headers:{Authorization:"Bearer "+E.WHATSAPP_ACCESS_TOKEN},signal:AbortSignal.timeout(10000)});const j=await res.json();console.log("WELCOME_TEMPLATE_SCHEMA "+JSON.stringify({http:res.status,errorCode:j.error?.code,templates:j.data?.map(t=>({name:t.name,language:t.language,status:t.status,parameter_format:t.parameter_format,components:t.components?.map(c=>({type:c.type,format:c.format,placeholders:c.text?.match(/\{\{[^}]+\}\}/g),buttons:c.buttons?.map(b=>({type:b.type,placeholders:b.url?.match(/\{\{[^}]+\}\}/g),urlBase:b.url?.split("{{")[0]}))}))}))}));}catch(e){console.log("WELCOME_TEMPLATE_SCHEMA request failed");}})();
/* Customer-initiated service replies only. Never disclose an existing customer's
 * bearer dashboard link, balance or invoice in an unverified chat.
 * Bounded process-local state limits repeat replies; staff mode expires after 24h
 * or can be explicitly ended with MENU. A restart clears these caches. */
const menuEnabled=()=>E.WHATSAPP_SERVICE_MENU!=='false';
const seenMessages=new Map(),lastMenu=new Map(),staffMode=new Map(),newMenuSessions=new Map();
function claim(map,key,ttl,now=Date.now()){
  const expiry=map.get(key);
  if(expiry&&expiry>now)return false;
  for(const [k,v] of map){if(v<=now)map.delete(k);}
  if(map.size>=10000)map.delete(map.keys().next().value);
  map.set(key,now+ttl);return true;
}
const validWhatsAppRecipient=value=>typeof value==='string'&&(/^[1-9]\d{6,14}$/.test(value)||/^[A-Z]{2}\.[A-Za-z0-9]{1,128}$/.test(value));
const recipientFields=value=>/^[A-Z]{2}\./.test(value)?{recipient_type:'individual',recipient:value}:{to:value};
function serviceMessages(event,now=Date.now()){
  const list=[];
  for(const entry of Array.isArray(event.entry)?event.entry:[]){
    if(entry?.id!==E.WHATSAPP_WABA_ID)continue;
    for(const change of Array.isArray(entry.changes)?entry.changes:[]){
      const value=change?.value;
      if(change?.field!=='messages'||value?.metadata?.phone_number_id!==E.WHATSAPP_PHONE_NUMBER_ID)continue;
      for(const m of Array.isArray(value.messages)?value.messages:[]){
        const age=now/1000-Number(m?.timestamp);
        const to=validWhatsAppRecipient(m?.from)?m.from:validWhatsAppRecipient(m?.from_user_id)?m.from_user_id:undefined;
        if(!to||typeof m.id!=='string'||!m.id||m.id.length>250||!Number.isFinite(age)||age < -300||age>23*3600)continue;
        // Generic service replies require a signed inbound message and matching business phone, not a contact profile. Private onboarding keeps its stricter validation.
        const text=m.type==='text'&&typeof m.text?.body==='string'?m.text.body.trim().toLowerCase().replace(/[.!?]+$/,'').trim():'';
        const choice=m.type==='interactive'&&m.interactive?.type==='list_reply'?m.interactive.list_reply?.id:'';
        list.push({to,id:m.id,text,choice});
      }
    }
  }
  return list;
}
const menuRows=[
  {id:'sc_orders',title:'My Orders',description:'Invoices, tracking, QC and payments'},
  {id:'sc_quote',title:'Request a Quote',description:'Send a product link or photo'},
  {id:'sc_services',title:'Our Services',description:'Sourcing, dropshipping and OEM/ODM'},
  {id:'sc_team',title:'Talk to Our Team',description:'Continue with a staff member'}
];
const menuMessage={type:'interactive',interactive:{type:'list',body:{text:'Welcome to Sourcing Center! How can we help you today?'},action:{button:'Choose a service',sections:[{title:'Customer support',rows:menuRows}]}}};
const plain=text=>({type:'text',text:{body:text,preview_url:false}});
function serviceReply(m){
  const explicit=/^(menu|main menu|help|start|options|0)$/.test(m.text);
  if(explicit)staffMode.delete(m.to);
  else if((staffMode.get(m.to)||0)>Date.now())return null;
  let choice=m.choice;
  if(!choice){
    if(/^(1|my orders|orders|order status|track|tracking|track my shipment|invoice|invoices|my invoices|qc|qc photos|payment|payments|balance|my dashboard|dashboard|where is my order|how much do i owe)$/.test(m.text))choice='sc_orders';
    else if(/^(2|quote|quotation|request a quote|request quotation|price quote)$/.test(m.text))choice='sc_quote';
    else if(/^(3|services|our services|dropshipping|oem|odm|oem\/odm|sourcing)$/.test(m.text))choice='sc_services';
    else if(/^(4|agent|human|staff|team|talk to our team|talk to a human|talk to staff|stop|unsubscribe)$/.test(m.text))choice='sc_team';
  }
  if(choice==='sc_orders')return plain('Use the private Sourcing Center dashboard link you received to view your orders, invoices, payments, QC photos and shipment tracking. If you no longer have your link, ask our team to help verify your account.');
  if(choice==='sc_quote')return plain('Please send us a product link (1688, Taobao, Alibaba or another website), or a clear product photo, the quantity, specifications and destination country. Our sourcing team can review your request.');
  if(choice==='sc_services')return plain('Sourcing Center provides product sourcing, supplier coordination, quality checks, warehousing, international shipping, dropshipping and OEM/ODM assistance. Visit https://sourcing.center for details, or message us to speak with our team.');
  if(choice==='sc_team'){
    claim(staffMode,m.to,24*3600*1000);
    return plain('Please send your question here so our team can review it. A team member will assist you.');
  }
  if(explicit||/^(hi|hello|hey|good morning|good afternoon|good evening|salam|assalamu alaikum)$/.test(m.text)){
    if(explicit||claim(lastMenu,m.to,5*60*1000))return menuMessage;
  }
  return null;
}
async function sendServiceMessage(to,message){
  try{
    const response=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{
      method:'POST',headers:{Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify({messaging_product:'whatsapp',...recipientFields(to),...message}),signal:AbortSignal.timeout(5000)});
    if(!response.ok){
      const error=await response.json().catch(()=>({}));
      console.warn('Service reply rejected: HTTP '+response.status+' Meta code '+String(error.error?.code||'unknown'));
      // Only fall back after an explicit rejection, not an ambiguous timeout.
      if(message.type==='interactive' && response.status===400){
        return sendServiceMessage(to,plain('Welcome to Sourcing Center! Please reply with a number:\n1. My Orders\n2. Request a Quote\n3. Our Services\n4. Talk to Our Team'));
      }
    }else console.log('Service reply accepted: '+message.type);
    return response.ok;
  }catch{console.warn('Service reply not confirmed');return false;}
}

const warehouseTemplate='soloflow_warehouse_arrival_v1';
const warehouseImageTemplate='soloflow_warehouse_arrival_v2';
const warehouseImage='https://sourcing.center/whatsapp-media/warehouse.jpg';
const warehouseBody='Hello {{1}}, the products for invoice {{2}} have arrived at our warehouse. Open your dashboard to view your order status.';
async function warehouseSchema(auth){
  for(const name of [warehouseImageTemplate,warehouseTemplate]){
    const q=new URLSearchParams({name,fields:'name,language,status,category,components',limit:'20'});
    const res=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates?'+q,{headers:auth,signal:AbortSignal.timeout(5000)});
    const j=await res.json();
    console.log('WAREHOUSE_TEMPLATE_SCHEMA '+JSON.stringify({name,http:res.status,errorCode:j.error?.code,templates:Array.isArray(j.data)?j.data.map(t=>({name:t.name,status:t.status,language:t.language,category:t.category,components:t.components?.map(c=>({type:c.type,format:c.format,text:c.type==='BODY'?c.text:undefined,buttons:c.buttons?.map(b=>({type:b.type,text:b.text,url:b.url}))}))})):[]}));
    if(!res.ok)continue;
    for(const t of Array.isArray(j.data)?j.data:[]){
      if(t.name!==name||!['en','en_US','en_GB'].includes(t.language)||t.status!=='APPROVED'||t.category!=='UTILITY'||!Array.isArray(t.components))continue;
      const body=t.components.find(c=>c.type==='BODY'),header=t.components.find(c=>c.type==='HEADER'),buttons=t.components.find(c=>c.type==='BUTTONS');
      if(typeof body?.text!=='string'||body.text.replace(/\\s+/g,' ').trim()!==warehouseBody||buttons?.buttons?.length!==1||buttons.buttons[0].type!=='URL'||!['https://sourcing.center/c/{{1}}','https://sourcing.center/c/%7B%7B1%7D%7D{{1}}'].includes(buttons.buttons[0].url))continue;
      if(t.components.some(c=>!['BODY','HEADER','FOOTER','BUTTONS'].includes(c.type)))continue;
      if(header&&header.format!=='IMAGE')continue;
      if(name===warehouseImageTemplate&&!header)continue;
      return {name:t.name,language:t.language,image:header?.format==='IMAGE'};
    }
  }
  return null;
}
async function warehouseImageReady(){
  try{
    const r=await fetch(warehouseImage,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(3500)});
    return r.ok&&/^image\/jpeg(?:;|$)/i.test(r.headers.get('content-type')||'');
  }catch{return false;}
}
// Read-only startup check: never send a customer message to verify deployment.
(async()=>{
  try{
    if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_ACCESS_TOKEN)return;
    const schema=await warehouseSchema({Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN});
    console.log('WAREHOUSE_TEMPLATE_READY '+JSON.stringify({approved:!!schema,template:schema?.name,header:schema?(schema.image?'IMAGE':'NONE'):null,imageReady:await warehouseImageReady()}));
  }catch{console.warn('WAREHOUSE_TEMPLATE_READY check unavailable');}
})();
async function warehouseArrival(x,reply){
  if(!/^[1-9]\d{6,14}$/.test(x.to||'')||typeof x.name!=='string'||!x.name.trim()||x.name.length>150||typeof x.number!=='string'||!x.number.trim()||x.number.length>150||!/^[A-Za-z0-9_-]{22}$/.test(x.code||''))return reply(422,{state:'rejected'});
  if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_PHONE_NUMBER_ID||!E.WHATSAPP_ACCESS_TOKEN)return reply(409,{state:'template_not_ready'});
  const auth={Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN};
  let schema;
  try{
    schema=await warehouseSchema(auth);
    if(!schema||(schema.image&&!(await warehouseImageReady())))return reply(409,{state:'template_not_ready'});
  }catch{return reply(409,{state:'template_not_ready'});}
  const components=[
    ...(schema.image?[{type:'header',parameters:[{type:'image',image:{link:warehouseImage}}]}]:[]),
    {type:'body',parameters:[{type:'text',text:x.name},{type:'text',text:x.number}]},
    {type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:x.code}]}
  ];
  try{
    const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:x.to,type:'template',template:{name:schema.name,language:{code:schema.language},components}}),signal:AbortSignal.timeout(12000)});
    const j=await r.json();
    if(r.ok&&j.messages?.[0]?.id)return reply(200,{accepted:true,message_id:j.messages[0].id});
    if(r.status>=400&&r.status<500&&j.error)return reply(422,{state:'rejected'});
    return reply(502,{state:'unknown'});
  }catch{return reply(502,{state:'unknown'});}
}

const {membershipSchema,membershipMedia,membershipLabel,membershipTiers,membershipSampleBytes}=require('./membership-media.cjs');
async function membershipUpgrade(x,reply){
  if(!/^[1-9]\d{6,14}$/.test(x.to||'')||typeof x.name!=='string'||!x.name.trim()||x.name.length>150||!membershipTiers.includes(x.from)||!membershipTiers.includes(x.tier)||membershipTiers.indexOf(x.tier)<=membershipTiers.indexOf(x.from)||!/^[A-Za-z0-9_-]{22}$/.test(x.code||''))return reply(422,{state:'rejected'});
  if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_ACCESS_TOKEN||!E.WHATSAPP_PHONE_NUMBER_ID)return reply(409,{state:'template_not_ready'});
  const auth={Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN};
  let schema,media;
  try{schema=await membershipSchema(E,auth,x.from,x.tier);}catch{return reply(409,{state:'template_not_ready'});}
  if(!schema)return reply(409,{state:'template_not_ready'});
  if(schema.image){try{media=await membershipMedia(E,x.tier,schema,auth);}catch{return reply(409,{state:'media_not_ready'});}}
  const components=[...(media?[{type:'header',parameters:[{type:'image',image:media}]}]:[]),{type:'body',parameters:(schema.fixed?[x.name]:[x.name,membershipLabel(x.from),membershipLabel(x.tier)]).map(text=>({type:'text',text}))},{type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:x.code}]}];
  try{
    const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:x.to,type:'template',template:{name:schema.name,language:{code:schema.language},components}}),signal:AbortSignal.timeout(12000)});
    const j=await r.json();
    if(r.ok&&j.messages?.[0]?.id)return reply(200,{accepted:true,message_id:j.messages[0].id});
    if(r.status>=400&&r.status<500&&j.error)return reply(422,{state:'rejected'});
    return reply(502,{state:'unknown'});
  }catch{return reply(502,{state:'unknown'});}
}
// Read-only readiness checks; never send a live message during deployment.
(async()=>{if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_ACCESS_TOKEN)return;const auth={Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN};for(const [from,tier] of [['BRONZE','SILVER'],['SILVER','GOLD'],['GOLD','PLATINUM']]){try{const schema=await membershipSchema(E,auth,from,tier);let artwork=false;if(schema?.image){try{artwork=!!E['WHATSAPP_MEMBERSHIP_'+tier+'_IMAGE_URL']||!!(await membershipSampleBytes(schema));}catch{}}console.log('MEMBERSHIP_TEMPLATE_READY '+JSON.stringify({tier,approved:!!schema,artwork,source:artwork?(E['WHATSAPP_MEMBERSHIP_'+tier+'_IMAGE_URL']?'configured':'template_sample'):'unavailable'}));}catch{console.warn('MEMBERSHIP_TEMPLATE_READY check unavailable for '+tier);}}})();


const meetingTemplate='soloflow_meeting_scheduled_v1';
async function meetingSchema(auth){
  const q=new URLSearchParams({name:meetingTemplate,fields:'name,language,status,category,parameter_format,components',limit:'20'});
  const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates?'+q,{headers:auth,signal:AbortSignal.timeout(6000)});
  const j=await r.json();
  if(!r.ok||!Array.isArray(j.data))return null;
  for(const t of j.data){
    if(t.name!==meetingTemplate||!['en','en_US','en_GB'].includes(t.language)||t.status!=='APPROVED'||t.category!=='UTILITY'||(t.parameter_format&&t.parameter_format!=='POSITIONAL')||!Array.isArray(t.components))continue;
    const body=t.components.find(c=>c.type==='BODY'),header=t.components.find(c=>c.type==='HEADER'),buttons=t.components.find(c=>c.type==='BUTTONS')?.buttons;
    const content=typeof body?.text==='string'?body.text.replace(/[*_]/g,'').replace(/\s+/g,' ').trim():'';
    const vars=[...new Set(content.match(/\{\{\d+\}\}/g)||[])];
    if(!/\b(?:hello|hi)\s+\{\{1\}\}/i.test(content)||!/meeting/i.test(content)||!/\bdate\s*:\s*\{\{2\}\}/i.test(content)||!/\btime\s*:\s*\{\{3\}\}/i.test(content)||header?.format!=='IMAGE')continue;
    const fourth=/meeting\s*(?:type|mode)\s*:\s*\{\{4\}\}/i.test(content)?'type':/(?:meeting|join|google meet)\s*(?:link|url)\s*:\s*\{\{4\}\}/i.test(content)?'link':null;
    if(vars.join(',')!=='{{1}},{{2}},{{3}}'&&!(vars.join(',')==='{{1}},{{2}},{{3}},{{4}}'&&fourth))continue;
    if(t.components.some(c=>!['BODY','HEADER','FOOTER','BUTTONS'].includes(c.type)))continue;
    let button=false;
    if(buttons?.length){
      if(buttons.length!==1||buttons[0].type!=='URL'||buttons[0].url!=='https://meet.google.com/{{1}}')continue;
      button=true;
    }
    if(!button&&fourth!=='link'&&!(fourth==='type'&&vars.length===4))continue;
    return {name:t.name,language:t.language,fourth:vars.length===4?fourth:null,button,sampleUrl:header.example?.header_handle?.[0]};
  }
  console.warn('MEETING_TEMPLATE_SCHEMA_MISMATCH '+JSON.stringify(j.data.map(t=>({name:t.name,status:t.status,language:t.language,components:t.components?.map(c=>({type:c.type,format:c.format,text:c.type==='BODY'?c.text:undefined,buttons:c.buttons?.map(b=>({type:b.type,url:b.url})),hasSample:!!c.example?.header_handle?.[0]}))}))));
  return null;
}
async function meetingMedia(schema,auth){
  const {bytes,type}=await membershipSampleBytes(schema);
  const form=new FormData();
  form.append('messaging_product','whatsapp');form.append('type',type);
  form.append('file',new Blob([bytes],{type}),'meeting-scheduled'+(type==='image/png'?'.png':'.jpg'));
  const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/media',{method:'POST',headers:auth,body:form,signal:AbortSignal.timeout(12000)});
  const j=await r.json();
  if(!r.ok||typeof j.id!=='string'||!j.id)throw Error('Approved meeting image upload not confirmed');
  return {id:j.id};
}
async function meetingScheduled(x,reply){
  if(!/^[1-9]\d{6,14}$/.test(x.to||'')||![x.name,x.date,x.time].every(v=>typeof v==='string'&&v.trim()&&v.length<=150&&!/[\r\n\t]/.test(v))||typeof x.meetUrl!=='string'||!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(x.meetUrl))return reply(422,{state:'rejected'});
  if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_ACCESS_TOKEN||!E.WHATSAPP_PHONE_NUMBER_ID)return reply(409,{state:'template_not_ready'});
  const auth={Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN};
  let schema,media;
  try{schema=await meetingSchema(auth);}catch{return reply(409,{state:'template_not_ready'});}
  if(!schema)return reply(409,{state:'template_not_ready'});
  try{media=await meetingMedia(schema,auth);}catch{return reply(409,{state:'media_not_ready'});}
  const values=[x.name,x.date,x.time];
  if(schema.fourth)values.push(schema.fourth==='link'?x.meetUrl:('Online via Google Meet: '+x.meetUrl));
  const components=[{type:'header',parameters:[{type:'image',image:media}]},{type:'body',parameters:values.map(text=>({type:'text',text}))}];
  if(schema.button)components.push({type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:x.meetUrl.split('/').pop()}]});
  try{
    const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:x.to,type:'template',template:{name:schema.name,language:{code:schema.language},components}}),signal:AbortSignal.timeout(12000)});
    const j=await r.json();
    if(r.ok&&j.messages?.[0]?.id)return reply(200,{accepted:true,message_id:j.messages[0].id});
    if(r.status>=400&&r.status<500&&j.error)return reply(422,{state:'rejected'});
    return reply(502,{state:'unknown'});
  }catch{return reply(502,{state:'unknown'});}
}
// Read-only deployment check, never send a test message.
(async()=>{try{if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_ACCESS_TOKEN)return;const schema=await meetingSchema({Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN});let artwork=false;if(schema){try{artwork=!!(await membershipSampleBytes(schema));}catch{}}console.log('MEETING_TEMPLATE_READY '+JSON.stringify({approved:!!schema,artwork,button:schema?.button}));}catch{console.warn('MEETING_TEMPLATE_READY check unavailable');}})();

const qcTemplate='soloflow_qc_approval_v1';
const qcBody='Quality Check Completed 📦\n\nHello {{1}}, your products have completed our quality inspection.\n\nInvoice: {{2}}\nQC photos: {{3}} images\n\nPlease review and approve your order before shipment.';
async function qcApproval(x,reply){
  if(!/^[1-9]\d{6,14}$/.test(x.to||'')||typeof x.name!=='string'||!x.name.trim()||x.name.length>150||typeof x.number!=='string'||!x.number.trim()||x.number.length>150||!/^[A-Za-z0-9_-]{22}$/.test(x.code||'')||!/^[a-z0-9]{20,40}$/.test(x.actionId||'')||!Number.isInteger(x.count)||x.count<1||x.count>25)return reply(422,{state:'rejected'});
  const auth={Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN};let schema;
  try{
    const q=new URLSearchParams({name:qcTemplate,fields:'name,language,status,category,components',limit:'20'});
    const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates?'+q,{headers:auth,signal:AbortSignal.timeout(6000)});
    const j=await r.json();
    schema=r.ok&&Array.isArray(j.data)&&j.data.find(t=>{
      if(t.name!==qcTemplate||t.language!=='en'||t.status!=='APPROVED'||t.category!=='UTILITY'||!Array.isArray(t.components))return false;
      const body=t.components.find(c=>c.type==='BODY'),buttons=t.components.find(c=>c.type==='BUTTONS')?.buttons;
      return body?.text===qcBody&&!t.components.some(c=>c.type==='HEADER')&&buttons?.length===2&&buttons[0].type==='URL'&&buttons[0].url==='https://sourcing.center/c/{{1}}'&&buttons[0].text==='View QC photos'&&buttons[1].type==='QUICK_REPLY'&&buttons[1].text==='Approve shipment';
    });
    if(!schema)return reply(409,{state:'template_not_ready'});
  }catch{return reply(409,{state:'template_not_ready'});}
  try{
    const components=[{type:'body',parameters:[x.name,x.number,String(x.count)].map(text=>({type:'text',text}))},{type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:x.code}]},{type:'button',sub_type:'quick_reply',index:'1',parameters:[{type:'payload',payload:'qc:a:'+x.actionId}]}];
    const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:x.to,type:'template',template:{name:qcTemplate,language:{code:'en'},components}}),signal:AbortSignal.timeout(12000)});
    const j=await r.json();
    if(r.ok&&j.messages?.[0]?.id)return reply(200,{accepted:true,message_id:j.messages[0].id});
    if(r.status>=400&&r.status<500&&j.error)return reply(422,{state:'rejected'});
    return reply(502,{state:'unknown'});
  }catch{return reply(502,{state:'unknown'});}
}


const ndaTemplateName='soloflow_nda_signature_request_v1';
const ndaTemplateBody='Your Non-Disclosure Agreement is ready for signature.\n\nHello {{1}},\n\nTo protect your product ideas, designs and confidential information, we have prepared your NDA. Please review and sign the agreement using the secure link below.\n\nSourcing Center\nSeven Color Trading Co Ltd';
async function ndaLegacyTemplateSchema(auth,createIfMissing=true){
  const q=new URLSearchParams({name:ndaTemplateName,fields:'name,language,status,category,parameter_format,components',limit:'20'});
  const response=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates?'+q,{headers:auth,signal:AbortSignal.timeout(7000)});
  const result=await response.json();
  if(!response.ok||!Array.isArray(result.data))return {state:'template_not_ready'};
  const existing=result.data.find(t=>t.name===ndaTemplateName&&['en','en_US','en_GB'].includes(t.language));
  if(existing){
    if(existing.status!=='APPROVED')return {state:existing.status==='PENDING'?'template_pending':'template_not_ready'};
    const body=existing.components?.find(c=>c.type==='BODY');
    const buttons=existing.components?.find(c=>c.type==='BUTTONS')?.buttons;
    const normalized=typeof body?.text==='string'?body.text.replace(/\s+/g,' ').trim():'';
    const expected=ndaTemplateBody.replace(/\s+/g,' ').trim();
    const button=buttons?.length===1&&buttons[0].type==='URL'&&buttons[0].text==='Review & Sign NDA'&&buttons[0].url==='https://sourcing.center/c/{{1}}';
    if(normalized!==expected||!button||existing.category!=='UTILITY')return {state:'template_not_ready'};
    return {state:'ready',name:existing.name,language:existing.language};
  }
  if(!createIfMissing)return {state:'template_not_ready'};
  const samplePath='AbCdEfGhIjKlMnOpQrStUv/nda/'+('a'.repeat(43));
  const created=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates',{
    method:'POST',headers:{...auth,'Content-Type':'application/json'},
    body:JSON.stringify({
      name:ndaTemplateName,
      language:'en',
      category:'UTILITY',
      components:[
        {type:'BODY',text:ndaTemplateBody,example:{body_text:[['Customer']]}},
        {type:'BUTTONS',buttons:[{type:'URL',text:'Review & Sign NDA',url:'https://sourcing.center/c/{{1}}',example:[samplePath]}]}
      ]
    }),
    signal:AbortSignal.timeout(10000)
  });
  const createdResult=await created.json().catch(()=>({}));
  if(created.ok)return {state:'template_pending'};
  if(createdResult.error?.code===2388024||String(createdResult.error?.message||'').toLowerCase().includes('already exists'))return {state:'template_pending'};
  console.warn('NDA_TEMPLATE_CREATE_FAILED '+JSON.stringify({http:created.status,code:createdResult.error?.code,subcode:createdResult.error?.error_subcode}));
  return {state:'template_not_ready'};
}
const ndaImageTemplateName='soloflow_nda_signature_request_v2';
async function ndaTemplateSchema(auth,createIfMissing=true){
  const q=new URLSearchParams({name:ndaImageTemplateName,fields:'name,language,status,category,parameter_format,components',limit:'20'});
  const response=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates?'+q,{headers:auth,signal:AbortSignal.timeout(7000)});
  const result=await response.json();
  if(response.ok&&Array.isArray(result.data)){
    const existing=result.data.find(t=>t.name===ndaImageTemplateName&&['en','en_US','en_GB'].includes(t.language));
    if(existing?.status==='APPROVED'){
      const body=existing.components?.find(c=>c.type==='BODY');
      const header=existing.components?.find(c=>c.type==='HEADER');
      const buttons=existing.components?.find(c=>c.type==='BUTTONS')?.buttons;
      const normalized=typeof body?.text==='string'?body.text.replace(/\s+/g,' ').trim():'';
      const expected=ndaTemplateBody.replace(/\s+/g,' ').trim();
      const button=buttons?.length===1&&buttons[0].type==='URL'&&buttons[0].text==='Review & Sign NDA'&&buttons[0].url==='https://sourcing.center/c/{{1}}';
      if(normalized===expected&&button&&header?.format==='IMAGE'&&existing.category==='UTILITY'&&(!existing.parameter_format||existing.parameter_format==='POSITIONAL')){
        return {state:'ready',name:existing.name,language:existing.language,image:true,sampleUrl:header.example?.header_handle?.[0]};
      }
      return {state:'template_not_ready'};
    }
  }
  // Keep the existing approved text-only notification available while the image template is reviewed.
  return ndaLegacyTemplateSchema(auth,createIfMissing);
}
async function ndaImageMedia(schema,auth){
  const configured=E.WHATSAPP_NDA_IMAGE_URL;
  if(configured&&/^https:\/\//i.test(configured))return {link:configured};
  const {bytes,type}=await membershipSampleBytes(schema);
  const form=new FormData();
  form.append('messaging_product','whatsapp');form.append('type',type);
  form.append('file',new Blob([bytes],{type}),'nda-signature'+(type==='image/png'?'.png':'.jpg'));
  const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/media',{method:'POST',headers:auth,body:form,signal:AbortSignal.timeout(12000)});
  const j=await r.json();
  if(!r.ok||typeof j.id!=='string'||!j.id)throw Error('NDA header media upload not confirmed');
  return {id:j.id};
}
async function ndaSignatureRequest(x,reply){
  if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_PHONE_NUMBER_ID||!E.WHATSAPP_ACCESS_TOKEN)return reply(409,{state:'not_configured'});
  if(x.action!=='check'&&x.action!=='send')return reply(422,{state:'rejected'});
  if(x.action==='send'&&(!/^[1-9]\d{6,14}$/.test(x.to||'')||typeof x.name!=='string'||!x.name.trim()||x.name.length>150||/[\r\n\t]/.test(x.name)||typeof x.path!=='string'||!/^[A-Za-z0-9_-]{22}\/nda\/[A-Za-z0-9_-]{43}$/.test(x.path)))return reply(422,{state:'rejected'});
  const auth={Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN};
  let schema;
  try{schema=await ndaTemplateSchema(auth,true);}catch{return reply(409,{state:'template_not_ready'});}
  if(schema.state!=='ready')return reply(409,{state:schema.state});
  if(x.action==='check')return reply(200,{state:'ready'});
  let media;
  if(schema.image){try{media=await ndaImageMedia(schema,auth);}catch{return reply(409,{state:'media_not_ready'});}}
  const components=[
    ...(media?[{type:'header',parameters:[{type:'image',image:media}]}]:[]),
    {type:'body',parameters:[{type:'text',text:x.name.replace(/\s+/g,' ').trim()}]},
    {type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:x.path}]}
  ];
  try{
    const sent=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{
      method:'POST',headers:{...auth,'Content-Type':'application/json'},
      body:JSON.stringify({messaging_product:'whatsapp',to:x.to,type:'template',template:{name:schema.name,language:{code:schema.language},components},...(typeof x.callback==='string'&&/^nda:[a-z0-9]{20,40}:[a-f0-9]{32}$/.test(x.callback)?{biz_opaque_callback_data:x.callback}:{})}),
      signal:AbortSignal.timeout(12000)
    });
    const result=await sent.json();
    if(sent.ok&&result.messages?.[0]?.id)return reply(200,{accepted:true,message_id:result.messages[0].id});
    if(sent.status>=400&&sent.status<500&&result.error)return reply(422,{state:'rejected'});
    return reply(502,{state:'unknown'});
  }catch{return reply(502,{state:'unknown'});}
}

void sendProjectMinutes(E,{action:'check'},(_status,result)=>console.log('PROJECT_MEETING_MINUTES_TEMPLATE '+result.state)).catch(()=>console.warn('PROJECT_MEETING_MINUTES_TEMPLATE check unavailable'));

const eq=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&crypto.timingSafeEqual(x,y)};http.createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');const reply=(n,t)=>{res.writeHead(n,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(t))};try{if(u.pathname==='/health')return reply(200,{ok:true});if(u.pathname==='/webhook'&&req.method==='GET'){if(E.WHATSAPP_VERIFY_TOKEN&&u.searchParams.get('hub.mode')==='subscribe'&&eq(u.searchParams.get('hub.verify_token'),E.WHATSAPP_VERIFY_TOKEN)){res.writeHead(200,{'Content-Type':'text/plain'});return res.end(u.searchParams.get('hub.challenge')||'')}return reply(403,{error:'Forbidden'})}if(req.method!=='POST')return reply(404,{error:'Not found'});if(!['/webhook','/send'].includes(u.pathname))return reply(404,{error:'Not found'});const generalAuth=Boolean(E.INTERNAL_API_KEY&&eq(req.headers.authorization,'Bearer '+E.INTERNAL_API_KEY));const welcomeAuth=Boolean(E.SOLOFLOW_WELCOME_KEY&&eq(req.headers.authorization,'Bearer '+E.SOLOFLOW_WELCOME_KEY));if(u.pathname==='/send'&&!generalAuth&&!welcomeAuth)return reply(403,{error:'Forbidden'});let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>1048576)return reply(413,{error:'Too large'});chunks.push(c)}const body=Buffer.concat(chunks);if(u.pathname==='/webhook'){if(!E.META_APP_SECRET)return reply(503,{error:'Not configured'});const sig='sha256='+crypto.createHmac('sha256',E.META_APP_SECRET).update(body).digest('hex');if(!eq(req.headers['x-hub-signature-256'],sig))return reply(403,{error:'Forbidden'});const event=JSON.parse(body);if(event.object!=='whatsapp_business_account')return reply(400,{error:'Invalid event'});console.log('Verified WhatsApp webhook received');
if(E.SOLOFLOW_ONBOARDING_URL && E.SOLOFLOW_WELCOME_KEY){
  // The original Meta signature was verified above. Forward only receipts for our WABA and phone.
  const entries=Array.isArray(event.entry)?event.entry:[];
  const statuses=[];
  for(const entry of entries){
    if(entry?.id!==E.WHATSAPP_WABA_ID||!Array.isArray(entry.changes))continue;
    for(const change of entry.changes){
      if(change?.field!=='messages'||change.value?.metadata?.phone_number_id!==E.WHATSAPP_PHONE_NUMBER_ID||!Array.isArray(change.value?.statuses))continue;
      for(const status of change.value.statuses){
        if(typeof status?.id!=='string'||!['sent','delivered','read','failed'].includes(status.status))continue;
        statuses.push({id:status.id,status:status.status,timestamp:status.timestamp,callback:status.biz_opaque_callback_data,errorCode:status.errors?.[0]?.code,reason:status.errors?.[0]?.title});
      }
    }
  }
  if(statuses.length){
    const endpoint=new URL(E.SOLOFLOW_ONBOARDING_URL);
    if(endpoint.protocol!=='https:'||endpoint.hostname!=='api-production-acd5.up.railway.app'||endpoint.pathname!=='/api/v1/whatsapp/onboarding'||endpoint.search||endpoint.hash||endpoint.username||endpoint.password)return reply(503,{error:'Invalid receipt endpoint'});
    for(let i=0;i<statuses.length;i+=100){
      const result=await fetch(new URL('/api/v1/public-ndas/whatsapp-status',endpoint),{method:'POST',headers:{Authorization:'Bearer '+E.SOLOFLOW_WELCOME_KEY,'Content-Type':'application/json'},body:JSON.stringify({statuses:statuses.slice(i,i+100)}),redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!result.ok)return reply(503,{error:'Delivery receipt processing temporarily unavailable'});
    }
  }
  // Existing inbound-message forwarding stays separate.
  const relevant=entries.some(entry=>entry?.id===E.WHATSAPP_WABA_ID &&
    Array.isArray(entry.changes) && entry.changes.some(change=>change?.field==='messages' &&
      change.value?.metadata?.phone_number_id===E.WHATSAPP_PHONE_NUMBER_ID && Array.isArray(change.value?.messages) &&
      change.value.messages.length>0));
  console.log('MENU_DIAG relevant='+relevant);
  if(relevant){
    const endpoint=new URL(E.SOLOFLOW_ONBOARDING_URL);
    if(endpoint.protocol!=='https:' || endpoint.hostname!=='api-production-acd5.up.railway.app' || endpoint.pathname!=='/api/v1/whatsapp/onboarding' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password)
      return reply(503,{error:'Invalid onboarding endpoint'});
    const qcCandidate=entries.some(entry=>entry?.id===E.WHATSAPP_WABA_ID&&entry.changes?.some(change=>change.field==='messages'&&change.value?.metadata?.phone_number_id===E.WHATSAPP_PHONE_NUMBER_ID&&change.value.messages?.some(m=>typeof m.button?.payload==='string'&&m.button.payload.startsWith('qc:')||typeof m.interactive?.button_reply?.id==='string'&&m.interactive.button_reply.id.startsWith('qc:')||m.type==='text'&&m.context?.id)));
    if(qcCandidate){
      const qcUrl=new URL('/api/v1/whatsapp/qc',endpoint);
      const signature='sha256='+crypto.createHmac('sha256',E.SOLOFLOW_WELCOME_KEY).update('soloflow-qc-v1:').update(body).digest('hex');
      const qc=await fetch(qcUrl,{method:'POST',headers:{'Content-Type':'application/json','X-SoloFlow-QC-Signature':signature},body,redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!qc.ok)return reply(503,{error:'QC processing temporarily unavailable'});
      const result=await qc.json();
      for(const message of Array.isArray(result.replies)?result.replies:[]){if(typeof message.to==='string'&&/^[1-9]\d{6,14}$/.test(message.to)&&typeof message.text==='string'&&message.text.length<=1000)await sendServiceMessage(message.to,plain(message.text));}
    }
    const forwardSignature='sha256='+crypto.createHmac('sha256',E.SOLOFLOW_WELCOME_KEY).update('soloflow-onboarding-v1:').update(body).digest('hex');
    const upstream=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-SoloFlow-Onboarding-Signature':forwardSignature},body,redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!upstream.ok)return reply(503,{error:'Onboarding temporarily unavailable'});
    const result=await upstream.json();
    const paymentReplies=Array.isArray(result.paymentReplies)?result.paymentReplies:[];
    console.log('WhatsApp text replies prepared: '+paymentReplies.length);
    for(const message of paymentReplies){
      if(typeof message.id!=='string'||!message.id||!validWhatsAppRecipient(message.to)||
        typeof message.text!=='string'||message.text.length>1000)continue;
      if(claim(seenMessages,'mashreq:'+message.id,24*3600*1000)){
        await sendServiceMessage(message.to,plain(message.text));
      }
    }
    const welcomed=new Set();
    for(const customer of Array.isArray(result.replies)?result.replies:[]){
      if(!validWhatsAppRecipient(customer.to)||
        typeof customer.customerId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(customer.customerId)||
        typeof customer.url!=='string'||!/^https:\/\/sourcing\.center\/c\/[A-Za-z0-9_-]{22}$/.test(customer.url))continue;
      welcomed.add(customer.to);
      const name=typeof customer.name==='string'?customer.name.slice(0,150):'there';
      const text='Hello '+name+', your Sourcing Center account is ready!\n\n*Customer ID:* '+customer.customerId+'\n\nAccess your private dashboard below to view your orders and shipments.';
      try{
        const interactive={type:'cta_url',body:{text},action:{name:'cta_url',parameters:{display_text:'Open Dashboard',url:customer.url}}};
        const sendWelcome=withImage=>fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{
          method:'POST',headers:{Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN,'Content-Type':'application/json'},
          body:JSON.stringify({messaging_product:'whatsapp',...recipientFields(customer.to),type:'interactive',interactive:{...interactive,...(withImage?{header:{type:'image',image:{link:'https://sourcing.center/whatsapp-welcome.jpg'}}}:{})}}),signal:AbortSignal.timeout(5000)});
        let sent=await sendWelcome(true);
        // Fall back only after explicit validation rejection, never after an ambiguous timeout.
        if(sent.status===400){
          console.warn('Automatic welcome image rejected; using text-only welcome');
          sent=await sendWelcome(false);
        }
        if(!sent.ok)console.warn('Automatic welcome send rejected: HTTP '+sent.status);
        else console.log('Automatic welcome accepted');
      }catch{console.warn('Automatic welcome send not confirmed; staff follow-up required');}
    }
    console.log('MENU_DIAG before menu, enabled='+menuEnabled());
    if(menuEnabled()){
      const sentTo=new Set();
      const inbound=serviceMessages(event);
      console.log('Service menu evaluated: '+inbound.length+' eligible messages');
      for(const message of inbound){
        if(!claim(seenMessages,message.id,24*3600*1000)||sentTo.has(message.to))continue;
        let replyMessage;
        if(welcomed.has(message.to)){
          // Only an account created by this signed onboarding event can receive
          // the automatic menu. The database prevents repeat onboarding.
          claim(newMenuSessions,message.to,24*3600*1000);
          replyMessage=menuMessage;
        }else if((newMenuSessions.get(message.to)||0)>Date.now()){
          // Respond only to an explicit selection from the initial menu, not
          // greetings, MENU, or ordinary conversation. Close after one choice.
          const choice=menuRows.some(row=>row.id===message.choice)
            ? message.choice : /^[1-4]$/.test(message.text) ? menuRows[Number(message.text)-1].id : '';
          if(choice){
            newMenuSessions.delete(message.to);
            replyMessage=serviceReply({...message,choice,text:''});
          }
        }
        console.log('MENU_DIAG decision='+(replyMessage?replyMessage.type:'none'));
        if(replyMessage){sentTo.add(message.to);await sendServiceMessage(message.to,replyMessage);}
      }
    }
    console.log('MENU_DIAG after menu');
  }
}
return reply(200,{ok:true})}const x=JSON.parse(body);if(x.type==='project_meeting_minutes')return await sendProjectMinutes(E,x,reply);if(x.type==='meeting_scheduled'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await meetingScheduled(x,reply)}if(x.type==='qc_approval'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await qcApproval(x,reply)}if(x.type==='membership_upgrade'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await membershipUpgrade(x,reply)}if(x.type==='warehouse_arrival'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await warehouseArrival(x,reply)}if(x.type==='nda_signature_request'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await ndaSignatureRequest(x,reply)}if(!generalAuth&&(!welcomeAuth||x.type!=='template'||!['soloflow_customer_welcome','soloflow_customer_welcome_v2'].includes(x.name)))return reply(403,{error:'Forbidden'});if(typeof x.to!=='string'||!/^\d{7,15}$/.test(x.to))return reply(400,{error:'Invalid recipient'});let payload={messaging_product:'whatsapp',to:x.to};if(x.type==='text'&&typeof x.text==='string'&&x.text.length>0&&x.text.length<=4096){payload.type='text';payload.text={body:x.text}}else if(x.type==='template'&&typeof x.name==='string'&&/^[a-z0-9_]+$/.test(x.name)&&typeof x.language==='string'&&/^[a-z]{2,3}(_[A-Z]{2})?$/.test(x.language)){payload.type='template';payload.template={name:x.name,language:{code:x.language},...(Array.isArray(x.components)?{components:x.components}:{})}}else return reply(400,{error:'Invalid message'});if(!E.WHATSAPP_ACCESS_TOKEN||!E.WHATSAPP_PHONE_NUMBER_ID)return reply(503,{error:'Missing credentials'});const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{method:'POST',headers:{Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});const j=await r.json();if(!r.ok)return reply(502,{error:'Meta rejected request',code:j.error?.code,subcode:j.error?.error_subcode});return reply(200,{accepted:true,message_id:j.messages?.[0]?.id})}catch(e){return reply(400,{error:'Request failed'})}}).listen(Number(E.PORT||8080),'0.0.0.0');
