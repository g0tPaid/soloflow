'use client';
import {useSession} from 'next-auth/react';
import {useQuery,useMutation} from '@tanstack/react-query';
import {Send} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {api} from '@/lib/api';
const labels:Record<string,string>={not_configured:'Telegram not configured',no_private_link:'Customer has no active private link',not_connected:'This invoice customer has not connected Telegram',not_sent:'Not sent',pending:'Sending or awaiting confirmation',accepted:'Accepted by Telegram',rejected:'Telegram rejected the message',skipped:'Not sent: invoice or connection changed',unknown:'Delivery unconfirmed; check the chat before sending again',partial_or_unknown:'Delivery not confirmed'};
export function TelegramNotificationButton({invoiceId,organizationId}:{invoiceId:string;organizationId:string}){
  const {data:session}=useSession();
  const query=useQuery({queryKey:['telegram-notification',organizationId,invoiceId],queryFn:()=>api.invoices.telegramNotificationStatus(session!.accessToken!,organizationId,invoiceId),enabled:!!session?.accessToken,retry:false,refetchInterval:15000});
  const send=useMutation({mutationFn:()=>api.invoices.sendTelegramNotification(session!.accessToken!,organizationId,invoiceId),retry:false,onSettled:()=>{void query.refetch();}});
  const state=query.data?.state;
  if(state==='not_configured'||query.isError)return null;
  return <div className="space-y-1 rounded-lg border border-sky-200 bg-sky-50 p-2">
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" className="gap-1.5 border-sky-300 text-sky-800" disabled={!query.data?.eligible||send.isPending||query.isFetching} onClick={()=>{if(window.confirm('Send this unpaid invoice to the customer’s connected Telegram account?'))send.mutate();}}><Send className="h-3.5 w-3.5"/>{send.isPending?'Sending…':state==='accepted'?'Telegram notification accepted':'Send invoice via Telegram'}</Button>
      <span className="text-xs text-sky-900">{state?(labels[state]||state):'Checking Telegram…'}{query.data?.errorCode?' (code '+query.data.errorCode+')':''}</span>
    </div>
    {send.isError?<p className="text-xs text-destructive">Unable to confirm the request. Refresh to check status.</p>:null}
  </div>;
}
