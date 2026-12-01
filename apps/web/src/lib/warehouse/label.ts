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
export function labelPixels(s:LabelSize){
  if(!validSize(s))throw new Error('Choose a label between 40–54 mm wide and 30–100 mm high.');
  return {width:Math.round(s.width*300/25.4),height:Math.round(s.height*300/25.4)};
}
function textLines(ctx:CanvasRenderingContext2D, value:string, x:number, y:number, w:number, h:number, maxFont:number, minFont:number, bold=false){
  const text=String(value).replace(/\s+/g,' ').trim();
  for(let font=maxFont;font>=minFont;font--){
    ctx.font=(bold?'700 ':'400 ')+font+'px Arial, sans-serif';
    const rows:string[]=[];let line='';
    for(const c of Array.from(text)){
      if(line&&ctx.measureText(line+c).width>w){rows.push(line);line=c;}
      else line+=c;
    }
    if(line)rows.push(line);
    const lineHeight=Math.ceil(font*1.18);
    if(rows.length*lineHeight<=h){rows.forEach((row,i)=>ctx.fillText(row,x,y+i*lineHeight));return;}
  }
  ctx.font=(bold?'700 ':'400 ')+minFont+'px Arial, sans-serif';
  const lineHeight=Math.ceil(minFont*1.18),maxLines=Math.max(1,Math.floor(h/lineHeight));
  let rest=Array.from(text);
  for(let i=0;i<maxLines&&rest.length;i++){
    let line='';
    const last=i===maxLines-1;
    while(rest.length&&ctx.measureText(line+rest[0]+(last&&rest.length>1?'…':'')).width<=w)line+=rest.shift();
    if(!line)break;
    ctx.fillText(line+(last&&rest.length?'…':''),x,y+i*lineHeight);
  }
}
export function renderWarehouseLabel(data:LabelData,size:LabelSize){
  const dims=labelPixels(size),canvas=document.createElement('canvas');
  canvas.width=dims.width;canvas.height=dims.height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Label rendering is unavailable.');
  const w=canvas.width,h=canvas.height,pad=18;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#000';ctx.textBaseline='top';
  ctx.font='bold 27px Arial, sans-serif';ctx.fillText('7  sourcing.center',pad,pad);
  ctx.fillRect(pad,52,w-2*pad,2);
  const qr=qrForInvoice(data.invoiceId),modules=qr.size+8;
  // Integer dots per module and four-module quiet zone, no resampling.
  const available=Math.min(Math.floor(w*.46),h-104);
  const dot=Math.floor(available/modules);
  if(dot<3)throw Error('Select a larger label for a reliable QR code.');
  const qSize=dot*modules, qX=w-pad-qSize,qY=66;
  ctx.fillStyle='#fff';ctx.fillRect(qX,qY,qSize,qSize);
  ctx.fillStyle='#000';
  for(let y=0;y<qr.size;y++)for(let x=0;x<qr.size;x++)if(qr.getModule(x,y))ctx.fillRect(qX+(x+4)*dot,qY+(y+4)*dot,dot,dot);
  const textW=qX-pad-9, bodyH=h-109;
  const invoiceH=Math.floor(bodyH*.41),customerH=Math.floor(bodyH*.33);
  textLines(ctx,data.number,pad,66,textW,invoiceH,31,18,true);
  textLines(ctx,data.customerName||'Customer',pad,66+invoiceH,textW,customerH,23,17);
  const quantity=data.quantity===null?'Qty: —':'Qty: '+data.quantity;
  textLines(ctx,(data.customerCode?'ID: '+data.customerCode+' · ':'')+quantity,pad,66+invoiceH+customerH,textW,bodyH-invoiceH-customerH,21,16);
  ctx.fillRect(pad,h-39,w-2*pad,1);
  ctx.font='16px Arial, sans-serif';ctx.fillText('WAREHOUSE • STAFF SCAN',pad,h-31);
  return canvas;
}
