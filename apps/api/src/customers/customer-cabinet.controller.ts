import { BadRequestException, Body, Controller, Delete, Get, Header, Headers, HttpCode, NotFoundException, ServiceUnavailableException, Param, Patch, Post, Query, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { TENANT_HEADER } from '@flowbooks/shared';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectAdminGuard } from './project-admin.guard';
import { DropshipPortalService } from './dropship-portal.service';
import { StorageService } from '../storage/storage.service';

const MAX_STAFF=25*1024*1024, MAX_CUSTOMER=5*1024*1024;
const metadata={id:true,name:true,folder:true,contentType:true,sizeBytes:true,shared:true,source:true,createdAt:true,projectId:true,productId:true,staffSeenAt:true,customerSeenAt:true} as const;
type Row={id:string;name:string;folder:string;contentType:string;sizeBytes:bigint;shared:boolean;source:string;createdAt:Date;projectId:string|null;productId:string|null;staffSeenAt:Date|null;customerSeenAt:Date|null};
const toAdmin=(row:Row)=>({...row,sizeBytes:row.sizeBytes.toString()});
const toCustomer=(row:Row)=>({id:row.id,name:row.name,folder:row.folder,contentType:row.contentType,sizeBytes:row.sizeBytes.toString(),source:row.source,createdAt:row.createdAt,unread:row.source==='STAFF'&&!row.customerSeenAt});
function clean(value:unknown,max:number,required=true){
  if(value===undefined&&!required)return '';
  if(typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value)||(required&&!value.trim()))throw new BadRequestException('Invalid file name or folder.');
  return value.trim();
}
export function validateCabinetFile(raw:unknown, bytes:Buffer, max:number){
  if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>max)throw new BadRequestException('File exceeds the upload limit or is empty.');
  const name=clean(typeof raw==='string'?raw.split(/[\\/]/).pop():raw,255);
  const ext=name.split('.').pop()?.toLowerCase()||'';
  const ascii=(a:number,b:number)=>bytes.toString('ascii',a,b);
  const sig=(...values:number[])=>bytes.subarray(0,values.length).equals(Buffer.from(values));
  const zip=sig(80,75,3,4)||sig(80,75,5,6),ole=sig(208,207,17,224,161,177,26,225),pdf=ascii(0,5)==='%PDF-';
  const formats:Record<string,[string,boolean,string]> = {
    jpg:['image/jpeg',sig(255,216,255),'Photos'],jpeg:['image/jpeg',sig(255,216,255),'Photos'],
    png:['image/png',sig(137,80,78,71,13,10,26,10),'Photos'],webp:['image/webp',ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP','Photos'],
    gif:['image/gif',ascii(0,6)==='GIF87a'||ascii(0,6)==='GIF89a','Photos'],
    pdf:['application/pdf',pdf,'PDF & Documents'],mp4:['video/mp4',ascii(4,8)==='ftyp','Videos'],mov:['video/quicktime',ascii(4,8)==='ftyp','Videos'],webm:['video/webm',sig(26,69,223,163),'Videos'],
    docx:['application/octet-stream',zip,'PDF & Documents'],xlsx:['application/octet-stream',zip,'PDF & Documents'],pptx:['application/octet-stream',zip,'PDF & Documents'],
    doc:['application/octet-stream',ole,'PDF & Documents'],xls:['application/octet-stream',ole,'PDF & Documents'],ppt:['application/octet-stream',ole,'PDF & Documents'],
    zip:['application/zip',zip,'Other files'],psd:['application/octet-stream',ascii(0,4)==='8BPS','Logos & Designs'],ai:['application/octet-stream',pdf||ascii(0,4)==='%!PS','Logos & Designs'],eps:['application/octet-stream',ascii(0,4)==='%!PS','Logos & Designs'],
    svg:['application/octet-stream',/<svg[\s>]/i.test(bytes.toString('utf8',0,Math.min(2048,bytes.length))),'Logos & Designs'],
    csv:['application/octet-stream',!bytes.includes(0),'PDF & Documents'],txt:['application/octet-stream',!bytes.includes(0),'Other files'],
  };
  const format=Object.prototype.hasOwnProperty.call(formats,ext)?formats[ext]:undefined;
  if(!format||!format[1])throw new BadRequestException('Unsupported or invalid file. Choose an image, PDF, Office document, ZIP, design file or video.');
  return {name,contentType:format[0],folder:format[2],ext};
}
function disposition(name:string,inline=false){
  const fallback=name.replace(/[^\x20-\x7E]/g,'_').replace(/["\\]/g,'_');
  return (inline?'inline':'attachment')+'; filename="'+fallback+'"; filename*=UTF-8\'\''+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
}
const safePreview=(type:string)=>['image/jpeg','image/png','image/webp','image/gif'].includes(type);

async function saveFile(prisma:PrismaService,storage:StorageService,customerId:string,org:string,bytes:Buffer,rawName:unknown,opts:{folder?:unknown;projectId?:string|null;productId?:string|null;tokenHash?:string;source:'STAFF'|'CUSTOMER'}){
  if(process.env.NODE_ENV==='production'&&!storage.isRemote())throw new ServiceUnavailableException('Persistent private file storage is not configured.');
  const parsed=validateCabinetFile(rawName,bytes,opts.source==='STAFF'?MAX_STAFF:MAX_CUSTOMER);
  const folder=clean(opts.folder,80,false)||parsed.folder;
  const storageKey='customer-cabinet/'+org+'/'+customerId+'/'+randomUUID()+'.'+parsed.ext;
  await storage.upload(bytes,storageKey,parsed.contentType);
  try{
    const row=await prisma.$transaction(async tx=>{
      await tx.$queryRawUnsafe('SELECT id FROM customers WHERE id=$1 FOR UPDATE',customerId);
      const exists=await tx.customer.findFirst({where:{id:customerId,organizationId:org,isActive:true,...(opts.tokenHash?{dropshipPortal:{tokenHash:opts.tokenHash}}:{})},select:{id:true}});
      if(!exists)throw new NotFoundException();
      const usage=await tx.customerCabinetFile.aggregate({where:{customerId},_count:{_all:true},_sum:{sizeBytes:true}});
      if(usage._count._all>=500||(usage._sum.sizeBytes??BigInt(0))+BigInt(bytes.length)>BigInt(1073741824))throw new BadRequestException('Customer file cabinet limit reached (500 files or 1 GB).');
      return tx.customerCabinetFile.create({data:{customerId,name:parsed.name,folder,contentType:parsed.contentType,sizeBytes:BigInt(bytes.length),storageKey,projectId:opts.projectId,productId:opts.productId,source:opts.source,shared:opts.source==='CUSTOMER',staffSeenAt:opts.source==='STAFF'?new Date():null,customerSeenAt:opts.source==='CUSTOMER'?new Date():null},select:metadata});
    });
    return row;
  }catch(error){await storage.delete(storageKey).catch(()=>undefined);throw error;}
}

@Controller('projects/customer-files')
@UseGuards(JwtAuthGuard,TenantMemberGuard,ProjectAdminGuard)
export class CustomerCabinetController {
  constructor(private readonly prisma:PrismaService,private readonly storage:StorageService){}
  private async customer(org:string,id:string){
    const customer=await this.prisma.customer.findFirst({where:{id,organizationId:org,isActive:true},select:{id:true}});
    if(!customer)throw new NotFoundException();
  }
  @Get(':customerId')
  async list(@Headers(TENANT_HEADER) org:string,@Param('customerId') customerId:string){
    await this.customer(org,customerId);
    return (await this.prisma.customerCabinetFile.findMany({where:{customerId,customer:{organizationId:org,isActive:true}},select:metadata,orderBy:{createdAt:'desc'}})).map(toAdmin);
  }
  @Post(':customerId')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:MAX_STAFF,files:1}}))
  async upload(@Headers(TENANT_HEADER) org:string,@Param('customerId') customerId:string,@Query('folder') folder:unknown,@Query('projectId') projectId?:string,@Query('productId') productId?:string,@UploadedFile() file?:{buffer:Buffer;originalname:string}){
    await this.customer(org,customerId);
    if(!file?.buffer)throw new BadRequestException('Choose a file.');
    if(projectId&&!await this.prisma.sourcingProject.findFirst({where:{id:projectId,customerId,customer:{organizationId:org,isActive:true}},select:{id:true}}))throw new NotFoundException();
    if(productId&&(!projectId||!await this.prisma.sourcingProjectProduct.findFirst({where:{id:productId,projectId,project:{customerId,customer:{organizationId:org,isActive:true}}},select:{id:true}})))throw new NotFoundException();
    return toAdmin(await saveFile(this.prisma,this.storage,customerId,org,file.buffer,file.originalname,{folder,projectId:projectId||null,productId:productId||null,source:'STAFF'}));
  }
  @Patch(':customerId/:id')
  async update(@Headers(TENANT_HEADER) org:string,@Param('customerId') customerId:string,@Param('id') id:string,@Body() body:Record<string,unknown>){
    const existing=await this.prisma.customerCabinetFile.findFirst({where:{id,customerId,customer:{organizationId:org,isActive:true}},select:metadata});
    if(!existing)throw new NotFoundException();
    const data:{name?:string;folder?:string;shared?:boolean;staffSeenAt?:Date;customerSeenAt?:null}={};
    if(body?.name!==undefined){const name=clean(body.name,255);if(name.split('.').pop()?.toLowerCase()!==existing.name.split('.').pop()?.toLowerCase()||/[\\/]/.test(name))throw new BadRequestException('Keep the original file extension.');data.name=name;}
    if(body?.folder!==undefined)data.folder=clean(body.folder,80);
    if(typeof body?.shared==='boolean'){data.shared=body.shared;if(body.shared&&!existing.shared)data.customerSeenAt=null;}
    if(body?.markRead===true)data.staffSeenAt=new Date();
    if(!Object.keys(data).length)throw new BadRequestException('No changes.');
    const result=await this.prisma.customerCabinetFile.updateMany({where:{id,customerId,customer:{organizationId:org,isActive:true}},data});
    if(!result.count)throw new NotFoundException();
    return {ok:true};
  }
  @Get(':customerId/:id/file')
  @Header('X-Content-Type-Options','nosniff')
  @Header('Content-Security-Policy',"default-src 'none'; sandbox")
  async download(@Headers(TENANT_HEADER) org:string,@Param('customerId') customerId:string,@Param('id') id:string){
    const row=await this.prisma.customerCabinetFile.findFirst({where:{id,customerId,customer:{organizationId:org,isActive:true}},select:{name:true,contentType:true,storageKey:true}});
    if(!row)throw new NotFoundException();
    return new StreamableFile(await this.storage.readStream(row.storageKey),{type:row.contentType,disposition:disposition(row.name)});
  }
  @Delete(':customerId/:id')
  async remove(@Headers(TENANT_HEADER) org:string,@Param('customerId') customerId:string,@Param('id') id:string){
    const row=await this.prisma.customerCabinetFile.findFirst({where:{id,customerId,customer:{organizationId:org,isActive:true}},select:{storageKey:true}});
    if(!row)throw new NotFoundException();
    const removed=await this.prisma.customerCabinetFile.deleteMany({where:{id,customerId,customer:{organizationId:org,isActive:true}}});
    if(!removed.count)throw new NotFoundException();
    await this.storage.delete(row.storageKey).catch(()=>undefined);
    return {ok:true};
  }
}

