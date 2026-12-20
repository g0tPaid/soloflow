'use client';

import { useEffect, useState, useTransition, type FormEvent, type ChangeEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { LoaderCircle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useOrganizationId } from '@/hooks/use-organization';
import { apiFetch, apiUpload, apiFetchBlob, type Customer, type PaginatedResult } from '@/lib/api';
import { loadProjectCustomers, filterProjectCustomers } from '@/lib/project-customers';
import { canManageProjects } from '@/lib/project-access';
import { PROJECT_STAGES, completedProjectStages, type CustomerProject, type ProjectProduct, type ProjectStage, type ProjectMeetingMinutes } from '@/lib/customer-projects';
import { CURRENCIES, PROJECT_MILESTONES } from '@flowbooks/shared';
import { compressImageFile } from '@/lib/compress-image';
import { CustomerFileCabinet } from '@/components/customer-file-cabinet';
import { ProjectProgress } from '@/components/customer-projects';

type AdminProduct = ProjectProduct & { purchasePrice?:string|null; supplierNotes?:string|null };
type AdminProject = Omit<CustomerProject,'products'> & { customer:{id:string;name:string;phone?:string|null}; published:boolean; updatedAt:string; sampleQuoteId:string|null; sampleInvoiceId:string|null; samplePaymentId:string|null; products:AdminProduct[] };
type FinancialRecords={quotes:{id:string;number:string;status:string;currency:string;total:string}[];invoices:{id:string;number:string;status:string;currency:string;total:string;amountPaid:string}[];payments:{id:string;amount:string;paidAt:string;method:string;invoiceNumber:string;currency:string}[]};
const field='w-full rounded-lg border bg-background px-3 py-2 text-sm';
type Requirement = {key:number;name:string;specifications:string;quantity:string;sellingPrice:string;productImageUrl:string;images:File[]};
type ProductImage={id:string;name:string;contentType:string;sizeBytes:string;createdAt:string};
type ReferenceImage={id:string;name:string;category:string;notes:string;createdAt:string;data:string};
const blankRequirement=(key:number):Requirement=>({key,name:'',specifications:'',quantity:'1',sellingPrice:'',productImageUrl:'',images:[]});
const money=(n:number,currency:string)=>new Intl.NumberFormat('en',{style:'currency',currency,maximumFractionDigits:4}).format(n);
const action='rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50';

function ProductImagePreview({image,endpoint,token,organizationId,onRemove,disabled}:{image:ProductImage;endpoint:string;token?:string;organizationId?:string;onRemove:()=>void;disabled:boolean}) {
  const [src,setSrc]=useState('');
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    let objectUrl:string|undefined;
    setSrc('');
    setFailed(false);
    void apiFetchBlob(endpoint,{token,organizationId}).then(blob=>{
      objectUrl=URL.createObjectURL(blob);
      if(cancelled)URL.revokeObjectURL(objectUrl);else setSrc(objectUrl);
    }).catch(()=>{if(!cancelled)setFailed(true);});
    return ()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[endpoint,token,organizationId]);
  return <div className="overflow-hidden rounded-lg border">
    {src?<img src={src} alt={image.name} className="aspect-square w-full bg-muted object-contain"/>:<div className="flex aspect-square items-center justify-center bg-muted text-xs text-muted-foreground">{failed?'Preview unavailable':'Loading image…'}</div>}
    <div className="space-y-1 p-2"><p className="truncate text-xs font-medium" title={image.name}>{image.name}</p><p className="text-xs text-muted-foreground">{(Number(image.sizeBytes)/1024/1024).toFixed(2)} MB</p><button type="button" className="text-xs text-red-600 underline" disabled={disabled} onClick={onRemove}>Remove image</button></div>
  </div>;
}

