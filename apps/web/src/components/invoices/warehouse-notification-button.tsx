'use client';
import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

export function WarehouseNotificationButton({ invoiceId, organizationId, disabled, kind = 'warehouse' }: { invoiceId: string; organizationId: string; disabled?: boolean; kind?: 'warehouse'|'qc' }) {
  const { data: session } = useSession();
  const [confirmPhone,setConfirmPhone] = useState('');
  const [consent,setConsent] = useState(false);
  const status = useQuery({ queryKey: [kind+'-notification',organizationId,invoiceId], queryFn: () => (kind==='qc'?api.invoices.qcNotificationStatus:api.invoices.warehouseNotificationStatus)(session!.accessToken!,organizationId,invoiceId), enabled: !!session?.accessToken, retry: false, refetchInterval: 15000 });
  const send = useMutation({ mutationFn: (phone: string) => (kind==='qc'?api.invoices.sendQcNotification:api.invoices.sendWarehouseNotification)(session!.accessToken!,organizationId,invoiceId,phone), onSettled: () => { setConfirmPhone('');setConsent(false);void status.refetch(); }, retry: false });
  useEffect(() => { if (!disabled && session?.accessToken) void status.refetch(); }, [disabled,session?.accessToken]);
  const state = status.data?.state ?? send.data?.state;
  const locked = state === 'accepted' || state === 'pending' || state === 'unknown';
  const eligible = !!status.data?.eligible && !disabled && !send.isPending && !status.isFetching && !locked;
  return <div className="space-y-1.5">
    <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 rounded-full border-emerald-300 bg-emerald-50 px-3 text-[11px] text-emerald-800 hover:bg-emerald-100" disabled={!eligible} onClick={()=>{setConfirmPhone(v=>v?'':status.data?.phone||'');setConsent(false)}}><MessageCircle className="h-3.5 w-3.5"/>{state==='accepted'?'Notification accepted':send.isPending?'Sending…':kind==='qc'?'Request QC approval via WhatsApp':'Notify via WhatsApp'}</Button>
    {kind==='warehouse'&&state==='not_sent'&&status.data?.eligible?<p className="text-[10px] text-muted-foreground">Automatic for consented customers. If not sent, confirm consent here once.</p>:null}
    {status.isError?<p className="text-[10px] text-muted-foreground">Notification unavailable. Administrator access and online connection required.</p>:null}
    {!status.isError && !status.data?.eligible && !locked?<p className="text-[10px] text-muted-foreground">{kind==='qc'?'Available after QC photos and customer approval are requested.':'Available after confirmed payment, warehouse arrival and valid customer phone/private link.'}</p>:null}
    {state==='template_not_ready'?<p role="alert" className="text-[11px] text-amber-700">{kind==='qc'?'QC approval':'Warehouse'} message template needs Meta approval. No message was sent.</p>:null}
    {state==='rejected'?<p role="alert" className="text-[11px] text-destructive">WhatsApp rejected the request. Check template/number before retrying.</p>:null}
    {state==='pending'||state==='unknown'?<p role="alert" className="text-[11px] text-amber-700">Send not confirmed. Check WhatsApp before contacting the customer again.</p>:null}
    {send.isError?<p role="alert" className="text-[11px] text-destructive">{send.error instanceof Error?send.error.message:'Could not confirm send.'}</p>:null}
    {confirmPhone?<div className="space-y-2 rounded-lg border bg-background p-2 text-xs">
      <p>Send {kind==='qc'?'QC approval request':'warehouse arrival update'} to <strong>{confirmPhone}</strong> with their private dashboard link? WhatsApp charges may apply.</p>
      <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I verified this is the customer's number and they agreed to WhatsApp updates.</label>
      <div className="flex gap-2"><Button size="sm" type="button" disabled={!eligible||!consent||status.data?.phone!==confirmPhone} onClick={()=>send.mutate(confirmPhone)}>Send notification</Button><Button size="sm" type="button" variant="ghost" onClick={()=>{setConfirmPhone('');setConsent(false)}}>Cancel</Button></div>
    </div>:null}
  </div>;
}
