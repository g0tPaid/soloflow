import type { CustomerNdaRecord } from '@/lib/api';
import { Check, CheckCheck, Clock3, XCircle } from 'lucide-react';

export function NdaWhatsappStatus({ record }: { record: CustomerNdaRecord }) {
  const events = [...(record.events ?? [])].sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const latest = events.find(e => ['SENT','RESENT','SEND_UNCONFIRMED','SEND_FAILED','TEMPLATE_NOT_READY'].includes(e.action));
  const messageId = latest?.metadata?.messageId;
  const attempt = latest?.metadata?.attempt;
  const receipts = events.filter(e => e.action.startsWith('WHATSAPP_') &&
    ((typeof messageId === 'string' && e.metadata?.messageId === messageId) ||
      (typeof attempt === 'string' && e.metadata?.attempt === attempt)));
  const receipt = ['WHATSAPP_READ','WHATSAPP_DELIVERED','WHATSAPP_FAILED','WHATSAPP_SENT']
    .map(action => receipts.find(e => e.action === action)).find(Boolean);
  const status = receipt?.action === 'WHATSAPP_READ' ? 'Read'
    : receipt?.action === 'WHATSAPP_DELIVERED' ? 'Delivered'
    : receipt?.action === 'WHATSAPP_FAILED' || latest?.action === 'SEND_FAILED' || latest?.action === 'TEMPLATE_NOT_READY' ? 'Failed'
    : receipt?.action === 'WHATSAPP_SENT' || latest?.action === 'SENT' || latest?.action === 'RESENT' ? 'Sent'
    : latest?.action === 'SEND_UNCONFIRMED' ? 'Unconfirmed'
    : record.lastSentAt ? 'Not tracked' : 'Not sent';
  const Icon = status === 'Failed' ? XCircle : status === 'Read' || status === 'Delivered' ? CheckCheck : status === 'Sent' ? Check : Clock3;
  const tone = status === 'Read' ? 'text-blue-600 dark:text-blue-400' : status === 'Delivered' ? 'text-emerald-700 dark:text-emerald-400' : status === 'Failed' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground';
  const reason = status === 'Failed' ? (receipt?.metadata?.reason ?? latest?.metadata?.state) : undefined;
  const code = receipt?.metadata?.errorCode;
  const rawTime = receipt?.metadata?.timestamp;
  const timestamp = typeof rawTime === 'string' && Number.isFinite(Date.parse(rawTime)) ? new Date(rawTime).toLocaleString() : undefined;
  return <div className="space-y-1 text-xs" aria-label="Latest WhatsApp notification status">
    <span className={'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ' + tone}><Icon className="h-3.5 w-3.5" aria-hidden="true" /> WhatsApp: {status}</span>
    {timestamp && <p className="text-muted-foreground">{timestamp}</p>}
    {status === 'Sent' && <p className="text-muted-foreground">Awaiting delivery confirmation</p>}
    {status === 'Failed' && <p className={tone}>{typeof reason === 'string' ? reason.replaceAll('_',' ') : 'Delivery failed'}{typeof code === 'number' ? ' (code ' + code + ')' : ''}</p>}
  </div>;
}
