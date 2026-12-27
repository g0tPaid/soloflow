import {describe,it,expect} from 'vitest';
import {renderCabinetPage,renderCabinetSummary,renderPhotoBucket,renderPhotoBucketButton,type PortalCabinetFile} from './customer-cabinet-html';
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
  it('puts staff photos in a closed bucket, and only staff images',()=>{
    const photo={...f,name:'a.jpg',folder:'Photo bucket',contentType:'image/jpeg'};
    const files=[photo,{...photo,id:'b'.repeat(25),source:'CUSTOMER'}],bucket=renderPhotoBucket([photo]);
    expect(bucket).toMatch(/^<details id="photo-bucket" class="wallet-details" data-order="photo-bucket" data-mark-seen/);
    expect(bucket).not.toMatch(/<details[^>]* open/);
    expect(bucket).toContain('1 photo<');
    expect(bucket).toContain('1 new');
    expect(bucket).toContain('?cabinetFile='+photo.id+'&amp;preview=1');
    expect(renderPhotoBucket(files)).not.toContain('b'.repeat(25));
    expect(renderCabinetSummary(files)).toContain('1 shared file ');
    expect(renderCabinetPage([photo],'n')).not.toContain('No shared files yet');
    expect(renderPhotoBucket([f])).toBe('');
    expect(renderPhotoBucket(null)).toBe('');
  });
  it('does not mark photos as seen while another new file would lose its badge',()=>{
    const photo={...f,name:'a.jpg',folder:'Photo bucket',contentType:'image/jpeg'};
    expect(renderPhotoBucket([photo,f])).not.toContain('data-mark-seen');
    expect(renderPhotoBucket([{...photo,unread:false}])).not.toContain('data-mark-seen');
  });
  it('offers a shortcut to the bucket only when it exists',()=>{
    const photo={...f,name:'a.jpg',folder:'Photo bucket',contentType:'image/jpeg'};
    expect(renderPhotoBucketButton([photo])).toContain('href="#photo-bucket"');
    expect(renderPhotoBucketButton([photo])).toContain('1 new');
    expect(renderPhotoBucketButton([{...photo,unread:false}])).not.toContain(' new');
    expect(renderPhotoBucketButton([f])).toBe('');
    expect(renderPhotoBucketButton(null)).toBe('');
  });
  it('links to the full page only when there are more than 30 photos',()=>{
    const many=Array.from({length:31},(_,i)=>({...f,id:String(i).padStart(25,'c'),name:'a.jpg',folder:'Photo bucket',contentType:'image/jpeg'}));
    expect(renderPhotoBucket(many)).toContain('View all 31 photos');
    expect(renderPhotoBucket(many.slice(1))).not.toContain('View all');
  });
  it('provides upload access even when empty',()=>expect(renderCabinetSummary([])).toContain('?cabinet=1'));
});
