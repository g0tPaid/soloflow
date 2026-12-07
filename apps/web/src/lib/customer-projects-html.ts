import { PROJECT_MILESTONES, PROJECT_STAGES, completedProjectStages, type CustomerProject } from './customer-projects';

const esc=(value:unknown)=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

function reference(value:unknown,label:string) {
  if(typeof value!=='string')return '';
  try {const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return '';return '<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>';}catch{return '';}
}

function stageIcon(index:number):string {
  const paths=[
    '<path d="M4 5.5h16v11H9l-5 3v-14Z"/><path d="M8 10h8M8 13h5"/>',
    '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 9h16M8 13h3"/>',
    '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 5-4 3 2 3-4 3 6"/>',
    '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5M8 10.5h5M10.5 8v5"/>',
    '<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12h6M9 15h4M15 17l2 2 4-5"/>',
    '<path d="M8 12 5 9l-2 2 5 6 4-3 4 3 5-6-2-2-3 3-4-3-4 3Z"/><path d="m10 10 2-2 2 2M9 17l3 2 3-2"/>',
    '<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    '<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 12l2 2 4-4M9 17h4"/>',
    '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M7 6V4h10v2M7 11h10M12 9v7M10 14l2 2 2-2"/>',
    '<path d="M3 20V9l5 3V9l5 3V5h8v15H3Z"/><path d="M7 16h2M12 16h2M17 9h1"/>',
    '<path d="M3 10 12 4l9 6v10H3z"/><path d="M8 20v-6h8v6M12 7v6m-3-3 3 3 3-3"/>',
    '<rect x="3" y="4" width="13" height="12" rx="2"/><path d="m16 9 5-3v8l-5-3M7 20h9M11 16v4"/>',
    '<path d="M2.5 8h12v9h-12zM14.5 11h4l3 3v3h-7z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M5 11h6"/>',
  ];
  return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+paths[index]+'</svg>';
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
      const state=complete?'Completed':current?'In progress':'Upcoming';
      const tone=complete?'#166534':current?'#a72543':'#66666c';
      const border=complete?'#b3e0cb':current?'#e6a9b7':'#e4e4e7';
      const background=complete?'#effbf4':current?'#fff0f3':'#f7f7f8';
      return '<li data-stage-index="'+index+'" data-completed="'+complete+'" aria-label="Stage '+(index+1)+': '+esc(stage)+', '+state+'"'+(current?' aria-current="step"':'')+' style="box-sizing:border-box;min-width:0;display:flex;align-items:center;gap:9px;padding:8px 10px;border:1px solid '+border+';border-radius:10px;color:'+tone+';background:'+background+';overflow-wrap:anywhere'+(current?';box-shadow:inset 3px 0 #a72543':'')+'">' +
        '<span style="display:flex;flex:0 0 32px;align-items:center;justify-content:center;width:32px;height:32px;border-radius:8px;background:#ffffffb8;border:1px solid '+border+'">'+stageIcon(index)+'</span>' +
        '<div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:2px">' +
        '<div style="display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 7px"><span style="font-size:9px;letter-spacing:.04em;font-weight:700;opacity:.85;white-space:nowrap">STAGE '+String(index+1).padStart(2,'0')+'</span><strong class="project-stage-title" style="font-size:12px;line-height:1.3;font-weight:650;overflow-wrap:anywhere">'+esc(stage)+'</strong></div>' +
        '<div style="display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 9px"><span style="font-size:10px;line-height:1.3;font-weight:700;text-transform:uppercase">'+(complete?'✓ ':'')+state+'</span>' +
        '<span class="project-stage-date" style="font-size:10px;line-height:1.3;color:#64646c">'+(date?'Date: <time datetime="'+esc(date)+'">'+esc(date)+'</time>':'Date not set')+'</span></div></div>' +
      '</li>';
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
    return '<article style="border:1px solid #e3e3e7;border-radius:20px;background:#fff;padding:16px;margin:12px 0;box-shadow:0 4px 18px #00000008"><h3 style="margin:0 0 6px;font-size:18px">'+esc(p.name)+'</h3><p style="font-size:14px;color:#5b5b65">'+esc(p.description)+'</p><p style="font-size:13px;font-weight:700;color:#a72543">Current stage: '+esc(activeLabel)+'</p><div style="display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#64646c"><span>'+completed.size+' of '+PROJECT_STAGES.length+' stages completed</span><strong style="color:#166534">'+progress+'%</strong></div><div role="progressbar" aria-label="Project progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+progress+'" style="height:7px;border-radius:8px;background:#eee;margin:5px 0 10px;overflow:hidden"><span style="display:block;height:7px;width:'+progress+'%;border-radius:8px;background:linear-gradient(90deg,#07865a,#36c990)"></span></div><ol aria-label="Project progress" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:5px;list-style:none;padding:0;margin:8px 0">'+timeline+'</ol>'+timeframe+meeting+presentation+(links.length?'<p style="font-size:13px;display:flex;gap:12px;flex-wrap:wrap">'+links.join(' · ')+'</p>':'')+(records?'<div style="border-top:1px solid #eee;padding-top:10px;margin-top:10px">'+records+'</div>':'')+'<p style="font-size:13px">'+products.length+' products</p>'+products.map(i=>'<div style="border:1px solid #e6e6e9;border-radius:12px;padding:12px;margin:8px 0"><strong>'+esc(i.name)+'</strong><p style="white-space:pre-wrap;font-size:13px">'+esc(i.specifications)+'</p><p style="font-size:13px">'+esc(i.quantity)+' pcs · '+(i.sellingPrice==null?'Pricing pending':esc(p.currency)+' '+esc(i.sellingPrice)+' / piece')+'</p><p style="font-size:12px">'+[reference(i.designUrl,'Original design'),reference(i.productImageUrl,'Product proposal')].filter(Boolean).join(' · ')+'</p></div>').join('')+'</article>';
  }).join('')+'</section>';
}
