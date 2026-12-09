import { parseUaeInvoice } from './uae-invoice-parser';
import type { PurchaseScan } from '@/components/expenses/add-expense-form';

type Worker = { recognize(image: File | HTMLCanvasElement): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> };
type Ocr = { createWorker(languages: string[], oem: number, options: Record<string, unknown>): Promise<Worker> };
type PdfPage = {
  getViewport(options: {scale:number}): {width:number;height:number};
  render(options: Record<string,unknown>): {promise:Promise<unknown>};
  cleanup(): unknown;
};
type PdfDocument = { numPages:number; getPage(page:number):Promise<PdfPage>; destroy():Promise<unknown> };
type PdfJs = { GlobalWorkerOptions:{workerSrc:string}; getDocument(options: Record<string,unknown>): {promise:Promise<PdfDocument>; destroy():Promise<unknown>} };

const base = '/purchase-ocr';
let engine: Promise<Ocr> | undefined;
function loadEngine(): Promise<Ocr> {
  if (!engine) {
    engine = new Promise<Ocr>((resolve,reject) => {
      const script = document.createElement('script');
      script.src = base + '/tesseract.min.js';
      script.onload = () => {
        const api = (window as Window & { Tesseract?: Ocr }).Tesseract;
        if (api?.createWorker) resolve(api);
        else reject(new Error('OCR engine did not load.'));
      };
      script.onerror = () => { script.remove(); reject(new Error('OCR files are unavailable. Try again or enter the invoice manually.')); };
      document.head.appendChild(script);
    }).catch(err => { engine=undefined; throw err; });
  }
  return engine;
}

export async function scanInvoiceInBrowser(file: File, onProgress?: (label: string)=>void): Promise<PurchaseScan> {
  if (!['application/pdf','image/jpeg','image/png'].includes(file.type) || file.size > 5*1024*1024 || file.size === 0)
    throw new Error('Choose a PDF, JPEG or PNG up to 5 MB.');
  onProgress?.('Loading OCR engine…');
  const ocr = await loadEngine();
  let pageIndex=1, pageCount=1;
  const worker = await ocr.createWorker(['eng','ara'],1,{
    workerPath: base+'/worker.min.js', corePath: base+'/core', langPath: base,
    workerBlobURL:false, cacheMethod:'none',
    logger: (message: {status?:string;progress?:number})=>{
      if(message.status==='recognizing text') onProgress?.('Reading page '+pageIndex+'/'+pageCount+' · '+Math.round((message.progress??0)*100)+'%');
    },
  });
  try {
    let text = '';
    if(file.type === 'application/pdf'){
      const pdfUrl = base + '/pdf.mjs';
      const pdfjs = await import(/* webpackIgnore: true */ pdfUrl) as PdfJs;
      pdfjs.GlobalWorkerOptions.workerSrc = base + '/pdf.worker.mjs';
      const loading = pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()), isEvalSupported:false,
        cMapUrl:base+'/cmaps/', cMapPacked:true, standardFontDataUrl:base+'/standard_fonts/', enableXfa:false });
      try {
        const pdf=await loading.promise;
        if(pdf.numPages>5) throw new Error('Scan invoices with up to five PDF pages at a time.');
        pageCount=pdf.numPages;
        for(pageIndex=1; pageIndex<=pageCount; pageIndex++){
          const page=await pdf.getPage(pageIndex);
          const native=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:Math.min(2.5,2400/Math.max(native.width,native.height))});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
          try {
            const context=canvas.getContext('2d');
            if(!context) throw new Error('Could not read PDF page.');
            await page.render({canvasContext:context,viewport}).promise;
            text+='\n'+(await worker.recognize(canvas)).data.text;
          } finally { canvas.width=0; canvas.height=0; page.cleanup(); }
        }
      } finally { await loading.destroy(); }
    } else {
      const bitmap=await createImageBitmap(file);
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,3000/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale)); canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      try {
        const context=canvas.getContext('2d');
        if(!context) throw new Error('Could not read invoice image.');
        context.drawImage(bitmap,0,0,canvas.width,canvas.height);
        text=(await worker.recognize(canvas)).data.text;
      } finally { bitmap.close(); canvas.width=0; canvas.height=0; }
    }
    if(!text.trim()) throw new Error('No readable text detected. Use a clearer image or enter the invoice manually.');
    return parseUaeInvoice(text);
  } finally { await worker.terminate(); }
}
