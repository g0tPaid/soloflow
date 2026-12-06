'use client';
import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {apiFetch} from '@/lib/api';
type Meeting={id:string;startsAt:string;endsAt:string;timeZone:string;status:string;meetUrl:string|null;whatsappStatus?:string};
type Status={configured:boolean;connected:boolean;meetings:Meeting[]};
const zones=['Asia/Shanghai','Asia/Dubai','Asia/Kolkata','Asia/Riyadh','Europe/London','Europe/Paris','America/New_York','America/Chicago','America/Los_Angeles','Australia/Sydney','Pacific/Auckland','UTC'];
export function CustomerMeetings({token,org,id}:{token:string;org:string;id:string}){
 const [expanded,setExpanded]=useState(false),[localStart,setStart]=useState(''),[zone,setZone]=useState('Asia/Shanghai'),[duration,setDuration]=useState(30),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[requestId,setRequestId]=useState(''),[notifyWhatsApp,setNotifyWhatsApp]=useState(false);
 const client=useQueryClient(),queryKey=['google-calendar',org,id,token.slice(-12)],path='/google-calendar/customers/'+encodeURIComponent(id);
 const opts={token,organizationId:org};
 const q=useQuery({queryKey,queryFn:()=>apiFetch<Status>(path,opts),enabled:expanded,retry:false});
 async function action(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'Google Calendar request failed');}finally{setBusy(false);}}
 function reset(){setRequestId('');}
 function format(m:Meeting){return new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:m.timeZone}).format(new Date(m.startsAt))+' ('+m.timeZone+')';}
 return <section className="rounded-xl border bg-card p-4 space-y-3">
  <button type="button" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={()=>setExpanded(!expanded)}>{expanded?'Close meetings':'Schedule Meeting'}</button>
  {expanded&&<>
   <p className="text-sm text-muted-foreground">Create a private calendar appointment and Google Meet link. Google Calendar invitations are not sent. WhatsApp meeting details can be sent automatically with customer consent.</p>
   {q.isLoading&&<p>Loading Google Calendar…</p>}
   {q.isError&&<p className="text-sm text-destructive">{q.error.message}</p>}
   {q.data&&!q.data.configured&&<p className="text-sm text-destructive">Google Calendar credentials are not configured on the API.</p>}
   {q.data?.configured&&!q.data.connected&&<button disabled={busy} className="rounded-lg border px-3 py-2 text-sm" onClick={()=>void action(async()=>{const r=await apiFetch<{url:string}>(path+'/connect',{...opts,method:'POST'});window.location.assign(r.url);})}>Connect Google Calendar</button>}
   {q.data?.connected&&<>
    <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-green-600">Google Calendar connected</span><button disabled={busy} className="text-xs underline" onClick={()=>{if(window.confirm('Disconnect Google Calendar from SoloFlow? Existing meetings remain in Google Calendar.'))void action(async()=>{await apiFetch('/google-calendar/connection',{...opts,method:'DELETE'});await client.invalidateQueries({queryKey});});}}>Disconnect</button></div>
    <form className="grid gap-3 sm:grid-cols-3" onSubmit={e=>{e.preventDefault();if(busy)return;const rid=requestId||'m'+crypto.randomUUID().replace(/-/g,'');setRequestId(rid);void action(async()=>{const m=await apiFetch<Meeting>(path+'/meetings',{...opts,method:'POST',body:JSON.stringify({requestId:rid,localStart,timeZone:zone,duration,notifyWhatsApp})});setMessage(m.meetUrl?'Meeting created. WhatsApp: '+(m.whatsappStatus??'not_sent').replaceAll('_',' '):'Meeting saved; Google Meet link is pending. Refresh below to complete the notification.');setRequestId('');setStart('');setNotifyWhatsApp(false);await client.invalidateQueries({queryKey});});}}>
     <label className="grid gap-1 text-sm">Date and time<input required type="datetime-local" value={localStart} disabled={busy} onChange={e=>{setStart(e.target.value);reset();}} className="rounded-md border bg-background p-2"/></label>
     <label className="grid gap-1 text-sm">Time zone<select value={zone} disabled={busy} onChange={e=>{setZone(e.target.value);reset();}} className="rounded-md border bg-background p-2">{zones.map(z=><option key={z}>{z}</option>)}</select></label>
     <label className="grid gap-1 text-sm">Duration<select value={duration} disabled={busy} onChange={e=>{setDuration(Number(e.target.value));reset();}} className="rounded-md border bg-background p-2">{[15,30,45,60,90,120].map(d=><option key={d} value={d}>{d} minutes</option>)}</select></label>
     <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" checked={notifyWhatsApp} disabled={busy} onChange={e=>setNotifyWhatsApp(e.target.checked)}/> Customer agreed to receive meeting details on WhatsApp — notify automatically</label>
     <button type="submit" disabled={busy||!localStart} className="rounded-lg bg-primary p-2 text-sm font-semibold text-primary-foreground sm:col-span-3">{busy?'Processing…':'Create Google Meet'}</button>
    </form>
   </>}
   {message&&<p role="status" className="text-sm">{message}</p>}
   {q.data?.meetings.map(m=><div key={m.id} className="rounded-lg border p-3 space-y-2">
    <div className="text-sm font-semibold">{format(m)} · {m.status}</div><p className="text-xs text-muted-foreground">WhatsApp: {(m.whatsappStatus??'not_sent').replaceAll('_',' ')}</p>
    {m.meetUrl?<div className="flex flex-wrap items-center gap-3 text-sm"><a className="underline" href={m.meetUrl} target="_blank" rel="noopener noreferrer">Join Google Meet</a><button className="underline" onClick={()=>void action(async()=>{await navigator.clipboard.writeText(m.meetUrl!);setMessage('Meeting link copied.');})}>Copy link</button><button className="underline" onClick={()=>void action(async()=>{await navigator.clipboard.writeText('Your Sourcing Center meeting has been scheduled for '+format(m)+'.\nJoin Google Meet: '+m.meetUrl);setMessage('Meeting details copied for WhatsApp.');})}>Copy meeting message</button>{!['accepted','pending','unknown'].includes(m.whatsappStatus??'')&&new Date(m.startsAt).getTime()>Date.now()&&<button disabled={busy} className="rounded-md border px-2 py-1" onClick={()=>{if(window.confirm('Confirm this customer agreed to receive this meeting notification on WhatsApp.'))void action(async()=>{const r=await apiFetch<{whatsappStatus:string}>(path+'/meetings/'+m.id+'/whatsapp',{...opts,method:'POST',body:JSON.stringify({consent:true})});setMessage('WhatsApp: '+r.whatsappStatus.replaceAll('_',' '));await client.invalidateQueries({queryKey});});}}>Notify via WhatsApp</button>}</div>:q.data?.connected&&<button disabled={busy} className="text-sm underline" onClick={()=>void action(async()=>{await apiFetch(path+'/meetings/'+m.id+'/refresh',{...opts,method:'POST'});await client.invalidateQueries({queryKey});})}>Refresh meeting link</button>}
   </div>)}
  </>}
 </section>;
}
