import { Body, Controller, Get, Headers, Header, HttpCode, Param, Post, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { TENANT_HEADER } from '@flowbooks/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { CustomerNdaService } from './customer-nda.service';

@ApiTags('Customer NDAs')
@Controller()
@UseGuards(JwtAuthGuard, TenantMemberGuard)
@ApiBearerAuth()
@ApiHeader({ name: TENANT_HEADER, required: true })
export class CustomerNdaController {
  constructor(private readonly ndas: CustomerNdaService) {}

  @Get('customer-ndas')
  listAll(@Headers(TENANT_HEADER) orgId: string, @Req() req: Request & { user: { sub: string } }) {
    return this.ndas.listAll(orgId, req.user.sub);
  }

  @Get('customers/:customerId/ndas')
  listForCustomer(@Headers(TENANT_HEADER) orgId: string, @Req() req: Request & { user: { sub: string } }, @Param('customerId') customerId: string) {
    return this.ndas.listForCustomer(orgId, req.user.sub, customerId);
  }

  @Post('customers/:customerId/ndas')
  create(@Headers(TENANT_HEADER) orgId: string, @Req() req: Request & { user: { sub: string } }, @Param('customerId') customerId: string) {
    return this.ndas.create(orgId, req.user.sub, customerId);
  }

  @Post('customers/:customerId/ndas/:ndaId/send')
  send(@Headers(TENANT_HEADER) orgId: string, @Req() req: Request & { user: { sub: string } }, @Param('customerId') customerId: string, @Param('ndaId') ndaId: string, @Body('consent') consent: unknown) {
    return this.ndas.send(orgId, req.user.sub, customerId, ndaId, consent, false);
  }

  @Post('customers/:customerId/ndas/:ndaId/resend')
  resend(@Headers(TENANT_HEADER) orgId: string, @Req() req: Request & { user: { sub: string } }, @Param('customerId') customerId: string, @Param('ndaId') ndaId: string, @Body('consent') consent: unknown) {
    return this.ndas.send(orgId, req.user.sub, customerId, ndaId, consent, true);
  }

  @Post('customers/:customerId/ndas/:ndaId/cancel')
  cancel(@Headers(TENANT_HEADER) orgId: string, @Req() req: Request & { user: { sub: string } }, @Param('customerId') customerId: string, @Param('ndaId') ndaId: string) {
    return this.ndas.cancel(orgId, req.user.sub, customerId, ndaId);
  }

  @Get('customers/:customerId/ndas/:ndaId/download')
  @Header('Content-Type', 'application/pdf')
  @Header('Cache-Control', 'private, no-store')
  download(@Headers(TENANT_HEADER) orgId: string, @Req() req: Request & { user: { sub: string } }, @Param('customerId') customerId: string, @Param('ndaId') ndaId: string) {
    return this.ndas.downloadAdmin(orgId, req.user.sub, customerId, ndaId).then(result => new StreamableFile(result.pdf, { type: 'application/pdf', disposition: 'attachment; filename=\"' + result.filename + '\"' }));
  }
}

@ApiExcludeController()
@Controller('public-ndas')
export class PublicNdaController {
  constructor(private readonly ndas: CustomerNdaService) {}

  @Post('whatsapp-status')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  whatsappStatus(@Headers('authorization') authorization: string | undefined, @Body('statuses') statuses: unknown) {
    return this.ndas.recordWhatsappStatuses(authorization, statuses);
  }

  private metadata(req: Request) {
    const forwarded = req.headers['x-forwarded-for'];
    const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.ip;
    return { ip: ip?.slice(0, 80), userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300) };
  }

  @Post('read')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  read(@Body('portalToken') portalToken: unknown, @Body('ndaToken') ndaToken: unknown, @Body('clientIp') clientIp: unknown, @Body('userAgent') userAgent: unknown, @Req() req: Request) {
    const meta = this.metadata(req);
    return this.ndas.readPublic(portalToken, ndaToken, typeof clientIp === 'string' ? clientIp : meta.ip, typeof userAgent === 'string' ? userAgent : meta.userAgent);
  }

  @Post('sign')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  sign(@Body('portalToken') portalToken: unknown, @Body('ndaToken') ndaToken: unknown, @Body('signatureData') signatureData: unknown, @Body('consent') consent: unknown, @Body('clientIp') clientIp: unknown, @Body('userAgent') userAgent: unknown) {
    return this.ndas.signPublic(portalToken, ndaToken, signatureData, consent, typeof clientIp === 'string' ? clientIp : undefined, typeof userAgent === 'string' ? userAgent : undefined);
  }

  @Post('download')
  @HttpCode(200)
  @Header('Content-Type', 'application/pdf')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  download(@Body('portalToken') portalToken: unknown, @Body('ndaToken') ndaToken: unknown, @Body('clientIp') clientIp: unknown, @Body('userAgent') userAgent: unknown) {
    return this.ndas.downloadPublic(portalToken, ndaToken, typeof clientIp === 'string' ? clientIp : undefined, typeof userAgent === 'string' ? userAgent : undefined).then(result => new StreamableFile(result.pdf, { type: 'application/pdf', disposition: 'attachment; filename=\"' + result.filename + '\"' }));
  }
}
