export const quoteRequestButton = '<button type="button" class="portal-rfq-button" data-rfq-open><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16v14H4zM4 7l3-4h10l3 4M12 10v7m-3.5-3.5h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>Request a Quote</button>';

export const quoteRequestDialog = '<dialog class="portal-rfq-dialog" aria-labelledby="portal-rfq-title"><div class="rfq-dialog-heading"><strong id="portal-rfq-title">Request a Quote</strong><button type="button" data-rfq-close aria-label="Close quote request">×</button></div><p>Show us what you want to source.</p><div class="rfq-fields"><label class="rfq-upload"><span>＋ Add product photos</span><small>Camera or photo library · up to 15 photos</small><input data-rfq-photos type="file" accept="image/*" multiple></label><ul data-rfq-files aria-live="polite"></ul><label>Product description<textarea data-rfq-description rows="4" maxlength="3000" placeholder="Describe the product, materials, colour or other requirements…"></textarea></label><label>Product links<textarea data-rfq-links rows="3" maxlength="31000" placeholder="Paste Alibaba, 1688 or other product links (one per line)"></textarea></label><label>Estimated quantity (optional)<input data-rfq-quantity type="number" inputmode="numeric" min="1" max="100000000" step="1" placeholder="e.g. 100"></label><button type="button" data-rfq-submit>Submit request</button></div><p data-rfq-feedback role="status" aria-live="polite"></p><section class="rfq-history"><h3>Your quote requests</h3><div data-rfq-history>Open to view your requests.</div></section></dialog>';

export const quoteRequestStyles = String.raw`
.customer-pass-row{flex-direction:row;justify-content:center;align-items:center;flex-wrap:wrap;gap:6px;margin-top:-5px;margin-bottom:0}
:root:not(.google-wallet-enabled) .customer-pass-row{display:flex}
:root:not(.google-wallet-enabled) [data-add-google-wallet]{display:none}
.customer-pass-button{min-height:28px;align-items:center}
.customer-pass-status:not(:empty){flex-basis:100%;text-align:center;margin-top:0}
.portal-rfq-button{height:28px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:5px;border:1px solid #cdb0bd;background:#fff;border-radius:999px;color:#94143e;font:700 11px/1.1 inherit;font-size:11px;font-weight:700;white-space:nowrap;cursor:pointer}
.portal-rfq-button svg{width:15px;height:15px;flex:none}
.portal-rfq-dialog{position:fixed;box-sizing:border-box;width:min(92vw,440px);max-height:86dvh;overflow:auto;margin:auto;padding:18px;border:1px solid #e6d7de;border-radius:18px;background:#fff;color:#29242a;text-align:left;box-shadow:0 20px 70px #29242a40}
.portal-rfq-dialog::backdrop{background:#21151c70}
.portal-rfq-dialog .rfq-dialog-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:18px;color:#811337}
.portal-rfq-dialog [data-rfq-close]{border:0;background:#f5f2f4;border-radius:50%;height:32px;width:32px;font-size:22px;cursor:pointer;color:#43323c}
.portal-rfq-dialog p{margin:8px 0 12px;font-size:13px;color:#68606a}
.portal-rfq-dialog .rfq-fields{display:grid;gap:12px}
.portal-rfq-dialog label{display:grid;gap:5px;font-size:12px;font-weight:650}
.portal-rfq-dialog textarea,.portal-rfq-dialog input:not([type=file]){width:100%;box-sizing:border-box;border:1px solid #dad5dc;border-radius:10px;padding:10px;background:#fbfafc;color:#29242a;font:inherit;font-size:16px}
.portal-rfq-dialog .rfq-upload{border:1px dashed #cdb0bd;border-radius:12px;text-align:center;padding:14px;color:#94143e;position:relative;cursor:pointer}
.portal-rfq-dialog .rfq-upload small{font-weight:400;color:#74636f}
.portal-rfq-dialog [type=file]{font-size:12px;width:100%;color:#43323c}
.portal-rfq-dialog [data-rfq-files]{list-style:none;margin:0;padding:0;display:grid;gap:4px;font-size:12px}
.portal-rfq-dialog [data-rfq-files]:empty{display:none}
.portal-rfq-dialog [data-rfq-files] li{display:flex;align-items:center;justify-content:space-between;gap:6px;overflow-wrap:anywhere}
.portal-rfq-dialog [data-rfq-files] button{border:0;background:#f4edf0;border-radius:6px;padding:5px;color:#94143e;cursor:pointer}
.portal-rfq-dialog [data-rfq-submit]{border:0;border-radius:12px;min-height:42px;background:#94143e;color:white;font-weight:700;cursor:pointer}
.portal-rfq-dialog button:disabled{opacity:.6;cursor:wait}
.portal-rfq-dialog [data-rfq-feedback]:empty{display:none}
.portal-rfq-dialog .rfq-history{border-top:1px solid #eee6ea;margin-top:14px;padding-top:12px}
.portal-rfq-dialog .rfq-history h3{font-size:13px;margin:0 0 8px}
.portal-rfq-dialog [data-rfq-history]{font-size:12px;color:#62525c}
.portal-rfq-dialog [data-rfq-history] p{padding:7px 0;border-bottom:1px solid #eee6ea;margin:0;overflow-wrap:anywhere}
`;

