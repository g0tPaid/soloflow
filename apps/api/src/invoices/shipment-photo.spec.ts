import 'reflect-metadata';
import { InvoicesService } from './invoices.service';
const photo='data:image/jpeg;base64,/9j/AA==';

describe('independent shipment photo',()=>{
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
