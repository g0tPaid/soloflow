import { qrcodegen } from './vendor/qrcodegen';
import { code128 } from './code128';
import { DOTS_PER_MM, type LabelSize } from './label';

export type ElementKind = 'text' | 'qr' | 'barcode' | 'image' | 'box' | 'line';
export type Align = 'left' | 'center' | 'right';

/** Positions and sizes are in printer dots (8 per mm). */
export type LabelElement = {
  id: string;
  kind: ElementKind;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  bold: boolean;
  align: Align;
  invert: boolean;
  /** Text grows to fill its box; otherwise fontSize (in dots) is used. */
  fit: boolean;
  fontSize: number;
  caption: boolean;
  src: string;
  shading: boolean;
  darkness: number;
  thickness: number;
};

export type LabelDesign = LabelSize & { elements: LabelElement[] };

export const HEAD_DOTS = 384;
export const designLimits = { minWidth: 20, maxWidth: 58, minHeight: 10, maxHeight: 150 };

export function validDesignSize({ width, height }: LabelSize) {
  const l = designLimits;
  return (
    Number.isInteger(width) && Number.isInteger(height) &&
    width >= l.minWidth && width <= l.maxWidth && height >= l.minHeight && height <= l.maxHeight
  );
}

export function designDots(size: LabelSize) {
  return { width: size.width * DOTS_PER_MM, height: size.height * DOTS_PER_MM };
}

const defaults: Record<ElementKind, Partial<LabelElement>> = {
  text: { w: 280, h: 72, text: 'Your text' },
  qr: { w: 160, h: 160, text: 'https://sourcing.center' },
  barcode: { w: 300, h: 104, text: '12345678' },
  image: { w: 200, h: 200 },
  box: { w: 240, h: 120 },
  line: { w: 280, h: 3 },
};

export function newElement(kind: ElementKind, size: LabelSize, extra: Partial<LabelElement> = {}): LabelElement {
  const page = designDots(size);
  const base: LabelElement = {
    id: crypto.randomUUID(), kind, x: 0, y: 0, w: 100, h: 100, text: '', bold: true, align: 'center',
    invert: false, fit: true, fontSize: 32, caption: true, src: '', shading: true, darkness: 100, thickness: 3,
    ...defaults[kind], ...extra,
  };
  base.w = Math.min(base.w, page.width - 16);
  base.h = Math.min(base.h, page.height - 16);
  base.x = Math.round((page.width - base.w) / 2);
  base.y = Math.round((page.height - base.h) / 2);
  return base;
}

/** Replace {n}, {n:3}, {date} and {time}. */
export function fillIn(text: string, number: number, now = new Date()) {
  const two = (v: number) => String(v).padStart(2, '0');
  return text.replace(/\{(n|date|time)(?::(\d{1,2}))?\}/g, (_, name: string, digits?: string) => {
    if (name === 'n') return String(number).padStart(Number(digits ?? 0), '0');
    if (name === 'date') return `${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()}`;
    return `${two(now.getHours())}:${two(now.getMinutes())}`;
  });
}

export function isNumbered(design: LabelDesign) {
  return design.elements.some(e => ['text', 'qr', 'barcode'].includes(e.kind) && /\{n(:\d{1,2})?\}/.test(e.text));
}

/** Wrap at spaces, keep typed line breaks, and split only words wider than a line. */
export function wrapLines(measure: (text: string) => number, text: string, width: number) {
  const lines: string[] = [];
  let split = false;
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= width) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of Array.from(word)) {
        if (line && measure(line + char) > width) {
          lines.push(line);
          line = char;
          split = true;
        } else {
          line += char;
        }
      }
    }
    lines.push(line);
  }
  return { lines, split };
}

const images = new Map<string, Promise<HTMLImageElement>>();
const loaded = new Map<string, HTMLImageElement>();

function loadImage(src: string) {
  let image = images.get(src);
  if (!image) {
    image = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        loaded.set(src, img);
        resolve(img);
      };
      img.onerror = () => {
        images.delete(src);
        reject(new Error("The picture couldn't be loaded."));
      };
      img.src = src;
    });
    images.set(src, image);
  }
  return image;
}

