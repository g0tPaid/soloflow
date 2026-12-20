import { describe, expect, it, vi } from 'vitest';
import { loadProjectCustomers, filterProjectCustomers } from './project-customers';
import type { Customer } from './api';

describe('project customer selection', () => {
  it('loads all pages beyond 100, deduplicates and sorts names alphabetically', async () => {
    const first:Customer[] = Array.from({length:100}, (_,i)=>({id:String(i),name:'Z customer '+i}));
    const second:Customer[] = [{id:'100',name:'Alice',phone:'+61 433 000 000'}, {id:'0',name:'Z customer 0'}];
    const fetchPage=vi.fn(async (page:number)=>({data:page===1?first:second,pagination:{page,limit:100,total:101,totalPages:2}}));
    const customers=await loadProjectCustomers(fetchPage);
    expect(fetchPage.mock.calls).toEqual([[1],[2]]);
    expect(customers).toHaveLength(101);
    expect(customers[0].name).toBe('Alice');
  });
  it('finds names and either phone number with or without formatting', () => {
    const customers:Customer[]=[{id:'1',name:'Alice Smith',phone:'+61 433 000 000'}, {id:'2',name:'Bob',alternatePhone:'+86 180 0000 0000'}];
    expect(filterProjectCustomers(customers,'alice')).toEqual([customers[0]]);
    expect(filterProjectCustomers(customers,'+61 433')).toEqual([customers[0]]);
    expect(filterProjectCustomers(customers,'86180')).toEqual([customers[1]]);
    expect(filterProjectCustomers(customers,'unknown')).toEqual([]);
  });
  it('returns an empty list for no active customers and rejects a failed page rather than hiding customers', async () => {
    expect(await loadProjectCustomers(async page=>({data:[],pagination:{page,limit:100,total:0,totalPages:0}}))).toEqual([]);
    await expect(loadProjectCustomers(async page=>{if(page===2)throw Error('failed');return {data:[{id:'1',name:'Alice'}],pagination:{page,limit:100,total:101,totalPages:2}};})).rejects.toThrow('failed');
  });
});
