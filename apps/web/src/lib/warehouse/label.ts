import { qrcodegen } from './vendor/qrcodegen';
import { code128 } from './code128';
export type LabelSize = { width: number; height: number };
export type LabelData = { invoiceId: string; tracking: string };
export type LabelArt = { logo: CanvasImageSource; mark: CanvasImageSource };
export const presets: LabelSize[] = [{width:40,height:30},{width:50,height:30},{width:50,height:40},{width:54,height:50},{width:50,height:80}];
export const defaultSize = presets[4];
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
function loadImage(src:string){
  return new Promise<HTMLImageElement>((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>resolve(img);
    img.onerror=()=>reject(new Error('Unable to load the company logo. Refresh the page and try again.'));
    img.src=src;
  });
}
let art:Promise<LabelArt>|undefined;
export function loadLabelArt(){
  art??=Promise.all([loadImage('/icons/partner-portal-logo.png'),loadImage('/icons/invitation-letter-logo.jpg')])
    .then(([logo,mark])=>({logo,mark}))
    .catch(e=>{art=undefined;throw e;});
  return art;
}
// Where each part sits inside the logo files.
const LOGO={w:2005,h:490,nameH:310},MARK={x:480,y:190,w:550,h:695};
const BAR_DOTS=2; // 0.25 mm; thinner bars don't print reliably at 203 dpi
/** The tracking barcode as bars, or null when it can't be printed large enough to scan. */
export function trackingBars(tracking:string,size:LabelSize){
  if(size.height<60||size.height<size.width*1.2)return null;
  const bars=code128(tracking.replace(/\s+/g,''));
  return bars&&bars.length*BAR_DOTS<=printArea(size).inner?bars:null;
}
function printArea(size:LabelSize){
  // Rolls wider than 48 mm have edges the printer can't reach.
  const w=size.width*DOTS_PER_MM,pad=Math.max(0,(w-HEAD_DOTS)/2)+10;
  return {pad,inner:w-2*pad};
}
export function renderLabel(data:LabelData,size:LabelSize,{logo,mark}:LabelArt){
  const tracking=data.tracking.replace(/\s+/g,' ').trim();
  if(!tracking)throw Error('Add a tracking number to print this label.');
  const dims=labelPixels(size),canvas=document.createElement('canvas');
  canvas.width=dims.width;canvas.height=dims.height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('Label rendering is unavailable.');
  const w=canvas.width,h=canvas.height,{pad,inner}=printArea(size);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#000';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  const rule=(y:number)=>ctx.fillRect(pad,y,inner,2);
  const line=(text:string,y:number,max:number)=>{
    let font=max;
    do ctx.font='700 '+font+'px Arial, sans-serif'; while(ctx.measureText(text).width>inner&&--font>=16);
    if(font<16)throw Error('This tracking number is too long for the label.');
    ctx.fillText(text,w/2,y);
  };
  const qr=qrForInvoice(data.invoiceId);
  // Whole dots per module, so the code is never resampled.
  const drawQr=(room:number,width:number,max:number)=>{
    const dot=Math.min(max,Math.floor(Math.min(room,width)/(qr.size+6)));
    if(dot<3)throw Error('Select a larger label for a reliable QR code.');
    return {dot,side:dot*qr.size,at(x0:number,y0:number){
      for(let y=0;y<qr.size;y++)for(let x=0;x<qr.size;x++)if(qr.getModule(x,y))ctx.fillRect(x0+x*dot,y0+y*dot,dot,dot);
    }};
  };
  if(h>=w*1.2){
    const logoH=Math.round(LOGO.h*inner/LOGO.w),top=14+logoH+12;
    ctx.drawImage(logo,pad,14,inner,logoH);
    const bars=trackingBars(tracking,size),foot=h-(bars?168:118);
    rule(top);rule(foot);
    const room=foot-top-2,code=drawQr(room,w,12);
    code.at(Math.floor((w-code.side)/2),top+2+Math.floor((room-code.side)/2));
    ctx.font='700 18px Arial, sans-serif';ctx.fillText('TRACKING NUMBER',w/2,foot+22);
    line(tracking,foot+(bars?56:68),bars?42:50);
    if(bars){
      const x0=Math.floor((w-bars.length*BAR_DOTS)/2);
      bars.forEach((on,i)=>{if(on)ctx.fillRect(x0+i*BAR_DOTS,foot+84,BAR_DOTS,68);});
    }
  }else{
    const big=size.height>=40,nameW=Math.round(inner*(big?.72:.62)),nameH=Math.round(LOGO.nameH*nameW/LOGO.w);
    ctx.drawImage(logo,0,0,LOGO.w,LOGO.nameH,pad,10,nameW,nameH);
    const top=10+nameH+6,foot=h-(big?58:46),room=foot-top-2;
    rule(top);rule(foot);
    const code=drawQr(room,inner*.55,6),left=inner-code.side-4*code.dot;
    code.at(w-pad-code.side,top+2+Math.floor((room-code.side)/2));
    const markH=Math.min(Math.floor(room*.62),160),markW=Math.round(MARK.w*markH/MARK.h);
    ctx.drawImage(mark,MARK.x,MARK.y,MARK.w,MARK.h,pad+Math.floor((left-markW)/2),top+2+Math.floor((room-markH)/2)-10,markW,markH);
    ctx.font='700 16px Arial, sans-serif';ctx.fillText(big?'SCAN INVOICE':'SCAN',pad+left/2,foot-14);
    line(tracking,foot+(h-foot)/2,big?40:34);
  }
  // The printer only prints black or white, so show exactly that.
  const pixels=ctx.getImageData(0,0,w,h),p=pixels.data;
  for(let i=0;i<p.length;i+=4){
    const v=p[i]*.299+p[i+1]*.587+p[i+2]*.114<128?0:255;
    p[i]=p[i+1]=p[i+2]=v;p[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}