/** Load every picture so that drawDesign can run without waiting. */
export async function prepareImages(design: LabelDesign) {
  await Promise.allSettled(design.elements.filter(e => e.kind === 'image' && e.src).map(e => loadImage(e.src)));
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Label rendering is unavailable.');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function drawText(ctx: CanvasRenderingContext2D, e: Pick<LabelElement, 'bold' | 'align' | 'invert' | 'fit' | 'fontSize'>, text: string, x: number, y: number, w: number, h: number) {
  if (e.invert) {
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, w, h);
  }
  const pad = e.invert ? 8 : 0;
  const width = Math.max(1, w - 2 * pad);
  const layout = (size: number) => {
    ctx.font = `${e.bold ? 700 : 400} ${size}px Arial, "Noto Sans SC", sans-serif`;
    const { lines, split } = wrapLines(t => ctx.measureText(t).width, text, width);
    const lineHeight = size * 1.16;
    return { lines, lineHeight, fits: !split && lines.length * lineHeight <= h };
  };
  let size = Math.max(10, e.fontSize);
  if (e.fit) {
    let low = 10;
    let high = 400;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (layout(middle).fits) low = middle;
      else high = middle - 1;
    }
    size = low;
  }
  const { lines, lineHeight } = layout(size);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = e.invert ? '#fff' : '#000';
  ctx.textBaseline = 'middle';
  ctx.textAlign = e.align;
  const tx = e.align === 'left' ? x + pad : e.align === 'right' ? x + w - pad : x + w / 2;
  const top = y + (h - lines.length * lineHeight) / 2;
  lines.forEach((line, i) => ctx.fillText(line, tx, top + (i + 0.5) * lineHeight));
  ctx.restore();
}

function drawImage(ctx: CanvasRenderingContext2D, e: LabelElement) {
  const img = loaded.get(e.src);
  if (!img) throw new Error("The picture couldn't be loaded.");
  const scale = Math.min(e.w / img.naturalWidth, e.h / img.naturalHeight);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const part = makeCanvas(w, h);
  part.ctx.fillStyle = '#fff';
  part.ctx.fillRect(0, 0, w, h);
  part.ctx.drawImage(img, 0, 0, w, h);
  const pixels = part.ctx.getImageData(0, 0, w, h);
  const p = pixels.data;
  const grey = new Float32Array(w * h);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = ((p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114) * 100) / e.darkness;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const white = grey[i] >= 128;
      if (e.shading) {
        // Floyd-Steinberg: pass the rounding error on to the next dots.
        const error = Math.max(-128, Math.min(128, grey[i] - (white ? 255 : 0)));
        if (x + 1 < w) grey[i + 1] += (error * 7) / 16;
        if (y + 1 < h) {
          if (x) grey[i + w - 1] += (error * 3) / 16;
          grey[i + w] += (error * 5) / 16;
          if (x + 1 < w) grey[i + w + 1] += error / 16;
        }
      }
      p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = 0;
      p[i * 4 + 3] = white ? 0 : 255;
    }
  }
  part.ctx.putImageData(pixels, 0, 0);
  ctx.drawImage(part.canvas, Math.round(e.x + (e.w - w) / 2), Math.round(e.y + (e.h - h) / 2));
}

