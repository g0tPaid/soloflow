'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AlignCenterHorizontal, Barcode, Building2, Copy, Download, ImagePlus, Minus, Printer, QrCode, Square, Trash2, Type, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  HEAD_DOTS, designDots, designLimits, drawDesign, isNumbered, newElement, prepareImages, readDesign, validDesignSize,
  type Align, type ElementKind, type LabelDesign, type LabelElement,
} from '@/lib/warehouse/design';
import { presets, validCopies } from '@/lib/warehouse/label';
import { printWithLabelMaker } from '@/lib/warehouse/label-maker';

const CURRENT = 'soloflow.customLabel.current';
const SAVED = 'soloflow.customLabel.saved';
const field = 'block w-full rounded-md border bg-background p-2 text-sm';
const names: Record<ElementKind, string> = { text: 'Text', qr: 'QR code', barcode: 'Barcode', image: 'Picture', box: 'Box', line: 'Line' };
const tools: { kind: Exclude<ElementKind, 'image'>; icon: typeof Type }[] = [
  { kind: 'text', icon: Type }, { kind: 'qr', icon: QrCode }, { kind: 'barcode', icon: Barcode },
  { kind: 'box', icon: Square }, { kind: 'line', icon: Minus },
];

function starter(): LabelDesign {
  const size = { width: 50, height: 80 };
  return { ...size, elements: [newElement('text', size)] };
}

function readSaved(): Record<string, LabelDesign> {
  try {
    const all = JSON.parse(localStorage.getItem(SAVED) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(all).flatMap(([name, value]) => {
      const design = readDesign(value);
      return design ? [[name, design]] : [];
    }));
  } catch {
    return {};
  }
}

async function readPicture(file: File) {
  if (!/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error('Use a PNG or JPG picture under 15 MB.');
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("That picture couldn't be opened.");
  });
  try {
    // A label is at most a few hundred dots wide, so larger pictures only waste space.
    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("That picture couldn't be opened.");
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { src: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
  } finally {
    bitmap.close();
  }
}

type Drag = { id: string; resize: boolean; x: number; y: number; from: LabelElement; scale: number };

// Loaded after the page appears, so the designer does not wait for the PDF library.
const loadPdfLibrary = () => import('jspdf');

