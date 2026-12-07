import { BadRequestException, Controller, Get, Post, Param, Headers, Header, Body, Req, StreamableFile, NotFoundException, UseGuards } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TENANT_HEADER } from '@flowbooks/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectAdminGuard } from './project-admin.guard';

const metadata = { id:true, filename:true, sha256:true, sizeBytes:true, createdAt:true } as const;
const MAX_BYTES=3*1024*1024;
export function parseNdaPdf(filename:unknown,base64:unknown) {
  if(typeof filename!=='string'||typeof base64!=='string'||base64.length>Math.ceil(MAX_BYTES/3)*4||! /^[A-Za-z0-9+/]+={0,2}$/.test(base64)||base64.length%4!==0)throw new BadRequestException('Choose a PDF up to 3 MB');
  const pdf=Buffer.from(base64,'base64');
  if(pdf.length>MAX_BYTES||pdf.subarray(0,5).toString()!=='%PDF-'||!pdf.subarray(-2048).includes(Buffer.from('%%EOF')))throw new BadRequestException('Choose a valid PDF up to 3 MB');
  const name=filename.split(/[\\/]/).pop()!.replace(/[^a-zA-Z0-9._ -]/g,'_').slice(0,120);
  return {pdf,filename:(name.replace(/\.pdf$/i,'')||'NDA')+'.pdf',sha256:createHash('sha256').update(pdf).digest('hex')};
}

@Controller('customers/:customerId/nda')
@UseGuards(JwtAuthGuard,TenantMemberGuard,ProjectAdminGuard)
export class CustomerNdaController {
  constructor(private readonly prisma:PrismaService){}
  private async customer(org:string,id:string){
    const customer=await this.prisma.customer.findFirst({where:{id,organizationId:org},select:{id:true}});
    if(!customer)throw new NotFoundException('Customer not found');
  }
  @Get()
  @Header('Cache-Control','private, no-store')
  async list(@Headers(TENANT_HEADER) org:string,@Param('customerId') id:string){
    await this.customer(org,id);
    return this.prisma.customerNdaDocument.findMany({where:{customerId:id,customer:{organizationId:org}},select:metadata,orderBy:{createdAt:'desc'}});
  }
  @Post()
  @Header('Cache-Control','private, no-store')
  async upload(@Headers(TENANT_HEADER) org:string,@Param('customerId') id:string,@Req() req:{user:{sub:string}},@Body('filename') filename:unknown,@Body('base64') base64:unknown,@Body('confirmed') confirmed:unknown){
    await this.customer(org,id);
    if(confirmed!==true)throw new BadRequestException('Confirm that the uploaded PDF is the customer-signed document');
    const doc=parseNdaPdf(filename,base64);
    return this.prisma.customerNdaDocument.upsert({where:{customerId_sha256:{customerId:id,sha256:doc.sha256}},create:{customerId:id,filename:doc.filename,sha256:doc.sha256,sizeBytes:doc.pdf.length,pdf:doc.pdf,uploadedBy:req.user.sub},update:{},select:metadata});
  }
  @Get(':documentId/file')
  @Header('Cache-Control','private, no-store')
  @Header('X-Content-Type-Options','nosniff')
  async file(@Headers(TENANT_HEADER) org:string,@Param('customerId') id:string,@Param('documentId') documentId:string){
    const doc=await this.prisma.customerNdaDocument.findFirst({where:{id:documentId,customerId:id,customer:{organizationId:org}},select:{filename:true,pdf:true}});
    if(!doc)throw new NotFoundException('NDA not found');
    return new StreamableFile(Buffer.from(doc.pdf),{type:'application/pdf',disposition:'attachment; filename="'+doc.filename.replace(/[^a-zA-Z0-9._ -]/g,'_')+'"'});
  }
}
