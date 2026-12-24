import { qrcodegen } from './vendor/qrcodegen';
export type LabelSize = { width: number; height: number };
export type LabelData = { invoiceId: string; number: string; customerName: string; customerCode: string; quantity: number | null };
export const presets: LabelSize[] = [{width:40,height:30},{width:50,height:30},{width:50,height:40},{width:54,height:50}];
export const defaultSize = presets[2];
export function validSize(s: LabelSize) {
  return Number.isInteger(s.width)&&Number.isInteger(s.height)&&s.width>=40&&s.width<=54&&s.height>=30&&s.height<=100;
}
export function validCopies(n: number){return Number.isInteger(n)&&n>=1&&n<=50}
export function warehouseInvoiceUrl(invoiceId:string){
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(invoiceId))throw new Error('Invalid invoice ID');
  return 'https://soloflow.practicalthings.store/invoices/'+encodeURIComponent(invoiceId);
}
export function qrForInvoice(invoiceId:string){
  return qrcodegen.QrCode.encodeText(warehouseInvoiceUrl(invoiceId),qrcodegen.QrCode.Ecc.MEDIUM);
}
// The HM-T260LR prints 8 dots per mm across a 48 mm head. One canvas pixel is one
// printed dot, so the QR code and small text are never resampled.
export const DOTS_PER_MM = 8;
const HEAD_DOTS = 384;
export function labelPixels(s:LabelSize){
  if(!validSize(s))throw new Error('Choose a label between 40–54 mm wide and 30–100 mm high.');
  return {width:s.width*DOTS_PER_MM,height:s.height*DOTS_PER_MM};
}
/** Wrap at spaces and after hyphens, splitting a word only when it can't fit on a line. */
export function wrapText(measure:(text:string)=>number, text:string, width:number){
  const rows:string[]=[];let line='';
  for(const word of text.match(/[^\s-]*-+|[^\s-]+\s*|\s+/g)??[]){
    if(measure((line+word).trimEnd())<=width){line+=word;continue;}
    if(line.trim())rows.push(line.trimEnd());
    line='';
    for(const c of Array.from(word)){
      if(line&&measure((line+c).trimEnd())>width){rows.push(line.trimEnd());line=c;}
      else line+=c;
    }
  }
  if(line.trim())rows.push(line.trimEnd());
  return rows;
}
function textLines(ctx:CanvasRenderingContext2D, value:string, x:number, y:number, w:number, h:number, maxFont:number, minFont:number, bold=false){
  const text=String(value).replace(/\s+/g,' ').trim();
  const measure=(t:string)=>ctx.measureText(t).width;
  for(let font=maxFont;font>=minFont;font--){
    ctx.font=(bold?'700 ':'400 ')+font+'px Arial, sans-serif';
    const rows=wrapText(measure,text,w),lineHeight=Math.ceil(font*1.18);
    // Prefer a smaller font to splitting a word across lines.
    const whole=(text.match(/[^\s-]*-+|[^\s-]+/g)??[]).every(word=>measure(word)<=w);
    const fits=rows.length*lineHeight<=h&&(whole||font===minFont);
    if(!fits&&font>minFont)continue;
    const shown=fits?rows:rows.slice(0,Math.max(1,Math.floor(h/lineHeight)));
    if(shown.length<rows.length){
      let last=shown[shown.length-1];
      while(last&&measure(last+'…')>w)last=Array.from(last).slice(0,-1).join('');
      shown[shown.length-1]=last+'…';
    }
    shown.forEach((row,i)=>ctx.fillText(row,x,y+i*lineHeight));
    return shown.length*lineHeight;
  }
  return 0;
}
export function renderWarehouseLabel(data:LabelData,size:LabelSize){
  const dims=labelPixels(size),canvas=document.createElement('canvas');
  canvas.width=dims.width;canvas.height=dims.height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Label rendering is unavailable.');
  const w=canvas.width,h=canvas.height;
  // Rolls wider than 48 mm have edges the printer can't reach.
  const pad=Math.max(0,(w-HEAD_DOTS)/2)+10,inner=w-2*pad;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#000';ctx.textBaseline='top';
  ctx.font='700 22px Arial, sans-serif';ctx.fillText('7  sourcing.center',pad,10);
  ctx.fillRect(pad,36,inner,2);
  const top=42,footer=h-28,bodyH=footer-top;
  const qr=qrForInvoice(data.invoiceId),modules=qr.size+8;
  const tall=h>=w*1.2;
  // Whole dots per module and a four-module quiet zone.
  const dot=Math.floor((tall?Math.min(inner,bodyH*.5):Math.min(inner*.5,bodyH))/modules);
  if(dot<3)throw Error('Select a larger label for a reliable QR code.');
  const qSize=dot*modules,qX=tall?Math.floor((w-qSize)/2):w-pad-qSize,qY=top;
  for(let y=0;y<qr.size;y++)for(let x=0;x<qr.size;x++)if(qr.getModule(x,y))ctx.fillRect(qX+(x+4)*dot,qY+(y+4)*dot,dot,dot);
  const textW=tall?inner:inner-qSize-4,textTop=tall?qY+qSize+4:top+6,textH=footer-textTop-4;
  const quantity=data.quantity===null?'Qty: —':'Qty: '+data.quantity;
  const details=(data.customerCode?'ID: '+data.customerCode+' · ':'')+quantity;
  const numberH=Math.floor(textH*.44),customerH=Math.floor(textH*.32),gap=tall?8:4;
  let y=textTop;
  y+=textLines(ctx,data.number,pad,y,textW,numberH-gap,tall?44:28,16,true)+gap;
  y+=textLines(ctx,data.customerName||'Customer',pad,y,textW,customerH-gap,tall?34:22,16)+gap;
  textLines(ctx,details,pad,y,textW,footer-4-y,tall?38:24,16,true);
  ctx.fillRect(pad,footer,inner,1);
  ctx.font='700 16px Arial, sans-serif';ctx.fillText('WAREHOUSE • STAFF SCAN',pad,footer+6);
  return canvas;
}
