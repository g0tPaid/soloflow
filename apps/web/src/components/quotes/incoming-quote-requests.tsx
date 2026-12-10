'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export type PortalQuoteRequest = {
  id:string; customerId:string; description:string; links:string[]; quantity:number|null;
  status:string; quoteId:string|null; createdAt:string;
  customer:{id:string;name:string;currency:string}; photos?:string[];
};
const labels:Record<string,string>={RECEIVED:'Received',UNDER_REVIEW:'Under review',SOURCING:'Sourcing in progress',QUOTE_PREPARED:'Quote prepared',CLOSED:'Closed'};

export function IncomingQuoteRequests({token,organizationId}:{token:string;organizationId:string}) {
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const auth={token,organizationId};
  const list=useQuery({queryKey:['incoming-rfqs',organizationId,page],queryFn:()=>apiFetch<PortalQuoteRequest[]>('/quote-requests?page='+page,auth),refetchInterval:30000});
  const detail=useQuery({queryKey:['incoming-rfq',organizationId,selected],queryFn:()=>apiFetch<PortalQuoteRequest>('/quote-requests/'+encodeURIComponent(selected!),auth),enabled:!!selected});
  const requests=list.data?.slice(0,30)??[];
  async function updateStatus(id:string,status:string){
    setBusy(true);setError('');
    try{await apiFetch('/quote-requests/'+encodeURIComponent(id),{...auth,method:'PATCH',body:JSON.stringify({status})});await list.refetch();await detail.refetch()}
    catch(e){setError(e instanceof Error?e.message:'Could not update request')}
    finally{setBusy(false)}
  }
  return <Card className="border-primary/20"><CardContent className="space-y-3 p-4">
    <div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold">Incoming Quote Requests</h2><p className="text-xs text-muted-foreground">Product requests submitted through customer private links</p></div><Button type="button" variant="outline" size="sm" disabled={list.isFetching} onClick={()=>void list.refetch()}>Refresh</Button></div>
    {list.isLoading&&<p className="text-sm text-muted-foreground">Loading requests…</p>}
    {list.isError&&<p role="alert" className="text-sm text-destructive">Could not load quote requests.</p>}
    {list.isSuccess&&!requests.length&&<p className="text-sm text-muted-foreground">No requests on this page.</p>}
    {requests.map(r=><div key={r.id} className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{r.customer.name}</strong><span className="rounded-full bg-muted px-2 py-1 text-xs">{labels[r.status]??r.status}</span></div>
      <p className="line-clamp-2 whitespace-pre-wrap break-words text-sm">{r.description||'Product photo or link request'}</p>
      <p className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleString()} · {r.quantity===null?'Quantity not specified':r.quantity+' pieces'} · {r.links.length} links</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={()=>{setSelected(selected===r.id?null:r.id);setError('')}}>{selected===r.id?'Hide requirements':'View requirements'}</Button>
        {r.quoteId?<Button asChild size="sm" variant="outline"><Link href={'/quotes/'+encodeURIComponent(r.quoteId)}>Open linked quote</Link></Button>:r.status!=='CLOSED'?<Button asChild size="sm"><Link href={'/quotes/new?rfqId='+encodeURIComponent(r.id)}>Prepare Quote</Link></Button>:null}
      </div>
      {selected===r.id&&<div className="space-y-3 border-t pt-3">
        {detail.isLoading&&<p className="text-sm">Loading requirements…</p>}
        {detail.isError&&<p role="alert" className="text-sm text-destructive">Could not load requirements.</p>}
        {detail.data?.id===r.id&&<>
          <p className="whitespace-pre-wrap break-words text-sm">{detail.data.description||'No description supplied.'}</p>
          {detail.data.links.length>0&&<div className="space-y-1"><p className="text-xs font-medium">Product links</p>{detail.data.links.map((url,i)=><a key={i} href={url} target="_blank" rel="noopener noreferrer" className="block break-all text-xs text-primary underline">{url}</a>)}</div>}
          <p className="text-xs font-medium">Product photos ({detail.data.photos?.length??0})</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{detail.data.photos?.map((photo,i)=><a key={i} href={photo} download={'product-'+(i+1)+'.jpg'} className="block"><img src={photo} alt={'Product photo '+(i+1)} className="aspect-square w-full rounded-md border object-contain" loading="lazy"/></a>)}</div>
          {!r.quoteId&&<label className="block text-xs">Request status<select className="ml-2 rounded border bg-background p-1 text-sm" disabled={busy} value={r.status} onChange={e=>void updateStatus(r.id,e.target.value)}>{Object.entries(labels).filter(([key])=>key!=='QUOTE_PREPARED').map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
          {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
        </>}
      </div>}
    </div>)}
    <div className="flex gap-2">{page>1&&<Button size="sm" variant="outline" onClick={()=>{setSelected(null);setPage(p=>p-1)}}>Previous</Button>}{(list.data?.length??0)>30&&<Button size="sm" variant="outline" onClick={()=>{setSelected(null);setPage(p=>p+1)}}>Next</Button>}</div>
  </CardContent></Card>
}
