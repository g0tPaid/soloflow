import { CustomerOrderReader } from './customer-order-reader';
import { PrismaService } from '../prisma/prisma.service';

describe('CustomerOrderReader', () => {
  const subject = { organizationId: 'org-a', customerId: 'customer-a' };
  const findFirst = jest.fn();
  const findMany = jest.fn();
  const reader = new CustomerOrderReader({ invoice: { findFirst, findMany } } as unknown as PrismaService, 'org-a');
  beforeEach(() => { jest.resetAllMocks(); });

  it('scopes exact order lookup to verified customer and tenant, excluding drafts and vendor invoices', async () => {
    findFirst.mockResolvedValue({ number: '123' });
    await reader.get(subject, '123');
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'org-a', customerId: 'customer-a', vendorId: null,
        customer: { organizationId: 'org-a', isActive: true }, status: { notIn: ['DRAFT', 'VOID'] }, number: '123' },
    }));
  });

  it('does not query a different tenant', async () => {
    await expect(reader.get({ ...subject, organizationId: 'org-b' }, '123')).rejects.toThrow('Customer authorization required');
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('returns a generic not-found error for an inaccessible order', async () => {
    findFirst.mockResolvedValue(null);
    await expect(reader.get(subject, 'other-customer-order')).rejects.toThrow('Order not found');
  });

  it('limits order history and never selects portal tokens or addresses', async () => {
    findMany.mockResolvedValue(Array.from({ length: 21 }, (_, i) => ({ number: String(i) })));
    const result = await reader.list(subject);
    expect(result.orders).toHaveLength(20);
    expect(result.nextOffset).toBe(20);
    const request = findMany.mock.calls[0][0];
    expect(request.where.customerId).toBe('customer-a');
    expect(request.take).toBe(21);
    for (const key of ['customer', 'notes', 'endRecipientAddress', 'shipmentContact', 'customFields', 'totalCost']) {
      expect(request.select).not.toHaveProperty(key);
    }
  });
});
