'use client';

import {useState} from 'react';
import {useSession} from 'next-auth/react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Megaphone,Pin,Pencil,Trash2,LoaderCircle,Paperclip,MessageCircle} from 'lucide-react';
import {apiFetch} from '@/lib/api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Card,CardContent} from '@/components/ui/card';

type Attachment={id:string;name:string;mime:string};
type Update={id:string;title:string;message:string;pinned:boolean;createdAt:string;updatedAt:string;attachments:Attachment[]};
type UpdatePage={updates:Update[];hasMore:boolean};
const supported=['image/jpeg','image/png','application/pdf','video/mp4'];
const maxBytes=5*1024*1024;
function encodeFile(file:File):Promise<{name:string;mime:string;data:string}>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Could not read '+file.name));
    reader.onload=()=>{const value=String(reader.result);const split=value.indexOf(',');if(split<0)reject(new Error('Could not read file'));else resolve({name:file.name.slice(0,120),mime:file.type,data:value.slice(split+1)})};
    reader.readAsDataURL(file);
  });
}
export function CustomerUpdatesPanel({customerId,organizationId,phone}:{customerId:string;organizationId:string;phone?:string|null}){
  const {data:session}=useSession();
  const token=session?.accessToken;
  const client=useQueryClient();
  const [page,setPage]=useState(1);
  const [title,setTitle]=useState('');
  const [message,setMessage]=useState('');
  const [pinned,setPinned]=useState(false);
  const [files,setFiles]=useState<File[]>([]);
  const [edit,setEdit]=useState<Update|null>(null);
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState('');
  const [failed,setFailed]=useState(false);
  const [published,setPublished]=useState(false);
  const auth={token,organizationId};
  const endpoint='/customers/'+encodeURIComponent(customerId)+'/updates';
  const key=['customer-updates',organizationId,customerId];
  const query=useQuery({queryKey:[...key,page],queryFn:()=>apiFetch<UpdatePage>(endpoint+'?page='+page,auth),enabled:!!token});
  const international=(phone??'').replace(/[\s()-]/g,'').replace(/^00/,'+');
  const whatsApp=/^\+[1-9]\d{6,14}$/.test(international)?'https://wa.me/'+international.slice(1)+'?text='+encodeURIComponent('Hello! We have posted a new update for you in your Sourcing Center private dashboard. Please open your dashboard to view it.'):null;
  function reset(){setTitle('');setMessage('');setPinned(false);setFiles([]);setEdit(null)}
  async function change(work:()=>Promise<unknown>,success:string,after?:()=>void){
    if(busy||!token)return;
    setBusy(true);setFeedback('');setFailed(false);setPublished(false);
    try{await work();after?.();setFeedback(success);await client.invalidateQueries({queryKey:key})}
    catch(e){setFailed(true);setFeedback(e instanceof Error?e.message:'Could not save update.')}
    finally{setBusy(false)}
  }
  async function publish(){
    if(!message.trim())return;
    await change(async()=>{
      const body={title:title.trim(),message:message.trim(),pinned,...(!edit?{attachments:await Promise.all(files.map(encodeFile))}:{})};
      const result=await apiFetch<Update|{ok:boolean}>(endpoint+(edit?'/'+encodeURIComponent(edit.id):''),{...auth,method:edit?'PATCH':'POST',body:JSON.stringify(body)});
      if(!result||(!('id' in result)&&!result.ok))throw Error('Server did not confirm the update.');
    },edit?'Update saved.':'Update published to the customer dashboard.',()=>{setPublished(true);reset();setPage(1)});
  }
  async function download(file:Attachment){
    await change(async()=>{
      const result=await apiFetch<{name:string;mime:string;data:string}>(endpoint+'/attachment/'+encodeURIComponent(file.id),auth);
      const bytes=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:result.mime}));
      const link=document.createElement('a');link.href=url;link.download=result.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    },'Attachment opened for download.');
  }
  return <Card className="border-primary/25"><CardContent className="space-y-3 p-4">
    <div className="flex items-center gap-2"><Megaphone className="h-4 w-4 text-primary"/><h2 className="font-semibold text-sm">Customer Updates</h2></div>
    <p className="text-xs text-muted-foreground">Publish private updates visible only in this customer's dashboard.</p>
    <div className="space-y-2">
      <Label htmlFor={'update-title-'+customerId}>Title (optional)</Label>
      <Input id={'update-title-'+customerId} value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} disabled={busy} placeholder="Product sourcing update"/>
      <Label htmlFor={'update-message-'+customerId}>Message</Label>
      <textarea id={'update-message-'+customerId} rows={3} value={message} onChange={e=>setMessage(e.target.value)} maxLength={4000} disabled={busy} placeholder="Enter your latest update..." className="w-full rounded-md border bg-background p-2 text-sm"/>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={pinned} onChange={e=>setPinned(e.target.checked)} disabled={busy}/> Pin this update</label>
      {!edit?<><Label htmlFor={'update-files-'+customerId} className="flex items-center gap-1"><Paperclip className="h-3.5 w-3.5"/> Attach photos, PDF or short MP4 video (optional)</Label>
        <Input id={'update-files-'+customerId} type="file" multiple accept="image/jpeg,image/png,application/pdf,video/mp4" disabled={busy} onChange={e=>{const next=[...files,...Array.from(e.target.files??[])];e.target.value='';if(next.length>3||next.some(f=>!supported.includes(f.type))||next.reduce((sum,f)=>sum+f.size,0)>maxBytes){setFailed(true);setFeedback('Choose up to 3 JPEG, PNG, PDF or MP4 files, 5 MB total.');return}setFiles(next);setFeedback('');setFailed(false)}}/>
        {files.map((f,i)=><div key={i} className="flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate">{f.name}</span><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>setFiles(old=>old.filter((_,j)=>j!==i))}>Remove</Button></div>)}
        <p className="text-[10px] text-muted-foreground">Up to 3 attachments, 5 MB total.</p></>:<p className="text-xs text-muted-foreground">Editing text and pin status. Existing attachments are preserved.</p>}
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={busy||!token||!message.trim()} onClick={()=>void publish()}>{busy?<><LoaderCircle className="mr-1 h-3 w-3 animate-spin"/>Saving…</>:edit?'Save changes':'Publish update'}</Button>{edit&&<Button type="button" variant="outline" size="sm" disabled={busy} onClick={reset}>Cancel</Button>}</div>
      {feedback&&<p role={failed?'alert':'status'} className={'text-xs '+(failed?'text-destructive':'text-muted-foreground')}>{feedback}</p>}
      {published&&whatsApp&&<a href={whatsApp} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md bg-[#128C7E] px-3 py-2 text-xs text-white"><MessageCircle className="h-3.5 w-3.5"/>Notify via WhatsApp (send manually)</a>}
    </div>
    <div className="space-y-2 border-t pt-3"><h3 className="text-xs font-semibold">Published updates</h3>
      {query.isLoading&&<p className="text-xs text-muted-foreground">Loading updates…</p>}
      {query.isError&&<p className="text-xs text-destructive">Could not load updates. <button className="underline" onClick={()=>void query.refetch()}>Retry</button></p>}
      {query.data?.updates?.length===0&&<p className="text-xs text-muted-foreground">No updates yet.</p>}
      {query.data?.updates?.map(u=><div key={u.id} className="space-y-1.5 rounded-lg border p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1"><span className="text-[10px] text-muted-foreground">{new Date(u.createdAt).toLocaleString()}{u.pinned?' · Pinned':''}</span>
          <div className="flex gap-1"><Button type="button" size="sm" variant="ghost" disabled={busy} title={u.pinned?'Unpin':'Pin'} aria-label={u.pinned?'Unpin update':'Pin update'} onClick={()=>void change(()=>apiFetch(endpoint+'/'+encodeURIComponent(u.id),{...auth,method:'PATCH',body:JSON.stringify({title:u.title,message:u.message,pinned:!u.pinned})}),u.pinned?'Update unpinned.':'Update pinned.')}><Pin className="h-3 w-3"/></Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label="Edit update" onClick={()=>{setEdit(u);setTitle(u.title);setMessage(u.message);setPinned(u.pinned);setFiles([]);setPublished(false);setFeedback('')}}><Pencil className="h-3 w-3"/></Button>
          <Button type="button" size="sm" variant="ghost" className="text-destructive" disabled={busy} aria-label="Delete update" onClick={()=>{if(window.confirm('Delete this update from the customer dashboard?'))void change(()=>apiFetch(endpoint+'/'+encodeURIComponent(u.id),{...auth,method:'DELETE'}),'Update deleted.',()=>{if(edit?.id===u.id)reset()})}}><Trash2 className="h-3 w-3"/></Button></div></div>
        {u.title&&<h4 className="text-sm font-medium break-words">{u.title}</h4>}
        <p className="whitespace-pre-wrap break-words text-sm">{u.message}</p>
        {u.attachments.map(f=><button type="button" key={f.id} disabled={busy} className="flex max-w-full items-center gap-1 text-xs underline" onClick={()=>void download(f)}><Paperclip className="h-3 w-3 shrink-0"/><span className="truncate">{f.name}</span></button>)}
      </div>)}
      {(page>1||query.data?.hasMore)&&<div className="flex items-center justify-between text-xs"><Button size="sm" variant="outline" type="button" disabled={page===1||busy} onClick={()=>setPage(p=>p-1)}>Previous</Button><span>Page {page}</span><Button size="sm" variant="outline" type="button" disabled={!query.data?.hasMore||busy} onClick={()=>setPage(p=>p+1)}>Next</Button></div>}
    </div>
  </CardContent></Card>;
}