@Controller('dropship-portal/customer-files')
export class PortalCustomerCabinetController {
  constructor(private readonly prisma:PrismaService,private readonly portals:DropshipPortalService,private readonly storage:StorageService){}
  @Post()
  @HttpCode(200)
  @Header('X-Robots-Tag','noindex, nofollow')
  @Header('X-Content-Type-Options','nosniff')
  @Header('Content-Security-Policy',"default-src 'none'; sandbox")
  async access(@Body() body:Record<string,unknown>){
    const tokenHash=await this.portals.resolveTokenHash(body?.token);
    const customer=await this.prisma.customer.findFirst({where:{isActive:true,dropshipPortal:{tokenHash}},select:{id:true,organizationId:true}});
    if(!customer)throw new NotFoundException();
    const scope={customerId:customer.id,shared:true,customer:{isActive:true,dropshipPortal:{tokenHash}}};
    if(body.operation==='list')return (await this.prisma.customerCabinetFile.findMany({where:scope,select:metadata,orderBy:{createdAt:'desc'}})).map(toCustomer);
    if(body.operation==='read'){
      await this.prisma.customerCabinetFile.updateMany({where:{...scope,customerSeenAt:null},data:{customerSeenAt:new Date()}});
      return {ok:true};
    }
    if(body.operation==='download'){
      const id=clean(body.id,128);
      const row=await this.prisma.customerCabinetFile.findFirst({where:{...scope,id},select:{name:true,contentType:true,storageKey:true}});
      if(!row)throw new NotFoundException();
      const inline=body.preview===true&&safePreview(row.contentType);
      return new StreamableFile(await this.storage.readStream(row.storageKey),{type:row.contentType,disposition:disposition(row.name,inline)});
    }
    if(body.operation==='upload'){
      if(typeof body.data!=='string'||body.data.length>Math.ceil(MAX_CUSTOMER/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.data))throw new BadRequestException('Invalid file (maximum 5 MB).');
      const bytes=Buffer.from(body.data,'base64');
      const row=await saveFile(this.prisma,this.storage,customer.id,customer.organizationId,bytes,body.name,{folder:body.folder,tokenHash,source:'CUSTOMER'});
      return toCustomer(row);
    }
    throw new BadRequestException('Invalid operation.');
  }
}
