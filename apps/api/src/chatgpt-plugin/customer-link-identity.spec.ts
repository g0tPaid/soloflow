import { CustomerLinkIdentity } from './customer-link-identity';
import { PrismaService } from '../prisma/prisma.service';
import { hashPortalToken } from '../customers/dropship-portal-token';

describe('CustomerLinkIdentity', () => {
  const findMany = jest.fn(), findFirst = jest.fn();
  const identity = new CustomerLinkIdentity({ dropshipPortal: { findMany, findFirst } } as unknown as PrismaService, 'org-a');
  const credential = 'x'.repeat(43);
  const portalHash = hashPortalToken(credential);
  beforeEach(() => jest.resetAllMocks());

  it('scopes private credential verification to active customers of the configured tenant', async () => {
    findMany.mockResolvedValue([{ tokenHash: portalHash, customer: { id: 'customer-a', organizationId: 'org-a' } }]);
    const link = await identity.verifyPortalCredential(credential);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tokenHash: portalHash, customer: { organizationId: 'org-a', isActive: true },
    } }));
    expect(link).toEqual({ portalHash, customerId: 'customer-a', organizationId: 'org-a' });
  });
  it('rejects unknown and ambiguous credentials', async () => {
    findMany.mockResolvedValueOnce([]);
    await expect(identity.verifyPortalCredential(credential)).rejects.toThrow('Unable to verify');
    findMany.mockResolvedValueOnce([{}, {}]);
    await expect(identity.verifyPortalCredential(credential)).rejects.toThrow('Unable to verify');
  });
  it('fails closed when the portal is revoked or the tenant differs', async () => {
    findFirst.mockResolvedValue(null);
    await expect(identity.revalidate({ portalHash, customerId: 'customer-a', organizationId: 'org-a' })).rejects.toThrow('Unable to verify');
    await expect(identity.revalidate({ portalHash, customerId: 'customer-a', organizationId: 'org-b' })).rejects.toThrow('Unable to verify');
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
});
