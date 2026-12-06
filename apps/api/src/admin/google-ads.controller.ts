import { Controller, ForbiddenException, Get, Headers, Query, Req, UseGuards } from '@nestjs/common';
import { TENANT_HEADER } from '@flowbooks/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { googleAdsReport } from './google-ads-reporting';
import { adsCustomerAttribution } from './ads-customer-attribution';

@Controller('google-ads')
@UseGuards(JwtAuthGuard)
export class GoogleAdsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('report')
  async report(@Headers(TENANT_HEADER) organizationId: string, @Req() req: { user: { sub: string } }, @Query('days') days?: string) {
    const configuredOrg = process.env.GOOGLE_ADS_ORGANIZATION_ID;
    if (!configuredOrg || typeof organizationId !== 'string' || organizationId !== configuredOrg || !req.user?.sub) {
      throw new ForbiddenException('Advertising reports are restricted to the configured organization.');
    }
    const member = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId: req.user.sub } },
      select: { role: true, user: { select: { suspendedAt: true } } },
    });
    if (!member || member.user.suspendedAt || !['OWNER', 'ADMIN'].includes(member.role)) {
      throw new ForbiddenException('Advertising reports require organization administrator access.');
    }
    const report = await googleAdsReport(days) as {configured:boolean; currency?:string|null; timeZone?:string};
    if (!report.configured || !report.currency) return report;
    try { return { ...report, attribution: await adsCustomerAttribution(this.prisma, organizationId, Number(days ?? '30'), report.currency, report.timeZone ?? 'Asia/Shanghai') }; }
    catch { return { ...report, attribution: null }; }
  }
}
