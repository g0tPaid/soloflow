import { GoogleAdsController } from './google-ads.controller';
import type { PrismaService } from '../prisma/prisma.service';

describe('Google Ads tenant authorization', () => {
  const previous = process.env.GOOGLE_ADS_ORGANIZATION_ID;
  const membership = { findUnique: jest.fn() };
  const controller = new GoogleAdsController({ organizationMember: membership } as unknown as PrismaService);
  beforeEach(() => { process.env.GOOGLE_ADS_ORGANIZATION_ID = 'sourcing'; membership.findUnique.mockReset(); });
  afterAll(() => { if (previous === undefined) delete process.env.GOOGLE_ADS_ORGANIZATION_ID; else process.env.GOOGLE_ADS_ORGANIZATION_ID = previous; });
  it('rejects other tenants before looking up membership', async () => {
    await expect(controller.report('other', { user: { sub: 'user' } })).rejects.toThrow();
    expect(membership.findUnique).not.toHaveBeenCalled();
  });
  it('rejects ordinary staff in the configured tenant', async () => {
    membership.findUnique.mockResolvedValue({ role: 'MEMBER', user: { suspendedAt: null } });
    await expect(controller.report('sourcing', { user: { sub: 'user' } })).rejects.toThrow();
  });
  it('rejects suspended administrators', async () => {
    membership.findUnique.mockResolvedValue({ role: 'ADMIN', user: { suspendedAt: new Date() } });
    await expect(controller.report('sourcing', { user: { sub: 'user' } })).rejects.toThrow();
  });
  it('protects the lead source report the same way', async () => {
    await expect(controller.leadSources('other', { user: { sub: 'user' } })).rejects.toThrow();
    membership.findUnique.mockResolvedValue({ role: 'MEMBER', user: { suspendedAt: null } });
    await expect(controller.leadSources('sourcing', { user: { sub: 'user' } })).rejects.toThrow();
    membership.findUnique.mockResolvedValue({ role: 'OWNER', user: { suspendedAt: null } });
    await expect(controller.leadSources('sourcing', { user: { sub: 'user' } }, '5000')).rejects.toThrow('Choose 7');
  });
});
