import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminPortalQuoteRequestsController, PublicPortalQuoteRequestsController, validatePortalQuoteRequest } from './portal-quote-requests.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectAdminGuard } from './project-admin.guard';

const blank={description:'',links:[],photos:[],quantity:null,clientRequestId:'9c67d1c0-12d3-4e56-8fab-123456789abc'};
describe('private portal quote requests',()=>{
  it('accepts a description, product link or photo without requiring all fields',()=>{
    expect(validatePortalQuoteRequest({...blank,description:'  Ceramic mug  '}).description).toBe('Ceramic mug');
    expect(validatePortalQuoteRequest({...blank,links:['https://example.com/product']} ).links).toEqual(['https://example.com/product']);
    expect(validatePortalQuoteRequest({...blank,photos:['data:image/jpeg;base64,/9j/']} ).photos).toHaveLength(1);
  });
  it('rejects empty requests, invalid images, too many links and dangerous URLs',()=>{
    expect(()=>validatePortalQuoteRequest(blank)).toThrow(BadRequestException);
    expect(()=>validatePortalQuoteRequest({...blank,photos:['data:image/jpeg;base64,AAAA']})).toThrow(BadRequestException);
    expect(()=>validatePortalQuoteRequest({...blank,links:Array(16).fill('https://example.com')})).toThrow(BadRequestException);
    expect(()=>validatePortalQuoteRequest({...blank,links:['javascript:alert(1)']})).toThrow(BadRequestException);
    expect(()=>validatePortalQuoteRequest({...blank,description:'Mug',quantity:0})).toThrow(BadRequestException);
  });
  it('requires admin, authenticated tenant context to read incoming requests',()=>{
    const guards=Reflect.getMetadata('__guards__',AdminPortalQuoteRequestsController);
    expect(guards).toEqual([JwtAuthGuard,TenantMemberGuard,ProjectAdminGuard]);
  });
  it('does not submit without an active private link',async()=>{
    const prisma={dropshipPortal:{findFirst:jest.fn().mockResolvedValue(null)},$transaction:jest.fn()};
    const controller=new PublicPortalQuoteRequestsController(prisma as never,{resolveTokenHash:jest.fn().mockResolvedValue('hash')} as never);
    await expect(controller.request({...blank,description:'Mug',token:'invalid',operation:'submit'})).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('scopes admin detail reads to the organization',async()=>{
    const prisma={portalQuoteRequest:{findFirst:jest.fn().mockResolvedValue(null)}};
    const controller=new AdminPortalQuoteRequestsController(prisma as never);
    await expect(controller.get('org-a','request-b')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.portalQuoteRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'request-b',organizationId:'org-a'}}));
  });
});
