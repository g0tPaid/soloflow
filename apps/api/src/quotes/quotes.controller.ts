import { Controller, Get, Post, Patch, Delete, Body, Param, ParseIntPipe, Query, UseGuards, Headers, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiHeader, ApiOperation } from '@nestjs/swagger';
import { QuotesService } from './quotes.service';
import { CreateQuoteDto, UpdateQuoteDto } from './dto/quote.dto';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TENANT_HEADER } from '@flowbooks/shared';

@ApiTags('Quotes')
@Controller('quotes')
@UseGuards(JwtAuthGuard, TenantMemberGuard)
@ApiBearerAuth()
@ApiHeader({ name: TENANT_HEADER, required: true })
export class QuotesController {
  constructor(private quotesService: QuotesService) {}

  @Get()
  findAll(
    @Headers(TENANT_HEADER) orgId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.quotesService.findAll(orgId, page, limit);
  }

  @Get('next-number')
  nextNumber(@Headers(TENANT_HEADER) orgId: string) {
    return this.quotesService.getNextNumber(orgId);
  }

  @Get(':id/pdf-versions')
  listPdfVersions(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.quotesService.listPdfVersions(orgId, id);
  }

  @Get(':id/pdf-versions/:version')
  getPdfVersion(
    @Headers(TENANT_HEADER) orgId: string,
    @Param('id') id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.quotesService.getPdfVersion(orgId, id, version);
  }

  @Get(':id')
  findOne(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.quotesService.findOne(orgId, id);
  }

  @Post()
  create(@Headers(TENANT_HEADER) orgId: string, @Body() dto: CreateQuoteDto, @Req() req: {user:{sub:string}}) {
    return this.quotesService.create(orgId, dto, req.user.sub);
  }

  @Patch(':id')
  update(
    @Headers(TENANT_HEADER) orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateQuoteDto,
  ) {
    return this.quotesService.update(orgId, id, dto);
  }

  @Patch(':id/portal-visibility')
  setPortalVisibility(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string, @Body('visible') visible: boolean) {
    return this.quotesService.setPortalVisibility(orgId, id, visible);
  }

  @Delete(':id')
  deleteQuote(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.quotesService.deleteQuote(orgId, id);
  }

  @Post(':id/convert')
  @ApiOperation({ summary: 'Convert quote into a draft invoice' })
  convert(@Headers(TENANT_HEADER) orgId: string, @Param('id') id: string) {
    return this.quotesService.convertToInvoice(orgId, id);
  }
}
