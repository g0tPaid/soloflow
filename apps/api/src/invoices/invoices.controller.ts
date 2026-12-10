import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Headers, Req, Header } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiHeader, ApiOperation } from '@nestjs/swagger';
import { InvoicesService } from './invoices.service';
import { CreateInvoiceDto, CreatePaymentDto, UpdateInvoiceDto } from './dto/invoice.dto';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TENANT_HEADER } from '@flowbooks/shared';
import { createPublicInvoiceToken } from './public-invoice-token';

@ApiTags('Invoices')
@Controller('invoices')
@UseGuards(JwtAuthGuard, TenantMemberGuard)
@ApiBearerAuth()
@ApiHeader({ name: TENANT_HEADER, required: true })
export class InvoicesController {
  constructor(private invoicesService: InvoicesService) {}

  @Get()
  findAll(
    @Headers(TENANT_HEADER) orgId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('fulfillmentStatus') fulfillmentStatus?: string,
    @Query('sort') sort?: string,
    @Query('listFilter') listFilter?: string,
    @Query('customerId') customerId?: string,
    @Query('dropshippingPartner') dropshippingPartner?: string,
  ) {
    return this.invoicesService.findAll(
      orgId,
      page,
      limit,
      fulfillmentStatus,
      sort,
      listFilter,
      customerId,
      dropshippingPartner === 'true',
    );
  }

  @Get('dropshippers')
  @Header('Cache-Control', 'private, no-store')
  listDropshippers(@Headers(TENANT_HEADER) orgId: string) {
    return this.invoicesService.listStaffDropshippers(orgId);
  }

  @Get('dropshipper-orders')
  @Header('Cache-Control', 'private, no-store')
  listDropshipperOrders(@Headers(TENANT_HEADER) orgId: string, @Query('customerId') customerId: string, @Query('page') page?: number, @Query('search') search?: string) {
    return this.invoicesService.listStaffDropshipperOrders(orgId, customerId, page, search);
  }

  @Get('next-number')
  nextNumber(@Headers(TENANT_HEADER) orgId: string) {
    return this.invoicesService.getNextNumber(orgId);
  }

  @Get(':id/public-download-token')
  async getPublicDownloadToken(
    @Headers(TENANT_HEADER) orgId: string,
    @Param('id') id: string,
  ) {
    // JWT and tenant membership guards authorize the issuer first.
    await this.invoicesService.findOne(orgId, id);
    return { token: createPublicInvoiceToken(orgId, id) };
  }

