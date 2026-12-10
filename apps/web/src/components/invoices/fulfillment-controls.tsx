'use client';

import { useEffect, useState } from 'react';
import { Check, ChevronRight, LoaderCircle, MessageCircle } from 'lucide-react';
import {
  canEditInternationalTracking,
  fulfillmentRank,
  canEditLocalTracking,
  formatFulfillmentHistoryLine,
  formatFulfillmentHistoryTimestamp,
  shipmentProgress,
  shipmentProgressLabel,
  normalizeTrackingNumber,
  type FulfillmentHistoryAction,
  type FulfillmentStatus,
} from '@flowbooks/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { compressImageFile } from '@/lib/compress-image';
import { useSession } from 'next-auth/react';
import { apiFetch } from '@/lib/api';
import { SavedQcPhotoGallery } from './qc-photo-gallery';
import { ShipmentPhotoUpload } from './shipment-photo-upload';

type TrackingSave = {
  localTrackingNumber?: string | null;
  internationalTrackingNumber?: string | null;
};

export type FulfillmentHistoryEntry = {
  id: string;
  status: string;
  action: FulfillmentHistoryAction;
  createdAt: string;
};

type Props = {
  idPrefix: string;
  status?: FulfillmentStatus | null;
  invoiceStatus?: string | null;
  shippingMethod?: string | null;
  localTrackingNumber?: string | null;
  internationalTrackingNumber?: string | null;
  history?: FulfillmentHistoryEntry[];
  timeZone?: string | null;
  disabled?: boolean;
  saving?: boolean;
  error?: string;
  layout?: 'full' | 'compact';
  collapseByDefault?: boolean;
  qcPhotoCount?: number;
  qcInvoiceAccess?: {invoiceId:string;organizationId:string};
  qcApprovalState?: 'PENDING' | 'APPROVED' | 'ISSUE' | null;
  qcApprovalReason?: string | null;
  qcApprovalDecidedAt?: string | null;
  warehousePhone?: string | null;
  onStatusChange: (status: FulfillmentStatus | null | undefined, qcPhotos?: string[], requireQcApproval?: boolean, warehouseConsentPhone?: string, skipWarehouseNotification?: boolean, packageDetails?: {packagePhoto:string;shipmentWeightKg:number}) => void | Promise<unknown>;
  onTrackingSave: (tracking: TrackingSave) => void;
  whatsappRecipient?: { customerId: string; organizationId: string; name?: string | null; phone?: string | null; invoiceNumber: string };
  warehouseNotification?: React.ReactNode;
  qcNotification?: React.ReactNode;
};

const stageDetails: Record<string, string> = {
  AWAITING_PAYMENT: 'Invoice payment confirmation',
  LOCAL_ORDERING_COMPLETED: 'Supplier order placed and confirmed',
  WAREHOUSE_RECEIVED: 'Goods received at our warehouse',
  QC_COMPLETED: 'Product inspection and QC photos',
  SHIPPED_TO_CHINA_CENTER: 'Sent to the domestic shipping center',
  SHIPPED_INTERNATIONAL: 'Dispatched to destination country',
  CUSTOMER_RECEIVED: 'Delivery confirmed by customer',
  ORDER_COMPLETED: 'All order requirements completed',
};
function sortedHistory(history: FulfillmentHistoryEntry[] | undefined) {
  return [...(history ?? [])].sort((a, b) => {
    const time = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    if (time !== 0) return time;
    return b.id.localeCompare(a.id);
  });
}

