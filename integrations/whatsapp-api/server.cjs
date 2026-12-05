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
function serviceMessages(event,now=Date.now()){
  const list=[];
  for(const entry of Array.isArray(event.entry)?event.entry:[]){
    if(entry?.id!==E.WHATSAPP_WABA_ID)continue;
    for(const change of Array.isArray(entry.changes)?entry.changes:[]){
      const value=change?.value;
      if(change?.field!=='messages'||value?.metadata?.phone_number_id!==E.WHATSAPP_PHONE_NUMBER_ID)continue;
      for(const m of Array.isArray(value.messages)?value.messages:[]){
        const age=now/1000-Number(m?.timestamp);
        if(typeof m?.from!=='string'||!/^\d{7,15}$/.test(m.from)||typeof m.id!=='string'||!m.id||m.id.length>250||!Number.isFinite(age)||age < -300||age>23*3600)continue;
        // Generic service replies require a signed inbound message and matching business phone, not a contact profile. Private onboarding keeps its stricter validation.
        const text=m.type==='text'&&typeof m.text?.body==='string'?m.text.body.trim().toLowerCase().replace(/[.!?]+$/,'').trim():'';
        const choice=m.type==='interactive'&&m.interactive?.type==='list_reply'?m.interactive.list_reply?.id:'';
        list.push({to:m.from,id:m.id,text,choice});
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
      body:JSON.stringify({messaging_product:'whatsapp',to,...message}),signal:AbortSignal.timeout(5000)});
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

const membershipTemplate='soloflow_membership_upgrade_v1';
const membershipTiers=['BRONZE','SILVER','GOLD','PLATINUM'];
const membershipLabel=t=>t[0]+t.slice(1).toLowerCase();
async function membershipSchema(auth){
  const q=new URLSearchParams({name:membershipTemplate,fields:'name,language,status,category,parameter_format,components',limit:'20'});
  const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_WABA_ID+'/message_templates?'+q,{headers:auth,signal:AbortSignal.timeout(6000)});
  const j=await r.json();
  const schemas=Array.isArray(j.data)?j.data:[];
  if(!r.ok)return null;
  for(const t of schemas){
    if(t.name!==membershipTemplate||!['en','en_US','en_GB'].includes(t.language)||t.status!=='APPROVED'||(t.parameter_format&&t.parameter_format!=='POSITIONAL')||!Array.isArray(t.components))continue;
    const body=t.components.find(c=>c.type==='BODY'),header=t.components.find(c=>c.type==='HEADER'),buttons=t.components.find(c=>c.type==='BUTTONS')?.buttons;
    const text=typeof body?.text==='string'?body.text.replace(/[*_]/g,'').replace(/\s+/g,' '):'';
    const vars=[...new Set(text.match(/\{\{\d+\}\}/g)||[])];
    const url=buttons?.[0]?.url;
    if(!/congratulat/i.test(text)||!/membership/i.test(text)||!/from\s+\{\{2\}\}\s+to\s+\{\{3\}\}/i.test(text)||vars.join(',')!=='{{1}},{{2}},{{3}}'||buttons?.length!==1||buttons[0].type!=='URL'||!['https://sourcing.center/c/{{1}}','https://sourcing.center/c/%7B%7B1%7D%7D{{1}}'].includes(url))continue;
    if(header&&header.format!=='IMAGE')continue;
    if(t.components.some(c=>!['BODY','HEADER','FOOTER','BUTTONS'].includes(c.type)))continue;
    return {name:t.name,language:t.language,image:header?.format==='IMAGE'};
  }
  return null;
}
// Render a small tier-specific PNG when custom artwork has not been configured.
// No dependencies or external image URLs are needed for the default media.
const membershipFont={
 A:['01110','10001','10001','11111','10001','10001','10001'],B:['11110','10001','10001','11110','10001','10001','11110'],
 C:['01111','10000','10000','10000','10000','10000','01111'],D:['11110','10001','10001','10001','10001','10001','11110'],
 E:['11111','10000','10000','11110','10000','10000','11111'],F:['11111','10000','10000','11110','10000','10000','10000'],
 G:['01111','10000','10000','10111','10001','10001','01111'],H:['10001','10001','10001','11111','10001','10001','10001'],
 I:['11111','00100','00100','00100','00100','00100','11111'],J:['00111','00010','00010','00010','10010','10010','01100'],
 K:['10001','10010','10100','11000','10100','10010','10001'],L:['10000','10000','10000','10000','10000','10000','11111'],
 M:['10001','11011','10101','10101','10001','10001','10001'],N:['10001','11001','10101','10011','10001','10001','10001'],
 O:['01110','10001','10001','10001','10001','10001','01110'],P:['11110','10001','10001','11110','10000','10000','10000'],
 Q:['01110','10001','10001','10001','10101','10010','01101'],R:['11110','10001','10001','11110','10100','10010','10001'],
 S:['01111','10000','10000','01110','00001','00001','11110'],T:['11111','00100','00100','00100','00100','00100','00100'],
 U:['10001','10001','10001','10001','10001','10001','01110'],V:['10001','10001','10001','10001','10001','01010','00100'],
 W:['10001','10001','10001','10101','10101','11011','10001'],X:['10001','10001','01010','00100','01010','10001','10001'],
 Y:['10001','10001','01010','00100','00100','00100','00100'],Z:['11111','00001','00010','00100','01000','10000','11111']
};
function membershipPng(tier){
  const {deflateSync}=require('node:zlib'),w=1000,h=520;
  const shades={SILVER:[176,188,208],GOLD:[224,179,76],PLATINUM:[175,200,221]};
  const accent=shades[tier]||shades.SILVER;
  const stride=w*3+1,raw=Buffer.alloc(stride*h);
  const set=(x,y,color)=>{if(x<0||x>=w||y<0||y>=h)return;const p=y*stride+1+x*3;for(let i=0;i<3;i++)raw[p+i]=color[i];};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const glow=Math.max(0,1-Math.hypot((x-w/2)/w,(y-h/2)/h)*1.8);
    const frame=x<18||x>=w-18||y<18||y>=h-18||((x===37||x===w-38)&&y>=37&&y<h-37)||((y===37||y===h-38)&&x>=37&&x<w-37);
    set(x,y,frame?accent:accent.map((v,i)=>Math.round([19,20,31][i]+v*glow*.22)));
  }
  const draw=(text,top,scale,color)=>{const width=(text.length*6-1)*scale,left=Math.floor((w-width)/2);for(let i=0;i<text.length;i++){const glyph=membershipFont[text[i]];if(!glyph)continue;for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(glyph[y][x]==='1')for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++)set(left+(i*6+x)*scale+dx,top+y*scale+dy,color);}};
  draw('SOURCING CENTER',83,5,[242,240,235]);
  draw('CONGRATULATIONS',184,7,accent);
  draw(tier+' MEMBER',303,9,[250,248,240]);
  draw('THANK YOU',421,4,accent);
  const crc=b=>{let c=0xffffffff;for(const v of b){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};
  const chunk=(name,data)=>{const n=Buffer.from(name),len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE(crc(Buffer.concat([n,data])));return Buffer.concat([len,n,data,sum]);};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
async function membershipMedia(tier,auth){
  const configured=E['WHATSAPP_MEMBERSHIP_'+tier+'_IMAGE_URL'];
  if(configured&&/^https:\/\//i.test(configured))return {link:configured};
  const form=new FormData();
  form.append('messaging_product','whatsapp');form.append('type','image/png');
  form.append('file',new Blob([membershipPng(tier)],{type:'image/png'}),'membership-'+tier.toLowerCase()+'.png');
  const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/media',{method:'POST',headers:auth,body:form,signal:AbortSignal.timeout(12000)});
  const j=await r.json();
  if(!r.ok||typeof j.id!=='string'||!j.id)throw Error('Membership image upload not confirmed');
  return {id:j.id};
}
async function membershipUpgrade(x,reply){
  if(!/^[1-9]\d{6,14}$/.test(x.to||'')||typeof x.name!=='string'||!x.name.trim()||x.name.length>150||!membershipTiers.includes(x.from)||!membershipTiers.includes(x.tier)||membershipTiers.indexOf(x.tier)<=membershipTiers.indexOf(x.from)||!/^[A-Za-z0-9_-]{22}$/.test(x.code||''))return reply(422,{state:'rejected'});
  if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_ACCESS_TOKEN||!E.WHATSAPP_PHONE_NUMBER_ID)return reply(409,{state:'template_not_ready'});
  const auth={Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN};
  let schema,media;
  try{schema=await membershipSchema(auth);}catch{return reply(409,{state:'template_not_ready'});}
  if(!schema)return reply(409,{state:'template_not_ready'});
  if(schema.image){try{media=await membershipMedia(x.tier,auth);}catch{return reply(409,{state:'media_not_ready'});}}
  const components=[...(media?[{type:'header',parameters:[{type:'image',image:media}]}]:[]),{type:'body',parameters:[x.name,membershipLabel(x.from),membershipLabel(x.tier)].map(text=>({type:'text',text}))},{type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:x.code}]}];
  try{
    const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:x.to,type:'template',template:{name:schema.name,language:{code:schema.language},components}}),signal:AbortSignal.timeout(12000)});
    const j=await r.json();
    if(r.ok&&j.messages?.[0]?.id)return reply(200,{accepted:true,message_id:j.messages[0].id});
    if(r.status>=400&&r.status<500&&j.error)return reply(422,{state:'rejected'});
    return reply(502,{state:'unknown'});
  }catch{return reply(502,{state:'unknown'});}
}
// Read-only readiness check; never send a live message during deployment.
(async()=>{try{if(!E.WHATSAPP_WABA_ID||!E.WHATSAPP_ACCESS_TOKEN)return;const schema=await membershipSchema({Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN});console.log('MEMBERSHIP_TEMPLATE_READY '+JSON.stringify({approved:!!schema,name:membershipTemplate,image:schema?.image}));}catch{console.warn('MEMBERSHIP_TEMPLATE_READY check unavailable');}})();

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
const eq=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&crypto.timingSafeEqual(x,y)};http.createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');const reply=(n,t)=>{res.writeHead(n,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(t))};try{if(u.pathname==='/health')return reply(200,{ok:true});if(u.pathname==='/webhook'&&req.method==='GET'){if(E.WHATSAPP_VERIFY_TOKEN&&u.searchParams.get('hub.mode')==='subscribe'&&eq(u.searchParams.get('hub.verify_token'),E.WHATSAPP_VERIFY_TOKEN)){res.writeHead(200,{'Content-Type':'text/plain'});return res.end(u.searchParams.get('hub.challenge')||'')}return reply(403,{error:'Forbidden'})}if(req.method!=='POST')return reply(404,{error:'Not found'});if(!['/webhook','/send'].includes(u.pathname))return reply(404,{error:'Not found'});const generalAuth=Boolean(E.INTERNAL_API_KEY&&eq(req.headers.authorization,'Bearer '+E.INTERNAL_API_KEY));const welcomeAuth=Boolean(E.SOLOFLOW_WELCOME_KEY&&eq(req.headers.authorization,'Bearer '+E.SOLOFLOW_WELCOME_KEY));if(u.pathname==='/send'&&!generalAuth&&!welcomeAuth)return reply(403,{error:'Forbidden'});let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>1048576)return reply(413,{error:'Too large'});chunks.push(c)}const body=Buffer.concat(chunks);if(u.pathname==='/webhook'){if(!E.META_APP_SECRET)return reply(503,{error:'Not configured'});const sig='sha256='+crypto.createHmac('sha256',E.META_APP_SECRET).update(body).digest('hex');if(!eq(req.headers['x-hub-signature-256'],sig))return reply(403,{error:'Forbidden'});const event=JSON.parse(body);if(event.object!=='whatsapp_business_account')return reply(400,{error:'Invalid event'});console.log('Verified WhatsApp webhook received');
if(E.SOLOFLOW_ONBOARDING_URL && E.SOLOFLOW_WELCOME_KEY){
  // The original Meta signature was verified above. Only forward inbound messages
  // for the configured WABA and phone, never delivery receipts or unrelated events.
  const entries=Array.isArray(event.entry)?event.entry:[];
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
    const welcomed=new Set();
    for(const customer of Array.isArray(result.replies)?result.replies:[]){
      if(typeof customer.to!=='string'||!/^\d{7,15}$/.test(customer.to)||
        typeof customer.customerId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(customer.customerId)||
        typeof customer.url!=='string'||!/^https:\/\/sourcing\.center\/c\/[A-Za-z0-9_-]{22}$/.test(customer.url))continue;
      welcomed.add(customer.to);
      const name=typeof customer.name==='string'?customer.name.slice(0,150):'there';
      const text='Hello '+name+', your Sourcing Center account is ready!\n\n*Customer ID:* '+customer.customerId+'\n\nAccess your private dashboard below to view your orders and shipments.';
      try{
        const interactive={type:'cta_url',body:{text},action:{name:'cta_url',parameters:{display_text:'Open Dashboard',url:customer.url}}};
        const sendWelcome=withImage=>fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{
          method:'POST',headers:{Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN,'Content-Type':'application/json'},
          body:JSON.stringify({messaging_product:'whatsapp',to:customer.to,type:'interactive',interactive:{...interactive,...(withImage?{header:{type:'image',image:{link:'https://sourcing.center/whatsapp-welcome.jpg'}}}:{})}}),signal:AbortSignal.timeout(5000)});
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
return reply(200,{ok:true})}const x=JSON.parse(body);if(x.type==='qc_approval'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await qcApproval(x,reply)}if(x.type==='membership_upgrade'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await membershipUpgrade(x,reply)}if(x.type==='warehouse_arrival'){if(!welcomeAuth&&!generalAuth)return reply(403,{error:'Forbidden'});return await warehouseArrival(x,reply)}if(!generalAuth&&(!welcomeAuth||x.type!=='template'||!['soloflow_customer_welcome','soloflow_customer_welcome_v2'].includes(x.name)))return reply(403,{error:'Forbidden'});if(typeof x.to!=='string'||!/^\d{7,15}$/.test(x.to))return reply(400,{error:'Invalid recipient'});let payload={messaging_product:'whatsapp',to:x.to};if(x.type==='text'&&typeof x.text==='string'&&x.text.length>0&&x.text.length<=4096){payload.type='text';payload.text={body:x.text}}else if(x.type==='template'&&typeof x.name==='string'&&/^[a-z0-9_]+$/.test(x.name)&&typeof x.language==='string'&&/^[a-z]{2,3}(_[A-Z]{2})?$/.test(x.language)){payload.type='template';payload.template={name:x.name,language:{code:x.language},...(Array.isArray(x.components)?{components:x.components}:{})}}else return reply(400,{error:'Invalid message'});if(!E.WHATSAPP_ACCESS_TOKEN||!E.WHATSAPP_PHONE_NUMBER_ID)return reply(503,{error:'Missing credentials'});const r=await fetch('https://graph.facebook.com/v25.0/'+E.WHATSAPP_PHONE_NUMBER_ID+'/messages',{method:'POST',headers:{Authorization:'Bearer '+E.WHATSAPP_ACCESS_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});const j=await r.json();if(!r.ok)return reply(502,{error:'Meta rejected request',code:j.error?.code,subcode:j.error?.error_subcode});return reply(200,{accepted:true,message_id:j.messages?.[0]?.id})}catch(e){return reply(400,{error:'Request failed'})}}).listen(Number(E.PORT||8080),'0.0.0.0');