  @Get(':id/telegram-notification')
  @Header('Cache-Control','private, no-store')
  telegramStatus(@Headers(TENANT_HEADER) orgId:string,@Param('id') id:string,@Req() req:{user:{sub:string}}){return this.invoicesService.telegramInvoiceStatus(orgId,req.user.sub,id);}
  @Post(':id/telegram-notification')
  @Header('Cache-Control','private, no-store')
  telegramSend(@Headers(TENANT_HEADER) orgId:string,@Param('id') id:string,@Req() req:{user:{sub:string}}){return this.invoicesService.sendTelegramInvoice(orgId,req.user.sub,id);}
  @Get(':id/warehouse-notification')
  @Header('Cache-Control', 'private, no-store')
  warehouseNotificationStatus(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } }) {
    return this.invoicesService.warehouseNotificationStatus(orgId, req.user.sub, id);
  }

  @Post(':id/warehouse-notification')
  @Header('Cache-Control', 'private, no-store')
  notifyWarehouse(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } }, @Body('consent') consent: unknown, @Body('phone') phone: unknown) {
    return this.invoicesService.sendWarehouseNotification(orgId, req.user.sub, id, consent, phone);
  }

  @Get(':id/qc-notification')
  @Header('Cache-Control', 'private, no-store')
  qcNotificationStatus(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: {user:{sub:string}}) { return this.invoicesService.qcNotificationStatus(orgId,req.user.sub,id); }
  @Post(':id/qc-notification')
  @Header('Cache-Control', 'private, no-store')
  notifyQc(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: {user:{sub:string}}, @Body('consent') consent: unknown, @Body('phone') phone: unknown) { return this.invoicesService.sendQcNotification(orgId,req.user.sub,id,consent,phone); }

  @Get(':id')
  findOne(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.findOne(orgId, id);
  }

  @Post()
  create(@Headers(TENANT_HEADER) orgId: string, @Body() dto: CreateInvoiceDto) {
    return this.invoicesService.create(orgId, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete an unpaid, unfulfilled invoice' })
  deleteInvoice(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.deleteInvoice(orgId, id);
  }

  @Post(':id/mark-unpaid')
  @ApiOperation({ summary: 'Correct mistaken invoice payments without deleting payment history' })
  markAsUnpaid(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Body('expectedPaid') expectedPaid: unknown, @Req() req: { user: { sub: string } }) {
    return this.invoicesService.markAsUnpaid(orgId, id, expectedPaid, req.user.sub);
  }

  @Post(':id/mark-sent')
  @ApiOperation({ summary: 'Mark an unpaid draft customer invoice as sent without sending a message or recording payment' })
  markAsSent(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.markAsSent(orgId, id);
  }

  @Post(':id/convert')
  @ApiOperation({ summary: 'Move invoice into a draft quote (removes the invoice)' })
  convert(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.convertToQuote(orgId, id);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Mark an invoice order as cancelled' })
  cancelOrder(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.cancelOrder(orgId, id);
  }

  @Post(':id/reopen')
  @ApiOperation({ summary: 'Reopen a cancelled invoice order' })
  reopenOrder(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.reopenOrder(orgId, id);
  }

  @Patch(':id/payments/:paymentId')
  @ApiOperation({ summary: 'Correct a recorded payment with an auditable replacement' })
  correctPayment(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Param('paymentId') paymentId: string, @Body() dto: CreatePaymentDto) {
    return this.invoicesService.correctPayment(orgId, id, paymentId, dto);
  }

  @Post(':id/payments/:paymentId/void')
  @ApiOperation({ summary: 'Void one recorded payment and recompute the invoice balance' })
  voidPayment(
    @Headers(TENANT_HEADER) orgId: string,
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Req() req: { user: { sub: string } },
  ) {
    return this.invoicesService.voidPayment(orgId, id, paymentId, req.user.sub);
  }

  @Post(':id/payments')
  @ApiOperation({ summary: 'Record a customer payment against an invoice (full or partial)' })
  recordPayment(
    @Headers(TENANT_HEADER) orgId: string,
    @Param('id') id: string,
    @Body() dto: CreatePaymentDto,
    @Req() req: { user: { sub: string } },
  ) {
    return this.invoicesService.recordPayment(orgId, id, dto, req.user.sub);
  }

  @Get(':id/shipment-photo')
  @Header('Cache-Control', 'private, no-store')
  getShipmentPhoto(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.getShipmentPhoto(orgId,id);
  }

  @Delete(':id/shipment-photo')
  @Header('Cache-Control', 'private, no-store')
  removeShipmentPhoto(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.invoicesService.removeShipmentPhoto(orgId,id);
  }

  @Post(':id/shipment-photo')
  @Header('Cache-Control', 'private, no-store')
  saveShipmentPhoto(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.invoicesService.saveShipmentPhoto(orgId,id,body);
  }

  @Get(':id/qc-photos')
  @Header('Cache-Control', 'private, no-store')
  listQcPhotos(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Query('page') page?: string) {
    return this.invoicesService.listQcPhotos(orgId, id, page);
  }

  @Patch(':id/qc-photos')
  @Header('Cache-Control', 'private, no-store')
  editQcPhotos(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Body() body: unknown, @Req() req: {user:{sub:string}}) {
    return this.invoicesService.editQcPhotos(orgId, id, body, req.user.sub);
  }

  @Post(':id/qc-photos')
  @Header('Cache-Control', 'private, no-store')
  uploadQcPhotos(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Body('photos') photos: unknown) {
    return this.invoicesService.uploadQcPhotos(orgId, id, photos);
  }

  @Patch(':id')
  update(
    @Headers(TENANT_HEADER) orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateInvoiceDto,
    @Req() req: {user:{sub:string}},
  ) {
    return this.invoicesService.update(orgId, id, dto, req.user.sub);
  }
}
