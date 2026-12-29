import { InvoicesService } from './invoices.service';

describe('InvoicesService issue date', () => {
  const prisma = { invoice: { update: jest.fn() } };
  const service = new InvoicesService(prisma as never, {} as never);
  const existing = {
    id: 'inv_1',
    organizationId: 'org_1',
    issueDate: new Date('2026-12-01'),
    discount: 0,
    shipping: 0,
    taxRate: 0,
    total: 10,
    amountPaid: 0,
    items: [{ quantity: 1, unitPrice: 10 }],
    payments: [],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.invoice.update.mockImplementation(async ({ data }) => ({ ...existing, ...data }));
  });

  it.each(['SENT', 'PARTIAL', 'PAID'] as const)('changes only the issue date for %s invoices', async (status) => {
    const stored = {
      ...existing,
      status,
      amountPaid: status === 'PAID' ? 10 : status === 'PARTIAL' ? 5 : 0,
      qcApprovalState: 'APPROVED',
    };
    jest.spyOn(service, 'findOne').mockResolvedValue(stored as never);
    prisma.invoice.update.mockImplementationOnce(async ({ data }) => ({ ...stored, ...data }));

    const updated = await service.update('org_1', 'inv_1', { issueDate: '2026-12-15' });

    expect(service.findOne).toHaveBeenCalledWith('org_1', 'inv_1');
    expect(prisma.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'inv_1' },
      data: { issueDate: new Date('2026-12-15') },
    }));
    expect(updated.status).toBe(status);
    expect(updated.amountPaid).toBe(stored.amountPaid);
  });

  it('includes the issue date with other ordinary edits', async () => {
    const stored = { ...existing, status: 'SENT' };
    jest.spyOn(service, 'findOne').mockResolvedValue(stored as never);
    prisma.invoice.update.mockImplementationOnce(async ({ data }) => ({ ...stored, ...data }));

    await service.update('org_1', 'inv_1', { issueDate: '2026-12-15', notes: 'corrected' });

    expect(prisma.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ issueDate: new Date('2026-12-15'), notes: 'corrected' }),
    }));
  });

  it('rejects invalid dates without persisting them', async () => {
    jest.spyOn(service, 'findOne').mockResolvedValue(existing as never);
    await expect(service.update('org_1', 'inv_1', { issueDate: '2026-02-30' })).rejects.toThrow('valid invoice date');
    expect(prisma.invoice.update).not.toHaveBeenCalled();
  });
});
