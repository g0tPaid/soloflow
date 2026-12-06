'use client';
import {useState} from 'react';
import {apiFetch} from '@/lib/api';
const tiers=['BRONZE','SILVER','GOLD','PLATINUM'] as const;
export function CustomerWallet({token,org}:{token:string;org:string}){
 const [tier,setTier]=useState<(typeof tiers)[number]>('SILVER'),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[url,setUrl]=useState('');
 async function create(){
  setBusy(true);setMessage('');setUrl('');
  try{
   const result=await apiFetch<{url:string;test:boolean}>('/customers/wallet-demo',{token,organizationId:org,method:'POST',body:JSON.stringify({tier})});
   if(!result.test||!/^https:\/\/pay\.google\.com\/gp\/v\/save\/[A-Za-z0-9_.-]+$/.test(result.url))throw Error('Unexpected Wallet response');
   setUrl(result.url);
  }catch(e){setMessage(e instanceof Error?e.message:'Google Wallet test pass could not be created.');}
  finally{setBusy(false);}
 }
 return <section className="rounded-xl border bg-card p-4 space-y-3">
  <div className="font-semibold">Google Wallet membership test</div>
  <p className="text-xs text-muted-foreground">Staff-only sample cards. No real customer information is sent to Google. Use a Google account authorized in your Wallet issuer console.</p>
  <div className="flex flex-wrap items-center gap-2"><select aria-label="Test membership tier" value={tier} disabled={busy} onChange={e=>{setTier(e.target.value as typeof tier);setUrl('');setMessage('');}} className="rounded-md border bg-background px-3 py-2 text-sm">{tiers.map(t=><option key={t}>{t}</option>)}</select>
  <button type="button" disabled={busy} onClick={()=>void create()} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">{busy?'Creating…':'Create test pass'}</button></div>
  {url&&<a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-block p-2"><img src="https://developers.google.com/static/wallet/images/branding/temp-wallet-primary.png" alt="Add to Google Wallet" width={220} referrerPolicy="no-referrer"/></a>}
  {message&&<p role="status" className="text-sm text-destructive">{message}</p>}
 </section>;
}
