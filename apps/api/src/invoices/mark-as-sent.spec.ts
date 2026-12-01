import { InvoiceStatus } from '@flowbooks/database';
import { InvoicesService } from './invoices.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { InventoryService } from '../inventory/inventory.service';

describe('Mark invoice as sent',()=>{
  function setup(count:number,status?:InvoiceStatus){
    const updateMany=jest.fn().mockResolvedValue({count});
    const findFirst=jest.fn().mockResolvedValue(status?{status}:null);
    const prisma={invoice:{updateMany,findFirst}} as unknown as PrismaService;
    return {service:new InvoicesService(prisma,{} as InventoryService),updateMany,findFirst};
  }
  it('updates only the unpaid draft status for a tenant customer invoice',async()=>{
    const {service,updateMany}=setup(1);
    await expect(service.markAsSent('org','invoice')).resolves.toEqual({status:'SENT'});
    expect(updateMany).toHaveBeenCalledWith({where:{id:'invoice',organizationId:'org',status:'DRAFT',customerId:{not:null},vendorId:null,amountPaid:0,payments:{none:{voidedAt:null}}},data:{status:'SENT'}});
  });
  it('does not overwrite a paid or cancelled invoice',async()=>{
    for(const status of [InvoiceStatus.PAID,InvoiceStatus.CANCELLED]){
      const {service}=setup(0,status);
      await expect(service.markAsSent('org','invoice')).rejects.toMatchObject({status:400});
    }
  });
  it('rejects a missing or cross-tenant invoice',async()=>{
    const {service}=setup(0);
    await expect(service.markAsSent('org','invoice')).rejects.toMatchObject({status:404});
  });
  it('is safe to repeat after the invoice was sent',async()=>{
    const {service}=setup(0,InvoiceStatus.SENT);
    await expect(service.markAsSent('org','invoice')).resolves.toEqual({status:'SENT'});
  });
});
