import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, Body, Controller, Get, Post, Patch, Delete, Param, Headers, Header, HttpCode, Req, UseGuards } from '@nestjs/common';
import { TENANT_HEADER } from '@flowbooks/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { DropshipPortalService } from './dropship-portal.service';

const stages = ["Project created","Designs received","Sourcing in progress","Products & pricing","Quotation ready","Awaiting payment","Production in progress","Quality control","Awaiting shipment","Shipped","Project completed"];
const publicProduct = { id:true, name:true, specifications:true, designUrl:true, productImageUrl:true, quantity:true, sellingPrice:true, revision:true } as const;
const publicProject = { id:true, name:true, description:true, currency:true, stage:true, products:{select:publicProduct,orderBy:{createdAt:'asc' as const}} } as const;

function txt(value:unknown, max:number, required=false):string {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new BadRequestException('Invalid text field');
  return value.trim();
}
function price(value:unknown):string|null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{1,12}(\.\d{1,4})?$/.test(value)) throw new BadRequestException('Invalid price');
  return value;
}
function url(value:unknown):string|null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || value.length>2048) throw new BadRequestException('Invalid image URL');
  let parsed: URL; try { parsed=new URL(value); } catch { throw new BadRequestException('Invalid image URL'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new BadRequestException('HTTPS URL required');
  return value;
}
function productData(b:Record<string,unknown>) {
  if(typeof b.quantity!=='number'||!Number.isSafeInteger(b.quantity)||b.quantity<1||b.quantity>100000000) throw new BadRequestException('Invalid quantity');
  return {name:txt(b.name,200,true),specifications:txt(b.specifications,5000),quantity:b.quantity,sellingPrice:price(b.sellingPrice),purchasePrice:price(b.purchasePrice),supplierNotes:txt(b.supplierNotes,5000),designUrl:url(b.designUrl),productImageUrl:url(b.productImageUrl)};
}
function bodyObject(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid request');
  return value as Record<string,unknown>;
}

@Controller('projects')
@UseGuards(JwtAuthGuard,TenantMemberGuard)
export class ProjectsController {
  constructor(private readonly prisma:PrismaService) {}
  private async manager(org:string,user:string) {
    const m=await this.prisma.organizationMember.findUnique({where:{organizationId_userId:{organizationId:org,userId:user}},select:{role:true}});
    if(m?.role!=='ADMIN' && m?.role!=='OWNER') throw new ForbiddenException('Project management requires an admin');
  }
  @Get()
  @Header('Cache-Control','private, no-store')
  async list(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}}) {
    await this.manager(org,req.user.sub);
    return this.prisma.sourcingProject.findMany({where:{customer:{organizationId:org}},include:{customer:{select:{id:true,name:true}},products:{orderBy:{createdAt:'asc'}}},orderBy:{createdAt:'desc'},take:200});
  }
  @Post()
  @Header('Cache-Control','private, no-store')
  async create(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Body() input:unknown) {
    await this.manager(org,req.user.sub); const b=bodyObject(input);
    const customerId=txt(b.customerId,128,true), currency=txt(b.currency,3,true).toUpperCase();
    if(!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Invalid currency');
    const customer=await this.prisma.customer.findFirst({where:{id:customerId,organizationId:org,isActive:true},select:{id:true}});
    if(!customer) throw new NotFoundException();
    const requirements=b.products===undefined?[]:b.products;
    if(!Array.isArray(requirements)||requirements.length>100) throw new BadRequestException('Maximum 100 products per request');
    return this.prisma.sourcingProject.create({data:{customerId,name:txt(b.name,200,true),description:txt(b.description,5000),currency,products:{create:requirements.map(item=>productData(bodyObject(item)))}}});
  }
  @Patch(':id')
  @Header('Cache-Control','private, no-store')
  async update(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Body() input:unknown) {
    await this.manager(org,req.user.sub); const b=bodyObject(input);
    const current=await this.prisma.sourcingProject.findFirst({where:{id,customer:{organizationId:org,isActive:true}}});
    if(!current) throw new NotFoundException();
    const stage=b.stage===undefined?current.stage:txt(b.stage,100,true);
    if(!stages.includes(stage)) throw new BadRequestException('Invalid stage');
    if(b.published!==undefined && typeof b.published!=='boolean') throw new BadRequestException('Invalid publish flag');
    const published=typeof b.published==='boolean'?b.published:current.published;
    const currency=b.currency===undefined?current.currency:txt(b.currency,3,true).toUpperCase();
    if(!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Invalid currency');
    const result=await this.prisma.sourcingProject.updateMany({where:{id,customer:{organizationId:org,isActive:true},updatedAt:current.updatedAt},data:{stage,published,currency,...(b.name!==undefined?{name:txt(b.name,200,true)}:{}),...(b.description!==undefined?{description:txt(b.description,5000)}:{})}});
    if(result.count!==1) throw new ConflictException('Refresh the project and try again');
    return {ok:true};
  }
  @Post(':id/products')
  @Header('Cache-Control','private, no-store')
  async addProduct(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Body() input:unknown) {
    await this.manager(org,req.user.sub); const b=bodyObject(input);
    const project=await this.prisma.sourcingProject.findFirst({where:{id,customer:{organizationId:org,isActive:true}},select:{id:true}});
    if(!project) throw new NotFoundException();
    return this.prisma.sourcingProjectProduct.create({data:{projectId:id,...productData(b)}});
  }
  @Patch(':id/products/:productId')
  @Header('Cache-Control','private, no-store')
  async reviseProduct(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Param('productId') productId:string,@Body() input:unknown) {
    await this.manager(org,req.user.sub); const b=bodyObject(input);
    if(typeof b.revision!=='number'||!Number.isInteger(b.revision)||b.revision<1) throw new BadRequestException('Invalid revision');
    if(typeof b.quantity!=='number'||!Number.isSafeInteger(b.quantity)||b.quantity<1||b.quantity>100000000) throw new BadRequestException('Invalid quantity');
    const result=await this.prisma.sourcingProjectProduct.updateMany({where:{id:productId,projectId:id,revision:b.revision,project:{customer:{organizationId:org,isActive:true}}},data:{name:txt(b.name,200,true),specifications:txt(b.specifications,5000),quantity:b.quantity,sellingPrice:price(b.sellingPrice),purchasePrice:price(b.purchasePrice),supplierNotes:txt(b.supplierNotes,5000),designUrl:url(b.designUrl),productImageUrl:url(b.productImageUrl),revision:{increment:1}}});
    if(result.count!==1) throw new ConflictException('Refresh the project or check its stage');
    return {ok:true};
  }
  @Delete(':id/products/:productId')
  async removeProduct(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Param('productId') productId:string) {
    await this.manager(org,req.user.sub);
    const result=await this.prisma.sourcingProjectProduct.deleteMany({where:{id:productId,projectId:id,project:{customer:{organizationId:org,isActive:true}}}});
    if(result.count!==1) throw new NotFoundException();
    return {ok:true};
  }
  @Get(':id/images')
  @Header('Cache-Control','private, no-store')
  async images(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string) {
    await this.manager(org,req.user.sub);
    return this.prisma.sourcingProjectImage.findMany({where:{projectId:id,project:{customer:{organizationId:org,isActive:true}}},orderBy:{createdAt:'asc'},take:25});
  }
  @Post(':id/images')
  @Header('Cache-Control','private, no-store')
  async addImage(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Body() input:unknown) {
    await this.manager(org,req.user.sub); const b=bodyObject(input);
    const project=await this.prisma.sourcingProject.findFirst({where:{id,customer:{organizationId:org,isActive:true}},select:{id:true}});
    if(!project) throw new NotFoundException();
    const data=txt(b.data,500000,true);
    const match=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
    if(!match) throw new BadRequestException('Valid JPG, PNG or WebP image required');
    const bytes=Buffer.from(match[2],'base64');
    const valid=match[1]==='jpeg'?bytes[0]===255&&bytes[1]===216:match[1]==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
    if(!valid) throw new BadRequestException('Invalid image content');
    return this.prisma.$transaction(async tx=>{
      if(await tx.sourcingProjectImage.count({where:{projectId:id}})>=25) throw new BadRequestException('Maximum 25 reference images per project');
      return tx.sourcingProjectImage.create({data:{projectId:id,name:txt(b.name,255,true),data}});
    }, {isolationLevel:'Serializable'});
  }
  @Delete(':id/images/:imageId')
  async removeImage(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Param('imageId') imageId:string) {
    await this.manager(org,req.user.sub);
    const result=await this.prisma.sourcingProjectImage.deleteMany({where:{id:imageId,projectId:id,project:{customer:{organizationId:org,isActive:true}}}});
    if(result.count!==1) throw new NotFoundException();
    return {ok:true};
  }
}

@Controller('dropship-portal/projects')
export class PortalProjectsController {
  constructor(private readonly prisma:PrismaService,private readonly portals:DropshipPortalService) {}
  @Post()
  @Header('Cache-Control','private, no-store')
  @Header('X-Robots-Tag','noindex, nofollow')
  @HttpCode(200)
  async list(@Body('token') token:unknown) {
    const tokenHash=await this.portals.resolveTokenHash(token);
    const portal=await this.prisma.dropshipPortal.findFirst({where:{tokenHash,customer:{isActive:true}},select:{customerId:true}});
    if(!portal) throw new NotFoundException();
    return this.prisma.sourcingProject.findMany({where:{published:true,customerId:portal.customerId,customer:{isActive:true,dropshipPortal:{tokenHash}}},select:publicProject,orderBy:{createdAt:'desc'},take:200});
  }
}
