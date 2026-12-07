import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Headers, Req, Header, Put } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiHeader } from '@nestjs/swagger';
import { DropshipPortalService } from './dropship-portal.service';
import { CustomersService } from './customers.service';
import { CreateCustomerDto, UpdateCustomerDto, UpdateCustomerWalletDto } from './dto/customer.dto';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TENANT_HEADER } from '@flowbooks/shared';

@ApiTags('Customers')
@Controller('customers')
@UseGuards(JwtAuthGuard, TenantMemberGuard)
@ApiBearerAuth()
@ApiHeader({ name: TENANT_HEADER, required: true })
export class CustomersController {
  constructor(private customersService: CustomersService, private portals: DropshipPortalService) {}

  @Get()
  @ApiOperation({ summary: 'List customers' })
  findAll(
    @Headers(TENANT_HEADER) orgId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.customersService.findAll(orgId, page, limit);
  }

  @Get('next-dropshipper-number')
  suggestDropshipperNumber(@Headers(TENANT_HEADER) orgId: string) {
    return this.customersService.suggestDropshipperNumber(orgId);
  }

  @Post('wallet-demo')
  @Header('Cache-Control', 'private, no-store')
  walletDemo(@Headers(TENANT_HEADER) orgId:string,@Req() req:{user:{sub:string}},@Body('tier') tier:unknown) {
    return this.customersService.demoWallet(orgId,req.user.sub,tier);
  }

  @Get(':id/wallet')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Get a Platinum customer wallet balance' })
  getWallet(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } }) {
    return this.customersService.getWallet(orgId, req.user.sub, id);
  }

  @Patch(':id/wallet')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Set a Platinum customer wallet balance and currency' })
  updateWallet(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Body() dto: UpdateCustomerWalletDto, @Req() req: { user: { sub: string } }) {
    return this.customersService.updateWallet(orgId, req.user.sub, id, dto);
  }

  @Get(':id/activity')
  @ApiOperation({ summary: 'Customer balances by currency and their quotes' })
  activity(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.customersService.activity(orgId, id);
  }

  @Get(':id/dropship-portal')
  @Header('Cache-Control', 'private, no-store')
  currentPortal(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } }) {
    return this.portals.current(orgId, req.user.sub, id);
  }

  @Get(':id/dropship-stock')
  getStock(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } }) {
    return this.portals.stock(orgId, req.user.sub, id);
  }

  @Post(':id/dropship-shipment-import')
  importShipments(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } },
    @Body('csv') csv: unknown) {
    return this.portals.importShipments(orgId, req.user.sub, id, csv);
  }

  @Put(':id/dropship-stock')
  setStock(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } },
    @Body('productId') productId: unknown, @Body('allocated') allocated: unknown, @Body('imageUrl') imageUrl: unknown) {
    return this.portals.setStock(orgId, req.user.sub, id, productId, allocated, imageUrl);
  }

  @Post(':id/dropship-portal')
  @Header('Cache-Control', 'private, no-store')
  issuePortal(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } }) {
    return this.portals.issue(orgId, req.user.sub, id);
  }

  @Delete(':id/dropship-portal')
  revokePortal(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Req() req: { user: { sub: string } }) {
    return this.portals.revoke(orgId, req.user.sub, id);
  }

  @Post(':id/whatsapp-welcome')
  sendWelcome(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string,
    @Req() req: { user: { sub: string } }, @Body('consent') consent: unknown) {
    return this.customersService.sendExistingWelcome(orgId, req.user.sub, id, consent);
  }

  @Post(':id/whatsapp-membership')
  sendMembershipUpgrade(@Headers(TENANT_HEADER) orgId:string,@Param('id') id:string,@Req() req:{user:{sub:string}},@Body('consent') consent:unknown,@Body('expectedPhone') expectedPhone:unknown) {
    return this.customersService.sendMembershipUpgrade(orgId,req.user.sub,id,consent,expectedPhone);
  }

  @Get(':id')
  findOne(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.customersService.findOne(orgId, id);
  }

  @Post()
  create(@Headers(TENANT_HEADER) orgId: string, @Body() dto: CreateCustomerDto) {
    return this.customersService.create(orgId, dto);
  }

  @Patch(':id')
  update(
    @Headers(TENANT_HEADER) orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
    @Req() req: { user: { sub: string } },
  ) {
    return this.customersService.update(orgId, id, dto, req.user.sub);
  }

  @Delete(':id')
  remove(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.customersService.remove(orgId, id);
  }
}
