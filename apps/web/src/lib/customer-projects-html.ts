import { PROJECT_MILESTONES, PROJECT_STAGES, completedProjectStages, type CustomerProject } from './customer-projects';

const esc=(value:unknown)=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

function reference(value:unknown,label:string) {
  if(typeof value!=='string')return '';
  try {const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return '';return '<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>';}catch{return '';}
}

export function renderCustomerProjects(projects:CustomerProject[]):string {
  if(!Array.isArray(projects)||!projects.length)return '';
  return '<section aria-label="My Projects" class="sourcing-projects" style="margin:16px 0"><h2 style="font-size:20px;margin:12px 0">My Projects</h2>'+projects.map(p=>{
    const products=Array.isArray(p.products)?p.products:[];
    const details=p.details??{};
    const completed=new Set(completedProjectStages(p.stage,details.completedStages));
    const active=PROJECT_STAGES.findIndex(stage=>!completed.has(stage));
    const activeLabel=active>=0?PROJECT_STAGES[active]:'All stages completed';
    const progress=Math.round((completed.size/PROJECT_STAGES.length)*100);
    const financial=p.financialRecords??{};
    const timeline=PROJECT_STAGES.map((stage,index)=>{
      const key=PROJECT_MILESTONES[index]?.key;
      const date=key?p.milestoneDates?.[key]:'';
      const current=index===active;
      const complete=completed.has(stage);
      return '<li data-stage-index="'+index+'" data-completed="'+complete+'"'+(current?' aria-current="step"':'')+' style="padding:8px;border:1px solid '+(complete?'#b3e0cb':current?'#e6a9b7':'#e4e4e7')+';border-radius:10px;font-size:11px;color:'+(complete?'#166534':current?'#a72543':'#66666c')+';background:'+(complete?'#effbf4':current?'#fff0f3':'#f7f7f8')+'"><span style="display:block;height:4px;border-radius:5px;margin-bottom:6px;background:'+(complete?'#15803d':current?'#a72543':'#e4e4e7')+'"></span>'+(complete?'✓ ':String(index+1)+'. ')+esc(stage)+(date?'<small style="display:block;margin-top:5px;color:#777">'+esc(date)+'</small>':'')+'</li>';
    }).join('');
    const timeframe=details.productionExpectedFrom||details.productionExpectedTo
      ? '<p style="font-size:13px"><strong>Estimated sample production:</strong> '+esc(details.productionExpectedFrom||'To be confirmed')+' – '+esc(details.productionExpectedTo||'To be confirmed')+'</p>' : '';
    const meeting=details.meetingTime?'<p style="font-size:13px"><strong>Meeting time:</strong> '+esc(details.meetingTime)+'</p>':'';
    const presentation=details.presentationMethod||details.presentationNotes
      ? '<p style="font-size:13px"><strong>Sample presentation:</strong> '+esc(details.presentationMethod||'To be arranged')+(details.presentationNotes?' · '+esc(details.presentationNotes):'')+'</p>' : '';
    const dispatch=[details.courier?'<span><strong>Courier:</strong> '+esc(details.courier)+'</span>':'',details.trackingNumber?'<span><strong>Tracking:</strong> '+esc(details.trackingNumber)+'</span>':'',reference(details.trackingUrl,'Track samples')].filter(Boolean);
    const links=[reference(details.meetingLink,'Open meeting link'),...dispatch].filter(Boolean);
    const records=[
      financial.quote?'<p style="font-size:13px"><strong>Sample quotation:</strong> '+esc(financial.quote.number)+' · '+esc(financial.quote.status)+' · '+esc(financial.quote.currency)+' '+esc(financial.quote.total)+'</p>':'',
      financial.invoice?'<p style="font-size:13px"><strong>Sample invoice:</strong> '+esc(financial.invoice.number)+' · '+esc(financial.invoice.status)+' · '+esc(financial.invoice.currency)+' '+esc(financial.invoice.total)+'</p>':'',
      financial.payment?'<p style="font-size:13px"><strong>Receipt:</strong> '+esc(financial.payment.invoiceNumber)+' · '+esc(financial.payment.currency)+' '+esc(financial.payment.amount)+' · '+esc(financial.payment.method)+' · '+esc(String(financial.payment.paidAt).slice(0,10))+'</p>':'',
    ].filter(Boolean).join('');
    return '<article style="border:1px solid #e3e3e7;border-radius:20px;background:#fff;padding:16px;margin:12px 0;box-shadow:0 4px 18px #00000008"><h3 style="margin:0 0 6px;font-size:18px">'+esc(p.name)+'</h3><p style="font-size:14px;color:#5b5b65">'+esc(p.description)+'</p><p style="font-size:13px;font-weight:700;color:#a72543">Current stage: '+esc(activeLabel)+'</p><div role="progressbar" aria-label="Project progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+progress+'" style="height:7px;border-radius:8px;background:#eee;margin:8px 0 12px;overflow:hidden"><span style="display:block;height:7px;width:'+progress+'%;background:#16a36a"></span></div><ol aria-label="Project progress" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;list-style:none;padding:0;margin:12px 0">'+timeline+'</ol>'+timeframe+meeting+presentation+(links.length?'<p style="font-size:13px;display:flex;gap:12px;flex-wrap:wrap">'+links.join(' · ')+'</p>':'')+(records?'<div style="border-top:1px solid #eee;padding-top:10px;margin-top:10px">'+records+'</div>':'')+'<p style="font-size:13px">'+products.length+' products</p>'+products.map(i=>'<div style="border:1px solid #e6e6e9;border-radius:12px;padding:12px;margin:8px 0"><strong>'+esc(i.name)+'</strong><p style="white-space:pre-wrap;font-size:13px">'+esc(i.specifications)+'</p><p style="font-size:13px">'+esc(i.quantity)+' pcs · '+(i.sellingPrice==null?'Pricing pending':esc(p.currency)+' '+esc(i.sellingPrice)+' / piece')+'</p><p style="font-size:12px">'+[reference(i.designUrl,'Original design'),reference(i.productImageUrl,'Product proposal')].filter(Boolean).join(' · ')+'</p></div>').join('')+'</article>';
  }).join('')+'</section>';
}