export function LabelDesigner() {
  const [design, setDesign] = useState<LabelDesign>(starter);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [past, setPast] = useState<LabelDesign[]>([]);
  const [saved, setSaved] = useState<Record<string, LabelDesign>>({});
  const [name, setName] = useState('');
  const [preview, setPreview] = useState('');
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [copies, setCopies] = useState(1);
  const [start, setStart] = useState(1);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [onPc, setOnPc] = useState(false);
  const [restored, setRestored] = useState(false);
  const drag = useRef<Drag | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const lastEdit = useRef({ key: '', at: 0 });

  useEffect(() => { void loadPdfLibrary().catch(() => undefined); }, []);

  const selected = design.elements.find(e => e.id === selectedId) ?? null;
  const dots = designDots(design);
  const sizeOk = validDesignSize(design);
  const numbered = isNumbered(design);

  useEffect(() => {
    setOnPc(/Windows NT/.test(navigator.userAgent));
    try {
      const last = readDesign(JSON.parse(localStorage.getItem(CURRENT) ?? 'null'));
      if (last) setDesign(last);
    } catch {
      // Start with the blank design.
    }
    setSaved(readSaved());
    setRestored(true);
  }, []);

  useEffect(() => {
    if (!restored || !sizeOk) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(CURRENT, JSON.stringify(design));
      } catch {
        // Storage is full or blocked; the design still works until the page closes.
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [design, restored, sizeOk]);

  useEffect(() => {
    let live = true;
    void prepareImages(design).then(() => {
      if (!live) return;
      try {
        const drawn = drawDesign(design, start);
        setPreview(drawn.canvas.toDataURL('image/png'));
        setProblems(drawn.problems);
      } catch {
        setPreview('');
        setProblems({});
      }
    });
    return () => {
      live = false;
    };
  }, [design, start]);

  /** Change the design; quick edits to the same thing count as one undo step. */
  const change = useCallback((key: string, next: (d: LabelDesign) => LabelDesign) => {
    const now = Date.now();
    const same = key !== '' && lastEdit.current.key === key && now - lastEdit.current.at < 900;
    lastEdit.current = { key, at: now };
    if (!same) setPast(p => [...p.slice(-49), design]);
    setNotice('');
    setError('');
    setDesign(next);
  }, [design]);

  const patch = (id: string, values: Partial<LabelElement>) =>
    change(id + Object.keys(values).join(), d => ({ ...d, elements: d.elements.map(e => (e.id === id ? { ...e, ...values } : e)) }));

  function add(kind: ElementKind, extra?: Partial<LabelElement>) {
    if (!sizeOk) return;
    const element = newElement(kind, design, extra);
    change('', d => ({ ...d, elements: [...d.elements, element] }));
    setSelectedId(element.id);
  }

  function undo() {
    const previous = past[past.length - 1];
    if (!previous) return;
    setPast(p => p.slice(0, -1));
    lastEdit.current = { key: '', at: 0 };
    setDesign(previous);
  }

  function remove() {
    if (!selected) return;
    change('', d => ({ ...d, elements: d.elements.filter(e => e.id !== selected.id) }));
    setSelectedId(null);
  }

  function duplicate() {
    if (!selected) return;
    const copy = { ...selected, id: crypto.randomUUID(), x: selected.x + 16, y: selected.y + 16 };
    change('', d => ({ ...d, elements: [...d.elements, copy] }));
    setSelectedId(copy.id);
  }

  async function addPicture(file: File | undefined) {
    if (!file) return;
    try {
      const { src, ratio } = await readPicture(file);
      add('image', { src, w: ratio >= 1 ? 240 : Math.round(240 * ratio), h: ratio >= 1 ? Math.round(240 / ratio) : 240 });
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : "That picture couldn't be opened.");
    }
  }

  function pointerDown(event: PointerEvent, element: LabelElement, resize: boolean) {
    if (event.button !== 0 || !page.current) return;
    event.preventDefault();
    event.stopPropagation();
    page.current.focus({ preventScroll: true });
    page.current.setPointerCapture(event.pointerId);
    setSelectedId(element.id);
    const scale = dots.width / page.current.getBoundingClientRect().width;
    drag.current = { id: element.id, resize, x: event.clientX, y: event.clientY, from: element, scale };
  }

  function pointerMove(event: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = Math.round(((event.clientX - d.x) * d.scale) / 4) * 4;
    const dy = Math.round(((event.clientY - d.y) * d.scale) / 4) * 4;
    if (!dx && !dy && lastEdit.current.key !== 'drag' + d.id) return;
    const least = d.from.kind === 'line' || d.from.kind === 'box' ? 1 : 16;
    const values = d.resize
      ? { w: Math.max(least, d.from.w + dx), h: Math.max(least, d.from.h + dy) }
      : { x: d.from.x + dx, y: d.from.y + dy };
    // Keep one undo step for the whole drag.
    if (lastEdit.current.key === 'drag' + d.id) lastEdit.current.at = Date.now();
    change('drag' + d.id, all => ({ ...all, elements: all.elements.map(e => (e.id === d.id ? { ...e, ...values } : e)) }));
  }

  function pointerUp() {
    drag.current = null;
    lastEdit.current = { key: '', at: 0 };
  }

  function keyDown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undo();
      return;
    }
    if (!selected) return;
    const move: Record<string, [number, number]> = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] };
    const step = move[event.key];
    if (step) {
      event.preventDefault();
      patch(selected.id, { x: selected.x + step[0], y: selected.y + step[1] });
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove();
    } else if (event.key === 'Escape') {
      setSelectedId(null);
    }
  }

  function saveDesign() {
    const key = name.trim();
    if (!key) {
      setError('Type a name for this design first.');
      return;
    }
    if (Object.hasOwn(saved, key) && !window.confirm(`Replace the saved design "${key}"?`)) return;
    const next = { ...readSaved(), [key]: design };
    try {
      localStorage.setItem(SAVED, JSON.stringify(next));
      setSaved(next);
      setError('');
      setNotice(`Saved "${key}" in this browser.`);
    } catch {
      setError("There's no room left to save designs in this browser. Delete one with a picture and try again.");
    }
  }

  function openDesign(key: string) {
    const found = saved[key];
    if (!found) return;
    change('', () => found);
    setSelectedId(null);
    setName(key);
  }

  function deleteDesign() {
    const key = name.trim();
    if (!Object.hasOwn(saved, key) || !window.confirm(`Delete the saved design "${key}"?`)) return;
    const next = readSaved();
    delete next[key];
    localStorage.setItem(SAVED, JSON.stringify(next));
    setSaved(next);
    setNotice(`Deleted "${key}".`);
  }

  /** Each different label, with how many times to print it. */
  async function labels() {
    if (!design.elements.length) throw new Error('The label is empty. Add something first.');
    if (!validCopies(copies)) throw new Error('Choose 1 to 50 copies.');
    if (!Number.isInteger(start) || start < 0) throw new Error('Choose a starting number of 0 or more.');
    await prepareImages(design);
    return Array.from({ length: numbered ? copies : 1 }, (_, i) => {
      const { canvas, problems: found } = drawDesign(design, start + i);
      const problem = Object.values(found)[0];
      if (problem) throw new Error(problem);
      return { canvas, copies: numbered ? 1 : copies };
    });
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (e) {
      setNotice('');
      setError(e instanceof Error ? e.message : 'Printing unavailable.');
    } finally {
      setBusy(false);
    }
  }

  const print = () => run(async () => {
    const jobs = await labels();
    let done = 0;
    for (const job of jobs) {
      setNotice(jobs.length > 1 ? `Sending label ${done + 1} of ${jobs.length}…` : 'Sending…');
      const png = await new Promise<Blob | null>(resolve => job.canvas.toBlob(resolve, 'image/png'));
      if (!png) throw new Error('Unable to render label.');
      try {
        await printWithLabelMaker({ png, widthMm: design.width, heightMm: design.height, copies: job.copies });
      } catch (e) {
        const reason = e instanceof Error ? e.message : 'Printing stopped.';
        throw new Error(done ? `Stopped after ${done} of ${jobs.length} labels. ${reason}` : reason);
      }
      done += 1;
    }
    setNotice(copies === 1 ? 'Sent 1 label to the printer.' : `Sent ${copies} labels to the printer.`);
  });

  const downloadPdf = () => run(async () => {
    const [jobs, { jsPDF }] = await Promise.all([labels(), loadPdfLibrary()]);
    const format: [number, number] = [design.width, design.height];
    const orientation = design.width > design.height ? 'landscape' : 'portrait';
    const doc = new jsPDF({ orientation, unit: 'mm', format, compress: true });
    let first = true;
    jobs.forEach((job, index) => {
      const image = job.canvas.toDataURL('image/png');
      for (let i = 0; i < job.copies; i++) {
        if (!first) doc.addPage(format, orientation);
        first = false;
        doc.addImage(image, 'PNG', 0, 0, design.width, design.height, `label-${index}`, 'FAST');
      }
    });
    doc.save('label.pdf');
  });

  const setSize = (values: Partial<LabelDesign>) => change('size', d => ({ ...d, ...values }));
  const percent = (value: number, total: number) => `${(value / total) * 100}%`;
  const edge = Math.max(0, (dots.width - HEAD_DOTS) / 2);
  const ready = sizeOk && !busy && !Object.keys(problems).length && !!preview;
  const check = (label: string, key: 'bold' | 'invert' | 'fit' | 'caption' | 'shading') => selected && (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={selected[key]} onChange={e => patch(selected.id, { [key]: e.target.checked })} />{label}
    </label>
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Custom labels</h1>
        <p className="text-sm text-muted-foreground">Add anything you like, drag it into place, then print.</p>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="space-y-3 rounded-xl border bg-background p-3">
          <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label="Add to label">
            {tools.map(({ kind, icon: Icon }) => (
              <Button key={kind} type="button" size="sm" variant="outline" disabled={!sizeOk} onClick={() => add(kind)}><Icon className="h-4 w-4" />{names[kind]}</Button>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={!sizeOk} onClick={() => picker.current?.click()}><ImagePlus className="h-4 w-4" />Picture</Button>
            <Button type="button" size="sm" variant="outline" disabled={!sizeOk} onClick={() => add('image', { src: '/icons/partner-portal-logo.png', w: 360, h: 88, shading: false })}><Building2 className="h-4 w-4" />Logo</Button>
            <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" className="hidden" aria-label="Choose a picture" onChange={e => { void addPicture(e.target.files?.[0]); e.target.value = ''; }} />
            <Button type="button" size="sm" variant="ghost" disabled={!past.length} onClick={undo}><Undo2 className="h-4 w-4" />Undo</Button>
          </div>
          <div className="flex justify-center rounded-lg bg-muted p-4" onPointerDown={() => setSelectedId(null)}>
            {sizeOk ? (
              <div
                ref={page} tabIndex={0} role="group" aria-label="Label. Arrow keys move the selected item, Delete removes it."
                className="relative touch-none select-none overflow-hidden bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{ width: `min(100%, ${Math.min(dots.width * 1.25, (620 * dots.width) / dots.height)}px)`, aspectRatio: `${dots.width} / ${dots.height}` }}
                onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onKeyDown={keyDown}
              >
                {preview && <img alt="Label preview" src={preview} draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />}
                {edge > 0 && [0, 1].map(side => (
                  <div key={side} title="The printer can't reach this edge" className="absolute inset-y-0 bg-amber-500/25" style={{ width: percent(edge, dots.width), [side ? 'right' : 'left']: 0 }} />
                ))}
                {design.elements.map(e => (
                  <div
                    key={e.id} data-element={e.kind} onPointerDown={event => pointerDown(event, e, false)}
                    className={`absolute cursor-move ${problems[e.id] ? 'bg-red-500/20 outline-dashed outline-1 outline-red-600' : ''} ${e.id === selectedId ? 'outline outline-2 outline-blue-600' : 'hover:outline hover:outline-1 hover:outline-blue-400'}`}
                    style={{ left: percent(e.x, dots.width), top: percent(e.y, dots.height), width: percent(e.w, dots.width), height: percent(e.h, dots.height) }}
                  >
                    {e.kind === 'line' && <span className="absolute -inset-y-2 inset-x-0" />}
                    {e.id === selectedId && <span data-resize onPointerDown={event => pointerDown(event, e, true)} className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-sm border-2 border-white bg-blue-600" />}
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-16 text-sm text-muted-foreground">Choose a label {designLimits.minWidth}–{designLimits.maxWidth} mm wide and {designLimits.minHeight}–{designLimits.maxHeight} mm high.</p>
            )}
          </div>
        </section>

        <div className="space-y-4">
          <section className="space-y-3 rounded-xl border bg-background p-3">
            <h2 className="font-semibold">{selected ? names[selected.kind] : 'Selected item'}</h2>
            {!selected && <p className="text-sm text-muted-foreground">Click something on the label to edit it.</p>}
            {selected && 'text qr barcode'.includes(selected.kind) && (
              <label className="block space-y-1 text-xs">
                {selected.kind === 'text' ? 'Text' : `${names[selected.kind]} contents`}
                <textarea key={selected.id} rows={selected.kind === 'text' ? 3 : 2} value={selected.text} onChange={e => patch(selected.id, { text: selected.kind === 'barcode' ? e.target.value.replace(/\n/g, '') : e.target.value })} className={field} />
                <span className="block text-muted-foreground">{'{n} numbers each copy, {n:3} gives 001. {date} and {time} fill in.'}</span>
              </label>
            )}
            {selected?.kind === 'text' && (
              <>
                <label className="block space-y-1 text-xs">Align
                  <select value={selected.align} onChange={e => patch(selected.id, { align: e.target.value as Align })} className={field}>
                    <option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option>
                  </select>
                </label>
                {check('Bold', 'bold')}{check('White on black', 'invert')}{check('Fill the box', 'fit')}
                {!selected.fit && <label className="block space-y-1 text-xs">Text height (mm)<input type="number" min={1.5} max={40} step={0.5} value={selected.fontSize / 8} onChange={e => { if (e.target.valueAsNumber > 0) patch(selected.id, { fontSize: Math.round(e.target.valueAsNumber * 8) }); }} className={field} /></label>}
              </>
            )}
            {selected?.kind === 'barcode' && check('Show the text underneath', 'caption')}
            {selected?.kind === 'image' && (
              <>
                {check('Shading (for photos)', 'shading')}
                <label className="block space-y-1 text-xs">Darkness<input type="range" min={50} max={200} value={selected.darkness} onChange={e => patch(selected.id, { darkness: Number(e.target.value) })} className="block w-full" /></label>
              </>
            )}
            {selected?.kind === 'box' && <label className="block space-y-1 text-xs">Line thickness<input type="range" min={1} max={24} value={selected.thickness} onChange={e => patch(selected.id, { thickness: Number(e.target.value) })} className="block w-full" /></label>}
            {selected && problems[selected.id] && <p role="alert" className="text-xs text-destructive">{problems[selected.id]}</p>}
            {selected && (
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => patch(selected.id, { x: Math.round((dots.width - selected.w) / 2) })}><AlignCenterHorizontal className="h-4 w-4" />Centre</Button>
                <Button type="button" size="sm" variant="outline" onClick={duplicate}><Copy className="h-4 w-4" />Copy</Button>
                <Button type="button" size="sm" variant="outline" onClick={remove}><Trash2 className="h-4 w-4" />Delete</Button>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-xl border bg-background p-3">
            <h2 className="font-semibold">Label size</h2>
            <div className="flex flex-wrap gap-1.5">
              {presets.map(p => <Button key={`${p.width}x${p.height}`} type="button" size="sm" variant={design.width === p.width && design.height === p.height ? 'default' : 'outline'} onClick={() => setSize({ width: p.width, height: p.height })}>{p.width} × {p.height}</Button>)}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['width', 'height'] as const).map(side => (
                <label key={side} className="space-y-1 text-xs">{side === 'width' ? 'Width (mm)' : 'Height (mm)'}
                  <input type="number" step={1} value={Number.isNaN(design[side]) ? '' : design[side]} onChange={e => setSize({ [side]: e.target.valueAsNumber })} className={field} />
                </label>
              ))}
            </div>
          </section>

          <section className="space-y-3 rounded-xl border bg-background p-3">
            <h2 className="font-semibold">Print</h2>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs">Copies<input type="number" min={1} max={50} value={Number.isNaN(copies) ? '' : copies} onChange={e => setCopies(e.target.valueAsNumber)} className={field} /></label>
              {numbered && <label className="space-y-1 text-xs">Number from<input type="number" min={0} value={Number.isNaN(start) ? '' : start} onChange={e => setStart(e.target.valueAsNumber)} className={field} /></label>}
            </div>
            <div className="flex flex-wrap gap-2">
              {onPc && <Button type="button" disabled={!ready} onClick={() => void print()}><Printer className="h-4 w-4" />Print label</Button>}
              <Button type="button" variant={onPc ? 'outline' : 'default'} disabled={!ready} onClick={() => void downloadPdf()}><Download className="h-4 w-4" />PDF</Button>
            </div>
            <p className="text-xs text-muted-foreground">{onPc ? 'Keep Label Maker open on this PC.' : 'To print without a PDF, use a Windows PC with Label Maker open.'}</p>
            {Object.keys(problems).length > 0 && <p className="text-xs text-destructive">Fix the item marked in red before printing.</p>}
            {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          </section>

          <section className="space-y-3 rounded-xl border bg-background p-3">
            <h2 className="font-semibold">Saved designs</h2>
            {Object.keys(saved).length > 0 && (
              <label className="block space-y-1 text-xs">Open a design
                <select value={Object.hasOwn(saved, name) ? name : ''} onChange={e => openDesign(e.target.value)} className={field}>
                  <option value="" disabled>Choose…</option>
                  {Object.keys(saved).sort().map(key => <option key={key}>{key}</option>)}
                </select>
              </label>
            )}
            <label className="block space-y-1 text-xs">Name<input type="text" maxLength={60} value={name} onChange={e => setName(e.target.value)} className={field} /></label>
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="outline" disabled={!sizeOk} onClick={saveDesign}>Save</Button>
              {Object.hasOwn(saved, name.trim()) && <Button type="button" size="sm" variant="outline" onClick={deleteDesign}>Delete design</Button>}
              <Button type="button" size="sm" variant="ghost" onClick={() => { change('', starter); setSelectedId(null); setName(''); }}>New label</Button>
            </div>
            <p className="text-xs text-muted-foreground">Designs are saved in this browser only.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
