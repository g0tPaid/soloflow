import {describe,it,expect} from 'vitest';
import {renderCabinetPage,renderCabinetSummary,renderPhotoSummary,type PortalCabinetFile} from './customer-cabinet-html';
const f:PortalCabinetFile={id:'abcdefghijklmnopqrstuvwxy',name:'<script>alert(1)</script>.pdf',folder:'<img onerror=alert(1)>',contentType:'application/pdf',sizeBytes:'1024',source:'STAFF',createdAt:'2026-12-20',unread:true};
describe('cabinet portal',()=>{
  it('escapes all file and folder names and uses the same private route',()=>{
    const html=renderCabinetPage([f],'nonce');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img onerror=alert(1)>');
    expect(html).toContain('?cabinetFile='+f.id);
    expect(html).toContain('nonce="nonce"');
  });
  it('does not render untrusted IDs',()=>expect(renderCabinetSummary([{...f,id:'" onclick="bad'}])).not.toContain('onclick'));
  it('shows photo bucket pictures separately, and only staff images',()=>{
    const photo={...f,name:'a.jpg',folder:'Photo bucket',contentType:'image/jpeg'};
    const files=[photo,{...photo,id:'b'.repeat(25),source:'CUSTOMER'}],photos=renderPhotoSummary(files);
    expect(photos).toContain('Your photos');
    expect(photos).toContain('?cabinetFile='+photo.id+'&amp;preview=1');
    expect(photos).not.toContain('b'.repeat(25));
    expect(renderCabinetSummary(files)).toContain('1 shared file ');
    expect(renderCabinetPage([photo],'n')).not.toContain('No shared files yet');
    expect(renderPhotoSummary([f])).toBe('');
    expect(renderPhotoSummary(null)).toBe('');
  });
  it('provides upload access even when empty',()=>expect(renderCabinetSummary([])).toContain('?cabinet=1'));
});
