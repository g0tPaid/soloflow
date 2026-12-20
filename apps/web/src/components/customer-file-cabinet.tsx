'use client';
import { useEffect,useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FolderOpen,Upload,Download,Eye,Trash2,FileText,Image as ImageIcon,Video,RefreshCw } from 'lucide-react';
import { apiFetch,apiFetchBlob,apiUpload } from '@/lib/api';

type CabinetFile={id:string;name:string;folder:string;contentType:string;sizeBytes:string;shared:boolean;source:string;createdAt:string;projectId:string|null;productId:string|null;staffSeenAt:string|null};
type Props={customerId:string;customerName:string;projectId?:string;products?:{id:string;name:string}[];token?:string;organizationId?:string};
const field='w-full rounded-lg border bg-background px-3 py-2 text-sm';
const btn='inline-flex items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-medium disabled:opacity-50';
const defaults=['Photos','PDF & Documents','Logos & Designs','Videos','Other files','Product references'];
const isImage=(f:CabinetFile)=>['image/jpeg','image/png','image/webp','image/gif'].includes(f.contentType);
export function CustomerFileCabinet({customerId,customerName,projectId,products=[],token,organizationId}:Props){
  const auth={token,organizationId};
  const endpoint='/projects/customer-files/'+encodeURIComponent(customerId);
  const files=useQuery({queryKey:['customer-cabinet',organizationId,customerId],queryFn:()=>apiFetch<CabinetFile[]>(endpoint,auth),enabled:!!token&&!!organizationId,refetchOnWindowFocus:'always'});
  const [folder,setFolder]=useState(''),[category,setCategory]=useState('All'),[search,setSearch]=useState(''),[productId,setProductId]=useState(''),[linkProject,setLinkProject]=useState(!!projectId);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[preview,setPreview]=useState<{url:string;name:string}|null>(null);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
  const rows=files.data??[];
  const folders=[...new Set([...defaults,...rows.map(f=>f.folder)])];
  const visible=rows.filter(f=>(category==='All'||category===f.folder)&&[f.name,f.folder].join(' ').toLowerCase().includes(search.toLowerCase()));
  const unread=rows.filter(f=>f.source==='CUSTOMER'&&!f.staffSeenAt).length;
  async function upload(selected:FileList|null){
    if(!selected?.length||busy)return; setBusy(true);setError('');setMessage('');
    const list=Array.from(selected);let done=0;
    try{
      for(const file of list){
        setMessage('Uploading '+(done+1)+' of '+list.length+'…');
        const params=new URLSearchParams();if(folder.trim())params.set('folder',folder.trim());
        if(linkProject&&projectId){params.set('projectId',projectId);if(productId)params.set('productId',productId);}
        await apiUpload(endpoint+'?'+params.toString(),file,auth);done++;
      }
      setMessage(done+' files uploaded privately. Share individual files when ready.');
    }catch(e){setError((e instanceof Error?e.message:'Upload failed')+' · '+done+' uploaded.');}
    finally{await files.refetch();setBusy(false);}
  }
  async function change(f:CabinetFile,patch:Record<string,unknown>){
    setBusy(true);setError('');
    try{await apiFetch(endpoint+'/'+f.id,{...auth,method:'PATCH',body:JSON.stringify(patch)});await files.refetch();}
    catch(e){setError(e instanceof Error?e.message:'Update failed');}
    finally{setBusy(false);}
  }
  async function openFile(f:CabinetFile,previewOnly=false){
    setBusy(true);setError('');
    try{
      const blob=await apiFetchBlob(endpoint+'/'+f.id+'/file',auth);
      const url=URL.createObjectURL(blob);
      if(previewOnly&&isImage(f))setPreview({url,name:f.name});
      else{const a=document.createElement('a');a.href=url;a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
      if(f.source==='CUSTOMER'&&!f.staffSeenAt)await apiFetch(endpoint+'/'+f.id,{...auth,method:'PATCH',body:JSON.stringify({markRead:true})});
      await files.refetch();
    }catch(e){setError(e instanceof Error?e.message:'Could not open file');}finally{setBusy(false);}
  }
  async function remove(f:CabinetFile){
    if(!confirm('Delete '+f.name+' from this customer’s file cabinet? This also removes it from the private link.'))return;
    setBusy(true);setError('');try{await apiFetch(endpoint+'/'+f.id,{...auth,method:'DELETE'});await files.refetch();}catch(e){setError(e instanceof Error?e.message:'Could not delete');}finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="flex items-center gap-2 text-base font-semibold"><FolderOpen size={19}/> Customer Files &amp; Products {unread>0&&<span className="rounded-full bg-red-600 px-2 text-xs text-white">{unread} new</span>}</h3><p className="text-xs text-muted-foreground">{customerName} · All projects · {rows.length} files</p></div><button type="button" className={btn} disabled={files.isFetching||busy} onClick={()=>void files.refetch()}><RefreshCw size={14}/> Refresh</button></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{folders.map(f=><button type="button" key={f} onClick={()=>setCategory(category===f?'All':f)} className={'rounded-lg border p-3 text-left text-sm '+(category===f?'border-primary bg-primary/5':'')}><FolderOpen size={17} className="mb-1 text-muted-foreground"/><span className="block break-words font-medium">{f}</span><span className="text-xs text-muted-foreground">{rows.filter(x=>x.folder===f).length} files</span></button>)}</div>
    <div className="grid gap-2 rounded-xl border border-dashed p-3 sm:grid-cols-2">
      <label className="text-xs">Folder (automatic if blank)<input className={field} list={'cabinet-folders-'+customerId} value={folder} placeholder="Choose or create folder" onChange={e=>setFolder(e.target.value)} maxLength={80}/><datalist id={'cabinet-folders-'+customerId}>{folders.map(f=><option key={f} value={f}/>)}</datalist></label>
      {projectId&&<div className="space-y-1"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={linkProject} onChange={e=>setLinkProject(e.target.checked)}/> Link to this project</label>{linkProject&&<select aria-label="Link to product" className={field} value={productId} onChange={e=>setProductId(e.target.value)}><option value="">Project only</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}</div>}
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary p-3 text-sm font-medium text-primary-foreground sm:col-span-2"><Upload size={16}/>{busy?'Working…':'Upload files (up to 25 MB each)'}<input type="file" multiple className="sr-only" disabled={busy} accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.mp4,.mov,.webm,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.psd,.ai,.eps,.svg,.csv,.txt" onChange={e=>{void upload(e.target.files);e.target.value='';}}/></label>
      <p className="text-xs text-muted-foreground sm:col-span-2">Files are private until you explicitly share them. Photos, videos, documents, design files and ZIP archives.</p>
    </div>
    {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}{message&&<p role="status" className="text-sm text-muted-foreground">{message}</p>}
    <div className="flex gap-2"><input type="search" aria-label="Search files" className={field} value={search} placeholder="Search files" onChange={e=>setSearch(e.target.value)}/><select aria-label="Filter folder" className="max-w-[45%] rounded-lg border bg-background p-2 text-sm" value={category} onChange={e=>setCategory(e.target.value)}><option>All</option>{folders.map(f=><option key={f}>{f}</option>)}</select></div>
    {files.isError&&<p role="alert" className="text-sm text-red-600">Could not load files. Use Refresh to retry.</p>}
    {!visible.length&&!files.isError&&<p className="py-3 text-center text-sm text-muted-foreground">{files.isPending?'Loading files…':'No files in this folder yet.'}</p>}
    <div className="space-y-2">{visible.map(f=><div key={f.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-3"><div className="text-muted-foreground">{isImage(f)?<ImageIcon size={22}/>:f.contentType.startsWith('video/')?<Video size={22}/>:<FileText size={22}/>}</div><div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{f.name}</p><p className="text-xs text-muted-foreground">{f.folder} · {(Number(f.sizeBytes)/1048576).toFixed(2)} MB · {f.source==='CUSTOMER'?'Customer upload':'Staff upload'}{f.productId?' · Product linked':f.projectId?' · Project linked':''}</p></div><span className={'rounded-full px-2 py-1 text-xs '+(f.shared?'bg-green-100 text-green-800':'bg-muted text-muted-foreground')}>{f.shared?'Shared':'Private'}</span>{f.source==='CUSTOMER'&&!f.staffSeenAt&&<span className="rounded-full bg-red-100 px-2 py-1 text-xs text-red-700">New</span>}<div className="flex w-full flex-wrap gap-1">{isImage(f)&&<button className={btn} type="button" disabled={busy} onClick={()=>void openFile(f,true)}><Eye size={14}/> Preview</button>}<button className={btn} type="button" disabled={busy} onClick={()=>void openFile(f)}><Download size={14}/> Download</button><button className={btn} type="button" disabled={busy} onClick={()=>{if(f.shared||confirm('Share '+f.name+' with '+customerName+' on the private link?'))void change(f,{shared:!f.shared});}}>{f.shared?'Make private':'Share'}</button><button className={btn} type="button" disabled={busy} onClick={()=>{const name=prompt('Rename file, keeping the extension',f.name);if(name&&name!==f.name)void change(f,{name});}}>Rename</button><button className={btn} type="button" disabled={busy} onClick={()=>{const folder=prompt('Move to folder',f.folder);if(folder&&folder!==f.folder)void change(f,{folder});}}>Move</button><button className={btn+' text-red-600'} type="button" disabled={busy} onClick={()=>void remove(f)}><Trash2 size={14}/> Delete</button></div></div>)}</div>
    {preview&&<div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={preview.name}><div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-xl bg-background p-3"><div className="mb-2 flex justify-between"><p className="font-medium break-all">{preview.name}</p><button type="button" className={btn} onClick={()=>setPreview(null)}>Close</button></div><img src={preview.url} alt={preview.name} className="mx-auto max-h-[72vh] max-w-full object-contain"/></div></div>}
  </section>;
}
