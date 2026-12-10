import 'reflect-metadata';
import { InvoicesService } from './invoices.service';
const photo='data:image/jpeg;base64,/9j/AA==';

describe('independent shipment photo',()=>{
  it('removes only the shipment photo while preserving tracking, weight and fulfillment',async()=>{
    const update=jest.fn();
    const deleteMany=jest.fn().mockResolvedValue({count:1});
    const tx={$queryRawUnsafe:jest.fn(),invoice:{findFirst:jest.fn().mockResolvedValue({id:'invoice',status:'PAID',shipmentWeightKg:3}),update},invoicePackagePhoto:{deleteMany}};
    const service=new InvoicesService({$transaction:async(fn:(client:typeof tx)=>Promise<unknown>)=>fn(tx)} as never,{} as never);
    expect(await service.removeShipmentPhoto('org','invoice')).toEqual({removed:true,photo:null,weight:3});
    expect(deleteMany).toHaveBeenCalledWith({where:{invoiceId:'invoice',invoice:{organizationId:'org',vendorId:null,customerId:{not:null}}}});
    expect(update).toHaveBeenCalledWith({where:{id:'invoice'},data:{updatedAt:expect.any(Date)}});
  });
  it('rejects shipment photo removal outside the authenticated organization',async()=>{
    const deleteMany=jest.fn();
    const tx={$queryRawUnsafe:jest.fn(),invoice:{findFirst:jest.fn().mockResolvedValue(null)},invoicePackagePhoto:{deleteMany}};
    const service=new InvoicesService({$transaction:async(fn:(client:typeof tx)=>Promise<unknown>)=>fn(tx)} as never,{} as never);
    await expect(service.removeShipmentPhoto('org','invoice')).rejects.toThrow('Invoice not found');
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('saves shipment evidence without changing order status, tracking or weight',async()=>{
    const update=jest.fn().mockResolvedValue({packagePhoto:{dataUrl:photo},shipmentWeightKg:null});
    const tx={$queryRawUnsafe:jest.fn(),invoice:{findFirst:jest.fn().mockResolvedValue({id:'invoice',status:'PARTIAL'}),update}};
    const service=new InvoicesService({$transaction:async(fn:(client:typeof tx)=>Promise<unknown>)=>fn(tx)} as never,{} as never);
    expect(await service.saveShipmentPhoto('org','invoice',{photo})).toMatchObject({saved:true,photo});
    expect(update.mock.calls[0][0].data).toEqual({updatedAt:expect.any(Date),packagePhoto:{upsert:{create:{dataUrl:photo},update:{dataUrl:photo}}}});
  });
  it('rejects an invoice outside the authenticated organization',async()=>{
    const update=jest.fn();
    const tx={$queryRawUnsafe:jest.fn(),invoice:{findFirst:jest.fn().mockResolvedValue(null),update}};
    const service=new InvoicesService({$transaction:async(fn:(client:typeof tx)=>Promise<unknown>)=>fn(tx)} as never,{} as never);
    await expect(service.saveShipmentPhoto('org','invoice',{photo})).rejects.toThrow('Invoice not found');
    expect(update).not.toHaveBeenCalled();
  });
});
