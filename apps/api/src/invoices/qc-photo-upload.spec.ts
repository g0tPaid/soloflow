import 'reflect-metadata';
import { InvoicesService } from './invoices.service';

const photoA='data:image/jpeg;base64,/9j/AA==';
const photoB='data:image/jpeg;base64,/9j/AQ==';

function setup(initial:string[]=[]){
  const rows=[...initial];
  const photo={
    findMany:jest.fn(async({where}:{where:{dataUrl:{in:string[]}}})=>rows.filter(r=>where.dataUrl.in.includes(r)).map(dataUrl=>({dataUrl}))),
    aggregate:jest.fn(async()=>({_count:{_all:rows.length},_max:{position:rows.length?rows.length-1:null}})),
    createMany:jest.fn(async({data}:{data:{dataUrl:string}[]})=>{rows.push(...data.map(r=>r.dataUrl));return {count:data.length}}),
    count:jest.fn(async()=>rows.length),
  };
  const tx={
    $queryRawUnsafe:jest.fn(),
    invoiceQcPhoto:photo,
    invoice:{
      findFirst:jest.fn().mockResolvedValue({customerId:'customer',vendorId:null,status:'PAID',fulfillmentStatus:'WAREHOUSE_RECEIVED',qcApprovalState:null}),
      update:jest.fn(async()=>({id:'invoice',_count:{qcPhotos:rows.length}})),
    },
  };
  const prisma={$transaction:jest.fn(async (work:(client:typeof tx)=>Promise<unknown>)=>work(tx))};
  return {rows,tx,photo,service:new InvoicesService(prisma as never,{} as never)};
}

describe('verified QC photo upload',()=>{
  it('writes the photo rows and returns their confirmed total',async()=>{
    const {service,rows,photo}=setup([photoA]);
    const result=await service.uploadQcPhotos('org','invoice',[photoB]);
    expect(result).toMatchObject({qcUploadSaved:true,qcPhotoCount:2,qcPhotosAdded:1});
    expect(rows).toEqual([photoA,photoB]);
    expect(photo.createMany).toHaveBeenCalledWith({data:[{invoiceId:'invoice',dataUrl:photoB,position:1}]});
  });
  it('preserves earlier images and skips identical retries',async()=>{
    const {service,rows,photo}=setup([photoA]);
    expect(await service.uploadQcPhotos('org','invoice',[photoA])).toMatchObject({qcPhotoCount:1,qcPhotosAdded:0});
    expect(photo.createMany).not.toHaveBeenCalled();
    expect(rows).toEqual([photoA]);
  });
  it('rejects false write acknowledgments',async()=>{
    const {service,photo}=setup();
    photo.createMany.mockResolvedValueOnce({count:0});
    await expect(service.uploadQcPhotos('org','invoice',[photoA])).rejects.toThrow('could not be saved');
  });
  it('rejects a missing or unrelated invoice before writing',async()=>{
    const {service,photo,tx}=setup();
    tx.invoice.findFirst.mockResolvedValueOnce(null);
    await expect(service.uploadQcPhotos('org','invoice',[photoA])).rejects.toThrow('active customer invoice');
    expect(photo.createMany).not.toHaveBeenCalled();
  });
});
