import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CustomerUpdatesController, PortalCustomerUpdatesController, updateFields, updateAttachments } from './customer-updates.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectAdminGuard } from './project-admin.guard';

describe('private customer updates',()=>{
  it('validates messages and attachments',()=>{
    expect(updateFields({message:'  Production has started. ',pinned:true})).toEqual({title:'',message:'Production has started.',pinned:true});
    expect(()=>updateFields({message:' '})).toThrow(BadRequestException);
    expect(()=>updateAttachments([{name:'x.html',mime:'text/html',data:'AAAA'}])).toThrow(BadRequestException);
    expect(()=>updateAttachments([{name:'x.pdf',mime:'application/pdf',data:'AAAA'}])).toThrow(BadRequestException);
    expect(updateAttachments([{name:'photo.jpg',mime:'image/jpeg',data:'/9j/'}])).toHaveLength(1);
  });
  it('requires authenticated organization managers to edit updates',()=>{
    expect(Reflect.getMetadata('__guards__',CustomerUpdatesController)).toEqual([JwtAuthGuard,TenantMemberGuard,ProjectAdminGuard]);
  });
  it('rejects publishing updates for customers outside the organization',async()=>{
    const prisma={customer:{findFirst:jest.fn().mockResolvedValue(null)},customerUpdate:{create:jest.fn()}};
    const controller=new CustomerUpdatesController(prisma as never);
    await expect(controller.create('org-a','customer-b',{message:'Private'})).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.customerUpdate.create).not.toHaveBeenCalled();
  });
  it('scopes edits and deletions to both the organization and the customer',async()=>{
    const prisma={customerUpdate:{updateMany:jest.fn().mockResolvedValue({count:0}),deleteMany:jest.fn().mockResolvedValue({count:0})}};
    const controller=new CustomerUpdatesController(prisma as never);
    await expect(controller.edit('org-a','customer-a','update-b',{message:'Private'})).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.customerUpdate.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{id:'update-b',organizationId:'org-a',customerId:'customer-a'}}));
    await expect(controller.remove('org-a','customer-a','update-b')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.customerUpdate.deleteMany).toHaveBeenCalledWith({where:{id:'update-b',organizationId:'org-a',customerId:'customer-a'}});
  });
  it('scopes portal messages and attachment access to the resolved private link',async()=>{
    const prisma={dropshipPortal:{findFirst:jest.fn().mockResolvedValue({customer:{id:'cus-a',organizationId:'org-a'}})},customerUpdate:{findFirst:jest.fn().mockResolvedValue(null),findMany:jest.fn().mockResolvedValue([])},customerUpdateAttachment:{findFirst:jest.fn().mockResolvedValue(null)}};
    const portals={resolveTokenHash:jest.fn().mockResolvedValue('hash')};
    const controller=new PortalCustomerUpdatesController(prisma as never,portals as never);
    await expect(controller.list({token:'token',customerId:'cus-b',page:'1'})).resolves.toEqual({updates:[],hasMore:false,unreadCount:0,readThrough:null});
    const where={customerId:'cus-a',organizationId:'org-a',customer:{isActive:true,dropshipPortal:{tokenHash:'hash'}}};
    expect(prisma.customerUpdate.findMany).toHaveBeenCalledWith(expect.objectContaining({where}));
    await expect(controller.list({token:'token',operation:'attachment',id:'a'.repeat(25)})).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.customerUpdateAttachment.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'a'.repeat(25),update:where}}));
  });
  it('counts all newly published updates, regardless of feed pagination or pin order',async()=>{
    const seen=new Date('2026-12-08T00:00:00.000Z');
    const latest=new Date('2026-12-09T00:00:00.000Z');
    const prisma={dropshipPortal:{findFirst:jest.fn().mockResolvedValue({customerUpdatesSeenAt:seen,customer:{id:'cus-a',organizationId:'org-a'}})},customerUpdate:{findFirst:jest.fn().mockResolvedValue({createdAt:latest}),findMany:jest.fn().mockResolvedValue([]),count:jest.fn().mockResolvedValue(22)}};
    const controller=new PortalCustomerUpdatesController(prisma as never,{resolveTokenHash:jest.fn().mockResolvedValue('hash')} as never);
    await expect(controller.list({token:'token',page:'2'})).resolves.toEqual({updates:[],hasMore:false,unreadCount:22,readThrough:latest.toISOString()});
    expect(prisma.customerUpdate.count).toHaveBeenCalledWith({where:{customerId:'cus-a',organizationId:'org-a',customer:{isActive:true,dropshipPortal:{tokenHash:'hash'}},createdAt:{lte:latest,gt:seen}}});
  });
  it('acknowledges only the resolved customer token and advances the read watermark monotonically',async()=>{
    const through=new Date('2026-12-09T00:00:00.000Z');
    const prisma={dropshipPortal:{findFirst:jest.fn().mockResolvedValue({customerUpdatesSeenAt:null,customer:{id:'cus-a',organizationId:'org-a'}}),updateMany:jest.fn().mockResolvedValue({count:1})}};
    const controller=new PortalCustomerUpdatesController(prisma as never,{resolveTokenHash:jest.fn().mockResolvedValue('hash')} as never);
    await expect(controller.list({token:'token',operation:'mark-read',through:through.toISOString(),customerId:'cus-b'})).resolves.toEqual({ok:true});
    expect(prisma.dropshipPortal.updateMany).toHaveBeenCalledWith({where:{tokenHash:'hash',customerId:'cus-a',customer:{organizationId:'org-a',isActive:true},OR:[{customerUpdatesSeenAt:null},{customerUpdatesSeenAt:{lt:through}}]},data:{customerUpdatesSeenAt:through}});
    await expect(controller.list({token:'token',operation:'mark-read',through:'invalid'})).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.list({token:'token',operation:'mark-read',through:'2099-01-01T00:00:00.000Z'})).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.dropshipPortal.updateMany).toHaveBeenCalledTimes(1);
  });
  it('does not load updates from an invalid private link',async()=>{
    const prisma={dropshipPortal:{findFirst:jest.fn().mockResolvedValue(null)},customerUpdate:{findMany:jest.fn()}};
    const controller=new PortalCustomerUpdatesController(prisma as never,{resolveTokenHash:jest.fn().mockResolvedValue('hash')} as never);
    await expect(controller.list({token:'invalid'})).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.customerUpdate.findMany).not.toHaveBeenCalled();
  });
});
