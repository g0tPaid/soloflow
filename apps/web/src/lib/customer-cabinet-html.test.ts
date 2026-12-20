import {describe,it,expect} from 'vitest';
import {renderCabinetPage,renderCabinetSummary,type PortalCabinetFile} from './customer-cabinet-html';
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
  it('provides upload access even when empty',()=>expect(renderCabinetSummary([])).toContain('?cabinet=1'));
});
