import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { printWithLabelMaker } from './label-maker';
const job={png:new Blob(['x'],{type:'image/png'}),widthMm:50,heightMm:80,copies:2};
describe('printing through Label Maker',()=>{
  beforeEach(()=>vi.stubGlobal('FileReader',class{
    result='';onload:(()=>void)|null=null;
    readAsDataURL(){this.result='data:image/png;base64,eA==';queueMicrotask(()=>this.onload?.());}
  }));
  afterEach(()=>vi.unstubAllGlobals());
  it('sends the label, size and copies to this PC only',async()=>{
    const fetch=vi.fn(async(_url:string,_init:RequestInit)=>Response.json({ok:true}));vi.stubGlobal('fetch',fetch);
    await printWithLabelMaker(job);
    const [url,init]=fetch.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:17626/print');
    expect(JSON.parse(String(init.body))).toEqual({image:'eA==',width:50,height:80,copies:2});
  });
  it('explains when Label Maker is closed',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>{throw new TypeError('Failed to fetch');}));
    await expect(printWithLabelMaker(job)).rejects.toThrow(/isn't reachable/);
  });
  it('passes on the reason a label was refused',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:false,error:'Check the paper'},{status:502})));
    await expect(printWithLabelMaker(job)).rejects.toThrow('Check the paper');
  });
});
