'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiFetchBlob } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

type NdaDocument = { id:string; filename:string; sha256:string; sizeBytes:number; createdAt:string };

function encodePdf(file:File):Promise<string> {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>typeof reader.result==='string'?resolve(reader.result.split(',')[1]||''):reject(new Error('Could not read PDF'));
    reader.onerror=()=>reject(new Error('Could not read PDF'));
    reader.readAsDataURL(file);
  });
}

export function CustomerNdaArchive({token,org,id}:{token:string;org:string;id:string}){
  const endpoint='/customers/'+encodeURIComponent(id)+'/nda';
  const queryClient=useQueryClient();
  const key=['customer-nda',org,id];
  const docs=useQuery({queryKey:key,queryFn:()=>apiFetch<NdaDocument[]>(endpoint,{token,organizationId:org})});
  const [file,setFile]=useState<File|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [inputVersion,setInputVersion]=useState(0);
  async function upload(){
    if(!file||!confirmed||busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      if(file.size>3*1024*1024||!file.name.toLowerCase().endsWith('.pdf'))throw new Error('Choose a PDF up to 3 MB.');
      await apiFetch<NdaDocument>(endpoint,{token,organizationId:org,method:'POST',body:JSON.stringify({filename:file.name,base64:await encodePdf(file),confirmed:true})});
      setFile(null);setConfirmed(false);setInputVersion(v=>v+1);
      setMessage('Document saved.');await queryClient.invalidateQueries({queryKey:key});
    }catch(e){setError(e instanceof Error?e.message:'Could not save NDA.');}finally{setBusy(false);}
  }
  async function download(doc:NdaDocument){
    if(busy)return;
    setBusy(true);setError('');
    try{
      const blob=await apiFetchBlob(endpoint+'/'+encodeURIComponent(doc.id)+'/file',{token,organizationId:org});
      const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=doc.filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setError(e instanceof Error?e.message:'Could not download NDA.');}finally{setBusy(false);}
  }
  return <Card><CardContent className="space-y-3 py-5">
    <div><h2 className="font-semibold">Contracts &amp; NDA</h2><p className="text-sm text-muted-foreground">Private archive of customer-signed NDA PDFs. Upload a copy received from the customer. Uploading does not independently verify signatures.</p></div>
    {docs.isLoading?<p className="text-sm">Loading documents…</p>:docs.isError?<p className="text-sm text-destructive">Could not load documents. <button type="button" className="underline" onClick={()=>void docs.refetch()}>Retry</button></p>:docs.data?.length?<ul className="divide-y rounded-lg border">{docs.data.map(doc=><li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div className="min-w-0"><p className="break-all font-medium">{doc.filename}</p><p className="text-xs text-muted-foreground">Uploaded {new Date(doc.createdAt).toLocaleString()} · {Math.ceil(doc.sizeBytes/1024)} KB</p></div><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void download(doc)}>Download NDA</Button></li>)}</ul>:<p className="text-sm text-muted-foreground">No signed NDA uploaded.</p>}
    <div className="space-y-2 rounded-lg border p-3">
      <label className="block text-sm font-medium" htmlFor="nda-file">Upload signed NDA (PDF, max 3 MB)</label>
      <input key={inputVersion} id="nda-file" type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);setConfirmed(false);setError('');setMessage('');}} className="block w-full text-sm"/>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={!file||busy} onChange={e=>setConfirmed(e.target.checked)} className="mt-1"/>I confirm this is the customer-signed agreement.</label>
      <Button type="button" disabled={!file||!confirmed||busy} onClick={()=>void upload()}>{busy?'Working…':'Save signed NDA'}</Button>
    </div>
    {message&&<p role="status" className="text-sm text-emerald-700">{message}</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </CardContent></Card>;
}