export default function ProjectsPage() {
  const {data:session}=useSession();
  const router=useRouter();
  const [quoteLoading,startQuoteTransition]=useTransition();
  const {organizationId,organization}=useOrganizationId();
  const token=session?.accessToken;
  const allowed=canManageProjects(organization?.role);
  useEffect(()=>{if(organization&&!allowed)router.replace('/dashboard');},[organization,allowed,router]);
  const enabled=!!token&&!!organizationId&&allowed;
  const auth={token,organizationId:organizationId??undefined};
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState('');
  const [requirements,setRequirements]=useState<Requirement[]>([]);
  const [nextKey,setNextKey]=useState(1);
  const [uploading,setUploading]=useState(false);
  const [productFiles,setProductFiles]=useState<File[]>([]);
  const [assetCategory,setAssetCategory]=useState('Other');
  const [assetNotes,setAssetNotes]=useState('');
  const [editing,setEditing]=useState<AdminProduct|null>(null);
  const projects=useQuery({queryKey:['sourcing-projects',organizationId],queryFn:()=>apiFetch<AdminProject[]>('/projects',auth),enabled});
  const [customerSearch,setCustomerSearch]=useState('');
  const [customerId,setCustomerId]=useState('');
  useEffect(()=>{setCustomerSearch('');setCustomerId('');},[organizationId]);
  const customers=useQuery({queryKey:['project-customers',organizationId],queryFn:()=>loadProjectCustomers(page=>apiFetch<PaginatedResult<Customer>>('/customers?limit=100&page='+page,auth)),enabled,refetchOnMount:'always',refetchOnWindowFocus:'always',refetchInterval:60000});
  const customerOptions=filterProjectCustomers(customers.data??[],customerSearch);
  const current=projects.data?.find(p=>p.id===selected);
  const [minutesSavedFor,setMinutesSavedFor]=useState('');
  const [minutesEditedFor,setMinutesEditedFor]=useState('');
  const [minutesNotification,setMinutesNotification]=useState<{projectId:string;message:string}|null>(null);
  const [sendingMinutes,setSendingMinutes]=useState(false);
  const minutes=current?.details?.meetingMinutes;
  const phone=current?.customer.phone?.replace(/[\s().-]/g,'').replace(/^00/,'+');
  const minutesWhatsApp=current&&minutes&&minutesEditedFor!==current.id&&phone&&/^\+[1-9]\d{6,14}$/.test(phone)
    ? 'https://wa.me/'+phone.slice(1)+'?text='+encodeURIComponent([
      'Meeting minutes | '+current.name,
      'Date and time: '+minutes.date+' at '+minutes.time+' ('+minutes.timeZone+')',
      'Participants: '+minutes.participants,
      'Discussion:\n'+minutes.discussion,
      'Sourcing Center',
    ].join('\n\n'))
    : null;
  const currentCompletedStages=current?completedProjectStages(current.stage,current.details?.completedStages):[];
  const currentStage=currentCompletedStages.length===PROJECT_STAGES.length?'All stages completed':PROJECT_STAGES.find(stage=>!currentCompletedStages.includes(stage))??PROJECT_STAGES[0];
  const images=useQuery({queryKey:['project-images',organizationId,selected],queryFn:()=>apiFetch<ReferenceImage[]>('/projects/'+selected+'/images',auth),enabled:enabled&&!!selected});
  const financialRecords=useQuery({queryKey:['project-financial-records',organizationId,selected],queryFn:()=>apiFetch<FinancialRecords>('/projects/'+selected+'/financial-records',auth),enabled:enabled&&!!selected,refetchOnMount:'always',refetchOnWindowFocus:'always',refetchInterval:30000});
  const linkedQuote=current?.sampleQuoteId?financialRecords.data?.quotes.find(q=>q.id===current.sampleQuoteId):undefined;
  const productTotal=current?.products.reduce((sum,p)=>sum+Number(p.sellingPrice??0)*p.quantity,0)??0;
  const productImages=useQuery({queryKey:['project-product-images',organizationId,selected,editing?.id],queryFn:()=>apiFetch<ProductImage[]>('/projects/'+selected+'/products/'+editing!.id+'/images',auth),enabled:enabled&&!!selected&&!!editing});
  function openProjectQuote(){
    if(!current||quoteLoading||busy||uploading)return;
    const destination=current.sampleQuoteId?'/quotes/'+current.sampleQuoteId+'?projectId='+encodeURIComponent(current.id):'/quotes/new?projectId='+encodeURIComponent(current.id);
    startQuoteTransition(()=>router.push(destination));
  }
  function addRequirement(){setRequirements(r=>[...r,blankRequirement(nextKey)]);setNextKey(k=>k+1);}
  function updateRequirement(key:number,field:Exclude<keyof Requirement,'key'|'images'>,value:string){setRequirements(r=>r.map(p=>p.key===key?{...p,[field]:value}:p));}
  function addRequirementImages(key:number,files:File[]){setRequirements(r=>r.map(p=>p.key===key?{...p,images:[...p.images,...files]}:p));}
  function removeRequirementImage(key:number,index:number){setRequirements(r=>r.map(p=>p.key===key?{...p,images:p.images.filter((_,i)=>i!==index)}:p));}
  async function uploadImages(e:ChangeEvent<HTMLInputElement>){
    const files=Array.from(e.target.files??[]);e.target.value='';
    if(!current||uploading||busy||!images.isSuccess)return;
    const id=current.id;
    if(files.length+(images.data?.length??0)>25){setError('Maximum 25 reference images per project.');return;}
    setUploading(true);setError('');
    try{
      for(const file of files){
        if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>15*1024*1024)throw new Error('Choose JPG, PNG or WebP images under 15 MB.');
        const data=await compressImageFile(file,{maxWidth:1600,maxHeight:1600,maxBytes:350000});
        if(data.length>500000)throw new Error('Image is too large after compression. Choose a smaller image.');
        await apiFetch('/projects/'+id+'/images',{...auth,method:'POST',body:JSON.stringify({name:file.name,data,category:assetCategory,notes:assetNotes})});
      }
    }catch(e){setError(e instanceof Error?e.message:'Could not upload images');}
    finally{await images.refetch();setUploading(false);}
  }
  async function save(endpoint:string,method:string,body:unknown) {
    if(busy||!enabled)return false;
    setBusy(true);setError('');
    try{await apiFetch(endpoint,{...auth,method,body:JSON.stringify(body)});await projects.refetch();return true;}
    catch(e){setError(e instanceof Error?e.message:'Could not save');return false;}
    finally{setBusy(false);}
  }
  async function updateStageCompletion(stage:ProjectStage,checked:boolean){
    if(!current||busy)return;
    const next=checked
      ? [...currentCompletedStages,stage]
      : currentCompletedStages.filter(item=>item!==stage);
    const ordered=PROJECT_STAGES.filter(item=>next.includes(item));
    await save('/projects/'+current.id,'PATCH',{details:{completedStages:ordered}});
  }
  async function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;const data=Object.fromEntries(new FormData(form));
    if(busy||!enabled)return;
    if(!customers.data?.some(c=>c.id===customerId)||data.customerId!==customerId){setError('Select an active customer.');return;}
    const requestedProducts=requirements;
    setBusy(true);setError('');
    let createdProjectId='';
    try{
      const result=await apiFetch<{id:string}>('/projects',{...auth,method:'POST',body:JSON.stringify({...data,milestoneDates:{contactedDate:String(data.contactedDate??'')},products:[]})});
      createdProjectId=result.id;
      setSelected(result.id);setRequirements([]);setCustomerSearch('');setCustomerId('');form.reset();
      let firstUploadFailure:{product:AdminProduct;files:File[]}|null=null;
      for(const requirement of requestedProducts){
        const created=await apiFetch<AdminProduct>('/projects/'+result.id+'/products',{...auth,method:'POST',body:JSON.stringify({...requirement,images:undefined,quantity:Number(requirement.quantity)})});
        const failedFiles:File[]=[];
        for(const file of requirement.images){
          try{await apiUpload('/projects/'+result.id+'/products/'+created.id+'/images',file,auth);}
          catch{failedFiles.push(file);}
        }
        if(failedFiles.length&&!firstUploadFailure)firstUploadFailure={product:created,files:failedFiles};
      }
      await projects.refetch();
      if(firstUploadFailure){
        setEditing(firstUploadFailure.product);setProductFiles(firstUploadFailure.files);
        setError('Project created. Some customer images could not be uploaded; retry them in the selected product.');
      }else{
        setEditing(null);setProductFiles([]);
      }
    }catch(e){
      if(createdProjectId){setSelected(createdProjectId);await projects.refetch();setError('Project created, but a product could not be saved. Open the project and add the missing product. '+(e instanceof Error?e.message:''));}
      else setError(e instanceof Error?e.message:'Could not create project');
    }finally{setBusy(false);}
  }
  async function product(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!current)return;const form=e.currentTarget;const data=Object.fromEntries(new FormData(form));
    const body={...data,quantity:Number(data.quantity),...(editing?{revision:editing.revision}:{})};
    if(busy||!enabled)return;
    setBusy(true);setError('');
    try{
      let productId=editing?.id;
      let savedProduct=editing;
      if(editing){
        await apiFetch('/projects/'+current.id+'/products/'+editing.id,{...auth,method:'PATCH',body:JSON.stringify(body)});
        savedProduct={...editing,name:String(data.name),specifications:String(data.specifications??''),quantity:Number(data.quantity),sellingPrice:String(data.sellingPrice??'')||null,revision:editing.revision+1};
        setEditing(savedProduct);
      }else{
        savedProduct=await apiFetch<AdminProduct>('/projects/'+current.id+'/products',{...auth,method:'POST',body:JSON.stringify(body)});
        productId=savedProduct.id;
        setEditing(savedProduct);
      }
      if(productId){
        for(const file of productFiles)await apiUpload('/projects/'+current.id+'/products/'+productId+'/images',file,auth);
      }
      setProductFiles([]);setEditing(null);form.reset();
      await projects.refetch();
    }catch(e){setError(e instanceof Error?e.message:'Could not save product or upload its images');}
    finally{setBusy(false);}
  }
  async function sendMeetingMinutes(){
    if(!current||!minutesWhatsApp||sendingMinutes)return;
    setSendingMinutes(true);
    setMinutesNotification(null);
    try{
      const result=await apiFetch<{state:string}>('/projects/'+current.id+'/meeting-minutes/whatsapp',{...auth,method:'POST'});
      const messages:Record<string,string>={
        accepted:'WhatsApp accepted the meeting minutes notification.',
        already_sent:'This version of the meeting minutes was already sent.',
        template_pending:'Meta is reviewing the meeting minutes template. Try again after approval.',
        template_not_ready:'The meeting minutes template is not ready in WhatsApp Manager.',
        not_configured:'WhatsApp template sending is unavailable for this organization.',
        too_long:'The template supports up to 120 characters for participants and 360 for the discussion summary. Use Open in WhatsApp to share the full minutes.',
        missing_phone:'Add the customer’s phone number with a country code.',
        missing_minutes:'Save the meeting minutes first.',
        rejected:'WhatsApp rejected the notification.',
        unknown:'WhatsApp delivery could not be confirmed. Check the conversation before sending another copy.',
      };
      setMinutesNotification({projectId:current.id,message:messages[result.state]??'WhatsApp delivery could not be confirmed.'});
    }catch{setMinutesNotification({projectId:current.id,message:'WhatsApp delivery could not be confirmed. Check the conversation before retrying.'});}
    finally{setSendingMinutes(false);}
  }
  async function saveMeetingMinutes(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!current)return;
    const values=new FormData(e.currentTarget);
    const meetingMinutes:ProjectMeetingMinutes={
      date:String(values.get('date')??''),time:String(values.get('time')??''),
      timeZone:String(values.get('timeZone')??''),participants:String(values.get('participants')??''),
      discussion:String(values.get('discussion')??''),
      visibleInPortal:values.get('visibleInPortal')==='on',
    };
    setMinutesSavedFor('');
    if(await save('/projects/'+current.id,'PATCH',{details:{meetingMinutes}})){
      setMinutesEditedFor('');
      setMinutesSavedFor(current.id);
    }
  }
  async function saveTimeline(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!current)return;
    const data=Object.fromEntries(new FormData(e.currentTarget));
    const milestoneDates=Object.fromEntries(PROJECT_MILESTONES.map(m=>[m.key,String(data[m.key]??'')]));
    const details={
      meetingTime:String(data.meetingTime??''),meetingLink:String(data.meetingLink??''),
      productionExpectedFrom:String(data.productionExpectedFrom??''),productionExpectedTo:String(data.productionExpectedTo??''),
      presentationMethod:String(data.presentationMethod??''),presentationNotes:String(data.presentationNotes??''),
      courier:String(data.courier??''),trackingNumber:String(data.trackingNumber??''),trackingUrl:String(data.trackingUrl??''),
    };
    await save('/projects/'+current.id,'PATCH',{
      milestoneDates,details,sampleQuoteId:String(data.sampleQuoteId??''),
      sampleInvoiceId:String(data.sampleInvoiceId??''),samplePaymentId:String(data.samplePaymentId??''),
    });
  }
  if(!enabled)return <p className="text-sm text-muted-foreground">Sign in as a workspace owner or admin to manage projects.</p>;
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-semibold">Projects</h1><p className="text-muted-foreground">Custom designs, sourcing and product pricing.</p></header>
    {error&&<p role="alert" className="rounded-lg border border-red-400 p-3 text-sm text-red-700">{error}</p>}
    <form onSubmit={create} className="space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">Create project</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <label className="block text-sm">Search customers<input type="search" className={field} placeholder="Name or phone number" value={customerSearch} onChange={e=>{setCustomerSearch(e.target.value);setCustomerId('');}}/></label>
          <label className="block text-sm">Customer<select className={field} name="customerId" required value={customerId} disabled={!customers.data||customers.isError} onChange={e=>setCustomerId(e.target.value)}><option value="" disabled>{customers.isPending?'Loading customers…':customerOptions.length?'Select customer':'No matching customers'}</option>{customerOptions.map(c=><option key={c.id} value={c.id}>{c.name}{c.phone?' · '+c.phone:''}</option>)}</select></label>
          {customers.isError?<p role="alert" className="text-xs text-red-600">Could not load all customers. <button className="underline" type="button" onClick={()=>void customers.refetch()}>Retry</button></p>:<p className="text-xs text-muted-foreground">{customers.data?customerOptions.length+' of '+customers.data.length+' active customers':'Loading customer list…'} <button type="button" className="underline" onClick={()=>void customers.refetch()} disabled={customers.isFetching}>Refresh</button></p>}
        </div>
        <label className="text-sm">Project name<input className={field} name="name" required maxLength={200}/></label>
        <label className="text-sm">Currency<select className={field} name="currency" defaultValue="USD" required>{CURRENCIES.map(c=><option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label>
        <label className="text-sm">Contact date<input type="date" className={field} name="contactedDate" required/></label>
        <label className="text-sm">Requirements<textarea className={field} name="description" maxLength={5000}/></label>
      </div>
      <div className="space-y-3 rounded-lg border p-3">
        <div className="flex items-center justify-between"><h3 className="font-semibold">Product requirements</h3><button type="button" className={action} disabled={busy||requirements.length>=100} aria-busy={busy} onClick={addRequirement}>{busy&&<LoaderCircle aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin"/>}+ Add product</button></div>
        {requirements.map((p,i)=><div key={p.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
          <div className="flex justify-between sm:col-span-2"><strong>Product {i+1}</strong><button type="button" className="text-sm text-red-600" onClick={()=>setRequirements(r=>r.filter(x=>x.key!==p.key))}>Remove</button></div>
          <label className="text-sm">Product name<input className={field} value={p.name} maxLength={200} required onChange={e=>updateRequirement(p.key,'name',e.target.value)}/></label>
          <label className="text-sm">Quantity<input type="number" className={field} min="1" max="100000000" step="1" required value={p.quantity} onChange={e=>updateRequirement(p.key,'quantity',e.target.value)}/></label>
          <label className="text-sm">Specifications<textarea className={field} value={p.specifications} maxLength={5000} onChange={e=>updateRequirement(p.key,'specifications',e.target.value)}/></label>
          <label className="text-sm">Selling price / piece<input type="number" className={field} min="0" step="0.0001" value={p.sellingPrice} onChange={e=>updateRequirement(p.key,'sellingPrice',e.target.value)}/></label>
          <label className="text-sm sm:col-span-2">Product image HTTPS URL<input type="url" className={field} value={p.productImageUrl} onChange={e=>updateRequirement(p.key,'productImageUrl',e.target.value)}/></label>
          <div className="space-y-2 sm:col-span-2">
            <label className="block text-sm font-medium">Customer-provided images<input type="file" multiple accept="image/*" className={field+' mt-1'} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';addRequirementImages(p.key,files);}}/></label>
            {p.images.length>0&&<div className="flex flex-wrap gap-2">{p.images.map((file,index)=><span key={p.key+':'+index} className="flex items-center gap-2 rounded-md bg-muted px-2 py-1 text-xs"><span className="max-w-48 truncate">{file.name}</span><button type="button" aria-label={'Remove '+file.name} onClick={()=>removeRequirementImage(p.key,index)} className="text-red-600">×</button></span>)}</div>}
          </div>
        </div>)}
        <p className="text-xs text-muted-foreground">Upload the original images directly to each product. No app-level file-size cap or image compression is applied.</p>
      </div>
      <button className={action} disabled={busy||!customerId||!customers.data?.some(c=>c.id===customerId)||customers.isError} aria-busy={busy}>{busy&&<LoaderCircle aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin"/>}Create project</button>
    </form>
    {!current&&customerId&&customers.data?.some(c=>c.id===customerId)&&<CustomerFileCabinet key={customerId} customerId={customerId} customerName={customers.data.find(c=>c.id===customerId)?.name??'Customer'} token={token} organizationId={organizationId??undefined}/>}
    {projects.isError&&<p role="alert">Could not load projects. <button onClick={()=>void projects.refetch()}>Retry</button></p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(240px,1fr)_2fr]">
      <div className="space-y-2">
        <h2 className="font-semibold">All projects</h2>
        {projects.data?.map(p=><button key={p.id} onClick={()=>{setSelected(p.id);setEditing(null);setProductFiles([]);}} className={'w-full rounded-xl border p-3 text-left '+(p.id===selected?'border-primary':'')}>
          <strong>{p.name}</strong><p className="text-xs text-muted-foreground">{p.customer.name} · {p.stage}</p><p className="text-xs">{p.published?'Published':'Private draft'}</p>
        </button>)}
      </div>
      {current&&<section className="space-y-4 rounded-xl border p-4">
        <CustomerFileCabinet key={current.customer.id+":"+current.id} customerId={current.customer.id} customerName={current.customer.name} projectId={current.id} products={current.products} token={token} organizationId={organizationId??undefined}/>
        <h2 className="text-xl font-semibold">{current.name}</h2>
        <div className="flex flex-wrap gap-2">
          {current.sampleQuoteId ? (
            <button type="button" className={action} disabled={quoteLoading||busy||uploading} aria-busy={quoteLoading||busy||uploading} onClick={openProjectQuote}>
              {(quoteLoading||busy||uploading)&&<LoaderCircle aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin"/>}{quoteLoading?'Opening quote…':'Open sample quote'}
            </button>
          ) : (
            <button type="button" className={action} disabled={quoteLoading||busy||uploading||current.products.length===0} aria-busy={quoteLoading||busy||uploading} onClick={openProjectQuote}>
              {(quoteLoading||busy||uploading)&&<LoaderCircle aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin"/>}{quoteLoading?'Preparing quote…':'Issue sample quote'}
            </button>
          )}
          {current.sampleQuoteId && <span className="self-center text-xs text-muted-foreground">A sample quote is linked to this project.</span>}
        </div>
        <ProjectProgress stage={current.stage} completedStages={currentCompletedStages}/>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">Current stage: <strong>{currentStage}</strong></p>
          <button className={action} disabled={busy} aria-busy={busy} onClick={()=>void save('/projects/'+current.id,'PATCH',{published:!current.published})}>{busy&&<LoaderCircle aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin"/>}{current.published?'Hide from customer':'Publish to customer'}</button>
        </div>
        <section className="space-y-3 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="font-semibold">Stage completion</h3><p className="text-xs text-muted-foreground">Tick each stage when it is completed. You can complete stages independently; the customer sees the same checkmarks.</p></div>
            <strong className="text-sm tabular-nums">{currentCompletedStages.length}/{PROJECT_STAGES.length} complete</strong>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {PROJECT_STAGES.map((stage,index)=><label key={stage} className="flex items-start gap-3 rounded-lg border p-3 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-emerald-600" checked={currentCompletedStages.includes(stage)} disabled={busy} onChange={e=>void updateStageCompletion(stage,e.target.checked)}/>
              <span><span className="block text-xs text-muted-foreground">Stage {index+1}</span><span className="font-medium">{stage}</span></span>
            </label>)}
          </div>
        </section>
        <form key={current.id+':timeline:'+current.updatedAt} onSubmit={saveTimeline} className="space-y-4 rounded-xl border p-4">
          <div><h3 className="font-semibold">Project dates & milestones</h3><p className="text-xs text-muted-foreground">Record the date for each step. The active step is also dated automatically when you advance it.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {PROJECT_MILESTONES.map(m=><label className="text-sm" key={m.key}>{m.label}<input type="date" name={m.key} className={field} defaultValue={current.milestoneDates?.[m.key]??''}/></label>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Meeting time<input type="time" name="meetingTime" className={field} defaultValue={current.details?.meetingTime??''}/></label>
            <label className="text-sm">Google Meet / meeting link<input type="url" name="meetingLink" className={field} placeholder="https://" defaultValue={current.details?.meetingLink??''}/></label>
            <label className="text-sm">Estimated production start<input type="date" name="productionExpectedFrom" className={field} defaultValue={current.details?.productionExpectedFrom??''}/></label>
            <label className="text-sm">Estimated production completion<input type="date" name="productionExpectedTo" className={field} defaultValue={current.details?.productionExpectedTo??''}/></label>
            <label className="text-sm">Sample presentation method<select name="presentationMethod" className={field} defaultValue={current.details?.presentationMethod??''}><option value="">Not set</option><option>Photos</option><option>Video call</option><option>Photos and video call</option></select></label>
            <label className="text-sm">Presentation notes<input name="presentationNotes" className={field} maxLength={2000} defaultValue={current.details?.presentationNotes??''}/></label>
            <label className="text-sm">Courier<input name="courier" className={field} maxLength={100} defaultValue={current.details?.courier??''}/></label>
            <label className="text-sm">Sample tracking number<input name="trackingNumber" className={field} maxLength={150} defaultValue={current.details?.trackingNumber??''}/></label>
            <label className="text-sm sm:col-span-2">Sample tracking link<input type="url" name="trackingUrl" className={field} placeholder="https://" defaultValue={current.details?.trackingUrl??''}/></label>
          </div>
          <div className="space-y-3 rounded-lg bg-muted/50 p-3">
            <div><h4 className="font-semibold">Link existing SoloFlow financial records</h4><p className="text-xs text-muted-foreground">Select records already created for this customer. This does not create another quote, invoice or payment.</p></div>
            <label className="block text-sm">Sample quotation<select name="sampleQuoteId" className={field} defaultValue={current.sampleQuoteId??''}><option value="">Not linked</option>{financialRecords.data?.quotes.map(q=><option key={q.id} value={q.id}>{q.number} · {q.status} · {q.currency} {q.total}</option>)}</select></label>
            <label className="block text-sm">Sample invoice<select name="sampleInvoiceId" className={field} defaultValue={current.sampleInvoiceId??''}><option value="">Not linked</option>{financialRecords.data?.invoices.map(i=><option key={i.id} value={i.id}>{i.number} · {i.status} · {i.currency} {i.total}</option>)}</select></label>
            <label className="block text-sm">Receipt / payment<select name="samplePaymentId" className={field} defaultValue={current.samplePaymentId??''}><option value="">Not linked</option>{financialRecords.data?.payments.map(p=><option key={p.id} value={p.id}>{p.invoiceNumber} · {p.currency} {p.amount} · {new Date(p.paidAt).toLocaleDateString()} · {p.method}</option>)}</select></label>
            {financialRecords.isError&&<p className="text-xs text-red-600">Could not load existing financial records. <button type="button" className="underline" onClick={()=>void financialRecords.refetch()}>Retry</button></p>}
          </div>
          <button className={action} disabled={busy} aria-busy={busy}>{busy&&<LoaderCircle aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin"/>}Save project details</button>
        </form>
        <form key={current.id+':minutes:'+current.updatedAt} onSubmit={saveMeetingMinutes} onChange={()=>{setMinutesSavedFor('');setMinutesEditedFor(current.id);}} className="space-y-3 rounded-xl border p-4">
          <h3 className="font-semibold">Meeting minutes</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">Meeting date<input className={field} type="date" name="date" required defaultValue={minutes?.date??''}/></label>
            <label className="text-sm">Meeting time<input className={field} type="time" name="time" required defaultValue={minutes?.time??''}/></label>
            <label className="text-sm">Time zone<input className={field} name="timeZone" required maxLength={100} defaultValue={minutes?.timeZone??'Asia/Shanghai'}/></label>
          </div>
          <label className="block text-sm">Participants<textarea className={field} name="participants" rows={2} required maxLength={600} defaultValue={minutes?.participants??''} placeholder="Enter participant names"/></label>
          <label className="block text-sm">What was discussed<textarea className={field} name="discussion" rows={5} required maxLength={3000} defaultValue={minutes?.discussion??''}/></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="visibleInPortal" defaultChecked={minutes?.visibleInPortal??!minutes}/>Show on the customer’s private project link</label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={action} disabled={busy}>Save meeting minutes</button>
            <button type="button" className={action} disabled={!minutesWhatsApp||sendingMinutes} onClick={()=>void sendMeetingMinutes()}>{sendingMinutes?'Sending…':'Send WhatsApp template'}</button>
            {minutesWhatsApp&&<a href={minutesWhatsApp} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-4 py-2 text-sm">Open in WhatsApp</a>}
            {minutesSavedFor===current.id&&<span role="status" className="text-sm text-muted-foreground">Meeting minutes saved</span>}
          </div>
          {minutesNotification?.projectId===current.id&&<p role="status" className="text-sm">{minutesNotification.message}</p>}
          {!minutesWhatsApp&&<p className="text-sm text-muted-foreground">{!minutes||minutesEditedFor===current.id
            ? 'Save the meeting minutes to enable WhatsApp sharing.'
            : 'Add the customer’s phone number with + and the country code to enable WhatsApp sharing.'}</p>}
        </form>
        <label className="block text-sm">Project currency<select className={field} value={current.currency} disabled={busy} onChange={e=>{if(window.confirm('Change the currency label for this project? Existing prices will not be converted.'))void save('/projects/'+current.id,'PATCH',{currency:e.target.value});}}>{!CURRENCIES.some(c=>c.code===current.currency)&&<option>{current.currency}</option>}{CURRENCIES.map(c=><option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label>
        <div className="space-y-3 rounded-xl border border-dashed p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Customer assets & image library ({images.data?.length??0}/25)</h3><label className="cursor-pointer rounded-lg border px-3 py-2 text-sm">{uploading?'Uploading…':'+ Upload customer assets'}<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy||uploading||!images.isSuccess} className="sr-only" onChange={uploadImages}/></label></div>
          <p className="text-xs text-muted-foreground">Store customer-provided logos, artwork, product references and sample photos here. Staff-only; images are not exposed publicly.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Asset category<select className={field} value={assetCategory} onChange={e=>setAssetCategory(e.target.value)}><option>Logo</option><option>Product reference</option><option>Artwork / design</option><option>Packaging</option><option>Sample photo</option><option>Other</option></select></label>
            <label className="text-sm">Asset notes<input className={field} value={assetNotes} maxLength={1000} onChange={e=>setAssetNotes(e.target.value)} placeholder="e.g. Front logo supplied by customer"/></label>
          </div>
          {images.isError&&<p className="text-sm text-red-600">Could not load images. <button onClick={()=>void images.refetch()}>Retry</button></p>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{images.data?.map(img=><div key={img.id} className="overflow-hidden rounded-lg border"><a href={img.data} download={img.name}><img src={img.data} alt={img.name} className="aspect-square w-full object-contain bg-muted"/></a><div className="px-2 py-2"><p className="truncate text-xs font-medium">{img.name}</p><p className="text-xs text-muted-foreground">{img.category} · {new Date(img.createdAt).toLocaleDateString()}</p>{img.notes&&<p className="mt-1 text-xs text-muted-foreground">{img.notes}</p>}<button className="mt-1 text-xs text-red-600" disabled={uploading||busy} onClick={async()=>{if(window.confirm('Remove this customer asset?')&&await save('/projects/'+current.id+'/images/'+img.id,'DELETE',{}))await images.refetch();}}>Remove</button></div></div>)}</div>
        </div>
        <div className="flex items-center justify-between"><h3 className="font-semibold">Products</h3><button className={action} onClick={()=>{setEditing(null);document.getElementById('project-product-form')?.scrollIntoView({behavior:'smooth'});}}>+ Add product</button></div>
        {current.products.map(p=><div key={p.id} className="rounded-lg border p-3 text-sm">
          <div className="flex justify-between gap-3"><strong>{p.name}</strong></div>
          <p>{p.quantity} pcs · {current.currency} {p.sellingPrice??'Not priced'} / pc</p>
          {p.sellingPrice!==null&&<p>Line total: {money(Number(p.sellingPrice)*p.quantity,current.currency)}</p>}
          <p className="text-muted-foreground">Internal purchase cost: {p.purchasePrice??'Not set'}</p>
          
          <button className="mt-2 text-primary underline" onClick={()=>{setEditing(p);setProductFiles([]);}}>Edit proposal</button>
          <button className="ml-3 text-red-600 underline" disabled={busy} onClick={()=>{if(window.confirm('Remove this product from the project?'))void save('/projects/'+current.id+'/products/'+p.id,'DELETE',{});}}>Remove</button>
        </div>)}
        <section aria-label="Prepare project quotation" className="space-y-3 rounded-xl border border-primary/20 bg-muted/40 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0"><p className="text-xs text-muted-foreground">Project quotation · {current.customer.name}</p><p className="text-sm">{current.products.length} products · {current.products.reduce((sum,p)=>sum+p.quantity,0)} pcs</p></div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">{current.sampleQuoteId?'Linked quotation total':'Project estimate'}</p>
              {current.sampleQuoteId
                ? financialRecords.isError
                  ? <p className="text-xs text-red-600">Unable to refresh quote total. <button type="button" className="underline" onClick={()=>void financialRecords.refetch()}>Retry</button></p>
                  : linkedQuote
                    ? <><p className="text-lg font-semibold tabular-nums">{money(Number(linkedQuote.total),linkedQuote.currency)}</p><p className="text-xs text-muted-foreground">{linkedQuote.status}{financialRecords.isFetching?' · Refreshing…':''}</p></>
                    : <p className="text-sm text-muted-foreground">{financialRecords.isFetching||financialRecords.isPending?'Loading quote total…':'Linked quote unavailable'}</p>
                : <p className="text-lg font-semibold tabular-nums">{money(productTotal,current.currency)}</p>}
              {current.sampleQuoteId&&<p className="text-xs text-muted-foreground">Original product estimate: {money(productTotal,current.currency)}</p>}
              {current.products.some(p=>p.sellingPrice===null)&&<span className="text-xs text-muted-foreground">Estimate includes priced products only</span>}
            </div>
          </div>
          <button type="button" className={action+' flex w-full items-center justify-center gap-2 py-3 font-semibold'} disabled={quoteLoading||busy||uploading||(!current.sampleQuoteId&&(current.products.length===0||current.products.some(p=>p.sellingPrice===null||p.sellingPrice.trim()===''||!Number.isFinite(Number(p.sellingPrice))||Number(p.sellingPrice)<0)))} aria-busy={quoteLoading} onClick={openProjectQuote}>
            {quoteLoading?<span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"/>:<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6"/></svg>}
            <span aria-live="polite">{quoteLoading?(current.sampleQuoteId?'Opening quote…':'Preparing quote…'):(current.sampleQuoteId?'Open linked quote':'Prepare quote')}</span>
          </button>
          <p className="text-xs text-muted-foreground">{current.sampleQuoteId?'The linked quotation total updates automatically when you edit the quote. The original product estimate is kept separately.':current.products.length===0?'Add and save products first.':current.products.some(p=>p.sellingPrice===null||p.sellingPrice.trim()===''||!Number.isFinite(Number(p.sellingPrice))||Number(p.sellingPrice)<0)?'Save a valid selling price for every product before preparing the quotation.':'Opens a private quote draft with this customer, currency and all saved product names, specifications, quantities and selling prices. Review before sending.'}</p>
        </section>
        <form id="project-product-form" key={current.id+':'+(editing?.id??'new')} onSubmit={product} className="space-y-3 rounded-lg border p-3">
          <h3 className="font-semibold">{editing?'Revise product':'Add product'}</h3>
          {[
            ['name','Product name',editing?.name??''],
            ['specifications','Specifications',editing?.specifications??''],
            ['designUrl','Customer design HTTPS URL',editing?.designUrl??''],
            ['productImageUrl','Proposed product HTTPS URL',editing?.productImageUrl??''],
            ['quantity','Quantity',String(editing?.quantity??1)],
            ['sellingPrice','Selling price / piece',editing?.sellingPrice??''],
            ['purchasePrice','Internal cost / piece',editing?.purchasePrice??''],
            ['supplierNotes','Internal supplier notes',editing?.supplierNotes??''],
          ].map(([name,label,value])=><label className="block text-sm" key={name}>{label}<input className={field} name={name} defaultValue={value} required={name==='name'||name==='quantity'}/></label>)}
          <div className="space-y-2">
            <label className="block text-sm font-medium">Customer-provided images<input type="file" multiple accept="image/*" className={field+' mt-1'} onChange={e=>{setProductFiles(files=>[...files,...Array.from(e.target.files??[])]);e.target.value='';}}/></label>
            {productFiles.length>0&&<div className="space-y-1">{productFiles.map((file,index)=><div key={file.name+':'+index} className="flex items-center justify-between gap-2 rounded-md bg-muted px-2 py-1 text-xs"><span className="truncate">{file.name}</span><button type="button" className="text-red-600" onClick={()=>setProductFiles(files=>files.filter((_,i)=>i!==index))}>Remove</button></div>)}</div>}
          </div>
          {editing&&<div className="space-y-2"><h4 className="text-sm font-medium">Uploaded product images ({productImages.data?.length??0})</h4>{productImages.isLoading&&<p className="text-xs text-muted-foreground">Loading images…</p>}{productImages.isError&&<p className="text-xs text-red-600">Could not load product images. <button type="button" className="underline" onClick={()=>void productImages.refetch()}>Retry</button></p>}<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{productImages.data?.map(image=><ProductImagePreview key={image.id} image={image} endpoint={'/projects/'+current.id+'/products/'+editing.id+'/images/'+image.id+'/file'} token={token} organizationId={organizationId??undefined} disabled={busy} onRemove={()=>{if(window.confirm('Remove this product image?'))void apiFetch('/projects/'+current.id+'/products/'+editing.id+'/images/'+image.id,{...auth,method:'DELETE'}).then(()=>productImages.refetch()).catch(e=>setError(e instanceof Error?e.message:'Could not remove image'));}}/>)}</div></div>}
          <button className={action} disabled={busy} aria-busy={busy}>{busy&&<LoaderCircle aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin"/>}{editing?'Save revision':'Add product'}</button>
          {editing&&<button type="button" className="ml-3 text-sm underline" onClick={()=>{setEditing(null);setProductFiles([]);}}>Cancel editing</button>}
        </form>
      </section>}
    </div>
  </div>;
}
