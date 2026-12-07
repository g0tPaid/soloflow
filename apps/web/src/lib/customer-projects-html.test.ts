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
    expect(result).toContain('aria-valuenow="23"');
    expect(result).toContain('2026-12-01');
    expect(result).toContain('2026-12-20');
    expect(result).toContain('class="project-stage-title"');
    expect(result).toContain('class="project-stage-date"');
    expect(result).toContain('STAGE 01');
    expect(result).toContain('STAGE 13');
    expect(result).toContain('<svg viewBox="0 0 24 24"');
    expect(result).toContain('Date: <time datetime="2026-12-01">2026-12-01</time>');
    expect(result).toContain('Date not set');
    expect(result).toContain('Sample quotation');
    expect(result).toContain('QUO-1');
    expect(result).toContain('INV-1');
    expect(result).toContain('1 products');
    expect(result).not.toMatch(/approve|reject|request changes/i);
    expect(result).toContain('&lt;script&gt;');
    expect(result).not.toContain('javascript:');
    for(const stage of PROJECT_STAGES)expect(result).toContain(stage.replace(/&/g,'&amp;'));
  });

  it('renders independently completed stages rather than assuming every earlier stage is complete',()=>{
    const independentlyCompleted:CustomerProject={
      ...project,
      stage:PROJECT_STAGES[0],
      details:{completedStages:[PROJECT_STAGES[0],PROJECT_STAGES[2]]},
    };
    const result=renderCustomerProjects([independentlyCompleted]);
    expect(result).toContain('aria-valuenow="15"');
    expect(result).toContain('Current stage: Meeting scheduled');
    expect(result).toContain('data-stage-index="0" data-completed="true"');
    expect(result).toContain('data-stage-index="1" data-completed="false" aria-label="Stage 2: Meeting scheduled, In progress" aria-current="step"');
    expect(result).toContain('data-stage-index="2" data-completed="true"');
    expect(result).not.toMatch(/approve|reject|request changes/i);
  });

  it('shows 100 percent only after all 13 stages are marked complete',()=>{
    const complete:CustomerProject={...project,details:{completedStages:[...PROJECT_STAGES]}};
    const result=renderCustomerProjects([complete]);
    expect(result).toContain('aria-valuenow="100"');
    expect(result).toContain('Current stage: All stages completed');
    expect(result.match(/data-completed="true"/g)).toHaveLength(13);
  });
});
