import { validateCabinetFile, PortalCustomerCabinetController, CustomerCabinetController } from './customer-cabinet.controller';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('customer cabinet isolation',()=>{
  it('rejects HTML disguised as a JPEG or PDF',()=>{
    for(const name of ['photo.jpg','doc.pdf','malware.html'])expect(()=>validateCabinetFile(name,Buffer.from('<html>bad</html>'),100)).toThrow(BadRequestException);
  });
  it('recognizes a PDF and rejects excessive bytes',()=>{
    expect(validateCabinetFile('spec.pdf',Buffer.from('%PDF-1.7'),100).contentType).toBe('application/pdf');
    expect(()=>validateCabinetFile('spec.pdf',Buffer.from('%PDF-1.7'),1)).toThrow(BadRequestException);
  });
  it('scope-checks a private-link file download and never reads storage on a miss',async()=>{
    const findFirst=jest.fn().mockResolvedValue(null),readStream=jest.fn();
    const controller=new PortalCustomerCabinetController({customer:{findFirst:jest.fn().mockResolvedValue({id:'customer-a',organizationId:'org-a'})},customerCabinetFile:{findFirst}} as any,{resolveTokenHash:jest.fn().mockResolvedValue('hash-a')} as any,{readStream} as any);
    await expect(controller.access({token:'token-a',operation:'download',id:'any-file'})).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'any-file',customerId:'customer-a',shared:true,customer:{isActive:true,dropshipPortal:{tokenHash:'hash-a'}}}}));
    expect(readStream).not.toHaveBeenCalled();
  });
  it('limits customer lists to shared files and exposes no storage key',async()=>{
    const findMany=jest.fn().mockResolvedValue([{id:'file-a',name:'ref.pdf',folder:'Documents',contentType:'application/pdf',sizeBytes:BigInt(8),source:'STAFF',createdAt:new Date(),customerSeenAt:null,storageKey:'private-key'}]);
    const controller=new PortalCustomerCabinetController({customer:{findFirst:jest.fn().mockResolvedValue({id:'customer-a',organizationId:'org-a'})},customerCabinetFile:{findMany}} as any,{resolveTokenHash:jest.fn().mockResolvedValue('hash-a')} as any,{} as any);
    const result=await controller.access({operation:'list',token:'token-a'});
    expect(result).toEqual([expect.objectContaining({id:'file-a',unread:true,sizeBytes:'8'})]);
    expect(JSON.stringify(result)).not.toContain('private-key');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({where:{customerId:'customer-a',shared:true,customer:{isActive:true,dropshipPortal:{tokenHash:'hash-a'}}}}));
  });
  it('does not list another organization’s customer files',async()=>{
    const findMany=jest.fn();
    const controller=new CustomerCabinetController({customer:{findFirst:jest.fn().mockResolvedValue(null)},customerCabinetFile:{findMany}} as any,{} as any);
    await expect(controller.list('org-a','customer-b')).rejects.toBeInstanceOf(NotFoundException);
    expect(findMany).not.toHaveBeenCalled();
  });
});
