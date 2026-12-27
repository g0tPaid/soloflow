'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2, X } from 'lucide-react';
import { apiFetch, apiFetchBlob, apiUpload } from '@/lib/api';
import { PHOTO_BUCKET_FOLDER } from '@/lib/customer-cabinet-html';
import { LOGO_LIMITS, preparePhoto, readLogoStyle, type LogoStyle } from '@/lib/photo-stamp';
import { Button } from '@/components/ui/button';

type BucketFile = { id: string; name: string; folder: string; contentType: string; shared: boolean; createdAt: string };
type Picked = { key: string; source: File; ready: File; url: string };
type Props = { customerId: string; customerName: string; token: string; organizationId: string };
const PAGE = 12;
const STYLE_KEY = 'photo-bucket-logo';

function savedStyle() {
  try { return readLogoStyle(localStorage.getItem(STYLE_KEY)); } catch { return readLogoStyle(null); }
}

function Choice<T extends string>({ legend, name, value, options, disabled, onChange }: { legend: string; name: string; value: T; options: [T, string][]; disabled: boolean; onChange: (value: T) => void }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="flex rounded-lg bg-muted p-1">{options.map(([key, label]) => (
        <label key={key} className={'flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm focus-within:ring-2 focus-within:ring-ring ' + (value === key ? 'bg-background font-semibold shadow-sm' : 'text-muted-foreground')}>
          <input type="radio" className="sr-only" name={name} checked={value === key} onChange={() => onChange(key)} />{label}
        </label>))}</div>
    </fieldset>
  );
}

function Slider({ label, low, high, value, range, step, disabled, onChange }: { label: string; low: string; high: string; value: number; range: readonly [number, number]; step: number; disabled: boolean; onChange: (value: number) => void }) {
  return (
    <label className="block text-sm font-medium">{label}
      <input type="range" className="mt-1 block h-8 w-full accent-primary" min={range[0]} max={range[1]} step={step} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} />
      <span className="flex justify-between text-xs font-normal text-muted-foreground"><span>{low}</span><span>{high}</span></span>
    </label>
  );
}

