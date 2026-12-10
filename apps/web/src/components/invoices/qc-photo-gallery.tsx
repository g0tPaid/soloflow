'use client';

import {useEffect,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {LoaderCircle,Trash2,Undo2} from 'lucide-react';
import {apiFetch} from '@/lib/api';
import {compressImageFile} from '@/lib/compress-image';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';

type GalleryData={photos:{id:string;dataUrl:string}[];qcPhotoCount:number};
function NewPreview({file}:{file:File}){
  const [url,setUrl]=useState('');
  useEffect(()=>{const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string')setUrl(reader.result)};reader.readAsDataURL(file);return()=>{reader.onload=null;if(reader.readyState===FileReader.LOADING)reader.abort()}},[file]);
  return url?<img src={url} alt={file.name} className="aspect-square w-full rounded object-cover"/>:null;
}

export function SavedQcPhotoGallery({invoiceId,organizationId,token,onCountChange,onClose}:{invoiceId:string;organizationId:string;token:string;onCountChange:(count:number)=>void;onClose:()=>void}){
  const [page,setPage]=useState(1);
  const [removed,setRemoved]=useState<string[]>([]);
  const [files,setFiles]=useState<File[]>([]);
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState('');
  const [progress,setProgress]=useState<{label:string;done:number;total:number}|null>(null);
  const [preview,setPreview]=useState<string|null>(null);
  const client=useQueryClient();
  const endpoint='/invoices/'+encodeURIComponent(invoiceId)+'/qc-photos';
  const key=['saved-qc-photos',organizationId,invoiceId] as const;
  const auth={token,organizationId};
  const gallery=useQuery({queryKey:[...key,page],queryFn:()=>apiFetch<GalleryData>(endpoint+'?page='+page,auth),refetchOnMount:'always'});
  const count=gallery.data?.qcPhotoCount;
  useEffect(()=>{if(typeof count==='number')onCountChange(count)},[count,onCountChange]);
  const remaining=Math.max(0,100-(count??100)+removed.length);
  const dirty=removed.length>0||files.length>0;
  const totalPages=Math.max(1,Math.ceil((count??0)/12));
  async function save(){
    if(busy||!dirty||count===undefined)return;
    setBusy(true);setFeedback('');
    let applied=0;
    try{
      const compressed:string[]=[];
      for(const file of files){
        setProgress({label:'Preparing photos',done:compressed.length,total:files.length});
        const photo=await compressImageFile(file,{maxWidth:1600,maxHeight:1600,maxBytes:400000,quality:.85});
        if(photo.length>550000)throw Error('A photo is too large. Choose a smaller image.');
        compressed.push(photo);
      }
      const total=compressed.length+removed.length;
      const batches=Math.max(1,Math.ceil(compressed.length/5));
      for(let batch=0;batch<batches;batch++){
        const photos=compressed.slice(batch*5,batch*5+5);
        const removeIds=batch===0?removed:[];
        setProgress({label:'Saving QC changes',done:applied,total});
        const result=await apiFetch<{saved:boolean;qcPhotoCount:number}>(endpoint,{...auth,method:'PATCH',body:JSON.stringify({removeIds,photos})});
        if(result.saved!==true||typeof result.qcPhotoCount!=='number')throw Error('Server did not confirm saving.');
        applied+=photos.length+removeIds.length;
        setProgress({label:'Saving QC changes',done:applied,total});
        onCountChange(result.qcPhotoCount);
        setFiles(previous=>previous.slice(photos.length));
        if(batch===0)setRemoved([]);
        setPage(p=>Math.min(p,Math.max(1,Math.ceil(result.qcPhotoCount/12))));
      }
      setFeedback('Changes saved. Customer gallery updates automatically.');
    }catch(e){setFeedback((applied?'Some changes were saved. Remaining changes are still selected. ':'')+(e instanceof Error?e.message:'Could not save changes.'))}
    finally{
      setProgress(null);
      await Promise.all([client.invalidateQueries({queryKey:key}),client.invalidateQueries({queryKey:['invoices',organizationId]}),client.invalidateQueries({queryKey:['invoice']}),client.invalidateQueries({queryKey:['customer-activity',organizationId]})]);
      setBusy(false);
    }
  }
  return <section role="dialog" aria-label="Upload QC photos" className="space-y-3 rounded-xl border border-primary/30 bg-background p-3 shadow-md">
    <div className="flex items-center justify-between"><strong className="text-sm">Manage QC photos</strong><span className="rounded-full bg-muted px-2 py-1 text-xs tabular-nums">{count===undefined?'Loading…':count+'/100 saved'}</span></div>
    <p className="text-xs text-muted-foreground">View saved photos, mark unwanted photos for removal, or add new photos. Changes are applied when you press Save changes.</p>
    {gallery.isError?<div className="text-xs text-destructive">Could not load saved photos. <Button type="button" size="sm" variant="outline" onClick={()=>void gallery.refetch()}>Retry</Button></div>:null}
    {gallery.isLoading?<p className="text-xs text-muted-foreground">Loading saved photos…</p>:null}
    {count===0&&<p className="text-xs text-muted-foreground">No QC photos saved yet.</p>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
      {gallery.data?.photos.map((photo,i)=>{const marked=removed.includes(photo.id);return <div key={photo.id} className={'space-y-1 rounded-lg border p-1 '+(marked?'border-destructive bg-destructive/10':'')}>
        <button type="button" className="block w-full" onClick={()=>setPreview(photo.dataUrl)}><img src={photo.dataUrl} alt={'Saved QC photo '+((page-1)*12+i+1)} className={'aspect-square w-full rounded object-cover '+(marked?'opacity-40':'')} loading="lazy"/></button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} className={'w-full gap-1 '+(marked?'text-muted-foreground':'text-destructive')} onClick={()=>setRemoved(old=>marked?old.filter(id=>id!==photo.id):[...old,photo.id])}>{marked?<><Undo2 className="h-3 w-3"/>Undo</>:<><Trash2 className="h-3 w-3"/>Remove</>}</Button>
      </div>})}
    </div>
    {preview&&<div className="space-y-1 rounded-lg border p-2"><img src={preview} alt="Enlarged QC photo" className="max-h-80 w-full object-contain"/><Button type="button" size="sm" variant="outline" onClick={()=>setPreview(null)}>Close preview</Button></div>}
    {totalPages>1&&<div className="flex items-center justify-between text-xs"><Button type="button" size="sm" variant="outline" disabled={busy||page===1} onClick={()=>setPage(p=>p-1)}>Previous</Button><span>{page} / {totalPages}</span><Button type="button" size="sm" variant="outline" disabled={busy||page===totalPages} onClick={()=>setPage(p=>p+1)}>Next</Button></div>}
    <Label htmlFor={'qc-add-'+invoiceId}>Add new photos ({files.length}/{remaining})</Label>
    <Input id={'qc-add-'+invoiceId} type="file" accept="image/*" multiple disabled={busy||count===undefined} onChange={e=>{const chosen=Array.from(e.target.files??[]);e.target.value='';if(files.length+chosen.length>remaining){setFeedback('Only '+remaining+' slots available after removals.');return}setFiles(old=>[...old,...chosen]);setFeedback('')}}/>
    {files.length>0&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">{files.map((file,i)=><div key={i} className="rounded-lg border p-1"><NewPreview file={file}/><Button type="button" size="sm" variant="ghost" className="w-full text-destructive" disabled={busy} onClick={()=>setFiles(old=>old.filter((_,j)=>j!==i))}>Remove new</Button></div>)}</div>}
    {removed.length>0&&<p className="text-xs text-destructive">{removed.length} saved photo(s) marked for removal. Not deleted yet.</p>}
    {progress&&<div role="status" className="space-y-1 text-xs"><div className="flex items-center justify-between"><span className="flex items-center gap-1"><LoaderCircle className="h-3 w-3 animate-spin"/>{progress.label}…</span><span>{progress.done}/{progress.total}</span></div><progress className="h-2 w-full accent-primary" value={progress.done} max={Math.max(1,progress.total)}/></div>}
    {feedback&&<p role="status" className="text-xs">{feedback}</p>}
    <div className="flex gap-2"><Button type="button" disabled={busy||!dirty||count===undefined||files.length>remaining} onClick={()=>void save()}>{busy?<><LoaderCircle className="mr-1 h-3 w-3 animate-spin"/>Saving…</>:'Save changes'}</Button><Button type="button" variant="outline" disabled={busy} onClick={onClose}>{dirty?'Discard changes':'Close'}</Button></div>
  </section>
}