export const quoteRequestScript = String.raw`
let rfqBusy=false,rfqFiles=[],rfqClientId='';
function rfqDialog(){return document.querySelector('.portal-rfq-dialog')}
function rfqFeedback(dialog,text){dialog.querySelector('[data-rfq-feedback]').textContent=text}
function rfqEndpoint(){const url=new URL(location.href);url.search='';return url}
async function rfqPost(body){
  const response=await fetch(rfqEndpoint(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'same-origin',redirect:'error'});
  let data;try{data=await response.json()}catch{}
  if(!response.ok)throw Error(typeof data?.message==='string'?data.message:'Could not complete request. Please try again.');
  return data;
}
function rfqRenderFiles(dialog){
  const list=dialog.querySelector('[data-rfq-files]');list.replaceChildren();
  rfqFiles.forEach((file,i)=>{const li=document.createElement('li'),name=document.createElement('span'),remove=document.createElement('button');name.textContent=file.name;remove.type='button';remove.textContent='Remove';remove.disabled=rfqBusy;remove.dataset.rfqRemove=String(i);li.append(name,remove);list.append(li)});
}
async function rfqHistory(dialog){
  const list=dialog.querySelector('[data-rfq-history]');
  list.textContent='Loading…';
  try{
    const result=await rfqPost({action:'rfq-list'});
    list.replaceChildren();
    if(!Array.isArray(result.requests)||!result.requests.length){list.textContent='No requests yet.';return}
    const labels={RECEIVED:'Received',UNDER_REVIEW:'Under review',SOURCING:'Sourcing in progress',QUOTE_READY:'Quotation ready',ACCEPTED:'Accepted',CLOSED:'Closed'};
    result.requests.forEach(r=>{const p=document.createElement('p');p.textContent=(r.description||'Product request').slice(0,90)+' · '+(labels[r.status]||'Under review');list.append(p)});
  }catch{list.textContent='Could not load requests. Open again to retry.'}
}
async function rfqCompress(file){
  if(file.size>30*1024*1024)throw Error('Each original image must be under 30 MB.');
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read image.'));reader.readAsDataURL(file)});
  const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Could not open '+file.name+'. Try a JPEG or PNG.'));img.src=data});
  if(!image.width||!image.height)throw Error('Invalid image.');
  const canvas=document.createElement('canvas'),ratio=Math.min(1,1600/Math.max(image.width,image.height));
  canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const quality of [.84,.7,.55,.4,.25,.15]){const out=canvas.toDataURL('image/jpeg',quality);if(out.length<=500000)return out}
  throw Error('Image is too large after compression. Choose a smaller image.');
}
document.addEventListener('change',event=>{
  const input=event.target.closest?.('[data-rfq-photos]');if(!input||rfqBusy)return;
  const dialog=rfqDialog();const files=Array.from(input.files||[]);input.value='';
  if(rfqFiles.length+files.length>15){rfqFeedback(dialog,'Choose no more than 15 photos.');return}
  rfqFiles.push(...files);rfqRenderFiles(dialog);rfqFeedback(dialog,'');
});
document.addEventListener('click',async event=>{
  const dialog=rfqDialog();if(!dialog)return;
  if(event.target.closest?.('[data-rfq-open]')){
    if(!dialog.open){dialog.showModal();rfqRenderFiles(dialog);void rfqHistory(dialog)}return;
  }
  if(event.target.closest?.('[data-rfq-close]')){if(!rfqBusy)dialog.close();return}
  const remove=event.target.closest?.('[data-rfq-remove]');
  if(remove&&!rfqBusy){rfqFiles.splice(Number(remove.dataset.rfqRemove),1);rfqRenderFiles(dialog);return}
  const submit=event.target.closest?.('[data-rfq-submit]');if(!submit||rfqBusy)return;
  const description=dialog.querySelector('[data-rfq-description]').value.trim();
  const links=dialog.querySelector('[data-rfq-links]').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const quantityInput=dialog.querySelector('[data-rfq-quantity]'),quantity=quantityInput.value?Number(quantityInput.value):null;
  if(!description&&!links.length&&!rfqFiles.length){rfqFeedback(dialog,'Add a description, link or photo.');return}
  if(links.length>15){rfqFeedback(dialog,'Paste up to 15 links, one per line.');return}
  if(quantity!==null&&(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000000)){rfqFeedback(dialog,'Enter a valid quantity.');return}
  rfqBusy=true;
  const controls=dialog.querySelectorAll('input,textarea,button');controls.forEach(el=>el.disabled=true);
  try{
    rfqFeedback(dialog,'Preparing product photos…');
    const photos=[];for(const file of rfqFiles)photos.push(await rfqCompress(file));
    rfqClientId=rfqClientId||crypto.randomUUID();
    rfqFeedback(dialog,'Submitting request…');
    await rfqPost({action:'rfq-submit',description,links,quantity,photos,clientRequestId:rfqClientId});
    rfqClientId='';rfqFiles=[];dialog.querySelectorAll('textarea,input').forEach(el=>el.value='');
    rfqFeedback(dialog,'Request received. Our sourcing team will review it.');
    void rfqHistory(dialog);
  }catch(error){rfqFeedback(dialog,error.message||'Could not submit request. Please try again.')}
  finally{rfqBusy=false;controls.forEach(el=>el.disabled=false);rfqRenderFiles(dialog)}
});
document.addEventListener('cancel',event=>{if(event.target.matches?.('.portal-rfq-dialog')&&rfqBusy)event.preventDefault()},true);
`;
