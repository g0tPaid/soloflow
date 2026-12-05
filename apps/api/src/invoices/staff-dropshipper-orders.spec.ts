import { InvoicesService } from './invoices.service';

describe('staff dropshipper orders',()=>{
  const customer={findMany:jest.fn(),findFirst:jest.fn()};
  const invoice={findMany:jest.fn(),count:jest.fn()};
  const service=new InvoicesService({customer,invoice} as never,{} as never);
  beforeEach(()=>{jest.clearAllMocks();customer.findFirst.mockResolvedValue({id:'partner'});invoice.findMany.mockResolvedValue([]);invoice.count.mockResolvedValue(0);});
  it('lists only active dropshippers in the organization',async()=>{
    await service.listStaffDropshippers('org');
    expect(customer.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{organizationId:'org',isDropshipper:true,isActive:true}}));
  });
  it('checks ownership and blocks another organization or non-dropshipper',async()=>{
    customer.findFirst.mockResolvedValue(null);
    await expect(service.listStaffDropshipperOrders('org','other')).rejects.toThrow('Dropshipper not found');
    expect(invoice.findMany).not.toHaveBeenCalled();
  });
  it('returns all line items and saved contact details without purchase costs',async()=>{
    invoice.findMany.mockResolvedValue([{id:'order',shipmentContact:{phone:'123',postcode:'456'},items:[{id:'1',imageUrl:null,product:{organizationId:'org',imageUrl:'/photo',sku:'A'}},{id:'2',imageUrl:null,product:{organizationId:'other',imageUrl:'/other',sku:'B'}}]}]);
    const result=await service.listStaffDropshipperOrders('org','partner',2,'test');
    expect(invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({organizationId:'org',customerId:'partner',vendorId:null}),skip:20,take:20}));
    expect(invoice.findMany.mock.calls[0][0].select).not.toHaveProperty('totalCost');
    expect(invoice.findMany.mock.calls[0][0].select.items).not.toHaveProperty('take');
    expect(result.data[0]).toMatchObject({shipmentContact:{phone:'123',postcode:'456'},items:[{id:'1',imageUrl:'/photo',sku:'A'},{id:'2',imageUrl:null,sku:null}]});
  });
});
