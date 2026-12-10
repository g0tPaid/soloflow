'use client';

import {useEffect,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {ImagePlus,LoaderCircle} from 'lucide-react';
import {apiFetch} from '@/lib/api';
import {compressImageFile} from '@/lib/compress-image';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';

type ShipmentPhoto={photo:string|null;weight:string|number|null};
export function ShipmentPhotoUpload({invoiceId,organizationId,token,idPrefix,disabled}:{invoiceId:string;organizationId:string;token:string;idPrefix:string;disabled?:boolean}){
  const client=useQueryClient();
  const key=['shipment-photo',organizationId,invoiceId] as const;
  const endpoint='/invoices/'+encodeURIComponent(invoiceId)+'/shipment-photo';
  const auth={token,organizationId};
  const query=useQuery({queryKey:key,queryFn:()=>apiFetch<ShipmentPhoto>(endpoint,auth)});
  const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState('');
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState('');
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    setPreview('');
    if(!file)return;
    const reader=new FileReader();
    reader.onload=()=>{if(typeof reader.result==='string')setPreview(reader.result)};
    reader.readAsDataURL(file);
    return()=>{reader.onload=null;if(reader.readyState===FileReader.LOADING)reader.abort()};
  },[file]);
  async function save(){
    if(!file||busy||disabled)return;
    setBusy(true);setFeedback('Preparing photo…');setFailed(false);
    try{
      const photo=await compressImageFile(file,{maxWidth:1600,maxHeight:1600,maxBytes:400000,quality:.85});
      if(photo.length>550000)throw Error('Choose a smaller shipment photo.');
      setFeedback('Uploading shipment photo…');
      const result=await apiFetch<ShipmentPhoto&{saved:boolean}>(endpoint,{...auth,method:'POST',body:JSON.stringify({photo})});
      if(!result.saved||result.photo!==photo)throw Error('The server did not confirm saving.');
      client.setQueryData(key,{photo:result.photo,weight:result.weight});
      setFile(null);setFeedback('Shipment photo saved. Customer portal updated.');
      await client.invalidateQueries({queryKey:['invoices',organizationId]});
    }catch(e){setFailed(true);setFeedback(e instanceof Error?e.message:'Could not upload shipment photo.')}
    finally{setBusy(false)}
  }
  return <section className="space-y-2 rounded-lg border p-2.5" aria-label="Shipment photo">
    <div className="flex items-center justify-between gap-2"><Label htmlFor={idPrefix+'-shipment-photo'} className="flex items-center gap-1.5"><ImagePlus className="h-4 w-4"/>Shipment photo</Label>{query.data?.photo&&<span className="text-xs text-emerald-600 dark:text-emerald-400">Saved</span>}</div>
    {query.isLoading&&<p className="text-xs text-muted-foreground">Loading saved photo…</p>}
    {query.isError&&<p className="text-xs text-destructive">Could not load saved photo. <button type="button" className="underline" onClick={()=>void query.refetch()}>Retry</button></p>}
    {query.data?.photo&&<div className="space-y-1"><img src={query.data.photo} alt="Saved shipment photo" className="max-h-40 max-w-full rounded border object-contain"/><p className="text-[10px] text-muted-foreground">Current customer-visible photo</p></div>}
    {file&&preview&&<div className="space-y-1"><img src={preview} alt="New shipment photo preview" className="max-h-40 max-w-full rounded border object-contain"/><p className="text-[10px] text-muted-foreground">New photo — not saved yet</p></div>}
    <Input id={idPrefix+'-shipment-photo'} type="file" accept="image/*" disabled={busy||disabled} onChange={e=>{setFile(e.target.files?.[0]??null);e.target.value='';setFeedback('');setFailed(false)}}/>
    <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={!file||busy||disabled} onClick={()=>void save()}>{busy?<><LoaderCircle className="mr-1 h-3 w-3 animate-spin"/>Saving…</>:'Save shipment photo'}</Button>{file&&<Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>{setFile(null);setFeedback('')}}>Discard</Button>}</div>
    {feedback&&<p role={failed?'alert':'status'} className={'text-xs '+(failed?'text-destructive':'text-muted-foreground')}>{feedback}</p>}
    <p className="text-[10px] text-muted-foreground">Saving a photo does not change the shipment stage or tracking number.</p>
  </section>
}
