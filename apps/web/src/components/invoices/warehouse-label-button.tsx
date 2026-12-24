'use client';
import { useEffect,useState } from 'react';
import { Printer, Download, Share2, Bluetooth } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Button } from '@/components/ui/button';
import type { Invoice } from '@/lib/api';
import { defaultSize,presets,validSize,validCopies,renderWarehouseLabel,type LabelSize,type LabelData } from '@/lib/warehouse/label';
import { printWithLabelMaker } from '@/lib/warehouse/label-maker';

function saveFile(blob:Blob,name:string){
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function WarehouseLabelButton({invoice,initialOpen=false}:{invoice:Invoice;initialOpen?:boolean}){
  const [open,setOpen]=useState(initialOpen);
  const [size,setSize]=useState<LabelSize>(defaultSize);
  const [copies,setCopies]=useState(1);
  const [preview,setPreview]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  // Label Maker runs on Windows PCs; phones keep the system print and share options.
  const [onPc,setOnPc]=useState(false);
  useEffect(()=>setOnPc(/Windows NT/.test(navigator.userAgent)),[]);
  const qty=invoice.items?.length?invoice.items.reduce((a,b)=>a+Number(b.quantity),0):null;
  const customerCode=invoice.customer?.dropshipperNumber?(invoice.customer.dropshipperPrefix??'')+invoice.customer.dropshipperNumber:'';
  const data:LabelData={invoiceId:invoice.id,number:invoice.number,customerName:invoice.customer?.name??'Customer',customerCode,quantity:qty!==null&&Number.isFinite(qty)?qty:null};
  useEffect(()=>{
    if(!open)return;
    try{setPreview(renderWarehouseLabel(data,size).toDataURL('image/png'));setError('');}
    catch(e){setPreview('');setError(e instanceof Error?e.message:'Unable to render label.');}
  },[open,size.width,size.height,invoice.id,invoice.number,data.customerName,data.customerCode,data.quantity]);
  if(invoice.vendorId||!invoice.customerId||invoice.status==='VOID'||invoice.status==='CANCELLED'||invoice.id.startsWith('local-'))return null;
  const ready=!!preview&&validSize(size)&&validCopies(copies)&&!busy;
  const filename='warehouse-'+invoice.number.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80);
  function pdf(){
    if(!ready)throw Error('Choose valid label dimensions and copies.');
    const image=renderWarehouseLabel(data,size).toDataURL('image/png');
    const orientation=size.width>size.height?'landscape':'portrait';
    const doc=new jsPDF({orientation,unit:'mm',format:[size.width,size.height],compress:true});
    for(let i=0;i<copies;i++){
      if(i)doc.addPage([size.width,size.height],orientation);
      doc.addImage(image,'PNG',0,0,size.width,size.height,'warehouse-label','FAST');
    }
    return doc.output('blob');
  }
  function downloadPdf(){try{saveFile(pdf(),filename+'.pdf');setError('');}catch(e){setError(e instanceof Error?e.message:'PDF unavailable.');}}
  function downloadPng(){
    try{const canvas=renderWarehouseLabel(data,size);canvas.toBlob(blob=>{if(blob)saveFile(blob,filename+'.png');else setError('PNG unavailable.');},'image/png');}
    catch(e){setError(e instanceof Error?e.message:'PNG unavailable.');}
  }
  async function sharePdf(){
    try{const file=new File([pdf()],filename+'.pdf',{type:'application/pdf'});
      if(navigator.canShare?.({files:[file]})&&navigator.share){setBusy(true);await navigator.share({files:[file],title:'Warehouse label'});}
      else saveFile(file,file.name);
      setError('');
    }catch(e){if(!(e instanceof Error&&e.name==='AbortError'))setError('Unable to share PDF. Use Download PDF instead.');}
    finally{setBusy(false);}
  }
  async function printDirect(){
    if(!ready)return;
    setBusy(true);setError('');setNotice('Sending… The first time, choose Allow in your browser and in Label Maker.');
    try{
      const canvas=renderWarehouseLabel(data,size);
      const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!png)throw new Error('Unable to render label.');
      await printWithLabelMaker({png,widthMm:size.width,heightMm:size.height,copies});
      setNotice(copies===1?'Sent 1 label to the printer.':'Sent '+copies+' labels to the printer.');
    }catch(e){setNotice('');setError(e instanceof Error?e.message:'Printing unavailable.');}
    finally{setBusy(false);}
  }
  function print(){
    if(!ready)return;
    const popup=window.open('','_blank','popup,width=720,height=650');
    if(!popup){setError('Allow popups, or download the label PDF and print it.');return;}
    try{
      popup.opener=null;
      const doc=popup.document;
      doc.title='Warehouse label · print';
      const style=doc.createElement('style');
      style.textContent='@page{size:'+size.width+'mm '+size.height+'mm;margin:0}html,body{margin:0;padding:0;background:white}article{width:'+size.width+'mm;height:'+size.height+'mm;break-after:page;page-break-after:always;overflow:hidden}article:last-child{break-after:auto;page-break-after:auto}img{display:block;width:100%;height:100%;image-rendering:pixelated}@media screen{body{background:#eee}article{margin:8px auto;background:#fff}}';
      doc.head.appendChild(style);
      const image=renderWarehouseLabel(data,size).toDataURL('image/png');
      let loaded=0;
      for(let i=0;i<copies;i++){
        const page=doc.createElement('article'),img=doc.createElement('img');
        img.alt='Warehouse label';img.onload=()=>{if(++loaded===copies){popup.focus();popup.print();}};
        img.onerror=()=>{setError('Unable to open print preview. Download PDF instead.');popup.close();};
        page.appendChild(img);doc.body.appendChild(page);img.src=image;
      }
    }catch{popup.close();setError('Printing unavailable. Download PDF instead.');}
  }
  return <div className="space-y-2">
    <Button type="button" variant="outline" className="w-full gap-2" onClick={()=>setOpen(v=>!v)} aria-expanded={open}><Printer className="h-4 w-4"/>Print warehouse label</Button>
    {open&&<section className="space-y-3 rounded-xl border bg-background p-3 text-sm shadow-sm">
      <div className="flex items-center gap-2"><Bluetooth className="h-4 w-4 text-blue-600"/><strong>HPRT HM-T260LR</strong><span className="ml-auto text-xs text-muted-foreground">{onPc?'Label Maker':'System printer'}</span></div>
      <p className="text-xs text-muted-foreground">{onPc?'Keep Label Maker open on this PC, then click Print label.':"Pair the printer in your device's Bluetooth settings and install its HPRT driver. Choose the connected printer in the print window."}</p>
      <div className="flex flex-wrap gap-1.5">{presets.map(p=><Button key={p.width+'x'+p.height} size="sm" type="button" variant={size.width===p.width&&size.height===p.height?'default':'outline'} onClick={()=>setSize(p)}>{p.width} × {p.height}</Button>)}</div>
      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1 text-xs">Width (mm)<input type="number" min={40} max={54} step={1} value={Number.isNaN(size.width)?'':size.width} onChange={e=>setSize(s=>({...s,width:e.target.valueAsNumber}))} className="block w-full rounded-md border bg-background p-2"/></label>
        <label className="space-y-1 text-xs">Height (mm)<input type="number" min={30} max={100} step={1} value={Number.isNaN(size.height)?'':size.height} onChange={e=>setSize(s=>({...s,height:e.target.valueAsNumber}))} className="block w-full rounded-md border bg-background p-2"/></label>
        <label className="space-y-1 text-xs">Copies<input type="number" min={1} max={50} step={1} value={Number.isNaN(copies)?'':copies} onChange={e=>setCopies(e.target.valueAsNumber)} className="block w-full rounded-md border bg-background p-2"/></label>
      </div>
      {preview&&<div className="flex justify-center rounded-lg bg-muted p-3"><img alt="Warehouse label with invoice QR code" src={preview} className="max-h-72 w-auto max-w-full bg-white shadow-sm" style={{imageRendering:'pixelated'}}/></div>}
      <p className="text-xs text-muted-foreground">Match the loaded label roll. In the system print window, use 100% / actual size with zero margins. QR opens the authenticated SoloFlow invoice; it contains no private customer link.</p>
      <div className="flex flex-wrap gap-2">{onPc&&<Button type="button" disabled={!ready} onClick={()=>void printDirect()} className="gap-1.5"><Printer className="h-4 w-4"/>Print label</Button>}<Button type="button" disabled={!ready} variant={onPc?'outline':'default'} onClick={print} className="gap-1.5"><Printer className="h-4 w-4"/>{onPc?'System print':'Print'}</Button><Button type="button" disabled={!ready} variant="outline" onClick={downloadPdf} className="gap-1.5"><Download className="h-4 w-4"/>PDF</Button><Button type="button" disabled={!ready} variant="outline" onClick={downloadPng}>PNG (1 label)</Button><Button type="button" disabled={!ready} variant="outline" onClick={()=>void sharePdf()} className="gap-1.5"><Share2 className="h-4 w-4"/>Share to printing app</Button></div>
      <a className="text-xs underline text-primary" href="https://download.hprt.com/Downloads/" target="_blank" rel="noreferrer">HPRT printer drivers</a>
      {notice&&<p role="status" className="text-xs text-muted-foreground">{notice}</p>}
      {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
    </section>}
  </div>;
}
