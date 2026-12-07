import { describe, expect, it } from 'vitest';
import { renderCustomerProjects } from './customer-projects-html';
import { PROJECT_STAGES, type CustomerProject } from './customer-projects';

const project:CustomerProject={
  id:'p1',name:'Collection <script>',description:'Custom designs',currency:'USD',
  stage:'Analysis and product development',
  milestoneDates:{contactedDate:'2026-12-01',meetingDate:'2026-12-02',assetsReceivedDate:'2026-12-03'},
  details:{productionExpectedFrom:'2026-12-10',productionExpectedTo:'2026-12-20',presentationMethod:'Video call',trackingUrl:'javascript:alert(1)'},
  financialRecords:{quote:{number:'QUO-1',status:'ACCEPTED',currency:'USD',total:'125.00'},invoice:{number:'INV-1',status:'PAID',currency:'USD',total:'125.00',amountPaid:'125.00'},payment:{amount:'125.00',paidAt:'2026-12-04T00:00:00.000Z',method:'WISE',currency:'USD',invoiceNumber:'INV-1'}},
  products:[{id:'i1',name:'T-shirt',specifications:'Cotton',quantity:25,sellingPrice:'4.50',revision:1,designUrl:'javascript:alert(1)'}],
};
describe('customer projects portal rendering',()=>{
  it('omits the section for customers without projects',()=>expect(renderCustomerProjects([])).toBe(''));
  it('renders independent milestone progress, dates and safe financial references',()=>{
    const result=renderCustomerProjects([project]);
    expect(result).toContain('My Projects');
    expect(result).toContain('aria-current="step"');
    expect(result).toContain('aria-valuenow="31"');
    expect(result).toContain('2026-12-01');
    expect(result).toContain('2026-12-20');
    expect(result).toContain('Sample quotation');
    expect(result).toContain('QUO-1');
    expect(result).toContain('INV-1');
    expect(result).toContain('1 products');
    expect(result).not.toMatch(/approve|reject|request changes/i);
    expect(result).toContain('&lt;script&gt;');
    expect(result).not.toContain('javascript:');
    for(const stage of PROJECT_STAGES)expect(result).toContain(stage.replace(/&/g,'&amp;'));
  });
});
