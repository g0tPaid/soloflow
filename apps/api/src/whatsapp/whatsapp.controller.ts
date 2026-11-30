import { Body, Controller, ForbiddenException, Get, Headers, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { TENANT_HEADER } from '@flowbooks/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsAppAutomationService } from './whatsapp-automation.service';
import { TRIGGER_LABELS, WHATSAPP_PARAM_SOURCES, WHATSAPP_TRIGGERS } from './whatsapp.types';

type Req = { user: { sub: string } };

@ApiTags('WhatsApp automation')
@Controller('whatsapp-automation')
@UseGuards(JwtAuthGuard, TenantMemberGuard)
@ApiBearerAuth()
@ApiHeader({ name: TENANT_HEADER, required: true })
export class WhatsAppController {
  constructor(private readonly service: WhatsAppAutomationService, private readonly prisma: PrismaService) {}

  private async requireManager(organizationId: string, userId: string) {
    const member = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } }, select: { role: true },
    });
    if (member?.role !== 'OWNER' && member?.role !== 'ADMIN') throw new ForbiddenException('Only organization admins can manage WhatsApp automation');
  }

  @Get('settings')
  async settings(@Headers(TENANT_HEADER) org: string, @Req() req: Req) {
    await this.requireManager(org, req.user.sub);
    return {
      config: await this.service.getConfig(org),
      triggers: WHATSAPP_TRIGGERS.map((id) => ({ id, label: TRIGGER_LABELS[id] })),
      paramSources: WHATSAPP_PARAM_SOURCES,
    };
  }

  @Put('settings')
  async save(@Headers(TENANT_HEADER) org: string, @Req() req: Req, @Body() body: unknown) {
    await this.requireManager(org, req.user.sub);
    return { config: await this.service.saveConfig(org, body) };
  }

  @Get('outbox')
  async outbox(@Headers(TENANT_HEADER) org: string, @Req() req: Req) {
    await this.requireManager(org, req.user.sub);
    return { data: await this.service.list(org) };
  }

  @Post('outbox/:id/confirm')
  async confirm(@Headers(TENANT_HEADER) org: string, @Req() req: Req, @Param('id') id: string) {
    await this.requireManager(org, req.user.sub);
    return this.service.confirm(org, id);
  }

  @Post('outbox/:id/cancel')
  async cancel(@Headers(TENANT_HEADER) org: string, @Req() req: Req, @Param('id') id: string) {
    await this.requireManager(org, req.user.sub);
    return this.service.cancel(org, id);
  }

  @Post('outbox/:id/retry')
  async retry(@Headers(TENANT_HEADER) org: string, @Req() req: Req, @Param('id') id: string, @Body() body: { acknowledgeDuplicateRisk?: boolean }) {
    await this.requireManager(org, req.user.sub);
    return this.service.retry(org, id, body?.acknowledgeDuplicateRisk === true);
  }
}
