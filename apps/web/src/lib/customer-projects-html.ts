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
      return '<li data-stage-index="'+index+'" data-completed="'+complete+'" aria-label="Stage '+(index+1)+': '+esc(stage)+', '+state+'"'+(current?' aria-current="step"':'')+' style="box-sizing:border-box;min-width:0;display:flex;align-items:center;gap:10px;padding:8px 7px;border-bottom:1px solid #edf0f2;border-radius:8px;color:'+tone+';background:'+(current?background:'transparent')+';overflow-wrap:anywhere'+(current?';box-shadow:inset 3px 0 #a72543':'')+'">' +
        '<span style="display:flex;flex:0 0 34px;align-items:center;justify-content:center;width:34px;height:34px;border-radius:10px;background:'+background+';border:1px solid '+border+'">'+stageIcon(index)+'</span>' +
        '<div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:3px">' +
        '<strong class="project-stage-title" style="font-size:13px;line-height:1.3;font-weight:650;color:#202b35;overflow-wrap:anywhere">'+esc(stage)+'</strong>' +
        '<div style="display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 7px"><span style="font-size:10px;letter-spacing:.03em;font-weight:650">STAGE '+String(index+1).padStart(2,'0')+' · '+state+'</span>' +
        '<span class="project-stage-date" style="font-size:10px;line-height:1.3;color:#64646c">'+(date?'Date: <time datetime="'+esc(date)+'">'+esc(date)+'</time>':'Date not set')+'</span></div></div>' +
        '<span aria-hidden="true" style="flex:0 0 19px;display:grid;place-items:center;width:19px;height:19px;border-radius:50%;font-size:12px;font-weight:700;background:'+(complete?'#159467':current?'#a72543':'#eceef0')+';color:'+(complete||current?'#fff':'#757d87')+'">'+(complete?'✓':current?'•':'–')+'</span></li>';
    });
    const timeframe=details.productionExpectedFrom||details.productionExpectedTo
      ? '<p style="font-size:13px"><strong>Estimated sample production:</strong> '+esc(details.productionExpectedFrom||'To be confirmed')+' – '+esc(details.productionExpectedTo||'To be confirmed')+'</p>' : '';
    const meeting=details.meetingTime?'<p style="font-size:13px"><strong>Meeting time:</strong> '+esc(details.meetingTime)+'</p>':'';
    const minutes=details.meetingMinutes;
  const meetingMinutes=minutes&&typeof minutes.discussion==='string'&&typeof minutes.participants==='string'
    ? '<section style="margin:12px 0;padding:12px;border:1px solid #e2e6eb;border-radius:14px;background:#fff"><h4 style="margin:0 0 7px">Meeting minutes</h4><p style="font-size:12px;margin:0 0 7px"><strong>Date and time:</strong> '+esc(minutes.date)+' '+esc(minutes.time)+' ('+esc(minutes.timeZone)+')</p><p style="font-size:12px;margin:0 0 7px;white-space:pre-wrap;overflow-wrap:anywhere"><strong>Participants:</strong> '+esc(minutes.participants)+'</p><p style="font-size:13px;margin:0;white-space:pre-wrap;overflow-wrap:anywhere">'+esc(minutes.discussion)+'</p></section>' : '';
  const presentation=details.presentationMethod||details.presentationNotes
      ? '<p style="font-size:13px"><strong>Sample presentation:</strong> '+esc(details.presentationMethod||'To be arranged')+(details.presentationNotes?' · '+esc(details.presentationNotes):'')+'</p>' : '';
    const dispatch=[details.courier?'<span><strong>Courier:</strong> '+esc(details.courier)+'</span>':'',details.trackingNumber?'<span><strong>Tracking:</strong> '+esc(details.trackingNumber)+'</span>':'',reference(details.trackingUrl,'Track samples')].filter(Boolean);
    const links=[reference(details.meetingLink,'Open meeting link'),...dispatch].filter(Boolean);
    const records=[
      financial.quote?'<p style="font-size:13px"><strong>Sample quotation:</strong> '+esc(financial.quote.number)+' · '+esc(financial.quote.status)+' · '+esc(financial.quote.currency)+' '+esc(financial.quote.total)+'</p>':'',
      financial.invoice?'<p style="font-size:13px"><strong>Sample invoice:</strong> '+esc(financial.invoice.number)+' · '+esc(financial.invoice.status)+' · '+esc(financial.invoice.currency)+' '+esc(financial.invoice.total)+'</p>':'',
      financial.payment?'<p style="font-size:13px"><strong>Receipt:</strong> '+esc(financial.payment.invoiceNumber)+' · '+esc(financial.payment.currency)+' '+esc(financial.payment.amount)+' · '+esc(financial.payment.method)+' · '+esc(String(financial.payment.paidAt).slice(0,10))+'</p>':'',
    ].filter(Boolean).join('');
    const upcomingCount=PROJECT_STAGES.length-completed.size-(active>=0?1:0);
    const lastVisible=Math.min(PROJECT_STAGES.length,Math.max(3,active+1,...PROJECT_STAGES.map((stage,index)=>completed.has(stage)?index+1:0)));
    const ringLength=2*Math.PI*43;
    const ring='<svg viewBox="0 0 112 112" width="96" height="96" aria-hidden="true" style="display:block;flex-shrink:0"><circle cx="56" cy="56" r="43" fill="#f7fcfa" stroke="#e5ede9" stroke-width="8"/><circle cx="56" cy="56" r="43" fill="none" stroke="#159467" stroke-width="8" stroke-linecap="round" stroke-dasharray="'+(ringLength*completed.size/PROJECT_STAGES.length).toFixed(2)+' '+ringLength.toFixed(2)+'" transform="rotate(-90 56 56)" opacity="'+(completed.size?1:0)+'"/><text x="56" y="55" text-anchor="middle" font-size="25" font-weight="750" fill="#106745">'+progress+'%</text><text x="56" y="70" text-anchor="middle" font-size="8" font-weight="600" fill="#687b72">COMPLETED</text></svg>';
    const stat=(value:number,label:string,tone:string)=>'<div style="min-width:0;text-align:center;flex:1"><strong style="display:block;font-size:23px;line-height:1.2;color:'+tone+'">'+String(value).padStart(2,'0')+'</strong><span style="font-size:10px;color:#606a75">'+label+'</span></div>';
    const currentIllustration=active>=0?'<span aria-hidden="true" style="flex:0 0 62px;width:62px;height:62px;border:1px solid #f0c2ce;border-radius:17px;display:grid;place-items:center;color:#b51b40;background:linear-gradient(145deg,#fff,#f7cfda);box-shadow:0 5px 10px #9b22431a"><span style="display:flex;transform:scale(1.65)">'+stageIcon(active)+'</span></span>':'';
    const listStyle='list-style:none;padding:0;margin:0;display:grid;gap:3px';
    const journey='<div style="margin:12px 0 9px;display:flex;justify-content:space-between;align-items:center;gap:8px"><strong style="font-size:15px;color:#202b35">Project journey</strong><span style="font-size:11px;color:#64707c">'+PROJECT_STAGES.length+' milestones</span></div><div style="background:#fff;border:1px solid #e7ebef;border-radius:16px;padding:5px 7px;box-shadow:0 3px 12px #182b3d08"><ol aria-label="Project progress" style="'+listStyle+'">'+timeline.slice(0,lastVisible).join('')+'</ol>'+(lastVisible<timeline.length?'<details style="margin:4px 0 0"><summary style="cursor:pointer;padding:11px 8px;color:#4c5967;font-size:12px;font-weight:600;text-align:center">'+(timeline.length-lastVisible)+' upcoming milestones · View all</summary><ol start="'+(lastVisible+1)+'" aria-label="Upcoming project milestones" style="'+listStyle+'">'+timeline.slice(lastVisible).join('')+'</ol></details>':'')+'</div>';
    return '<article class="project-glass-card" style="box-sizing:border-box;border:1px solid #e2e6eb;border-radius:22px;background:linear-gradient(150deg,#f8fafb,#edf1f4);padding:12px;margin:12px 0;color:#202b35;box-shadow:0 6px 22px #182b3d0a"><div style="background:linear-gradient(145deg,#fff,#fafffc);border:1px solid #fff;border-radius:18px;padding:13px;box-shadow:0 4px 15px #182b3d0b"><div style="display:flex;align-items:center;gap:8px"><div style="min-width:0;flex:1"><span style="font-size:9px;letter-spacing:.08em;font-weight:700;color:#6c7682">SOURCING CENTER / PROJECTS</span><h3 style="margin:5px 0 4px;font-size:21px;line-height:1.15;overflow-wrap:anywhere">'+esc(p.name)+'</h3><span style="font-size:11px;color:#08774e;font-weight:650">'+(active>=0?'● Project in progress':'✓ Project completed')+'</span><p style="margin:6px 0 0;font-size:11px;color:#64707c">'+completed.size+' of '+PROJECT_STAGES.length+' stages completed</p></div><div role="progressbar" aria-label="Project progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+progress+'">'+ring+'</div></div>'+(p.description?'<p style="font-size:12px;color:#5b5b65;margin:8px 0;overflow-wrap:anywhere">'+esc(p.description)+'</p>':'')+'<div style="display:flex;gap:5px;border-top:1px solid #e9eeeb;padding-top:10px;margin-top:9px">'+stat(completed.size,'Completed','#07855b')+stat(active>=0?1:0,'In progress','#b51b40')+stat(upcomingCount,'Upcoming','#65717e')+'</div></div><div style="margin-top:10px;padding:11px;border-radius:15px;background:'+(active>=0?'linear-gradient(135deg,#fff6f8,#fce8ed)':'#e9f7ef')+';border:1px solid '+(active>=0?'#f1cad4':'#c6e6d5')+';display:flex;gap:10px;align-items:center"><div style="min-width:0;flex:1"><div style="font-size:10px;font-weight:700;letter-spacing:.04em;color:'+(active>=0?'#a72543':'#166534')+'">'+(active>=0?'CURRENT MILESTONE · '+String(active+1).padStart(2,'0')+' / '+PROJECT_STAGES.length:'PROJECT COMPLETE')+'</div><p style="font-size:14px;line-height:1.35;font-weight:700;margin:5px 0;color:'+(active>=0?'#8c1635':'#166534')+'">Current stage: '+esc(activeLabel)+'</p></div>'+currentIllustration+'</div>'+journey+timeframe+meeting+meetingMinutes+presentation+(links.length?'<p style="font-size:13px;display:flex;gap:12px;flex-wrap:wrap">'+links.join(' · ')+'</p>':'')+(records?'<div style="border-top:1px solid #eee;padding-top:10px;margin-top:10px">'+records+'</div>':'')+'<p style="font-size:13px">'+products.length+' products</p>'+products.map(i=>'<div style="border:1px solid #e6e6e9;border-radius:12px;padding:12px;margin:8px 0"><strong>'+esc(i.name)+'</strong><p style="white-space:pre-wrap;font-size:13px">'+esc(i.specifications)+'</p><p style="font-size:13px">'+esc(i.quantity)+' pcs · '+(i.sellingPrice==null?'Pricing pending':esc(p.currency)+' '+esc(i.sellingPrice)+' / piece')+'</p><p style="font-size:12px">'+[reference(i.designUrl,'Original design'),reference(i.productImageUrl,'Product proposal')].filter(Boolean).join(' · ')+'</p></div>').join('')+'</article>';
  }).join('')+'</section>';
}
