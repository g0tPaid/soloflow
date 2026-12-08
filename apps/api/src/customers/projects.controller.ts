import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, Body, Controller, Get, Post, Patch, Delete, Param, Headers, Header, HttpCode, Req, UseGuards, UseInterceptors, UploadedFile, StreamableFile } from '@nestjs/common';
import { Prisma } from '@flowbooks/database';
import { TENANT_HEADER, PROJECT_STAGES, PROJECT_MILESTONES, normalizeProjectStage } from '@flowbooks/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectAdminGuard } from './project-admin.guard';
import { DropshipPortalService } from './dropship-portal.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { StorageService } from '../storage/storage.service';

const stages = PROJECT_STAGES as readonly string[];
const milestoneDateKeys = PROJECT_MILESTONES.map(item => item.key) as readonly string[];
const detailKeys = [
  'meetingTime','meetingLink','productionExpectedFrom','productionExpectedTo',
  'presentationMethod','presentationNotes','courier','trackingNumber','trackingUrl','completedStages','meetingMinutes',
] as const;
const assetCategories = ['Logo','Product reference','Artwork / design','Packaging','Sample photo','Other'] as const;

const publicProduct = { id:true, name:true, specifications:true, designUrl:true, productImageUrl:true, quantity:true, sellingPrice:true, revision:true } as const;
const publicProject = {
  id:true, name:true, description:true, currency:true, stage:true, milestoneDates:true, details:true,
  sampleQuoteId:true, sampleInvoiceId:true, samplePaymentId:true,
  products:{select:publicProduct,orderBy:{createdAt:'asc' as const}},
} as const;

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
  if (typeof value !== 'string' || value.length>2048) throw new BadRequestException('Invalid URL');
  let parsed: URL; try { parsed=new URL(value); } catch { throw new BadRequestException('Invalid URL'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new BadRequestException('HTTPS URL required');
  return value;
}
function dateOnly(value:unknown):string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Use a valid YYYY-MM-DD date');
  const parsed=new Date(value+'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10)!==value) throw new BadRequestException('Use a valid YYYY-MM-DD date');
  return value;
}
function record(value:unknown):Record<string,unknown> {
  return value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
}
function mergeMilestoneDates(existing:unknown, input:unknown):Prisma.InputJsonObject {
  const result={...record(existing)};
  if(input===undefined)return result as unknown as Prisma.InputJsonObject;
  if(!input||typeof input!=='object'||Array.isArray(input))throw new BadRequestException('Invalid project milestone dates');
  const values=record(input);
  for(const [key,value] of Object.entries(values)){
    if(!milestoneDateKeys.includes(key))throw new BadRequestException('Invalid project milestone date');
    if(value===null||value==='')result[key]='';
    else result[key]=dateOnly(value);
  }
  return result as unknown as Prisma.InputJsonObject;
}
function mergeDetails(existing:unknown, input:unknown):Prisma.InputJsonObject {
  const result={...record(existing)};
  if(input===undefined)return result as unknown as Prisma.InputJsonObject;
  if(!input||typeof input!=='object'||Array.isArray(input))throw new BadRequestException('Invalid project details');
  const values=record(input);
  for(const [key,value] of Object.entries(values)){
    if(!detailKeys.includes(key as typeof detailKeys[number]))throw new BadRequestException('Invalid project detail');
    if(key==='meetingMinutes'){
      const minutes=bodyObject(value);
      const date=dateOnly(minutes.date);
      const time=txt(minutes.time,5,true);
      if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))throw new BadRequestException('Use a valid meeting time');
      const timeZone=txt(minutes.timeZone,100,true);
      try { new Intl.DateTimeFormat('en',{timeZone}); } catch { throw new BadRequestException('Use a valid meeting time zone'); }
      const participants=txt(minutes.participants,600,true);
      const discussion=txt(minutes.discussion,3000,true);
      if(minutes.visibleInPortal!==undefined&&typeof minutes.visibleInPortal!=='boolean')throw new BadRequestException('Invalid meeting minutes visibility');
      result[key]={date,time,timeZone,participants,discussion,visibleInPortal:minutes.visibleInPortal===true};
      continue;
    }
    if(key==='completedStages'){
      if(!Array.isArray(value)||value.length>PROJECT_STAGES.length||
        value.some(stage=>typeof stage!=='string'||!stages.includes(stage))||
        new Set(value).size!==value.length)throw new BadRequestException('Choose valid, unique completed project stages');
      result[key]=PROJECT_STAGES.filter(stage=>value.includes(stage));
      continue;
    }
    if(value===null||value===''){result[key]='';continue;}
    if(typeof value!=='string')throw new BadRequestException('Invalid project detail');
    if(key==='meetingTime'&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))throw new BadRequestException('Use a valid meeting time');
    if(key==='meetingLink'||key==='trackingUrl')result[key]=url(value)??'';
    else if(key==='productionExpectedFrom'||key==='productionExpectedTo')result[key]=dateOnly(value);
    else if(key==='presentationMethod'){
      if(!['Photos','Video call','Photos and video call'].includes(value))throw new BadRequestException('Invalid presentation method');
      result[key]=value;
    }else{
      const max=key==='presentationNotes'?2000:key==='trackingNumber'?150:key==='courier'?100:100;
      result[key]=txt(value,max);
    }
  }
  const from=result.productionExpectedFrom, to=result.productionExpectedTo;
  if(typeof from==='string'&&from&&typeof to==='string'&&to&&from>to)throw new BadRequestException('Production end date must be on or after the start date');
  return result as unknown as Prisma.InputJsonObject;
}
function productData(b:Record<string,unknown>) {
  if(typeof b.quantity!=='number'||!Number.isSafeInteger(b.quantity)||b.quantity<1||b.quantity>100000000) throw new BadRequestException('Invalid quantity');
  return {name:txt(b.name,200,true),specifications:txt(b.specifications,5000),quantity:b.quantity,sellingPrice:price(b.sellingPrice),purchasePrice:price(b.purchasePrice),supplierNotes:txt(b.supplierNotes,5000),designUrl:url(b.designUrl),productImageUrl:url(b.productImageUrl)};
}
function bodyObject(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid request');
  return value as Record<string,unknown>;
}
const projectImageExtensions:Record<string,string> = {
  'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif',
  'image/bmp':'bmp','image/tiff':'tif','image/avif':'avif','image/heic':'heic','image/heif':'heif',
};
async function validProjectImage(filePath:string, contentType:string):Promise<boolean> {
  if(!projectImageExtensions[contentType])return false;
  const handle=await fs.open(filePath,'r');
  const header=Buffer.alloc(32);
  let length=0;
  try { const read=await handle.read(header,0,header.length,0); length=read.bytesRead; }
  finally { await handle.close(); }
  const bytes=header.subarray(0,length);
  if(contentType==='image/jpeg')return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(contentType==='image/png')return bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(contentType==='image/webp')return bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  if(contentType==='image/gif')return bytes.length>=6&&['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));
  if(contentType==='image/bmp')return bytes.length>=2&&bytes.toString('ascii',0,2)==='BM';
  if(contentType==='image/tiff')return bytes.length>=4&&(bytes.subarray(0,4).equals(Buffer.from([0x49,0x49,0x2a,0x00]))||bytes.subarray(0,4).equals(Buffer.from([0x4d,0x4d,0x00,0x2a])));
  if(contentType==='image/avif'||contentType==='image/heic'||contentType==='image/heif'){
    if(bytes.length<12||bytes.toString('ascii',4,8)!=='ftyp')return false;
    return ['avif','avis','heic','heix','hevc','hevx','mif1','msf1'].includes(bytes.toString('ascii',8,12));
  }
  return false;
}
function optionalId(value:unknown):string|null|undefined {
  if(value===undefined)return undefined;
  if(value===null||value==='')return null;
  return txt(value,128,true);
}

@Controller('projects')
@UseGuards(JwtAuthGuard,TenantMemberGuard,ProjectAdminGuard)
export class ProjectsController {
  constructor(private readonly prisma:PrismaService,private readonly storage:StorageService) {}
  private async manager(org:string,user:string) {
    const m=await this.prisma.organizationMember.findUnique({where:{organizationId_userId:{organizationId:org,userId:user}},select:{role:true}});
    if(m?.role!=='ADMIN' && m?.role!=='OWNER') throw new ForbiddenException('Project management requires an admin');
  }
  @Get()
  @Header('Cache-Control','private, no-store')
  async list(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}}) {
    await this.manager(org,req.user.sub);
    const rows=await this.prisma.sourcingProject.findMany({where:{customer:{organizationId:org}},include:{customer:{select:{id:true,name:true,phone:true}},products:{orderBy:{createdAt:'asc'}}},orderBy:{createdAt:'desc'},take:200});
    return rows.map(project=>({...project,stage:normalizeProjectStage(project.stage)}));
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
    const milestoneDateValues=record(mergeMilestoneDates({},b.milestoneDates??{contactedDate:new Date().toISOString().slice(0,10)}));
    if(!milestoneDateValues.contactedDate)milestoneDateValues.contactedDate=new Date().toISOString().slice(0,10);
    const milestoneDates=milestoneDateValues as unknown as Prisma.InputJsonObject;
    const details=mergeDetails({}, {...record(b.details),completedStages:[]});
    return this.prisma.sourcingProject.create({data:{
      customerId,name:txt(b.name,200,true),description:txt(b.description,5000),currency,
      stage:PROJECT_STAGES[0],milestoneDates,details,
      products:{create:requirements.map(item=>productData(bodyObject(item)))},
    }});
  }
  @Post(':id/meeting-minutes/whatsapp')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  async sendMeetingMinutes(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string) {
    await this.manager(org,req.user.sub);
    const url=process.env.WHATSAPP_WELCOME_API_URL;
    const apiKey=process.env.WHATSAPP_WELCOME_API_KEY;
    if(org!==process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID||!url||!apiKey)return {state:'not_configured'};
    const project=await this.prisma.sourcingProject.findFirst({
      where:{id,customer:{organizationId:org,isActive:true}},
      select:{name:true,details:true,customer:{select:{name:true,phone:true}}},
    });
    if(!project)throw new NotFoundException();
    const minutes=record(record(project.details).meetingMinutes);
    const phone=project.customer.phone?.replace(/[\s().-]/g,'').replace(/^00/,'+');
    if(!phone||!/^\+[1-9]\d{6,14}$/.test(phone))return {state:'missing_phone'};
    if(!minutes.date||!minutes.time||!minutes.timeZone||!minutes.participants||!minutes.discussion)return {state:'missing_minutes'};
    const values=[project.customer.name,project.name,String(minutes.date)+' at '+String(minutes.time)+' ('+String(minutes.timeZone)+')',String(minutes.participants),String(minutes.discussion)]
      .map(value=>value.replace(/\s+/g,' ').trim());
    const limits=[70,100,80,120,360];
    if(values.some((value,index)=>!value||value.length>limits[index]))return {state:'too_long'};

    const key='project_minutes_'+createHash('sha256').update(JSON.stringify([org,id,phone,values])).digest('hex');
    const claim=await this.prisma.auditLog.createMany({skipDuplicates:true,data:[{
      id:key,organizationId:org,userId:req.user.sub,action:'project.meeting_minutes.whatsapp',entityType:'project',entityId:id,
      metadata:{state:'sending'},
    }]});
    if(!claim.count){
      const previous=await this.prisma.auditLog.findUnique({where:{id:key},select:{metadata:true}});
      return {state:record(previous?.metadata).state==='accepted'?'already_sent':'unknown'};
    }

    try {
      const response=await fetch(url,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
        headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
        body:JSON.stringify({type:'project_meeting_minutes',action:'send',to:phone.slice(1),values}),
      });
      const result=await response.json() as {accepted?:boolean;message_id?:string;state?:string};
      if(response.ok&&result.accepted&&result.message_id){
        await this.prisma.auditLog.update({where:{id:key},data:{metadata:{state:'accepted',messageId:result.message_id}}});
        return {state:'accepted'};
      }
      if((response.status===409||response.status===422)&&result.state){
        await this.prisma.auditLog.delete({where:{id:key}});
        return {state:result.state};
      }
    } catch { /* Retain the claim when the provider may have accepted the message. */ }
    return {state:'unknown'};
  }

  @Patch(':id')
  @Header('Cache-Control','private, no-store')
  async update(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Body() input:unknown) {
    await this.manager(org,req.user.sub); const b=bodyObject(input);
    const current=await this.prisma.sourcingProject.findFirst({where:{id,customer:{organizationId:org,isActive:true}}});
    if(!current) throw new NotFoundException();
    let stage=b.stage===undefined?normalizeProjectStage(current.stage):txt(b.stage,100,true);
    if(!stages.includes(stage)) throw new BadRequestException('Invalid stage');
    if(b.published!==undefined && typeof b.published!=='boolean') throw new BadRequestException('Invalid publish flag');
    const published=typeof b.published==='boolean'?b.published:current.published;
    const currency=b.currency===undefined?current.currency:txt(b.currency,3,true).toUpperCase();
    if(!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Invalid currency');
    const milestoneDateValues=record(mergeMilestoneDates(current.milestoneDates,b.milestoneDates));
    const detailsInput=record(b.details);
    const hasCompletedStages=Object.prototype.hasOwnProperty.call(detailsInput,'completedStages');
    const details=mergeDetails(current.details,b.details);
    if(hasCompletedStages){
      const completed=record(details).completedStages as string[];
      const existingDetails=record(current.details);
      const existingCompleted=Array.isArray(existingDetails.completedStages)
        ? existingDetails.completedStages.filter((value):value is string=>typeof value==='string'&&stages.includes(value))
        : PROJECT_STAGES.slice(0,Math.max(0,stages.indexOf(normalizeProjectStage(current.stage))));
      stage=PROJECT_STAGES.find(label=>!completed.includes(label))??PROJECT_STAGES[PROJECT_STAGES.length-1];
      const today=new Date().toISOString().slice(0,10);
      for(const label of completed){
        if(existingCompleted.includes(label))continue;
        const milestone=PROJECT_MILESTONES.find(item=>item.label===label);
        if(milestone&&!milestoneDateValues[milestone.key])milestoneDateValues[milestone.key]=today;
      }
    }else if(b.stage!==undefined && normalizeProjectStage(current.stage)!==stage){
      const milestone=PROJECT_MILESTONES.find(item=>item.label===stage);
      if(milestone && !milestoneDateValues[milestone.key])milestoneDateValues[milestone.key]=new Date().toISOString().slice(0,10);
    }
    const milestoneDates=milestoneDateValues as unknown as Prisma.InputJsonObject;
    const quoteInput=optionalId(b.sampleQuoteId);
    const invoiceInput=optionalId(b.sampleInvoiceId);
    const paymentInput=optionalId(b.samplePaymentId);
    const sampleQuoteId=quoteInput===undefined?current.sampleQuoteId:quoteInput;
    const sampleInvoiceId=invoiceInput===undefined?current.sampleInvoiceId:invoiceInput;
    let samplePaymentId=paymentInput===undefined?current.samplePaymentId:paymentInput;
    if(sampleQuoteId){
      const quote=await this.prisma.quote.findFirst({where:{id:sampleQuoteId,organizationId:org,customerId:current.customerId,deletedAt:null},select:{id:true}});
      if(!quote)throw new NotFoundException('Choose a quotation belonging to this customer');
    }
    if(sampleInvoiceId){
      const invoice=await this.prisma.invoice.findFirst({where:{id:sampleInvoiceId,organizationId:org,customerId:current.customerId,vendorId:null},select:{id:true}});
      if(!invoice)throw new NotFoundException('Choose an invoice belonging to this customer');
    }
    if(sampleInvoiceId!==current.sampleInvoiceId && b.samplePaymentId===undefined)samplePaymentId=null;
    if(samplePaymentId){
      if(!sampleInvoiceId)throw new BadRequestException('Link the sample invoice before selecting its receipt');
      const payment=await this.prisma.payment.findFirst({where:{id:samplePaymentId,organizationId:org,voidedAt:null,invoice:{id:sampleInvoiceId,organizationId:org,customerId:current.customerId,vendorId:null}},select:{id:true}});
      if(!payment)throw new NotFoundException('Choose a valid receipt for the linked sample invoice');
    }
    const result=await this.prisma.sourcingProject.updateMany({
      where:{id,customer:{organizationId:org,isActive:true},updatedAt:current.updatedAt},
      data:{
        stage,published,currency,milestoneDates,details,sampleQuoteId,sampleInvoiceId,samplePaymentId,
        ...(b.name!==undefined?{name:txt(b.name,200,true)}:{}),
        ...(b.description!==undefined?{description:txt(b.description,5000)}:{}),
      },
    });
    if(result.count!==1) throw new ConflictException('Refresh the project and try again');
    return {ok:true};
  }
  @Get(':id/financial-records')
  @Header('Cache-Control','private, no-store')
  async financialRecords(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string) {
    await this.manager(org,req.user.sub);
    const project=await this.prisma.sourcingProject.findFirst({where:{id,customer:{organizationId:org,isActive:true}},select:{customerId:true,sampleQuoteId:true}});
    if(!project)throw new NotFoundException();
    const [quotes,invoices]=await Promise.all([
      this.prisma.quote.findMany({where:{organizationId:org,customerId:project.customerId,deletedAt:null},select:{id:true,number:true,status:true,currency:true,total:true,createdAt:true},orderBy:{createdAt:'desc'},take:100}),
      this.prisma.invoice.findMany({where:{organizationId:org,customerId:project.customerId,vendorId:null},select:{id:true,number:true,status:true,currency:true,total:true,amountPaid:true,createdAt:true,payments:{where:{voidedAt:null},select:{id:true,amount:true,paidAt:true,method:true},orderBy:{paidAt:'desc'}}},orderBy:{createdAt:'desc'},take:100}),
    ]);
    if(project.sampleQuoteId&&!quotes.some(q=>q.id===project.sampleQuoteId)){
      const linkedQuote=await this.prisma.quote.findFirst({where:{id:project.sampleQuoteId,organizationId:org,customerId:project.customerId,deletedAt:null},select:{id:true,number:true,status:true,currency:true,total:true,createdAt:true}});
      if(linkedQuote)quotes.unshift(linkedQuote);
    }
    return {
      quotes:quotes.map(q=>({...q,total:q.total.toString()})),
      invoices:invoices.map(({payments,...i})=>({...i,total:i.total.toString(),amountPaid:i.amountPaid.toString()})),
      payments:invoices.flatMap(i=>i.payments.map(p=>({id:p.id,amount:p.amount.toString(),paidAt:p.paidAt,method:p.method,invoiceNumber:i.number,currency:i.currency}))),
    };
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
    const images=await this.prisma.sourcingProjectProductImage.findMany({where:{productId,product:{id:productId,projectId:id,project:{customer:{organizationId:org,isActive:true}}}},select:{storageKey:true}});
    const result=await this.prisma.sourcingProjectProduct.deleteMany({where:{id:productId,projectId:id,project:{customer:{organizationId:org,isActive:true}}}});
    if(result.count!==1) throw new NotFoundException();
    await Promise.allSettled(images.map(image=>this.storage.delete(image.storageKey)));
    return {ok:true};
  }
  @Get(':id/products/:productId/images')
  @Header('Cache-Control','private, no-store')
  async productImages(@Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Param('productId') productId:string) {
    await this.manager(org,req.user.sub);
    const product=await this.prisma.sourcingProjectProduct.findFirst({where:{id:productId,projectId:id,project:{customer:{organizationId:org,isActive:true}}},select:{id:true}});
    if(!product)throw new NotFoundException();
    const images=await this.prisma.sourcingProjectProductImage.findMany({where:{productId},orderBy:{createdAt:'asc'}});
    return images.map(image=>({id:image.id,name:image.name,contentType:image.contentType,sizeBytes:image.sizeBytes.toString(),createdAt:image.createdAt}));
  }

  @Post(':id/products/:productId/images')
  @Header('Cache-Control','private, no-store')
  @UseInterceptors(FileInterceptor('file',{dest:tmpdir()}))
  async uploadProductImage(
    @Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Param('productId') productId:string,
    @UploadedFile() file?:{path:string;originalname:string;mimetype:string;size:number},
  ) {
    if(!file?.path)throw new BadRequestException('Choose an image to upload');
    let storageKey:string|undefined;
    try{
      await this.manager(org,req.user.sub);
      const product=await this.prisma.sourcingProjectProduct.findFirst({where:{id:productId,projectId:id,project:{customer:{organizationId:org,isActive:true}}},select:{id:true}});
      if(!product)throw new NotFoundException();
      const contentType=String(file.mimetype??'').toLowerCase();
      const extension=projectImageExtensions[contentType];
      if(!extension||!(await validProjectImage(file.path,contentType)))throw new BadRequestException('Choose a valid image file');
      const name=Array.from(String(file.originalname??'customer-image').split(/[\\/]/).pop()??'customer-image').filter(char=>{const code=char.charCodeAt(0);return code>=32&&code!==127;}).join('').slice(0,255)||'customer-image';
      storageKey=`projects/${org}/${id}/products/${productId}/${randomUUID()}.${extension}`;
      await this.storage.uploadFile(file.path,storageKey,contentType);
      try{
        const image=await this.prisma.sourcingProjectProductImage.create({data:{productId,name,contentType,sizeBytes:BigInt(file.size),storageKey}});
        return {id:image.id,name:image.name,contentType:image.contentType,sizeBytes:image.sizeBytes.toString(),createdAt:image.createdAt};
      }catch(error){
        await this.storage.delete(storageKey).catch(()=>undefined);
        throw error;
      }
    }finally{
      await fs.unlink(file.path).catch(()=>undefined);
    }
  }

  @Get(':id/products/:productId/images/:imageId/file')
  @Header('Cache-Control','private, no-store')
  async productImageFile(
    @Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Param('productId') productId:string,@Param('imageId') imageId:string,
  ) {
    await this.manager(org,req.user.sub);
    const image=await this.prisma.sourcingProjectProductImage.findFirst({
      where:{id:imageId,productId,product:{id:productId,projectId:id,project:{customer:{organizationId:org,isActive:true}}}},
      select:{name:true,contentType:true,storageKey:true},
    });
    if(!image)throw new NotFoundException();
    const fallback=image.name.replace(/[^\x20-\x7E]/g,'_').replace(/["\\\\]/g,'_');
    const encoded=encodeURIComponent(image.name).replace(/['()]/g,char=>`%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    return new StreamableFile(await this.storage.readStream(image.storageKey),{type:image.contentType,disposition:`inline; filename="${fallback}"; filename*=UTF-8''${encoded}`});
  }

  @Delete(':id/products/:productId/images/:imageId')
  @Header('Cache-Control','private, no-store')
  async removeProductImage(
    @Headers(TENANT_HEADER) org:string,@Req() req:{user:{sub:string}},@Param('id') id:string,@Param('productId') productId:string,@Param('imageId') imageId:string,
  ) {
    await this.manager(org,req.user.sub);
    const image=await this.prisma.sourcingProjectProductImage.findFirst({
      where:{id:imageId,productId,product:{id:productId,projectId:id,project:{customer:{organizationId:org,isActive:true}}}},
      select:{id:true,storageKey:true},
    });
    if(!image)throw new NotFoundException();
    await this.storage.delete(image.storageKey);
    await this.prisma.sourcingProjectProductImage.delete({where:{id:image.id}});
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
    const category=txt(b.category,40)||'Other';
    if(!assetCategories.includes(category as typeof assetCategories[number]))throw new BadRequestException('Invalid asset category');
    const notes=txt(b.notes,1000);
    return this.prisma.$transaction(async tx=>{
      if(await tx.sourcingProjectImage.count({where:{projectId:id}})>=25) throw new BadRequestException('Maximum 25 customer assets per project');
      return tx.sourcingProjectImage.create({data:{projectId:id,name:txt(b.name,255,true),category,notes,data}});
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
    const portal=await this.prisma.dropshipPortal.findFirst({where:{tokenHash,customer:{isActive:true}},select:{customerId:true,customer:{select:{organizationId:true}}}});
    if(!portal) throw new NotFoundException();
    const projects=await this.prisma.sourcingProject.findMany({
      where:{published:true,customerId:portal.customerId,customer:{isActive:true,dropshipPortal:{tokenHash}}},
      select:publicProject,orderBy:{createdAt:'desc'},take:200,
    });
    return Promise.all(projects.map(async project=>{
      const [quote,invoice,payment]=await Promise.all([
        project.sampleQuoteId?this.prisma.quote.findFirst({where:{id:project.sampleQuoteId,organizationId:portal.customer.organizationId,customerId:portal.customerId,portalVisible:true,deletedAt:null,status:{notIn:['DRAFT','CANCELLED']}},select:{number:true,status:true,currency:true,total:true}}):null,
        project.sampleInvoiceId?this.prisma.invoice.findFirst({where:{id:project.sampleInvoiceId,organizationId:portal.customer.organizationId,customerId:portal.customerId,vendorId:null,status:{notIn:['DRAFT','CANCELLED','VOID']}},select:{number:true,status:true,currency:true,total:true,amountPaid:true}}):null,
        project.samplePaymentId?this.prisma.payment.findFirst({where:{id:project.samplePaymentId,organizationId:portal.customer.organizationId,voidedAt:null,invoice:{id:project.sampleInvoiceId??undefined,organizationId:portal.customer.organizationId,customerId:portal.customerId,vendorId:null}},select:{amount:true,paidAt:true,method:true,invoice:{select:{number:true,currency:true}}}}):null,
      ]);
      const {sampleQuoteId,sampleInvoiceId,samplePaymentId,details,...safeProject}=project;
      const {meetingMinutes,...safeDetails}=record(details);
      const minutes=record(meetingMinutes);
      if(minutes.visibleInPortal===true){
        const {date,time,timeZone,participants,discussion}=minutes;
        safeDetails.meetingMinutes={date,time,timeZone,participants,discussion};
      }
      return {
        ...safeProject,
        details:safeDetails,
        stage:normalizeProjectStage(project.stage),
        financialRecords:{
          quote:quote?{...quote,total:quote.total.toString()}:null,
          invoice:invoice?{...invoice,total:invoice.total.toString(),amountPaid:invoice.amountPaid.toString()}:null,
          payment:payment?{amount:payment.amount.toString(),paidAt:payment.paidAt,method:payment.method,currency:payment.invoice.currency,invoiceNumber:payment.invoice.number}:null,
        },
      };
    }));
  }
}