function drawElement(ctx: CanvasRenderingContext2D, e: LabelElement, number: number) {
  const text = fillIn(e.text, number);
  ctx.fillStyle = '#000';
  if (e.kind === 'line') {
    ctx.fillRect(e.x, e.y, e.w, e.h);
  } else if (e.kind === 'box') {
    const t = Math.min(e.thickness, Math.floor(e.w / 2), Math.floor(e.h / 2));
    ctx.fillRect(e.x, e.y, e.w, t);
    ctx.fillRect(e.x, e.y + e.h - t, e.w, t);
    ctx.fillRect(e.x, e.y, t, e.h);
    ctx.fillRect(e.x + e.w - t, e.y, t, e.h);
  } else if (e.kind === 'text') {
    drawText(ctx, e, text, e.x, e.y, e.w, e.h);
  } else if (e.kind === 'image') {
    drawImage(ctx, e);
  } else if (e.kind === 'qr') {
    if (!text.trim()) throw new Error('Type what the QR code should contain.');
    let qr: qrcodegen.QrCode;
    try {
      qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM);
    } catch {
      throw new Error('This is too much text for a QR code.');
    }
    const dot = Math.floor(Math.min(e.w, e.h) / qr.size);
    if (dot < 3) throw new Error('This QR code is too small to scan reliably. Make it bigger or use less text.');
    const x0 = e.x + Math.floor((e.w - dot * qr.size) / 2);
    const y0 = e.y + Math.floor((e.h - dot * qr.size) / 2);
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) if (qr.getModule(x, y)) ctx.fillRect(x0 + x * dot, y0 + y * dot, dot, dot);
    }
  } else {
    if (!text) throw new Error('Type what the barcode should contain.');
    const bars = code128(text);
    if (!bars) throw new Error('Barcodes only take plain English letters, digits and symbols.');
    const dot = Math.floor(e.w / bars.length);
    if (dot < 2) throw new Error('This barcode is too narrow to scan reliably. Make it wider or use less text.');
    const caption = e.caption ? Math.min(32, Math.floor(e.h / 3)) : 0;
    const x0 = e.x + Math.floor((e.w - dot * bars.length) / 2);
    bars.forEach((on, i) => {
      if (on) ctx.fillRect(x0 + i * dot, e.y, dot, e.h - caption);
    });
    if (caption) {
      drawText(ctx, { bold: true, align: 'center', invert: false, fit: true, fontSize: 24 }, text, e.x, e.y + e.h - caption, e.w, caption);
    }
  }
}

/** Draw exactly what the printer prints. Call prepareImages first. */
export function drawDesign(design: LabelDesign, number = 1) {
  if (!validDesignSize(design)) {
    const l = designLimits;
    throw new Error(`Choose a label ${l.minWidth}–${l.maxWidth} mm wide and ${l.minHeight}–${l.maxHeight} mm high.`);
  }
  const { width, height } = designDots(design);
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  const problems: Record<string, string> = {};
  for (const e of design.elements) {
    try {
      drawElement(ctx, e, number);
    } catch (error) {
      problems[e.id] = error instanceof Error ? error.message : "This item can't be drawn.";
    }
  }
  const pixels = ctx.getImageData(0, 0, width, height);
  const p = pixels.data;
  for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = p[i] < 128 ? 0 : 255;
  ctx.putImageData(pixels, 0, 0);
  return { canvas, problems };
}

const kinds: ElementKind[] = ['text', 'qr', 'barcode', 'image', 'box', 'line'];

/** Rebuild a stored design, dropping anything that isn't valid. */
export function readDesign(value: unknown): LabelDesign | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<LabelDesign>;
  if (typeof v.width !== 'number' || typeof v.height !== 'number' || !Array.isArray(v.elements)) return null;
  const size = { width: v.width, height: v.height };
  if (!validDesignSize(size)) return null;
  const elements = v.elements.flatMap((raw: Partial<LabelElement>) => {
    if (!raw || !kinds.includes(raw.kind as ElementKind)) return [];
    const clean = newElement(raw.kind as ElementKind, size) as Record<string, unknown>;
    for (const key of Object.keys(clean)) {
      const given = (raw as Record<string, unknown>)[key];
      if (typeof given === typeof clean[key] && (typeof given !== 'number' || Number.isFinite(given))) clean[key] = given;
    }
    const e = clean as LabelElement;
    if (e.src && !/^(data:image\/(png|jpeg);base64,|\/icons\/)/.test(e.src)) return [];
    return [{ ...e, w: Math.max(1, e.w), h: Math.max(1, e.h), darkness: Math.max(40, e.darkness) }];
  });
  return { ...size, elements };
}
