import { plainToInstance } from 'class-transformer';
import { MemberRole } from '@flowbooks/database';
import { OrganizationsService } from './organizations.service';
import { UpdateOrganizationDto } from './dto/organization.dto';
import type { PrismaService } from '../prisma/prisma.service';

describe('Organization settings partial updates', () => {
  const existing = {
    invoiceSignature: 'saved-signature', phone: 'saved-phone', email: 'saved-email',
    address: { line1: 'saved-street', country: 'China' }, bankName: 'saved-bank',
    invoiceOffer1: 'saved-offer', whatsappAutoOnboarding: false,
  };
  const prisma = {
    organizationMember: { findUnique: jest.fn().mockResolvedValue({ role: MemberRole.OWNER }) },
    organization: {
      findUnique: jest.fn().mockResolvedValue({ settings: { branding: existing, taxConfig: { vatRegistered: true, filingFrequency: 'monthly' } } }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const service = new OrganizationsService(prisma as unknown as PrismaService);
  beforeEach(() => { jest.clearAllMocks(); });
  it('publishes only announcement fields without deleting invoice branding', async () => {
    const dto = plainToInstance(UpdateOrganizationDto, { branding: { portalAnnouncementEnabled: true, portalAnnouncement: 'News', portalAnnouncementSpeed: 6 } });
    await service.update('owner', 'org', dto);
    const update = prisma.organization.update.mock.calls[0][0];
    expect(update.data.settings.update.branding).toEqual({ ...existing, portalAnnouncementEnabled: true, portalAnnouncement: 'News', portalAnnouncementSpeed: 6 });
    expect(update.data).not.toHaveProperty('logo');
    expect(update.data).not.toHaveProperty('name');
  });
  it('preserves other address fields and respects an explicit clear', async () => {
    await service.update('owner','org',plainToInstance(UpdateOrganizationDto,{branding:{address:{city:'Xiamen'},invoiceSignature:''}}));
    expect(prisma.organization.update.mock.calls[0][0].data.settings.update.branding).toEqual({...existing,address:{...existing.address,city:'Xiamen'},invoiceSignature:''});
  });
});
