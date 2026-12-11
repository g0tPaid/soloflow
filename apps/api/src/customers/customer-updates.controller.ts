import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { TENANT_HEADER } from '@flowbooks/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectAdminGuard } from './project-admin.guard';
import { DropshipPortalService } from './dropship-portal.service';

const select = {id:true,title:true,message:true,pinned:true,createdAt:true,updatedAt:true,attachments:{select:{id:true,name:true,mime:true}}} as const;
const orderBy = [{pinned:'desc' as const},{createdAt:'desc' as const},{id:'desc' as const}];
function pageNumber(raw:unknown){return typeof raw==='string'&&/^\d{1,5}$/.test(raw)?Math.max(1,Number(raw)):1}
export function updateFields(body:unknown){
  if(!body||typeof body!=='object'||Array.isArray(body))throw new BadRequestException('Invalid update.');
  const {title='',message,pinned=false}=body as Record<string,unknown>;
  if(typeof title!=='string'||title.length>120||typeof message!=='string'||message.length>4000||!message.trim()||typeof pinned!=='boolean')throw new BadRequestException('Enter a message (up to 4000 characters) and an optional title.');
  return {title:title.trim(),message:message.trim(),pinned};
}
export function updateAttachments(raw:unknown){
  if(raw===undefined)return [];
  if(!Array.isArray(raw)||raw.length>3)throw new BadRequestException('Attach up to three files.');
  let total=0;
  return raw.map(value=>{
    if(!value||typeof value!=='object')throw new BadRequestException('Invalid attachment.');
    const {name,mime,data}=value;
    if(typeof name!=='string'||!name.trim()||name.length>120||typeof mime!=='string'||typeof data!=='string'||!['image/jpeg','image/png','application/pdf','video/mp4'].includes(mime)||data.length>7_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))throw new BadRequestException('Choose JPEG, PNG, PDF or MP4 files, up to 5 MB total.');
    const bytes=Buffer.from(data,'base64');total+=bytes.length;
    const valid=mime==='image/jpeg'?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='application/pdf'?bytes.subarray(0,5).toString()==='%PDF-':bytes.length>=12&&bytes.subarray(4,8).toString()==='ftyp';
    if(!valid||total>5*1024*1024)throw new BadRequestException('Invalid file or 5 MB total attachment limit exceeded.');
    return {name:name.replace(/[\u0000-\u001f\u007f/\\]/g,'_').trim(),mime,data};
  });
}

@Controller('customers/:customerId/updates')
@UseGuards(JwtAuthGuard,TenantMemberGuard,ProjectAdminGuard)
export class CustomerUpdatesController{
  constructor(private readonly prisma:PrismaService){}
  private async ensureCustomer(organizationId:string,customerId:string){
    const customer=await this.prisma.customer.findFirst({where:{id:customerId,organizationId},select:{id:true}});
    if(!customer)throw new NotFoundException('Customer not found');
  }
  @Get()
  async list(@Headers(TENANT_HEADER) organizationId:string,@Param('customerId') customerId:string,@Query('page') page?:string){
    await this.ensureCustomer(organizationId,customerId);
    const rows=await this.prisma.customerUpdate.findMany({where:{organizationId,customerId},select,orderBy,skip:(pageNumber(page)-1)*20,take:21});
    return {updates:rows.slice(0,20),hasMore:rows.length>20};
  }
  @Post()
  async create(@Headers(TENANT_HEADER) organizationId:string,@Param('customerId') customerId:string,@Body() body:Record<string,unknown>){
    const fields=updateFields(body),attachments=updateAttachments(body.attachments);
    await this.ensureCustomer(organizationId,customerId);
    return this.prisma.customerUpdate.create({data:{organizationId,customerId,...fields,attachments:{create:attachments}},select});
  }
  @Patch(':id')
  async edit(@Headers(TENANT_HEADER) organizationId:string,@Param('customerId') customerId:string,@Param('id') id:string,@Body() body:unknown){
    const fields=updateFields(body);
    const result=await this.prisma.customerUpdate.updateMany({where:{id,organizationId,customerId},data:fields});
    if(!result.count)throw new NotFoundException('Update not found');
    return {ok:true};
  }
  @Delete(':id')
  async remove(@Headers(TENANT_HEADER) organizationId:string,@Param('customerId') customerId:string,@Param('id') id:string){
    const result=await this.prisma.customerUpdate.deleteMany({where:{id,organizationId,customerId}});
    if(!result.count)throw new NotFoundException('Update not found');
    return {ok:true};
  }
  @Get('attachment/:id')
  async attachment(@Headers(TENANT_HEADER) organizationId:string,@Param('customerId') customerId:string,@Param('id') id:string){
    const file=await this.prisma.customerUpdateAttachment.findFirst({where:{id,update:{organizationId,customerId}},select:{name:true,mime:true,data:true}});
    if(!file)throw new NotFoundException();
    return file;
  }
}

@Controller('dropship-portal/customer-updates')
export class PortalCustomerUpdatesController{
  constructor(private readonly prisma:PrismaService,private readonly portals:DropshipPortalService){}
  @Post()
  @HttpCode(200)
  async list(@Body() body:Record<string,unknown>){
    const tokenHash=await this.portals.resolveTokenHash(body?.token);
    const portal=await this.prisma.dropshipPortal.findFirst({where:{tokenHash,customer:{isActive:true}},select:{customerUpdatesSeenAt:true,customer:{select:{id:true,organizationId:true}}}});
    if(!portal)throw new NotFoundException();
    const where={customerId:portal.customer.id,organizationId:portal.customer.organizationId,customer:{isActive:true,dropshipPortal:{tokenHash}}};
    if(body.operation==='attachment'){
      if(typeof body.id!=='string'||!/^[a-z0-9]{20,40}$/.test(body.id))throw new NotFoundException();
      const file=await this.prisma.customerUpdateAttachment.findFirst({where:{id:body.id,update:where},select:{name:true,mime:true,data:true}});
      if(!file)throw new NotFoundException();
      return file;
    }
    if(body.operation==='mark-read'){
      if(typeof body.through!=='string'||body.through.length>30)throw new BadRequestException('Invalid read marker.');
      const through=new Date(body.through);
      if(!Number.isFinite(through.getTime())||through.toISOString()!==body.through||through.getTime()>Date.now())throw new BadRequestException('Invalid read marker.');
      await this.prisma.dropshipPortal.updateMany({
        where:{tokenHash,customerId:portal.customer.id,customer:{organizationId:portal.customer.organizationId,isActive:true},
          OR:[{customerUpdatesSeenAt:null},{customerUpdatesSeenAt:{lt:through}}]},
        data:{customerUpdatesSeenAt:through},
      });
      return {ok:true};
    }
    const latest=await this.prisma.customerUpdate.findFirst({where,orderBy:{createdAt:'desc'},select:{createdAt:true}});
    const readThrough=latest?.createdAt??null;
    const [rows,unreadCount]=await Promise.all([
      this.prisma.customerUpdate.findMany({where,select,orderBy,skip:(pageNumber(body.page)-1)*20,take:21}),
      readThrough?this.prisma.customerUpdate.count({where:{...where,createdAt:{lte:readThrough,...(portal.customerUpdatesSeenAt?{gt:portal.customerUpdatesSeenAt}:{})}}}):Promise.resolve(0)
    ]);
    return {updates:rows.slice(0,20),hasMore:rows.length>20,unreadCount,readThrough:readThrough?.toISOString()??null};
  }
}
