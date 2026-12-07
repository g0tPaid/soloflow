import { CustomerNdaController, parseNdaPdf } from './customer-nda.controller';
import type { PrismaService } from '../prisma/prisma.service';

describe('Private NDA archive',()=>{
  const pdf=Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64');
  it('accepts bounded PDFs and sanitizes filename',()=>{
    expect(parseNdaPdf('../../customer.pdf',pdf)).toMatchObject({filename:'customer.pdf',sha256:expect.stringMatching(/^[a-f0-9]{64}$/)});
    expect(()=>parseNdaPdf('file.pdf',Buffer.from('not pdf').toString('base64'))).toThrow();
    expect(()=>parseNdaPdf('file.pdf','a'.repeat(4*1024*1024+4))).toThrow();
  });
  it('rejects other-tenant customers before writing and requires confirmation',async()=>{
    const prisma={customer:{findFirst:jest.fn().mockResolvedValue(null)},customerNdaDocument:{upsert:jest.fn()}};
    const controller=new CustomerNdaController(prisma as unknown as PrismaService);
    await expect(controller.upload('org','other',{user:{sub:'admin'}},'nda.pdf',pdf,true)).rejects.toThrow('Customer not found');
    prisma.customer.findFirst.mockResolvedValue({id:'customer'});
    await expect(controller.upload('org','customer',{user:{sub:'admin'}},'nda.pdf',pdf,false)).rejects.toThrow('Confirm');
    expect(prisma.customerNdaDocument.upsert).not.toHaveBeenCalled();
  });
  it('keeps document downloads scoped to customer and organization',async()=>{
    const prisma={customerNdaDocument:{findFirst:jest.fn().mockResolvedValue(null)}};
    const controller=new CustomerNdaController(prisma as unknown as PrismaService);
    await expect(controller.file('org','customer','other')).rejects.toThrow('NDA not found');
    expect(prisma.customerNdaDocument.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'other',customerId:'customer',customer:{organizationId:'org'}}}));
  });
});