function SavedPhoto({ photo, path, token, organizationId, disabled, onDelete }: { photo: BucketFile; path: string; token: string; organizationId: string; disabled: boolean; onDelete: () => void }) {
  const [url, setUrl] = useState('');
  const blob = useQuery({
    queryKey: ['photo-bucket-image', organizationId, photo.id],
    queryFn: () => apiFetchBlob(`${path}/${photo.id}/file`, { token, organizationId }),
    staleTime: Infinity,
    gcTime: 60_000,
  });
  useEffect(() => {
    if (!blob.data) return;
    const next = URL.createObjectURL(blob.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob.data]);
  return (
    <li className="relative overflow-hidden rounded-lg border bg-muted">
      {url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={photo.name} className="aspect-square w-full object-cover" /></a>
        : <div className="grid aspect-square place-items-center p-2 text-center text-xs text-muted-foreground">{blob.isError ? 'Could not load' : 'Loading…'}</div>}
      {!photo.shared && <span className="absolute left-1 top-1 rounded bg-background px-1.5 py-0.5 text-xs">Hidden from customer</span>}
      <button type="button" disabled={disabled} onClick={onDelete} aria-label={`Delete ${photo.name}`} className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-md border bg-background text-destructive disabled:opacity-50"><Trash2 size={16} /></button>
    </li>
  );
}

export function PhotoBucket({ customerId, customerName, token, organizationId }: Props) {
  const auth = { token, organizationId };
  const path = '/projects/customer-files/' + encodeURIComponent(customerId);
  const client = useQueryClient();
  const queryKey = ['customer-cabinet', organizationId, customerId];
  const files = useQuery({ queryKey, queryFn: () => apiFetch<BucketFile[]>(path, auth) });
  const saved = (files.data ?? []).filter((file) => file.folder === PHOTO_BUCKET_FOLDER && file.contentType.startsWith('image/'));
  const [withLogo, setWithLogo] = useState(true);
  const [style, setStyle] = useState<LogoStyle>(savedStyle);
  const [updating, setUpdating] = useState(false);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [visible, setVisible] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const pickedRef = useRef<Picked[]>([]);
  pickedRef.current = picked;
  useEffect(() => () => {
    run.current++;
    clearTimeout(timer.current);
    pickedRef.current.forEach((item) => URL.revokeObjectURL(item.url));
  }, []);

  async function prepare(sources: File[], logo: LogoStyle | null) {
    const ready: Picked[] = [], failed: string[] = [];
    for (const [index, source] of sources.entries()) {
      setMessage(`Preparing ${index + 1} of ${sources.length}…`);
      try {
        const file = await preparePhoto(source, logo);
        ready.push({ key: crypto.randomUUID(), source, ready: file, url: URL.createObjectURL(file) });
      } catch { failed.push(source.name); }
    }
    setMessage('');
    if (failed.length) setError(`Could not open: ${failed.join(', ')}. Use JPG, PNG or WebP photos.`);
    return ready;
  }

  async function choose(list: FileList | null) {
    if (!list?.length || busy || updating) return;
    const sources = Array.from(list);
    setBusy(true); setError('');
    const ready = await prepare(sources, withLogo ? style : null);
    setPicked((current) => [...current, ...ready]);
    setBusy(false);
  }

  /** Upload stays off until every photo has been redrawn with the newest choice. */
  function changeLogo(enabled: boolean, next: LogoStyle) {
    setWithLogo(enabled);
    setStyle(next);
    try { localStorage.setItem(STYLE_KEY, JSON.stringify(next)); } catch { /* still works, just not remembered */ }
    const current = ++run.current;
    clearTimeout(timer.current);
    if (!pickedRef.current.length) return;
    setUpdating(true); setError('');
    timer.current = setTimeout(async () => {
      for (const item of pickedRef.current) {
        try {
          const file = await preparePhoto(item.source, enabled ? next : null);
          if (current !== run.current) return;
          const url = URL.createObjectURL(file);
          setPicked((list) => list.map((entry) => (entry.key === item.key ? { ...entry, ready: file, url } : entry)));
          URL.revokeObjectURL(item.url);
        } catch {
          if (current !== run.current) return;
          setError(`Could not update ${item.source.name}, so it was removed. Add it again.`);
          setPicked((list) => list.filter((entry) => entry.key !== item.key));
        }
      }
      setUpdating(false);
    }, 200);
  }
  const setLogo = (change: Partial<LogoStyle>) => changeLogo(true, { ...style, ...change });

  function drop(items: Picked[]) {
    const keys = items.map((item) => item.key);
    items.forEach((item) => URL.revokeObjectURL(item.url));
    setPicked((current) => current.filter((item) => !keys.includes(item.key)));
  }

  async function upload() {
    if (!picked.length || busy || updating) return;
    setBusy(true); setError('');
    const queue = picked;
    let done = 0;
    try {
      for (const item of queue) {
        setMessage(`Uploading ${done + 1} of ${queue.length}…`);
        const row = await apiUpload<{ id: string }>(`${path}?folder=${encodeURIComponent(PHOTO_BUCKET_FOLDER)}`, item.ready, auth);
        try {
          await apiFetch(`${path}/${row.id}`, { ...auth, method: 'PATCH', body: JSON.stringify({ shared: true }) });
        } catch (cause) {
          await apiFetch(`${path}/${row.id}`, { ...auth, method: 'DELETE' }).catch(() => undefined);
          throw cause;
        }
        done++;
        drop([item]);
      }
      setMessage(`${done} ${done === 1 ? 'photo is' : 'photos are'} now on ${customerName}’s private link.`);
    } catch (cause) {
      setMessage('');
      setError(`${done} of ${queue.length} uploaded. ${cause instanceof Error ? cause.message : 'Upload failed.'} The rest are still here, so you can try again.`);
    } finally {
      await client.invalidateQueries({ queryKey });
      setBusy(false);
    }
  }

  async function remove(photo: BucketFile) {
    if (!confirm(`Delete ${photo.name}? It will also disappear from ${customerName}’s private link.`)) return;
    setBusy(true); setError(''); setMessage('');
    try { await apiFetch(`${path}/${photo.id}`, { ...auth, method: 'DELETE' }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete the photo.'); }
    finally { await client.invalidateQueries({ queryKey }); setBusy(false); }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4" aria-labelledby="photo-bucket-title">
      <div>
        <h2 id="photo-bucket-title" className="text-base font-semibold">Photo bucket</h2>
        <p className="text-sm text-muted-foreground">Photos you upload here appear on {customerName}’s private link.</p>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="h-5 w-5 accent-primary" checked={withLogo} disabled={busy} onChange={(event) => changeLogo(event.target.checked, style)} />
        Put my logo across every photo
      </label>
      {picked.length > 0 && <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">{picked.map((item) => (
        <li key={item.key} className="relative overflow-hidden rounded-lg border bg-muted first:col-span-2 first:row-span-2">
          <img src={item.url} alt={item.ready.name} className="aspect-square w-full object-contain" />
          <button type="button" disabled={busy || updating} onClick={() => drop([item])} aria-label={`Remove ${item.ready.name}`} className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-md border bg-background disabled:opacity-50"><X size={16} /></button>
        </li>))}</ul>}
      {withLogo && <div className="grid gap-4 sm:grid-cols-2">
        <Choice legend="Logo colour" name={`logo-colour-${customerId}`} value={style.colour} disabled={busy} options={[['brand', 'Red and black'], ['white', 'White'], ['black', 'Black']]} onChange={(colour) => setLogo({ colour })} />
        <Choice legend="Logo position" name={`logo-layout-${customerId}`} value={style.layout} disabled={busy} options={[['all', 'All over'], ['one', 'One big']]} onChange={(layout) => setLogo({ layout })} />
        {style.layout === 'all' && <Slider label="How many logos" low="Few" high="Many" range={LOGO_LIMITS.amount} step={1} value={style.amount} disabled={busy} onChange={(amount) => setLogo({ amount })} />}
        <Slider label="Logo size" low="Small" high="Large" range={LOGO_LIMITS.size} step={10} value={style.size} disabled={busy} onChange={(size) => setLogo({ size })} />
        <Slider label="Logo strength" low="Light" high="Solid" range={LOGO_LIMITS.strength} step={5} value={style.strength} disabled={busy} onChange={(strength) => setLogo({ strength })} />
      </div>}
      <div className="flex flex-wrap gap-2">
        <label className={'inline-flex h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium focus-within:ring-2 focus-within:ring-ring ' + (picked.length ? 'border border-input bg-background' : 'bg-primary text-primary-foreground') + (busy || updating ? ' opacity-50' : ' cursor-pointer')}>
          <ImagePlus size={17} /> {picked.length ? 'Add more' : 'Choose photos'}
          <input type="file" multiple accept="image/*" className="sr-only" disabled={busy || updating} onChange={(event) => { void choose(event.target.files); event.target.value = ''; }} />
        </label>
        {picked.length > 0 && <Button type="button" className="h-11" loading={busy} disabled={updating} onClick={() => void upload()}>Upload {picked.length} {picked.length === 1 ? 'photo' : 'photos'}{withLogo ? '' : ' without logo'}</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
      {files.isError && <p role="alert" className="text-sm text-destructive">Could not load saved photos. <button type="button" className="underline" onClick={() => void files.refetch()}>Try again</button></p>}
      {saved.length > 0 && <div className="space-y-2">
        <h3 className="text-sm font-medium">On the private link ({saved.length})</h3>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">{saved.slice(0, visible).map((photo) => <SavedPhoto key={photo.id} photo={photo} path={path} {...auth} disabled={busy} onDelete={() => void remove(photo)} />)}</ul>
        {saved.length > visible && <Button type="button" variant="outline" onClick={() => setVisible(visible + PAGE)}>Show more</Button>}
      </div>}
    </section>
  );
}
