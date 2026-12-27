import { BadRequestException, Controller, ForbiddenException, Get, Headers, Query, Req, UseGuards } from '@nestjs/common';
import { TENANT_HEADER } from '@flowbooks/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { googleAdsReport } from './google-ads-reporting';
import { adsCustomerAttribution } from './ads-customer-attribution';
import { reconcileAdsClicks } from './ads-reconcile';
import { leadSourceReport } from './lead-sources';

@Controller('google-ads')
@UseGuards(JwtAuthGuard)
export class GoogleAdsController {
  constructor(private readonly prisma: PrismaService) {}

  private async requireAdmin(organizationId: string, req: { user: { sub: string } }) {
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
  }

  @Get('lead-sources')
  async leadSources(@Headers(TENANT_HEADER) organizationId: string, @Req() req: { user: { sub: string } }, @Query('days') days = '30') {
    await this.requireAdmin(organizationId, req);
    if (!['7', '14', '30', '90'].includes(days)) throw new BadRequestException('Choose 7, 14, 30 or 90 days.');
    return leadSourceReport(this.prisma, organizationId, Number(days));
  }

  @Get('report')
  async report(@Headers(TENANT_HEADER) organizationId: string, @Req() req: { user: { sub: string } }, @Query('days') days?: string) {
    await this.requireAdmin(organizationId, req);
    const report = await googleAdsReport(days) as {configured:boolean; currency?:string|null; timeZone?:string};
    if (!report.configured || !report.currency) return report;
    // Match earlier leads first, but never hold the page up for long. Unfinished work continues.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      reconcileAdsClicks(this.prisma, organizationId).catch(() => console.warn('Ads attribution recheck unavailable')),
      new Promise(resolve => { timer = setTimeout(resolve, 8000); }),
    ]);
    clearTimeout(timer);
    try { return { ...report, attribution: await adsCustomerAttribution(this.prisma, organizationId, Number(days ?? '30'), report.currency, report.timeZone ?? 'Asia/Shanghai') }; }
    catch { return { ...report, attribution: null }; }
  }
}
