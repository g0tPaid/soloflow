import { BadRequestException, Body, Controller, Get, Header, Headers, HttpCode, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { TENANT_HEADER } from '@flowbooks/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectAdminGuard } from './project-admin.guard';
import { DropshipPortalService } from './dropship-portal.service';

const summary = {id:true, customerId:true, description:true, links:true, quantity:true, status:true, quoteId:true, createdAt:true, customer:{select:{id:true,name:true,currency:true}}} as const;
const customerSummary = {id:true,description:true,status:true,quoteId:true,createdAt:true} as const;

export function validatePortalQuoteRequest(body: Record<string,unknown>) {
  const {description, links, photos, quantity, clientRequestId}=body;
  if (typeof description !== 'string' || description.length > 3000 ||
    typeof clientRequestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientRequestId) ||
    !Array.isArray(links) || links.length > 15 || !Array.isArray(photos) || photos.length > 15 ||
    (quantity !== null && (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000000))) throw new BadRequestException('Invalid quote request.');
  const cleanLinks = links.map(value => {
    if (typeof value !== 'string' || value.length > 2048) throw new BadRequestException('Invalid product link.');
    let url: URL;
    try { url = new URL(value.trim()); } catch { throw new BadRequestException('Paste full product links starting with https:// or http://.'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new BadRequestException('Invalid product link.');
    return url.href;
  });
  const cleanPhotos = photos.map(value => {
    if (typeof value !== 'string' || value.length > 550000 ||
        !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ||
        !Buffer.from(value.slice('data:image/jpeg;base64,'.length),'base64').subarray(0,3).equals(Buffer.from([255,216,255]))) throw new BadRequestException('Invalid product photo.');
    return value;
  });
  if (!description.trim() && !cleanLinks.length && !cleanPhotos.length) throw new BadRequestException('Add a description, a link or a photo.');
  return { description:description.trim(), links:cleanLinks, photos:cleanPhotos, quantity:quantity as number|null, clientRequestId };
}

@Controller('dropship-portal/quote-requests')
@Header('Cache-Control','private, no-store')
export class PublicPortalQuoteRequestsController {
  constructor(private readonly prisma:PrismaService,private readonly portals:DropshipPortalService){}
  @Post()
  @HttpCode(200)
  async request(@Body() body:Record<string,unknown>) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid request.');
    const tokenHash=await this.portals.resolveTokenHash(body.token);
    const portal=await this.prisma.dropshipPortal.findFirst({where:{tokenHash,customer:{isActive:true}},select:{customer:{select:{id:true,organizationId:true}}}});
    if(!portal)throw new NotFoundException();
    const {id:customerId,organizationId}=portal.customer;
    if(body.operation==='list'){
      const requests=await this.prisma.portalQuoteRequest.findMany({where:{customerId,organizationId,customer:{isActive:true,dropshipPortal:{tokenHash}}},select:customerSummary,orderBy:{createdAt:'desc'},take:30});
      const ids=requests.flatMap(r=>r.quoteId?[r.quoteId]:[]);
      const quotes=ids.length?await this.prisma.quote.findMany({where:{id:{in:ids},organizationId,customerId,deletedAt:null,portalVisible:true,status:{not:'DRAFT'}},select:{id:true,status:true}}):[];
      const byId=new Map(quotes.map(q=>[q.id,q.status]));
      return {requests:requests.map(({quoteId,...r})=>({...r,status:quoteId&&byId.has(quoteId)?(byId.get(quoteId)==='ACCEPTED'?'ACCEPTED':'QUOTE_READY'):r.status==='QUOTE_PREPARED'?'SOURCING':r.status}))};
    }
    if(body.operation!=='submit')throw new BadRequestException('Invalid operation.');
    const fields=validatePortalQuoteRequest(body);
    return this.prisma.$transaction(async tx=>{
      await tx.$queryRawUnsafe('SELECT id FROM customers WHERE id = $1 FOR UPDATE',customerId);
      const stillValid=await tx.dropshipPortal.findFirst({where:{tokenHash,customerId,customer:{isActive:true,organizationId}},select:{customerId:true}});
      if(!stillValid)throw new NotFoundException();
      const existing=await tx.portalQuoteRequest.findUnique({where:{customerId_clientRequestId:{customerId,clientRequestId:fields.clientRequestId}},select:{id:true}});
      if(existing)return existing;
      const daily=await tx.portalQuoteRequest.count({where:{customerId,createdAt:{gte:new Date(Date.now()-86400000)}}});
      if(daily>=20)throw new BadRequestException('Daily quote request limit reached. Please contact our team.');
      return tx.portalQuoteRequest.create({data:{...fields,customerId,organizationId},select:{id:true}});
    });
  }
}

@Controller('quote-requests')
@UseGuards(JwtAuthGuard,TenantMemberGuard,ProjectAdminGuard)
@Header('Cache-Control','private, no-store')
export class AdminPortalQuoteRequestsController {
  constructor(private readonly prisma:PrismaService){}
  @Get()
  async list(@Headers(TENANT_HEADER) organizationId:string,@Query('page') page?:string){
    const n=page&&/^\d{1,5}$/.test(page)?Math.max(1,Number(page)):1;
    return this.prisma.portalQuoteRequest.findMany({where:{organizationId},select:summary,orderBy:{createdAt:'desc'},skip:(n-1)*30,take:31});
  }
  @Get(':id')
  async get(@Headers(TENANT_HEADER) organizationId:string,@Param('id') id:string){
    const request=await this.prisma.portalQuoteRequest.findFirst({where:{id,organizationId},select:{...summary,photos:true}});
    if(!request)throw new NotFoundException();
    return request;
  }
  @Patch(':id')
  async update(@Headers(TENANT_HEADER) organizationId:string,@Param('id') id:string,@Body() body:Record<string,unknown>){
    const request=await this.prisma.portalQuoteRequest.findFirst({where:{id,organizationId},select:{customerId:true,quoteId:true}});
    if(!request)throw new NotFoundException();
    if(typeof body?.quoteId==='string'){
      const quote=await this.prisma.quote.findFirst({where:{id:body.quoteId,organizationId,customerId:request.customerId,deletedAt:null},select:{id:true}});
      if(!quote)throw new BadRequestException('Choose a quote for this customer.');
      if(request.quoteId&&request.quoteId!==quote.id)throw new BadRequestException('This request already has a linked quote.');
      const result=await this.prisma.portalQuoteRequest.updateMany({where:{id,organizationId,OR:[{quoteId:null},{quoteId:quote.id}]},data:{quoteId:quote.id,status:'QUOTE_PREPARED'}});
      if(!result.count)throw new BadRequestException('This request already has a linked quote.');
    }else{
      if(typeof body?.status!=='string'||!['RECEIVED','UNDER_REVIEW','SOURCING','CLOSED'].includes(body.status)||request.quoteId)throw new BadRequestException('Invalid request status.');
      const result=await this.prisma.portalQuoteRequest.updateMany({where:{id,organizationId,quoteId:null},data:{status:body.status}});
      if(!result.count)throw new BadRequestException('This request already has a linked quote.');
    }
    return {ok:true};
  }
}
