'use client';
import {useSession} from 'next-auth/react';
import {useQuery,useMutation} from '@tanstack/react-query';
import {CheckCircle2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {api} from '@/lib/api';
const labels:Record<string,string>={not_configured:'Telegram not configured',no_private_link:'Customer has no active private link',not_connected:'This invoice customer has not connected Telegram',not_sent:'Not sent',pending:'Sending or awaiting confirmation',accepted:'Accepted by Telegram',rejected:'Telegram rejected the message',skipped:'Not sent: invoice or connection changed',unknown:'Delivery unconfirmed; check the chat before sending again',partial_or_unknown:'Delivery not confirmed'};
export function TelegramNotificationButton({invoiceId,organizationId}:{invoiceId:string;organizationId:string}){
  const {data:session}=useSession();
  const query=useQuery({queryKey:['telegram-notification',organizationId,invoiceId],queryFn:()=>api.invoices.telegramNotificationStatus(session!.accessToken!,organizationId,invoiceId),enabled:!!session?.accessToken,retry:false,refetchInterval:15000});
  const send=useMutation({mutationFn:()=>api.invoices.sendTelegramNotification(session!.accessToken!,organizationId,invoiceId),retry:false,onSettled:()=>{void query.refetch();}});
  const state=query.data?.state;
  if(state==='not_configured'||query.isError)return null;
  return <div className="w-full space-y-1.5">
    <div className="flex flex-col items-center gap-1.5">
      <Button type="button" size="lg" className="w-full gap-2 rounded-lg bg-[#229ED9] text-white hover:bg-[#168ac1] disabled:opacity-60" disabled={!query.data?.eligible||send.isPending||query.isFetching} onClick={()=>{if(window.confirm('Send this unpaid invoice to the customer’s connected Telegram account?'))send.mutate();}}><svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><path d="M21.7 3.2 2.8 10.5c-1.3.5-1.3 1.2-.2 1.6l4.8 1.5 1.8 5.5c.2.6.1.8.7.8.5 0 .7-.2.9-.5l2.4-2.4 5 3.7c.9.5 1.5.2 1.7-.8L23 4.8c.3-1.3-.5-1.9-1.3-1.6ZM9 13.3l9.5-6c.5-.3 1-.1.6.3l-7.8 7.1-.3 3.1-2-4.5Z"/></svg>{send.isPending?'Sending…':state==='accepted'?'Telegram notification accepted':'Send invoice via Telegram'}</Button>
      {state&&!["no_private_link","not_connected","not_configured"].includes(state)?<span className="flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5"/>Telegram connected</span>:null}
      <span className="text-center text-xs text-muted-foreground">{state?(labels[state]||state):'Checking Telegram…'}{query.data?.errorCode?' (code '+query.data.errorCode+')':''}</span>
    </div>
    {send.isError?<p className="text-xs text-destructive">Unable to confirm the request. Refresh to check status.</p>:null}
  </div>;
}
