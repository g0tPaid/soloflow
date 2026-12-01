'use client';

import { useEffect, useState } from 'react';
import { Check, ChevronRight, LoaderCircle } from 'lucide-react';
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
  qcApprovalState?: 'PENDING' | 'APPROVED' | 'ISSUE' | null;
  qcApprovalReason?: string | null;
  qcApprovalDecidedAt?: string | null;
  warehousePhone?: string | null;
  onStatusChange: (status: FulfillmentStatus | null, qcPhotos?: string[], requireQcApproval?: boolean, warehouseConsentPhone?: string, skipWarehouseNotification?: boolean) => void | Promise<unknown>;
  onTrackingSave: (tracking: TrackingSave) => void;
  warehouseNotification?: React.ReactNode;
  qcNotification?: React.ReactNode;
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

export function FulfillmentStatusBadge({ status, invoiceStatus, shippingMethod }: { status?: FulfillmentStatus | null; invoiceStatus?:string|null; shippingMethod?:string|null }) {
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
  warehousePhone,
  qcNotification,
  qcApprovalState, qcApprovalReason, qcApprovalDecidedAt,
}: Props) {
  const [expanded, setExpanded] = useState(!collapseByDefault);
  const [qcOpen, setQcOpen] = useState(false);
  const [requireApproval,setRequireApproval] = useState(false);
  const [qcFiles, setQcFiles] = useState<File[]>([]);
  const [qcBusy, setQcBusy] = useState(false);
  const [qcError, setQcError] = useState('');
  const [arrivalOpen,setArrivalOpen]=useState(false);
  const [arrivalConsent,setArrivalConsent]=useState(false);
  const [arrivalSkip,setArrivalSkip]=useState(false);
  const verifiedPhone=(warehousePhone??'').replace(/[\\s()-]/g,'');
  const validPhone=/^\\+[1-9]\\d{6,14}$/.test(verifiedPhone);
  const crossingArrival=fulfillmentRank(status)<fulfillmentRank('WAREHOUSE_RECEIVED');
  function completeStage(value: FulfillmentStatus | null) {
    if (value==='WAREHOUSE_RECEIVED' && crossingArrival && validPhone && invoiceStatus==='PAID') {setArrivalConsent(false);setArrivalSkip(false);setArrivalOpen(true);return;}
    if (value !== 'QC_COMPLETED') { void onStatusChange(value); return; }
    setArrivalConsent(false);setArrivalSkip(false);
    setQcFiles([]); setQcError(''); setRequireApproval(Boolean(qcApprovalState)); setQcOpen(true);
  }
  async function saveQc(withPhotos: boolean) {
    setQcBusy(true); setQcError('');
    try {
      if (withPhotos) {
        const photos: string[] = [];
        for (const file of qcFiles) {
          const photo = await compressImageFile(file, { maxWidth: 1600, maxHeight: 1600, maxBytes: 400_000, quality: 0.85 });
          if (photo.length > 550_000) throw new Error('A photo is too large after compression. Choose a smaller image.');
          photos.push(photo);
        }
        if(crossingArrival&&validPhone) await onStatusChange('QC_COMPLETED',photos,requireApproval||undefined,arrivalConsent?verifiedPhone:undefined,arrivalSkip||undefined); else if(requireApproval) await onStatusChange('QC_COMPLETED', photos, true); else await onStatusChange('QC_COMPLETED', photos);
      } else { if(crossingArrival&&validPhone) await onStatusChange('QC_COMPLETED',undefined,requireApproval||undefined,arrivalConsent?verifiedPhone:undefined,arrivalSkip||undefined); else if(requireApproval) await onStatusChange('QC_COMPLETED', undefined, true); else await onStatusChange('QC_COMPLETED'); }
      setQcOpen(false); setQcFiles([]);
    } catch (e) { setQcError(e instanceof Error ? e.message : 'Could not save QC. Try again.'); }
    finally { setQcBusy(false); }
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
  const lastUpdate = sortedHistory(history)[0];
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

      {!qcApprovalState && status==='QC_COMPLETED' && invoiceStatus==='PAID' && <Button type="button" variant="outline" size="sm" disabled={disabled||saving} onClick={()=>{completeStage('QC_COMPLETED');setRequireApproval(true)}}>Request customer QC approval</Button>}
      {qcApprovalState && <div className="rounded-xl border p-3 space-y-1 text-xs"><strong>{qcApprovalState==='APPROVED'?'Customer QC approved':qcApprovalState==='ISSUE'?'QC issue reported — shipment on hold':'Awaiting customer QC approval — shipment on hold'}</strong>{qcApprovalReason&&<p className="whitespace-pre-wrap break-words">{qcApprovalReason}</p>}{qcApprovalDecidedAt&&<p className="text-muted-foreground">{formatFulfillmentHistoryTimestamp(qcApprovalDecidedAt,timeZone)}</p>}{status==='QC_COMPLETED'&&<Button type="button" size="sm" variant="outline" disabled={disabled||saving} onClick={()=>completeStage('QC_COMPLETED')}>Request new approval</Button>}</div>}
      {qcNotification}
      {arrivalOpen && <section role="dialog" aria-label="Warehouse arrival" className="space-y-2 rounded-xl border p-3"><p className="text-sm font-semibold">Reached warehouse</p><div className="space-y-2 rounded-lg border p-2 text-xs"><p>Warehouse arrival sends an automatic WhatsApp update for customers with recorded consent.</p><label className="flex gap-2"><input type="checkbox" checked={arrivalConsent} disabled={arrivalSkip} onChange={e=>setArrivalConsent(e.target.checked)}/> I verified {verifiedPhone} belongs to the customer and they agree to WhatsApp order updates.</label><label className="flex gap-2"><input type="checkbox" checked={arrivalSkip} onChange={e=>{setArrivalSkip(e.target.checked);setArrivalConsent(false)}}/> Complete without sending WhatsApp</label></div><div className="flex gap-2"><Button size="sm" type="button" disabled={saving} onClick={()=>{setArrivalOpen(false);void onStatusChange('WAREHOUSE_RECEIVED',undefined,undefined,arrivalConsent?verifiedPhone:undefined,arrivalSkip||undefined)}}>Complete warehouse arrival</Button><Button size="sm" type="button" variant="ghost" onClick={()=>setArrivalOpen(false)}>Cancel</Button></div></section>}
      {qcOpen && <section role="dialog" aria-label="Complete QC" className="space-y-3 rounded-xl border border-primary/30 bg-background p-3 shadow-md">
        <div><p className="text-sm font-semibold">QC completed</p><p className="text-xs text-muted-foreground">Upload up to 25 QC photos for this invoice, or complete QC without photos. Uploading replaces previous QC photos for this invoice.</p></div>
        {crossingArrival&&validPhone&&invoiceStatus==='PAID'&&<div className="space-y-2 rounded-lg border p-2 text-xs"><p>Warehouse arrival sends an automatic WhatsApp update for customers with recorded consent.</p><label className="flex gap-2"><input type="checkbox" checked={arrivalConsent} disabled={arrivalSkip} onChange={e=>setArrivalConsent(e.target.checked)}/> I verified {verifiedPhone} belongs to the customer and they agree to WhatsApp order updates.</label><label className="flex gap-2"><input type="checkbox" checked={arrivalSkip} onChange={e=>{setArrivalSkip(e.target.checked);setArrivalConsent(false)}}/> Complete without sending WhatsApp</label></div>}
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={requireApproval} disabled={Boolean(qcApprovalState)||invoiceStatus!=='PAID'||qcBusy||saving} onChange={e=>setRequireApproval(e.target.checked)}/> Require customer approval before shipment</label>
        <Label htmlFor={idPrefix+'-qc-photos'}>QC photos ({qcFiles.length}/25)</Label>
        <Input id={idPrefix+'-qc-photos'} type="file" accept="image/*" multiple disabled={qcBusy||saving} onChange={event=>{
          const chosen=Array.from(event.target.files??[]); event.target.value='';
          if(qcFiles.length+chosen.length>25){setQcError('Choose no more than 25 photos.');return;}
          setQcError('');setQcFiles(previous=>[...previous,...chosen]);
        }}/>
        {qcFiles.length>0&&<ul className="max-h-32 space-y-1 overflow-y-auto text-xs">{qcFiles.map((file,index)=><li key={index} className="flex items-center justify-between gap-2"><span className="truncate">{file.name}</span><Button type="button" variant="ghost" size="sm" disabled={qcBusy||saving} onClick={()=>setQcFiles(previous=>previous.filter((_,i)=>i!==index))}>Remove</Button></li>)}</ul>}
        {qcError&&<p role="alert" className="text-xs text-destructive">{qcError}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={!qcFiles.length||qcBusy||saving} onClick={()=>void saveQc(true)}>{qcBusy?'Saving…':'Upload & complete QC'}</Button>
          <Button type="button" size="sm" variant="outline" disabled={qcBusy||saving} onClick={()=>void saveQc(false)}>{requireApproval?'Request with existing photos':'Complete without photos'}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={qcBusy||saving} onClick={()=>setQcOpen(false)}>Cancel</Button>
        </div>
      </section>}
      {detailsVisible&&<>
      <div className={cn('grid gap-1',(layout==='full'||collapseByDefault)&&'lg:grid-cols-2')} role="group" aria-label="Fulfillment status">
        {stages.map((stage, index) => (
            <div
              key={stage.value}
              className={cn(
                'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded-xl border px-2 py-1 text-[11px] leading-tight shadow-sm',
                stage.state==='in-progress'
                  ? 'border-rose-200 bg-gradient-to-br from-rose-50 to-rose-100 text-rose-800'
                  : stage.state==='completed'
                    ? 'border-emerald-200 bg-gradient-to-br from-emerald-50 to-emerald-100 text-emerald-800'
                    : 'border-input bg-background text-muted-foreground',
              )}
            >
              <div className="flex min-w-0 items-center gap-1 font-medium">{stage.state==='completed' ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> : stage.state==='in-progress' ? <LoaderCircle className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" aria-hidden/> : <span className="h-3.5 w-3.5 shrink-0 rounded border" aria-hidden />}{index+1}. {stage.label}</div>
              {stage.value==='AWAITING_PAYMENT'?<span className="text-[10px] text-muted-foreground" title="Updates automatically when the invoice is paid">Automatic</span>:<div className="flex shrink-0 gap-1"><Button className="h-8 px-1.5 text-[10px]" size="sm" variant="outline" type="button" aria-label={`${stage.progressLabel} — In progress`} disabled={disabled||saving||stage.state==='in-progress'||(index===1&&invoiceStatus!=='PAID')} onClick={()=>onStatusChange(stage.previous)}>In progress</Button><Button className="h-8 px-1.5 text-[10px]" size="sm" variant="outline" type="button" aria-label={`${stage.completedLabel} — Completed`} disabled={disabled||saving||stage.state==='completed'||(Boolean(qcApprovalState)&&qcApprovalState!=='APPROVED'&&['SHIPPED_TO_CHINA_CENTER','SHIPPED_INTERNATIONAL','CUSTOMER_RECEIVED','ORDER_COMPLETED'].includes(stage.value))} onClick={()=>completeStage(stage.value)}>Done</Button></div>}
              {stage.value === 'WAREHOUSE_RECEIVED' && warehouseNotification ? <div className="col-span-2 mt-1">{warehouseNotification}</div> : null}
            </div>
          ))}
      </div>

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

      {error && <p className="text-sm text-destructive">{error}</p>}

      <FulfillmentHistoryList history={history} timeZone={timeZone} hideWhenEmpty={collapseByDefault} />
      </>}
    </div>
  );
}
