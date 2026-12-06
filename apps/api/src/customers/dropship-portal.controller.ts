import { Body, Controller, Header, HttpCode, Post, Query } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { DropshipPortalService } from './dropship-portal.service';

@ApiExcludeController()
@Controller('dropship-portal')
export class DropshipPortalController {
  constructor(private readonly portals: DropshipPortalService) {}

  @Post('profile')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  profile(@Body('token') token: unknown, @Body('operation') operation: unknown, @Body('address') address: unknown) {
    return this.portals.profile(token, operation, address);
  }

  @Post('wallet')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  @Header('X-Robots-Tag','noindex, nofollow')
  wallet(@Body('token') token:unknown,@Body('operation') operation:unknown) {
    return this.portals.wallet(token,operation);
  }

  @Post('telegram')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  telegram(@Body('token') token: unknown, @Body('operation') operation: unknown) {
    return this.portals.telegram(token,operation);
  }

  @Post('paid-receipt')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  paidReceipt(@Body('token') token: unknown, @Body('number') number: unknown) {
    return this.portals.paidReceipt(token, number);
  }

  @Post('invoice-download')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  invoiceDownload(@Body('token') token: unknown, @Body('number') number: unknown) {
    return this.portals.invoiceDownload(token, number);
  }

  @Post('official-invoice')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  officialInvoice(@Body('token') token: unknown) {
    return this.portals.officialInvoice(token);
  }

  @Post('qc-decision')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  decideQc(@Body('token') token: unknown, @Body('number') number: unknown, @Body('revision') revision: unknown, @Body('decision') decision: unknown, @Body('reason') reason: unknown) {
    return this.portals.decideQc(token, number, revision, decision, reason);
  }

  @Post('package-photo')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  packagePhoto(@Body('token') token: unknown, @Body('id') id: unknown) {
    return this.portals.packagePhoto(token,id);
  }

  @Post('qc-photo')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  qcPhoto(@Body('token') token: unknown, @Body('id') id: unknown) {
    return this.portals.qcPhoto(token, id);
  }

  @Post('shipments')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  shipments(@Body('token') token: unknown, @Query('page') page?: string, @Query('status') status?: string, @Query('complete') complete?: string, @Query('light') light?: string) {
    const number = typeof page === 'string' && /^\d{1,4}$/.test(page) ? Math.max(1, Number(page)) : 1;
    return this.portals.shipments(token, (number - 1) * 20, status === 'all' ? 'all' : 'shipped', status === 'all' && complete === 'true', light === '1');
  }
}
