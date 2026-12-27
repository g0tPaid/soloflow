// Prepares customer photos in the browser: optional diagonal logo, sensible size, no phone metadata.
const MAX_EDGE = 2048;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not open image'));
    image.src = src;
  });
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot prepare photos.');
  return { canvas, context };
}

export type LogoStyle = {
  colour: 'brand' | 'white' | 'black';
  layout: 'all' | 'one';
  /** 1 (few) to 9 (many); used when the logo is repeated. */
  amount: number;
  /** Percent of the normal size. */
  size: number;
  /** Percent; 100 is solid. */
  strength: number;
};
export const DEFAULT_LOGO: LogoStyle = { colour: 'brand', layout: 'all', amount: 5, size: 100, strength: 60 };
export const LOGO_LIMITS = { amount: [1, 9], size: [50, 200], strength: [15, 100] } as const;

/** Accepts saved settings of any age or shape and always returns a usable style. */
export function readLogoStyle(raw: unknown): LogoStyle {
  let value: Record<string, unknown> = {};
  try {
    const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object') value = parsed as Record<string, unknown>;
  } catch { /* use the defaults */ }
  const number = (key: keyof typeof LOGO_LIMITS) => {
    const input = value[key], [min, max] = LOGO_LIMITS[key];
    return typeof input === 'number' && Number.isFinite(input) ? Math.min(max, Math.max(min, input)) : DEFAULT_LOGO[key];
  };
  return {
    colour: value.colour === 'white' || value.colour === 'black' ? value.colour : 'brand',
    layout: value.layout === 'one' ? 'one' : 'all',
    amount: number('amount'), size: number('size'), strength: number('strength'),
  };
}

const logos = new Map<LogoStyle['colour'], Promise<HTMLCanvasElement>>();

/** Every colour gets a contrasting edge, so the logo shows on both light and dark photos. */
async function buildLogo(colour: LogoStyle['colour']) {
  const [mark, word] = await Promise.all([loadImage('/icons/stamp-mark.png'), loadImage('/icons/stamp-word.png')]);
  const height = 300, wordHeight = 165, gap = 44, pad = 30;
  const markWidth = (mark.width / mark.height) * height, wordWidth = (word.width / word.height) * wordHeight;
  const { canvas: plain, context } = canvasOf(markWidth + gap + wordWidth + pad * 2, height + pad * 2);
  context.drawImage(mark, pad, pad, markWidth, height);
  context.drawImage(word, pad + markWidth + gap, pad + (height - wordHeight) / 2 + 12, wordWidth, wordHeight);
  if (colour !== 'brand') {
    context.globalCompositeOperation = 'source-in';
    context.fillStyle = colour === 'white' ? '#fff' : '#111';
    context.fillRect(0, 0, plain.width, plain.height);
  }
  const { canvas, context: edge } = canvasOf(plain.width, plain.height);
  edge.shadowColor = colour === 'white' ? 'rgba(0,0,0,.75)' : '#fff';
  edge.shadowBlur = colour === 'white' ? 14 : 18;
  // Repeated passes turn the soft white glow into a clear outline.
  for (let pass = 0; pass < (colour === 'white' ? 1 : 9); pass++) edge.drawImage(plain, 0, 0);
  return canvas;
}

function logoFor(colour: LogoStyle['colour']) {
  let logo = logos.get(colour);
  if (!logo) {
    logo = buildLogo(colour).catch((error) => { logos.delete(colour); throw error; });
    logos.set(colour, logo);
  }
  return logo;
}

export function stampedName(name: string) {
  const base = name.replace(/\.[^.]*$/, '').replace(/[\u0000-\u001f\u007f\\/]/g, '').trim().slice(0, 200);
  return (base || 'photo') + '.jpg';
}

/** Never returns an unstamped photo when a logo was asked for: any failure throws instead. */
export async function preparePhoto(file: File, style: LogoStyle | null): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Could not open image');
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const { canvas, context } = canvasOf(image.naturalWidth * scale, image.naturalHeight * scale);
    const { width, height } = canvas;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    if (style) {
      const logo = await logoFor(style.colour);
      const diagonal = Math.hypot(width, height), size = style.size / 100;
      const logoWidth = style.layout === 'one' ? Math.min(diagonal * 0.6 * size, diagonal * 0.95) : Math.sqrt(width * height) * 0.42 * size;
      const logoHeight = (logoWidth * logo.height) / logo.width;
      context.globalAlpha = style.strength / 100;
      context.translate(width / 2, height / 2);
      if (style.layout === 'one') {
        context.rotate(-Math.atan2(height, width));
        context.drawImage(logo, -logoWidth / 2, -logoHeight / 2, logoWidth, logoHeight);
      } else {
        const gap = 3 ** ((5 - style.amount) / 2.5);
        const stepX = logoWidth * (1 + 0.22 * gap), stepY = logoHeight * (1 + 1.1 * gap);
        const rows = Math.ceil(diagonal / stepY / 2) + 1, columns = Math.ceil(diagonal / stepX / 2) + 2;
        context.rotate(-Math.PI / 6);
        for (let row = -rows; row <= rows; row++) {
          for (let column = -columns; column <= columns; column++) {
            context.drawImage(logo, column * stepX + (row % 2 ? stepX / 2 : 0) - logoWidth / 2, row * stepY - logoHeight / 2, logoWidth, logoHeight);
          }
        }
      }
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob) throw new Error('Could not prepare photo');
    return new File([blob], stampedName(file.name), { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
