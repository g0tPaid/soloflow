import { PROJECT_STAGES, type CustomerProject } from './customer-projects';
const esc=(value:unknown)=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
function reference(value:unknown,label:string) {
  if(typeof value!=='string')return '';
  try {const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return '';return '<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>';}catch{return '';}
}
export function renderCustomerProjects(projects:CustomerProject[]):string {
  if(!Array.isArray(projects)||!projects.length)return '';
  return '<section aria-label="My Projects" class="sourcing-projects" style="margin:16px 0"><h2 style="font-size:20px;margin:12px 0">My Projects</h2>'+projects.map(p=>{
    const active=PROJECT_STAGES.findIndex(s=>s===p.stage);
    const products=Array.isArray(p.products)?p.products:[];
    return '<article style="border:1px solid #e3e3e7;border-radius:20px;background:#fff;padding:16px;margin:12px 0;box-shadow:0 4px 18px #00000008"><h3 style="margin:0 0 6px;font-size:18px">'+esc(p.name)+'</h3><p style="font-size:14px;color:#5b5b65">'+esc(p.description)+'</p><p style="font-size:13px;font-weight:700;color:#a72543">Current stage: '+esc(p.stage)+'</p><ol aria-label="Project progress" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px;list-style:none;padding:0;margin:12px 0">'+PROJECT_STAGES.map((s,i)=>'<li'+(i===active?' aria-current="step"':'')+' style="padding:8px;border:1px solid '+(i<active?'#b3e0cb':i===active?'#e6a9b7':'#e4e4e7')+';border-radius:10px;font-size:11px;color:'+(i<active?'#166534':i===active?'#a72543':'#66666c')+';background:'+(i<active?'#effbf4':i===active?'#fff0f3':'#f7f7f8')+'"><span style="display:block;height:4px;border-radius:5px;margin-bottom:6px;background:'+(i<active?'#15803d':i===active?'#a72543':'#e4e4e7')+'"></span>'+(i<active?'✓ ':String(i+1)+'. ')+esc(s)+'</li>').join('')+'</ol><p style="font-size:13px">'+products.length+' products</p>'+products.map(i=>'<div style="border:1px solid #e6e6e9;border-radius:12px;padding:12px;margin:8px 0"><strong>'+esc(i.name)+'</strong><p style="white-space:pre-wrap;font-size:13px">'+esc(i.specifications)+'</p><p style="font-size:13px">'+esc(i.quantity)+' pcs · '+(i.sellingPrice==null?'Pricing pending':esc(p.currency)+' '+esc(i.sellingPrice)+' / piece')+'</p><p style="font-size:12px">'+[reference(i.designUrl,'Original design'),reference(i.productImageUrl,'Product proposal')].filter(Boolean).join(' · ')+'</p>'+'</div>').join('')+'</article>';
  }).join('')+'</section>';
}
