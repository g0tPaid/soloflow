import { describe,it,expect } from 'vitest';
import { validSize,validCopies,labelPixels,qrForInvoice,warehouseInvoiceUrl,trackingBars } from './label';
describe('warehouse labels',()=>{
  it('uses only authenticated invoice URLs',()=>{
    expect(warehouseInvoiceUrl('abc123')).toBe('https://soloflow.practicalthings.store/invoices/abc123');
    expect(()=>warehouseInvoiceUrl('../x?secret=1')).toThrow();
  });
  it('generates deterministic Model 2 QR modules with finder patterns',()=>{
    const a=qrForInvoice('abc123'),b=qrForInvoice('abc123'),c=qrForInvoice('abc124');
    expect(a.size).toBeGreaterThan(20);
    const modules=(q:typeof a)=>Array.from({length:q.size},(_,y)=>Array.from({length:q.size},(_,x)=>q.getModule(x,y)));
    expect(modules(a)).toEqual(modules(b));expect(modules(a)).not.toEqual(modules(c));
    expect(a.getModule(0,0)).toBe(true);expect(a.getModule(1,1)).toBe(false);expect(a.getModule(3,3)).toBe(true);
  });
  it('limits dimensions and copies to supported choices',()=>{
    expect(validSize({width:50,height:40})).toBe(true);
    expect(labelPixels({width:50,height:40})).toEqual({width:400,height:320});
    expect(validSize({width:60,height:40})).toBe(false);
    expect(validCopies(50)).toBe(true);expect(validCopies(51)).toBe(false);expect(validCopies(1.5)).toBe(false);
  });
  it('prints a tracking barcode only when it is large enough to scan',()=>{
    const tall={width:50,height:80};
    expect(trackingBars('SC123456789CN',tall)).toHaveLength(156);
    expect(trackingBars('SC 123 456 789 CN',tall)).toEqual(trackingBars('SC123456789CN',tall));
    expect(trackingBars('SC123456789CN',{width:50,height:40})).toBeNull();
    expect(trackingBars('ABCDEFGHIJKLMNOPQRSTUVWXYZ',tall)).toBeNull();
    expect(trackingBars('编号123',tall)).toBeNull();
  });
});