export function FulfillmentHistoryList({
  history,
  timeZone,
  hideWhenEmpty = false,
  className,
}: {
  history?: FulfillmentHistoryEntry[];
  timeZone?: string | null;
  hideWhenEmpty?: boolean;
  className?: string;
}) {
  const events = sortedHistory(history);
  if (hideWhenEmpty && events.length === 0) return null;
  return (
    <details className={cn('group rounded-lg border bg-muted/30 px-3 py-2', className)}>
      <summary className="cursor-pointer list-none text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1">
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition group-open:rotate-90" />
          Shipment update history
          <span className="tabular-nums text-muted-foreground">({events.length})</span>
        </span>
      </summary>
      {events.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No stage changes yet.</p>
      ) : (
        <ol className="mt-2 space-y-1.5">
          {events.map((event) => (
            <li key={event.id} className="text-sm text-muted-foreground">
              {formatFulfillmentHistoryLine(event, timeZone)}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

export function FulfillmentStatusBadge({ status, invoiceStatus, shippingMethod, qcPhotoCount }: { status?: FulfillmentStatus | null; invoiceStatus?:string|null; shippingMethod?:string|null; qcPhotoCount?:number }) {
  const started = Boolean(status);
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        started
          ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200'
          : 'bg-muted text-muted-foreground',
      )}
    >
      {shipmentProgressLabel(status,invoiceStatus,shippingMethod)}
      {typeof qcPhotoCount==='number' && <span className="ml-1 tabular-nums" title="Saved QC photos">· {qcPhotoCount} QC photos</span>}
    </span>
  );
}

export function FulfillmentControls({
  idPrefix,
  status = null,
  invoiceStatus,
  shippingMethod,
  localTrackingNumber,
  internationalTrackingNumber,
  disabled = false,
  saving = false,
  error,
  layout = 'full',
  collapseByDefault = false,
  history,
  timeZone,
  onStatusChange,
  onTrackingSave,
  warehouseNotification,
  whatsappRecipient,
  warehousePhone,
  qcNotification,
  qcInvoiceAccess, qcPhotoCount, qcApprovalState, qcApprovalReason, qcApprovalDecidedAt,
}: Props) {
  const { data: session } = useSession();
  const [notification, setNotification] = useState<{ stage: string; state: string; href?: string; error?: string; phone: string } | null>(null);
  const [notifyBusy, setNotifyBusy] = useState(false);
  const recipientPhone = (whatsappRecipient?.phone ?? '').replace(/[\s()-]/g, '');
  const validRecipient = /^\+[1-9]\d{6,14}$/.test(recipientPhone);
  async function prepareNotification(stage: { value: string; label: string; state: string }) {
    if (!whatsappRecipient || !session?.accessToken || !validRecipient || notifyBusy || stage.state === 'pending') return;
    setNotifyBusy(true);
    setNotification({stage: stage.label, state: stage.state, phone: recipientPhone});
    try {
      const result = await apiFetch<{ shortCode?: string | null }>('/customers/' + encodeURIComponent(whatsappRecipient.customerId) + '/dropship-portal', {token: session.accessToken, organizationId: whatsappRecipient.organizationId});
      if (!result.shortCode || !/^[A-Za-z0-9_-]{22}$/.test(result.shortCode)) throw new Error('No active private link. Generate a private link first.');
      const message = ['Hello ' + (whatsappRecipient.name || 'there') + ',', '', 'Sourcing Center order update', 'Invoice: ' + whatsappRecipient.invoiceNumber, 'Stage: ' + stage.label, ...(stage.state === 'completed' ? ['Status: Completed'] : ['Status: In progress']), ...(['SHIPPED_INTERNATIONAL','CUSTOMER_RECEIVED','ORDER_COMPLETED'].includes(stage.value) && internationalTrackingNumber ? ['International tracking: ' + internationalTrackingNumber] : []), ...(stage.value === 'SHIPPED_TO_CHINA_CENTER' && localTrackingNumber ? ['China tracking: ' + localTrackingNumber] : []), '', 'View your private dashboard:', 'https://sourcing.center/c/' + result.shortCode].join('\n');
      setNotification({stage: stage.label, state: stage.state, phone: recipientPhone, href: 'https://wa.me/' + recipientPhone.slice(1) + '?text=' + encodeURIComponent(message)});
    } catch (error) {
      setNotification({stage: stage.label, state: stage.state, phone: recipientPhone, error: error instanceof Error ? error.message : 'Could not load the private link.'});
    } finally { setNotifyBusy(false); }
  }
  const [expanded, setExpanded] = useState(!collapseByDefault);
  const [qcOpen, setQcOpen] = useState(false);

  const [qcUploadOnly, setQcUploadOnly] = useState(false);
  const [packageOpen,setPackageOpen]=useState(false);
  const [packageFile,setPackageFile]=useState<File|null>(null);
  const [packageWeight,setPackageWeight]=useState('');
  const [packageBusy,setPackageBusy]=useState(false);
  const [packageError,setPackageError]=useState('');
  const [requireApproval,setRequireApproval] = useState(false);
  const [qcFiles, setQcFiles] = useState<File[]>([]);
  const [qcBusy, setQcBusy] = useState(false);
  const [qcProgress,setQcProgress]=useState<{phase:'Preparing'|'Uploading'|'Completing QC';done:number;total:number}|null>(null);
  const [qcSavedFeedback,setQcSavedFeedback]=useState('');
  const [confirmedQcCount,setConfirmedQcCount]=useState<number|undefined>(undefined);
  useEffect(()=>{if(typeof qcPhotoCount==='number')setConfirmedQcCount(qcPhotoCount)},[qcPhotoCount]);
  const [qcError, setQcError] = useState('');
  const savedQcCount=confirmedQcCount??qcPhotoCount;
  const remainingQcSlots=Math.max(0,100-(savedQcCount??0));
  const [arrivalConsent,setArrivalConsent]=useState(false);
  const [arrivalSkip,setArrivalSkip]=useState(false);
  const verifiedPhone=(warehousePhone??'').replace(/[\\s()-]/g,'');
  const validPhone=/^\\+[1-9]\\d{6,14}$/.test(verifiedPhone);
  const crossingArrival=fulfillmentRank(status)<fulfillmentRank('WAREHOUSE_RECEIVED');
  function completeStage(value: FulfillmentStatus | null) {
    if(value==='SHIPPED_INTERNATIONAL'){
      setPackageOpen(false);setPackageFile(null);setPackageError('');
      void onStatusChange(value);
      return;
    }
    if (value !== 'QC_COMPLETED') { void onStatusChange(value); return; }
    setArrivalConsent(false);setArrivalSkip(false);
    setQcUploadOnly(false); setQcFiles([]); setQcError(''); setRequireApproval(Boolean(qcApprovalState)); setQcOpen(true);
  }
  function openPackageDetails(){
    setPackageFile(null);setPackageWeight('');setPackageError('');setPackageOpen(true);
  }
  async function savePackage(){
    const weight=Number(packageWeight);
    if(!packageFile||!Number.isFinite(weight)||weight<=0||weight>9999999||!/^\d+(\.\d{1,3})?$/.test(packageWeight)){setPackageError('Choose a package photo and a positive weight (up to 3 decimal places).');return;}
    setPackageBusy(true);setPackageError('');
    try{
      const packagePhoto=await compressImageFile(packageFile,{maxWidth:1600,maxHeight:1600,maxBytes:400_000,quality:.85});
      if(packagePhoto.length>550000)throw Error('Choose a smaller package image.');
      await onStatusChange('SHIPPED_INTERNATIONAL',undefined,undefined,undefined,undefined,{packagePhoto,shipmentWeightKg:weight});
      setPackageOpen(false);setPackageFile(null);
    }catch(e){setPackageError(e instanceof Error?e.message:'Could not save package.');}
    finally{setPackageBusy(false);}
  }
  function openQcUpload() {
    setQcUploadOnly(true); setQcFiles([]); setQcError(''); setQcProgress(null); setQcSavedFeedback(''); setQcOpen(true);
  }
  async function saveQc(withPhotos: boolean) {
    setQcBusy(true); setQcError(''); setQcSavedFeedback(''); setQcProgress(null);
    try {
      if (withPhotos) {
        const photos: string[] = [];
        const total=qcFiles.length;
        setQcProgress({phase:'Preparing',done:0,total});
        for (const file of qcFiles) {
          const photo = await compressImageFile(file, { maxWidth: 1600, maxHeight: 1600, maxBytes: 400_000, quality: 0.85 });
          if (photo.length > 550_000) throw new Error('A photo is too large after compression. Choose a smaller image.');
          photos.push(photo);
          setQcProgress({phase:'Preparing',done:photos.length,total});
        }
        // Independently verify each small batch before clearing the selected files.
        setQcProgress({phase:'Uploading',done:0,total});
        for (let offset = 0; offset < photos.length; offset += 5) {
          const batch = photos.slice(offset, offset + 5);
          const saved=await onStatusChange(undefined, batch) as {qcUploadSaved?:boolean;qcPhotoCount?:number}|undefined;
          if(saved?.qcUploadSaved!==true||typeof saved.qcPhotoCount!=='number')throw new Error('The server did not confirm these photos. Your remaining files are still selected.');
          setConfirmedQcCount(saved.qcPhotoCount);
          setQcProgress({phase:'Uploading',done:Math.min(offset+batch.length,total),total});
          setQcFiles(previous => previous.slice(batch.length));
        }
        setQcSavedFeedback(total+' photo'+(total===1?'':'s')+' confirmed saved or already present.');
        if (!qcUploadOnly) {
          setQcProgress({phase:'Completing QC',done:total,total});
          if(crossingArrival&&validPhone) await onStatusChange('QC_COMPLETED',undefined,requireApproval||undefined,arrivalConsent?verifiedPhone:undefined,arrivalSkip||undefined);
          else if(requireApproval) await onStatusChange('QC_COMPLETED',undefined,true);
          else await onStatusChange('QC_COMPLETED');
        }
      } else { if(crossingArrival&&validPhone) await onStatusChange('QC_COMPLETED',undefined,requireApproval||undefined,arrivalConsent?verifiedPhone:undefined,arrivalSkip||undefined); else if(requireApproval) await onStatusChange('QC_COMPLETED', undefined, true); else await onStatusChange('QC_COMPLETED'); }
      setQcOpen(false); setQcFiles([]);
    } catch (e) { setQcError(e instanceof Error ? e.message : 'Could not save QC. Try again.'); }
    finally { setQcBusy(false); setQcProgress(null); }
  }
  const [localDraft, setLocalDraft] = useState(localTrackingNumber ?? '');
  const [internationalDraft, setInternationalDraft] = useState(internationalTrackingNumber ?? '');

  useEffect(() => {
    setLocalDraft(localTrackingNumber ?? '');
  }, [localTrackingNumber]);

  useEffect(() => {
    setInternationalDraft(internationalTrackingNumber ?? '');
  }, [internationalTrackingNumber]);

  const localEditable = canEditLocalTracking(status);
  const internationalEditable = canEditInternationalTracking(status);
  const stages = shipmentProgress(status,invoiceStatus,shippingMethod);
  const events = sortedHistory(history);
  const lastUpdate = events[0];
  const stageUpdates = new Map<string, FulfillmentHistoryEntry>();
  for (const event of events) if (!stageUpdates.has(event.status)) stageUpdates.set(event.status, event);
  const showLocal =
    layout === 'full' || localEditable || Boolean(normalizeTrackingNumber(localTrackingNumber));
  const showInternational =
    layout === 'full' ||
    internationalEditable ||
    Boolean(normalizeTrackingNumber(internationalTrackingNumber));
  const localChanged =
    localEditable &&
    normalizeTrackingNumber(localDraft) !== normalizeTrackingNumber(localTrackingNumber);
  const internationalChanged =
    internationalEditable &&
    normalizeTrackingNumber(internationalDraft) !==
      normalizeTrackingNumber(internationalTrackingNumber);
  const dirty = localChanged || internationalChanged;
  const currentStage = stages.find(stage => stage.state === 'in-progress');
  const detailsVisible = expanded || !!error || dirty;

  function saveTracking() {
    const tracking: TrackingSave = {};
    if (localEditable) tracking.localTrackingNumber = normalizeTrackingNumber(localDraft);
    if (internationalEditable) {
      tracking.internationalTrackingNumber = normalizeTrackingNumber(internationalDraft);
    }
    onTrackingSave(tracking);
  }

  return (
    <div className={cn('space-y-2',collapseByDefault&&'space-y-1')}>
      <div className="rounded-xl border border-white/60 bg-gradient-to-br from-background/90 to-muted/50 px-2.5 py-2 shadow-sm backdrop-blur-md dark:border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0"><p className="text-[10px] text-muted-foreground">Order fulfillment · {stages.filter(stage => stage.state === 'completed').length}/{stages.length}</p><p className="text-xs font-semibold text-primary">{shipmentProgressLabel(status,invoiceStatus,shippingMethod)}</p></div>
          {collapseByDefault&&<div className="flex shrink-0 items-center gap-1">{!detailsVisible&&currentStage&&currentStage.value!=='AWAITING_PAYMENT'&&invoiceStatus==='PAID'&&<Button type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" disabled={disabled||saving} onClick={()=>completeStage(currentStage.value)} aria-label={currentStage.completedLabel+' — Completed'}><Check className="h-3 w-3"/>Done</Button>}<Button type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" aria-expanded={detailsVisible} onClick={()=>setExpanded(v=>!v)}>{detailsVisible?'Hide steps':'Update steps'}<ChevronRight className={cn('h-3 w-3',detailsVisible&&'rotate-90')}/></Button></div>}
        </div>
        <div className="mt-1.5 flex h-1 gap-0.5" aria-hidden="true">{stages.map(stage => <span key={stage.value} className={cn('flex-1 rounded-full',stage.state==='completed'?'bg-emerald-500':stage.state==='in-progress'?'bg-primary':'bg-muted-foreground/20')}/>)}</div>
        {lastUpdate && (!collapseByDefault||detailsVisible) ? <p className="mt-1 text-xs text-muted-foreground">Last shipment update: {formatFulfillmentHistoryTimestamp(lastUpdate.createdAt, timeZone)}</p> : null}
      </div>

      <Button type="button" variant="outline" size="sm" disabled={disabled||saving||qcBusy} onClick={openQcUpload}>Upload QC photos <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-[10px] tabular-nums">{savedQcCount===undefined?'—':savedQcCount+'/100'}</span></Button>
      {!qcApprovalState && status==='QC_COMPLETED' && invoiceStatus==='PAID' && <Button type="button" variant="outline" size="sm" disabled={disabled||saving} onClick={()=>{completeStage('QC_COMPLETED');setRequireApproval(true)}}>Request customer QC approval</Button>}
      {qcApprovalState && <div className="rounded-xl border p-3 space-y-1 text-xs"><strong>{qcApprovalState==='APPROVED'?'Customer QC approved':qcApprovalState==='ISSUE'?'QC issue reported — shipment on hold':'Awaiting customer QC approval — shipment on hold'}</strong>{qcApprovalReason&&<p className="whitespace-pre-wrap break-words">{qcApprovalReason}</p>}{qcApprovalDecidedAt&&<p className="text-muted-foreground">{formatFulfillmentHistoryTimestamp(qcApprovalDecidedAt,timeZone)}</p>}{status==='QC_COMPLETED'&&<Button type="button" size="sm" variant="outline" disabled={disabled||saving} onClick={()=>completeStage('QC_COMPLETED')}>Request new approval</Button>}</div>}
      {qcNotification}
      {packageOpen && <section role="dialog" aria-label="International shipping package" className="space-y-3 rounded-xl border border-primary/30 bg-background p-3 shadow-md">
        <div><p className="text-sm font-semibold">International shipping package</p><p className="text-xs text-muted-foreground">Optional: upload a photo of the packed order and its actual weight. You can mark international shipping done without uploading anything. Saved details will appear in the customer's private link.</p></div>
        <Label htmlFor={idPrefix+'-package-photo'}>Package photo</Label>
        <Input id={idPrefix+'-package-photo'} type="file" accept="image/*" disabled={packageBusy||saving} onChange={e=>setPackageFile(e.target.files?.[0]??null)}/>
        <Label htmlFor={idPrefix+'-package-weight'}>Weight (kg)</Label>
        <Input id={idPrefix+'-package-weight'} type="number" inputMode="decimal" min=".001" max="9999999" step=".001" value={packageWeight} onChange={e=>setPackageWeight(e.target.value)} disabled={packageBusy||saving}/>
        {packageError&&<p role="alert" className="text-xs text-destructive">{packageError}</p>}
        <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={packageBusy||saving||!packageFile||!packageWeight} onClick={()=>void savePackage()}>{packageBusy?'Saving…':status==='SHIPPED_INTERNATIONAL'?'Save package details':'Upload & mark shipped'}</Button>{status!=='SHIPPED_INTERNATIONAL'&&<Button type="button" size="sm" variant="outline" disabled={disabled||packageBusy||saving} onClick={()=>completeStage('SHIPPED_INTERNATIONAL')}>Done without upload</Button>}<Button type="button" variant="outline" size="sm" disabled={packageBusy||saving} onClick={()=>setPackageOpen(false)}>Cancel</Button></div>
      </section>}
      {qcSavedFeedback && <p role="status" className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{qcSavedFeedback}</p>}
      {qcOpen && qcUploadOnly && qcInvoiceAccess && session?.accessToken && <SavedQcPhotoGallery {...qcInvoiceAccess} token={session.accessToken} onCountChange={setConfirmedQcCount} onClose={()=>setQcOpen(false)}/>}
      {qcOpen && (!qcUploadOnly || !qcInvoiceAccess || !session?.accessToken) && <section role="dialog" aria-label={qcUploadOnly?"Upload QC photos":"Complete QC"} className="space-y-3 rounded-xl border border-primary/30 bg-background p-3 shadow-md">
        <div><p className="text-sm font-semibold">{qcUploadOnly?"Upload QC photos":"QC completed"}</p><p className="text-xs text-muted-foreground">Add photos at any stage. Previously uploaded photos are retained, up to 100 per invoice. New photos appear in the customer’s private link.</p></div>
        {!qcUploadOnly&&crossingArrival&&validPhone&&invoiceStatus==='PAID'&&<div className="space-y-2 rounded-lg border p-2 text-xs"><p>Warehouse arrival sends an automatic WhatsApp update for customers with recorded consent.</p><label className="flex gap-2"><input type="checkbox" checked={arrivalConsent} disabled={arrivalSkip} onChange={e=>setArrivalConsent(e.target.checked)}/> I verified {verifiedPhone} belongs to the customer and they agree to WhatsApp order updates.</label><label className="flex gap-2"><input type="checkbox" checked={arrivalSkip} onChange={e=>{setArrivalSkip(e.target.checked);setArrivalConsent(false)}}/> Complete without sending WhatsApp</label></div>}
        {!qcUploadOnly&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={requireApproval} disabled={Boolean(qcApprovalState)||invoiceStatus!=='PAID'||qcBusy||saving} onChange={e=>setRequireApproval(e.target.checked)}/> Require customer approval before shipment</label>}
        <p className="text-xs font-medium tabular-nums">{savedQcCount===undefined?'Saved photo count unavailable':savedQcCount+' of 100 photos already uploaded'}</p>
        <Label htmlFor={idPrefix+'-qc-photos'}>New QC photos ({qcFiles.length}/{remainingQcSlots})</Label>
        <Input id={idPrefix+'-qc-photos'} type="file" accept="image/*" multiple disabled={qcBusy||saving} onChange={event=>{
          const chosen=Array.from(event.target.files??[]); event.target.value='';
          if(qcFiles.length+chosen.length>remainingQcSlots){setQcError('Only '+remainingQcSlots+' photo slots remain on this invoice.');return;}
          setQcError('');setQcFiles(previous=>[...previous,...chosen]);
        }}/>
        {qcFiles.length>0&&<ul className="max-h-32 space-y-1 overflow-y-auto text-xs">{qcFiles.map((file,index)=><li key={index} className="flex items-center justify-between gap-2"><span className="truncate">{file.name}</span><Button type="button" variant="ghost" size="sm" disabled={qcBusy||saving} onClick={()=>setQcFiles(previous=>previous.filter((_,i)=>i!==index))}>Remove</Button></li>)}</ul>}
        {qcProgress&&<div className="space-y-1 rounded-lg border p-2" role="status" aria-live="polite"><div className="flex items-center justify-between gap-2 text-xs"><span className="flex items-center gap-1"><LoaderCircle className="h-3 w-3 animate-spin"/>{qcProgress.phase} photos…</span><span className="tabular-nums">{qcProgress.done}/{qcProgress.total}</span></div><progress className="h-2 w-full accent-primary" value={qcProgress.done} max={Math.max(1,qcProgress.total)} aria-label={qcProgress.phase+' photos'}/></div>}
        {qcError&&<p role="alert" className="text-xs text-destructive">{qcError}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={!qcFiles.length||qcBusy||saving} onClick={()=>void saveQc(true)}>{qcBusy?<><LoaderCircle className="mr-1 h-3 w-3 animate-spin"/>{qcProgress?.phase??'Saving'}…</>:qcUploadOnly?'Upload photos':'Upload & complete QC'}</Button>
          {!qcUploadOnly&&<Button type="button" size="sm" variant="outline" disabled={qcBusy||saving} onClick={()=>void saveQc(false)}>{requireApproval?'Request with existing photos':'Complete without photos'}</Button>}
          <Button type="button" size="sm" variant="ghost" disabled={qcBusy||saving} onClick={()=>setQcOpen(false)}>Cancel</Button>
        </div>
      </section>}
      {detailsVisible&&<>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 xl:grid-cols-4" role="group" aria-label="Fulfillment status">
        {stages.map((stage, index) => (
            <div
              key={stage.value}
              className={cn(
                'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 gap-y-0.5 rounded-lg border px-1.5 py-1 text-[11px] leading-tight sm:grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_auto]',
                stage.state==='in-progress'
                  ? 'border-rose-200 bg-gradient-to-br from-rose-50 to-rose-100 text-rose-800'
                  : stage.state==='completed'
                    ? 'border-emerald-200 bg-gradient-to-br from-emerald-50 to-emerald-100 text-emerald-800'
                    : 'border-input bg-background text-muted-foreground',
              )}
            >
              <div className="min-w-0"><div className="flex min-w-0 items-center gap-1 font-medium">{stage.state==='completed' ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> : stage.state==='in-progress' ? <LoaderCircle className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" aria-hidden/> : <span className="h-3.5 w-3.5 shrink-0 rounded border" aria-hidden />}{index+1}. {stage.label}</div><details className="ml-[18px] text-[10px] leading-tight opacity-90"><summary className="w-fit cursor-pointer text-[10px]" aria-label={`Details for ${stage.label}`}>Details</summary><p className="mt-0.5">{stageDetails[stage.value]}</p>{stageUpdates.has(stage.value) ? <p className="mt-0.5">Last recorded: {stageUpdates.get(stage.value)!.action === 'ON' ? 'completed' : 'cleared'} · {formatFulfillmentHistoryTimestamp(stageUpdates.get(stage.value)!.createdAt, timeZone)}</p> : <p className="mt-0.5">No recorded stage update.</p>}</details></div>
              {stage.value==='AWAITING_PAYMENT'?<span className="text-[10px] text-muted-foreground" title="Updates automatically when the invoice is paid">Automatic</span>:<div className="flex shrink-0 flex-wrap gap-1 sm:justify-end"><Button className="h-7 rounded-md px-1.5 text-[10px] sm:h-6" size="sm" variant="outline" type="button" aria-label={`${stage.progressLabel} — In progress`} disabled={disabled||saving||packageBusy||stage.state==='in-progress'||(index===1&&invoiceStatus!=='PAID')} onClick={()=>onStatusChange(stage.previous)}>In progress</Button><Button className="h-7 rounded-md px-1.5 text-[10px] sm:h-6" size="sm" variant="outline" type="button" aria-label={`${stage.completedLabel} — Completed`} disabled={disabled||saving||packageBusy||stage.state==='completed'||(Boolean(qcApprovalState)&&qcApprovalState!=='APPROVED'&&['SHIPPED_TO_CHINA_CENTER','SHIPPED_INTERNATIONAL','CUSTOMER_RECEIVED','ORDER_COMPLETED'].includes(stage.value))} onClick={()=>completeStage(stage.value)}>Done</Button></div>}
              {stage.value==='SHIPPED_INTERNATIONAL'&&stage.state!=='pending'&&invoiceStatus==='PAID'&&fulfillmentRank(status)<=fulfillmentRank('SHIPPED_INTERNATIONAL')&&(!qcApprovalState||qcApprovalState==='APPROVED')&&<div className="col-span-full mt-1"><Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[10px]" disabled={disabled||saving||packageBusy||packageOpen} onClick={openPackageDetails}>Add package photo &amp; weight (optional)</Button></div>}
              {whatsappRecipient && <div className="col-span-full mt-1"><Button type="button" variant="outline" size="sm" className="h-7 gap-1 rounded-md border-emerald-500/50 bg-background px-2 text-[10px] text-emerald-700 dark:text-emerald-300" disabled={disabled || saving || notifyBusy || !validRecipient || !session?.accessToken || stage.state === 'pending' || ['DRAFT','CANCELLED','VOID'].includes(invoiceStatus ?? '')} title={!validRecipient ? 'Save an international customer phone number first' : stage.state === 'pending' ? 'Update this stage before notifying' : 'Prepare a WhatsApp order update'} onClick={() => void prepareNotification(stage)}><MessageCircle className="h-3 w-3"/>Notify via WhatsApp</Button></div>}
              {stage.value === 'WAREHOUSE_RECEIVED' && warehouseNotification ? <div className="col-span-full mt-1">{warehouseNotification}</div> : null}
            </div>
          ))}
      </div>

      {notification && <section role="dialog" aria-label="WhatsApp notification" className="space-y-2 rounded-lg border border-emerald-500/40 bg-background p-3 text-xs">
        <p className="font-semibold">Notify via WhatsApp</p>
        <p>{notification.stage} · {notification.state === 'completed' ? 'Completed' : 'In progress'}</p>
        <p>Recipient: {notification.phone}</p>
        {notifyBusy && <p role="status">Preparing the private dashboard link…</p>}
        {notification.error && <p role="alert" className="text-destructive">{notification.error}</p>}
        {notification.href && <p className="text-muted-foreground">Confirm the customer agreed to receive this update. WhatsApp opens with the message ready to send.</p>}
        <div className="flex flex-wrap gap-2">
          {notification.href && <Button asChild size="sm" className="bg-[#128C7E] text-white hover:bg-[#075E54]"><a href={notification.href} target="_blank" rel="noopener noreferrer" onClick={() => setNotification(null)}>Open WhatsApp &amp; send</a></Button>}
          <Button type="button" size="sm" variant="outline" disabled={notifyBusy} onClick={() => setNotification(null)}>Close</Button>
        </div>
      </section>}
      {(showLocal || showInternational) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {showLocal && (
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-local-tracking`}>China / domestic tracking</Label>
              <Input
                id={`${idPrefix}-local-tracking`}
                value={localDraft}
                maxLength={80}
                disabled={!localEditable || disabled || saving}
                placeholder={
                  localEditable ? 'Local tracking number' : 'Available after shipping to the China center'
                }
                onChange={(event) => setLocalDraft(event.target.value)}
              />
            </div>
          )}
          {showInternational && (
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-international-tracking`}>International tracking</Label>
              <Input
                id={`${idPrefix}-international-tracking`}
                value={internationalDraft}
                maxLength={80}
                disabled={!internationalEditable || disabled || saving}
                placeholder={
                  internationalEditable
                    ? 'International tracking number'
                    : 'Available after the order goes out internationally'
                }
                onChange={(event) => setInternationalDraft(event.target.value)}
              />
            </div>
          )}
        </div>
      )}

      {(localEditable || internationalEditable) && (
        <Button type="button" variant="outline" size="sm" onClick={saveTracking} disabled={!dirty || saving || disabled}>
          {saving ? 'Saving…' : 'Save tracking'}
        </Button>
      )}

      {qcInvoiceAccess && session?.accessToken && <ShipmentPhotoUpload {...qcInvoiceAccess} token={session.accessToken} idPrefix={idPrefix} disabled={disabled||saving||['DRAFT','CANCELLED','VOID'].includes(invoiceStatus??'')}/>}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <FulfillmentHistoryList history={history} timeZone={timeZone} hideWhenEmpty={collapseByDefault} />
      </>}
    </div>
  );
}
