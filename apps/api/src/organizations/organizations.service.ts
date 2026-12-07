import { Injectable, ConflictException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@flowbooks/database';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrganizationDto, UpdateOrganizationDto } from './dto/organization.dto';
import { MemberRole } from '@flowbooks/database';
import { DEFAULT_FX_RATES, parseFxRates } from '@flowbooks/shared';

function asJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
}

@Injectable()
export class OrganizationsService {
  constructor(private prisma: PrismaService) {}

  async create(userId: string, dto: CreateOrganizationDto) {
    const existing = await this.prisma.organization.findUnique({ where: { slug: dto.slug } });
    if (existing) {
      throw new ConflictException('Organization slug already taken');
    }

    return this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          logo: dto.logo ?? null,
          settings: {
            create: {
              currency: dto.currency || 'USD',
              dashboardCurrency: dto.currency || 'USD',
              fxEnabled: true,
              costCurrency: 'CNY',
              timezone: dto.timezone || 'UTC',
              branding: asJsonValue(dto.branding),
              fxRates: asJsonValue(DEFAULT_FX_RATES),
            },
          },
          members: {
            create: {
              userId,
              role: MemberRole.OWNER,
              joinedAt: new Date(),
            },
          },
        },
        include: { settings: true },
      });
      return org;
    });
  }

  async findByUser(userId: string) {
    const memberships = await this.prisma.organizationMember.findMany({
      where: { userId },
      include: {
        organization: { include: { settings: true } },
      },
    });
    return memberships.map((m) => ({
      ...m.organization,
      role: m.role,
    }));
  }

  async findOne(userId: string, orgId: string) {
    const membership = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId } },
    });
    if (!membership) throw new ForbiddenException('Not a member of this organization');

    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        settings: true,
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
      },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return { ...org, role: membership.role };
  }

  async update(userId: string, orgId: string, dto: UpdateOrganizationDto) {
    const membership = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId } },
    });
    if (!membership) throw new ForbiddenException('Not a member of this organization');
    if (membership.role !== MemberRole.OWNER && membership.role !== MemberRole.ADMIN) {
      throw new ForbiddenException('Only owners and admins can update organization settings');
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      include: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');

    const currentBranding =
      org.settings?.branding && typeof org.settings.branding === 'object'
        ? (org.settings.branding as Record<string, unknown>)
        : {};

    if (dto.branding?.whatsappAutoOnboarding === true && currentBranding.whatsappAutoOnboarding !== true) {
      const actor = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, isSuperAdmin: true } });
      const allowlist = (process.env.SUPER_ADMIN_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
      const pinned = process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID;
      if (!actor?.isSuperAdmin || !allowlist.includes(actor.email.toLowerCase()) ||
          membership.role !== MemberRole.OWNER || (pinned && pinned !== orgId)) {
        throw new ForbiddenException('Only the configured platform owner can enable WhatsApp onboarding');
      }
    }

    // Transformed ES2022 DTO instances have own undefined fields even when
    // the caller omitted them. Never let a partial settings update erase
    // previously stored branding (including invoice artwork and contacts).
    const brandingPatch = dto.branding ? Object.fromEntries(Object.entries(dto.branding).filter(([,value]) => value !== undefined)) : undefined;
    if (brandingPatch?.address && typeof brandingPatch.address === 'object' && !Array.isArray(brandingPatch.address)) {
      const oldAddress = currentBranding.address && typeof currentBranding.address === 'object' && !Array.isArray(currentBranding.address) ? currentBranding.address as Record<string,unknown> : {};
      brandingPatch.address = { ...oldAddress, ...Object.fromEntries(Object.entries(brandingPatch.address).filter(([,value]) => value !== undefined)) };
    }
    const nextBranding = brandingPatch ? { ...currentBranding, ...brandingPatch } : undefined;

    const nextFxRates = dto.fxRates
      ? parseFxRates({ ...parseFxRates(org.settings?.fxRates), ...dto.fxRates })
      : undefined;

    const nextCostCurrency = dto.costCurrency
      ? dto.costCurrency.trim().toUpperCase()
      : undefined;

    const nextDashboardCurrency = dto.dashboardCurrency
      ? dto.dashboardCurrency.trim().toUpperCase()
      : undefined;

    const settingsUpdate: Record<string, unknown> = {};
    if (nextBranding) settingsUpdate.branding = asJsonValue(nextBranding);
    if (nextFxRates) settingsUpdate.fxRates = asJsonValue(nextFxRates);
    if (nextCostCurrency) settingsUpdate.costCurrency = nextCostCurrency;
    if (nextDashboardCurrency) settingsUpdate.dashboardCurrency = nextDashboardCurrency;
    if (dto.fxEnabled !== undefined) settingsUpdate.fxEnabled = dto.fxEnabled;
    if (dto.taxConfig !== undefined) {
      const currentTaxConfig =
        org.settings?.taxConfig && typeof org.settings.taxConfig === 'object'
          ? (org.settings.taxConfig as Record<string, unknown>)
          : {};
      settingsUpdate.taxConfig = asJsonValue({ ...currentTaxConfig, ...Object.fromEntries(Object.entries(dto.taxConfig ?? {}).filter(([,value]) => value !== undefined)) });
    }

    return this.prisma.organization.update({
      where: { id: orgId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.logo !== undefined && { logo: dto.logo }),
        ...(Object.keys(settingsUpdate).length > 0
          ? org.settings
            ? { settings: { update: settingsUpdate } }
            : {
                settings: {
                  create: {
                    currency: 'USD',
                    dashboardCurrency: nextDashboardCurrency ?? 'USD',
                    fxEnabled: dto.fxEnabled ?? true,
                    costCurrency: nextCostCurrency ?? 'CNY',
                    branding: asJsonValue(nextBranding ?? {}),
                    fxRates: asJsonValue(nextFxRates ?? DEFAULT_FX_RATES),
                    ...(settingsUpdate.taxConfig
                      ? { taxConfig: settingsUpdate.taxConfig }
                      : {}),
                  },
                },
              }
          : {}),
      },
      include: { settings: true },
    });
  }
}
