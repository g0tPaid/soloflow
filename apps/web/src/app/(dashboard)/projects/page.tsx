'use client';

import { useState, type FormEvent } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { useOrganizationId } from '@/hooks/use-organization';
import { apiFetch, type Customer, type PaginatedResult } from '@/lib/api';
import { PROJECT_STAGES, type CustomerProject, type ProjectProduct } from '@/lib/customer-projects';
import { ProjectProgress } from '@/components/customer-projects';

type AdminProduct = ProjectProduct & { purchasePrice?:string|null; supplierNotes?:string|null };
type AdminProject = Omit<CustomerProject,'products'> & { customer:{id:string;name:string}; published:boolean; products:AdminProduct[] };
const field='w-full rounded-lg border bg-background px-3 py-2 text-sm';
const action='rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50';

export default function ProjectsPage() {
  const {data:session}=useSession();
  const {organizationId,organization}=useOrganizationId();
  const token=session?.accessToken;
  const allowed=organization?.role==='OWNER'||organization?.role==='ADMIN';
  const enabled=!!token&&!!organizationId&&allowed;
  const auth={token,organizationId:organizationId??undefined};
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState('');
  const [editing,setEditing]=useState<AdminProduct|null>(null);
  const projects=useQuery({queryKey:['sourcing-projects',organizationId],queryFn:()=>apiFetch<AdminProject[]>('/projects',auth),enabled});
  const customers=useQuery({queryKey:['project-customers',organizationId],queryFn:()=>apiFetch<PaginatedResult<Customer>>('/customers?limit=100',auth),enabled});
  const current=projects.data?.find(p=>p.id===selected);
  async function save(endpoint:string,method:string,body:unknown) {
    if(busy||!enabled)return false;
    setBusy(true);setError('');
    try{await apiFetch(endpoint,{...auth,method,body:JSON.stringify(body)});await projects.refetch();return true;}
    catch(e){setError(e instanceof Error?e.message:'Could not save');return false;}
    finally{setBusy(false);}
  }
  async function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;const data=Object.fromEntries(new FormData(form));
    if(await save('/projects','POST',data))form.reset();
  }
  async function product(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!current)return;const form=e.currentTarget;const data=Object.fromEntries(new FormData(form));
    const body={...data,quantity:Number(data.quantity),...(editing?{revision:editing.revision}:{})};
    const ok=await save('/projects/'+current.id+'/products'+(editing?'/'+editing.id:''),editing?'PATCH':'POST',body);
    if(ok){setEditing(null);form.reset();}
  }
  if(!enabled)return <p className="text-sm text-muted-foreground">Sign in as a workspace owner or admin to manage projects.</p>;
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-semibold">Projects</h1><p className="text-muted-foreground">Custom designs, sourcing and product approvals.</p></header>
    {error&&<p role="alert" className="rounded-lg border border-red-400 p-3 text-sm text-red-700">{error}</p>}
    <form onSubmit={create} className="space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">Create project</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Customer<select className={field} name="customerId" required defaultValue=""><option value="" disabled>Select customer</option>{customers.data?.data.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="text-sm">Project name<input className={field} name="name" required maxLength={200}/></label>
        <label className="text-sm">Currency<input className={field} name="currency" defaultValue="USD" required maxLength={3}/></label>
        <label className="text-sm">Requirements<textarea className={field} name="description" maxLength={5000}/></label>
      </div>
      <button className={action} disabled={busy}>Create project</button>
    </form>
    {projects.isError&&<p role="alert">Could not load projects. <button onClick={()=>void projects.refetch()}>Retry</button></p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(240px,1fr)_2fr]">
      <div className="space-y-2">
        <h2 className="font-semibold">All projects</h2>
        {projects.data?.map(p=><button key={p.id} onClick={()=>{setSelected(p.id);setEditing(null);}} className={'w-full rounded-xl border p-3 text-left '+(p.id===selected?'border-primary':'')}>
          <strong>{p.name}</strong><p className="text-xs text-muted-foreground">{p.customer.name} · {p.stage}</p><p className="text-xs">{p.published?'Published':'Private draft'}</p>
        </button>)}
      </div>
      {current&&<section className="space-y-4 rounded-xl border p-4">
        <h2 className="text-xl font-semibold">{current.name}</h2>
        <ProjectProgress stage={current.stage}/>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Project stage" className={field} value={current.stage} disabled={busy} onChange={e=>void save('/projects/'+current.id,'PATCH',{stage:e.target.value})}>{PROJECT_STAGES.map(s=><option key={s}>{s}</option>)}</select>
          <button className={action} disabled={busy} onClick={()=>void save('/projects/'+current.id,'PATCH',{published:!current.published})}>{current.published?'Hide from customer':'Publish to customer'}</button>
        </div>
        <h3 className="font-semibold">Products</h3>
        {current.products.map(p=><div key={p.id} className="rounded-lg border p-3 text-sm">
          <div className="flex justify-between gap-3"><strong>{p.name}</strong><span>{p.decision.replaceAll('_',' ')}</span></div>
          <p>{p.quantity} pcs · {current.currency} {p.sellingPrice??'Not priced'} / pc</p>
          <p className="text-muted-foreground">Internal purchase cost: {p.purchasePrice??'Not set'}</p>
          {p.customerComment&&<p>Customer: {p.customerComment}</p>}
          <button className="mt-2 text-primary underline" onClick={()=>setEditing(p)}>Edit proposal</button>
        </div>)}
        <form key={current.id+':'+(editing?.id??'new')} onSubmit={product} className="space-y-3 rounded-lg border p-3">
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
          <button className={action} disabled={busy}>{editing?'Save revision':'Add product'}</button>
          {editing&&<button type="button" className="ml-3 text-sm underline" onClick={()=>setEditing(null)}>Cancel editing</button>}
        </form>
      </section>}
    </div>
  </div>;
}
