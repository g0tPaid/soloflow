// Prepares customer photos in the browser: optional diagonal logo, sensible size, no phone metadata.
const MAX_EDGE = 2048;
let logoPromise: Promise<HTMLCanvasElement> | null = null;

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

/** White logo with a soft dark edge, so it shows on both light and dark photos. */
async function buildLogo() {
  const [mark, word] = await Promise.all([loadImage('/icons/stamp-mark.png'), loadImage('/icons/stamp-word.png')]);
  const height = 300, wordHeight = 165, gap = 44, pad = 30;
  const markWidth = (mark.width / mark.height) * height, wordWidth = (word.width / word.height) * wordHeight;
  const { canvas: white, context } = canvasOf(markWidth + gap + wordWidth + pad * 2, height + pad * 2);
  context.drawImage(mark, pad, pad, markWidth, height);
  context.drawImage(word, pad + markWidth + gap, pad + (height - wordHeight) / 2 + 12, wordWidth, wordHeight);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, white.width, white.height);
  const { canvas, context: edge } = canvasOf(white.width, white.height);
  edge.shadowColor = 'rgba(0,0,0,.75)';
  edge.shadowBlur = 14;
  edge.drawImage(white, 0, 0);
  return canvas;
}

export function stampedName(name: string) {
  const base = name.replace(/\.[^.]*$/, '').replace(/[\u0000-\u001f\u007f\\/]/g, '').trim().slice(0, 200);
  return (base || 'photo') + '.jpg';
}

/** Never returns an unstamped photo when a logo was asked for: any failure throws instead. */
export async function preparePhoto(file: File, withLogo: boolean): Promise<File> {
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
    if (withLogo) {
      logoPromise ??= buildLogo().catch((error) => { logoPromise = null; throw error; });
      const logo = await logoPromise;
      const logoWidth = Math.sqrt(width * height) * 0.42, logoHeight = (logoWidth * logo.height) / logo.width;
      const stepX = logoWidth * 1.22, stepY = logoHeight * 2.1, diagonal = Math.hypot(width, height);
      const rows = Math.ceil(diagonal / stepY / 2) + 1, columns = Math.ceil(diagonal / stepX / 2) + 2;
      context.globalAlpha = 0.45;
      context.translate(width / 2, height / 2);
      context.rotate(-Math.PI / 6);
      for (let row = -rows; row <= rows; row++) {
        for (let column = -columns; column <= columns; column++) {
          context.drawImage(logo, column * stepX + (row % 2 ? stepX / 2 : 0) - logoWidth / 2, row * stepY - logoHeight / 2, logoWidth, logoHeight);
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
