import { describe, expect, it } from 'vitest';
import { renderCustomerProjects } from './customer-projects-html';
import { PROJECT_STAGES, type CustomerProject } from './customer-projects';

const project:CustomerProject={id:'p1',name:'Collection <script>',description:'Custom designs',currency:'USD',stage:'Products & pricing',products:[{id:'i1',name:'T-shirt',specifications:'Cotton',quantity:25,sellingPrice:'4.50',revision:1,designUrl:'javascript:alert(1)'}]};
describe('customer projects portal rendering',()=>{
  it('omits the section for customers without projects',()=>expect(renderCustomerProjects([])).toBe(''));
  it('renders the independent progress and proposal pricing with escaped content',()=>{
    const result=renderCustomerProjects([project]);
    expect(result).toContain('My Projects');
    expect(result).toContain('aria-current="step"');
    expect(result).toContain('USD 4.50 / piece');
    expect(result).toContain('1 products');
    expect(result).not.toMatch(/approve|reject|request changes/i);
    expect(result).toContain('&lt;script&gt;');
    expect(result).not.toContain('javascript:');
    for(const stage of PROJECT_STAGES)expect(result).toContain(stage.replace(/&/g,'&amp;'));
  });
});
